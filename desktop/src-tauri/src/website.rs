/// `open` would also start an app or open a file, so only web addresses get through.
fn is_web_address(url: &str) -> bool {
    tauri::Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
}

/// Opens a page in the browser. A link in the app itself would replace the app.
#[tauri::command]
pub async fn open_website(url: String) -> Result<(), String> {
    if !is_web_address(&url) {
        return Err("This is not a web address.".into());
    }
    if crate::report_output::open_with_system(url.as_ref())? { Ok(()) } else { Err("No browser opened it.".into()) }
}

#[cfg(test)]
mod tests {
    use super::is_web_address;

    #[test]
    fn only_web_addresses_are_opened() {
        assert!(is_web_address("https://example.org/renew?id=1"));
        for bad in ["file:///Applications/Mail.app", "/etc/passwd", "-a Calculator", "javascript:alert(1)", "tel:1", ""]
        {
            assert!(!is_web_address(bad), "{bad}");
        }
    }
}
