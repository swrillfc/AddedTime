//! Satellite pictures from Mapbox, with the owner's own token, to place the
//! corners of a pitch on. Its Product Terms (October 20, 2026) allow tracing
//! pure satellite imagery for non-commercial use (1.6), and limit keeping the
//! pictures (2.8.1), so none is ever written to disk.

use crate::backup::{Keychain, SecretStore};

const KEY: Keychain = Keychain("mapbox-token");

#[tauri::command]
pub async fn has_map_key() -> Result<bool, String> {
    Ok(KEY.get()?.is_some())
}

/// A public token can only read maps. A secret one could change the account.
fn checked(token: Option<&str>) -> Result<Option<&str>, String> {
    match token.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) if !t.starts_with("pk.") => Err("Use the public token, which starts with pk.".into()),
        token => Ok(token),
    }
}

#[tauri::command]
pub async fn set_map_key(key: Option<String>) -> Result<(), String> {
    KEY.set(checked(key.as_deref())?)
}

fn address(lat: f64, lng: f64, zoom: f64, width: u32, height: u32, token: &str) -> Result<tauri::Url, String> {
    let fits = lat.abs() <= 85.0 && lng.abs() <= 180.0 && (0.0..=22.0).contains(&zoom);
    if !fits || !(1..=1280).contains(&width) || !(1..=1280).contains(&height) {
        return Err("There is no picture of this place.".into());
    }
    let path = format!("satellite-v9/static/{lng:.6},{lat:.6},{zoom:.2},0/{width}x{height}@2x");
    let mut url = tauri::Url::parse(&format!("https://api.mapbox.com/styles/v1/mapbox/{path}")).unwrap();
    url.query_pairs_mut().append_pair("access_token", token);
    Ok(url)
}

fn picture(status: u16, body: Vec<u8>) -> Result<Vec<u8>, String> {
    match status {
        200 if body.starts_with(&[0xff, 0xd8]) || body.starts_with(b"\x89PNG") => Ok(body),
        200 => Err("Mapbox sent something unexpected.".into()),
        401 | 403 => Err("Mapbox did not accept your token. Check it under Settings, Maps.".into()),
        429 => Err("Mapbox has had too many requests for now.".into()),
        code => Err(format!("Mapbox answered with error {code}.")),
    }
}

#[tauri::command]
pub async fn satellite_image(
    lat: f64,
    lng: f64,
    zoom: f64,
    width: u32,
    height: u32,
) -> Result<tauri::ipc::Response, String> {
    let key = KEY.get()?.ok_or("Add your Mapbox token under Settings, Maps.")?;
    let url = address(lat, lng, zoom, width, height, &key)?;
    let (status, body) = crate::website::answer(crate::website::client()?.get(url)).await?;
    picture(status, body).map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_address_names_the_place_and_size() {
        let url = address(35.5, -81.25, 17.0, 640, 480, "pk.a&b").unwrap();
        assert_eq!(
            url.as_str(),
            "https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/-81.250000,35.500000,17.00,0/640x480@2x?access_token=pk.a%26b"
        );
        for (lat, zoom, width) in [(91.0, 17.0, 640), (f64::NAN, 17.0, 640), (35.0, 30.0, 640), (35.0, 17.0, 5000)] {
            assert!(address(lat, 0.0, zoom, width, 480, "pk.x").is_err());
        }
    }

    #[test]
    fn only_a_public_token_is_kept() {
        assert_eq!(checked(Some(" pk.abc ")), Ok(Some("pk.abc")));
        assert_eq!(checked(Some(" ")), Ok(None));
        assert!(checked(Some("sk.abc")).unwrap_err().contains("pk."));
    }

    #[test]
    fn a_reply_is_a_picture_or_says_what_to_fix() {
        assert!(picture(200, vec![0xff, 0xd8, 0xff]).is_ok());
        assert!(picture(200, b"<html>".to_vec()).is_err());
        assert!(picture(401, vec![]).unwrap_err().contains("token"));
    }
}
