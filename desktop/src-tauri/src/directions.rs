//! Driving distances from openrouteservice, with the owner's own key. The key
//! stays in the Keychain: the page can save or remove it, never read it.

use crate::backup::{Keychain, SecretStore};
use serde::Deserialize;
use serde_json::{Value, json};

const KEY: Keychain = Keychain("openrouteservice-key");
const ROUTES: &str = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json";

#[derive(Deserialize, Clone, Copy)]
pub struct Place {
    lat: f64,
    lng: f64,
}

#[tauri::command]
pub async fn has_route_key() -> Result<bool, String> {
    Ok(KEY.get()?.is_some())
}

#[tauri::command]
pub async fn set_route_key(key: Option<String>) -> Result<(), String> {
    KEY.set(key.as_deref().map(str::trim).filter(|k| !k.is_empty()))
}

/// There and back as one route, since one-way roads can make the ways differ.
/// The service's terms ask for no personal data, so it gets a point within about
/// 100 yards of home, which hardly changes the miles.
fn request(home: Place, venue: Place) -> Value {
    let point = |p: Place| json!([p.lng, p.lat]);
    let near = |n: f64| (n * 1000.0).round() / 1000.0;
    let home = Place { lat: near(home.lat), lng: near(home.lng) };
    json!({ "coordinates": [point(home), point(venue), point(home)], "instructions": false, "geometry": false })
}

fn metres(status: u16, reply: &Value) -> Result<f64, String> {
    match status {
        200 => reply["routes"][0]["summary"]["distance"]
            .as_f64()
            .filter(|d| *d > 0.0)
            .ok_or("The service sent something unexpected.".into()),
        401 => Err("The service did not accept your key. Check it under Settings, Home & Distances.".into()),
        // It answers both of these the same way.
        403 => Err("Either your key is not right, or today's free lookups are used up.".into()),
        404 => Err("No road was found near one of the places. Check their locations.".into()),
        429 => Err("The service has had too many requests for now.".into()),
        code => Err(format!("The service answered with error {code}.")),
    }
}

#[tauri::command]
pub async fn round_trip(home: Place, venue: Place) -> Result<f64, String> {
    let key = KEY.get()?.ok_or("Add your key under Settings, Home & Distances.")?;
    let mut key = reqwest::header::HeaderValue::from_str(&key).map_err(|_| "The saved key is not valid.")?;
    key.set_sensitive(true);
    let ask = crate::website::client()?
        .post(ROUTES)
        .header("Authorization", key)
        .header("Content-Type", "application/json")
        .body(request(home, venue).to_string());
    let (status, body) = crate::website::answer(ask).await?;
    metres(status, &serde_json::from_slice(&body).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_route_goes_there_and_back_from_near_home() {
        let sent = request(Place { lat: 35.47369, lng: -81.25461 }, Place { lat: 35.91234, lng: -80.81234 });
        assert_eq!(sent["coordinates"], json!([[-81.255, 35.474], [-80.81234, 35.91234], [-81.255, 35.474]]));
    }

    #[test]
    fn a_reply_gives_metres_or_says_what_to_fix() {
        assert_eq!(metres(200, &json!({"routes": [{"summary": {"distance": 65178.0}}]})), Ok(65178.0));
        assert!(metres(200, &json!({"routes": [{"summary": {}}]})).is_err());
        assert!(metres(200, &Value::Null).is_err());
        assert!(metres(401, &Value::Null).unwrap_err().contains("key"));
        assert!(metres(403, &Value::Null).unwrap_err().contains("today"));
        assert!(metres(404, &Value::Null).unwrap_err().contains("road"));
    }
}
