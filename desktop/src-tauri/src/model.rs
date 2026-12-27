//! Apple's on-device model, which turns a question into search settings. Nothing leaves this Mac.

use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

#[derive(Deserialize)]
struct Reply {
    values: Option<HashMap<String, String>>,
    error: Option<String>,
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{CStr, CString, c_char, c_void};

    unsafe extern "C" {
        fn added_time_model_state() -> *mut c_char;
        fn added_time_ask_model(json: *const c_char) -> *mut c_char;
        fn free(pointer: *mut c_void);
    }

    /// Takes over a string made with strdup.
    fn taken(text: *mut c_char) -> Option<String> {
        if text.is_null() {
            return None;
        }
        // SAFETY: swift/model.swift returns a NUL-terminated string from strdup, and gives it up.
        unsafe {
            let copy = CStr::from_ptr(text).to_string_lossy().into_owned();
            free(text.cast());
            Some(copy)
        }
    }

    pub fn state() -> Option<String> {
        // SAFETY: takes nothing, and returns a string for taken().
        taken(unsafe { added_time_model_state() })
    }

    pub fn ask(json: &str) -> Option<String> {
        let json = CString::new(json).ok()?;
        // SAFETY: the string outlives the call, which copies it first.
        taken(unsafe { added_time_ask_model(json.as_ptr()) })
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    pub fn state() -> Option<String> {
        None
    }
    pub fn ask(_json: &str) -> Option<String> {
        None
    }
}

fn read(reply: Option<String>) -> Result<HashMap<String, String>, String> {
    let reply = reply.ok_or("Apple's model is not available here.")?;
    let reply: Reply = serde_json::from_str(&reply).map_err(|e| e.to_string())?;
    reply.values.ok_or(reply.error.unwrap_or_else(|| "The model gave no answer.".into()))
}

/// ready, off, preparing, old_system or none.
#[tauri::command(async)]
pub fn model_state() -> String {
    mac::state().unwrap_or_else(|| "none".into())
}

#[tauri::command]
pub async fn ask_model(
    instructions: String,
    question: String,
    fields: Value,
) -> Result<HashMap<String, String>, String> {
    let request = json!({ "instructions": instructions, "question": question, "fields": fields }).to_string();
    // It waits for the model, for up to a minute.
    let reply = tauri::async_runtime::spawn_blocking(move || mac::ask(&request)).await;
    read(reply.map_err(|e| e.to_string())?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replies_are_values_or_a_reason() {
        let values = read(Some(r#"{"values":{"measure":"goals"}}"#.into())).unwrap();
        assert_eq!(values["measure"], "goals");
        assert_eq!(read(Some(r#"{"error":"Too long."}"#.into())).unwrap_err(), "Too long.");
        assert!(read(Some("{}".into())).is_err());
        assert!(read(None).is_err());
    }

    /// On a Mac this calls the Swift side for real, whether or not that Mac has the model.
    #[tokio::test]
    async fn the_model_answers_or_says_why_not() {
        let state = model_state();
        assert!(["ready", "off", "preparing", "old_system", "none"].contains(&state.as_str()), "{state}");
        let fields = json!([
            { "name": "measure", "description": "What to count", "choices": ["goals", "yellow cards"] },
            { "name": "team", "description": "The team, or none", "choices": null }
        ]);
        let reply = ask_model("Fill in the settings.".into(), "How many goals?".into(), fields).await;
        println!("state {state}, reply {reply:?}");
        match reply {
            Ok(values) => assert!(["goals", "yellow cards"].contains(&values["measure"].as_str())),
            Err(reason) => assert!(!reason.is_empty() && state != "ready", "{reason}"),
        }
    }
}
