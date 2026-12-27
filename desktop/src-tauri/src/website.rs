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

fn maps_url(search: &str) -> String {
    let mut url = tauri::Url::parse("maps://").unwrap();
    url.query_pairs_mut().append_pair("q", search);
    url.into()
}

/// Opens Apple Maps on a search, to copy a place's link or coordinates from.
#[tauri::command]
pub async fn open_in_maps(search: String) -> Result<(), String> {
    if crate::report_output::open_with_system(maps_url(&search).as_ref())? {
        Ok(())
    } else {
        Err("Apple Maps did not open.".into())
    }
}

/// The only places the page can ask for data from: weather, and where an address is.
const SERVICES: [&str; 3] = ["api.open-meteo.com", "archive-api.open-meteo.com", "geocoding.geo.census.gov"];
const MOST_BYTES: usize = 8 * 1024 * 1024;

fn is_service(url: &tauri::Url) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.host_str().is_some_and(|h| SERVICES.contains(&h))
}

pub fn client() -> Result<reqwest::Client, String> {
    // The one the updater installs, so both share it. Fails only when it is there already.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("AddedTimeDesktop")
        .build()
        .map_err(|e| e.to_string())
}

pub async fn answer(request: reqwest::RequestBuilder) -> Result<(u16, Vec<u8>), String> {
    let mut reply = request.send().await.map_err(|e| {
        if e.is_timeout() { "The service took too long to answer." } else { "The service could not be reached." }
    })?;
    let mut body = Vec::new();
    while let Some(part) = reply.chunk().await.map_err(|_| "The connection was lost.")? {
        body.extend_from_slice(&part);
        if body.len() > MOST_BYTES {
            return Err("The service sent too much.".into());
        }
    }
    Ok((reply.status().as_u16(), body))
}

/// The page's security policy lets it talk to the app only, so the app asks on its behalf.
#[tauri::command]
pub async fn fetch_json(url: String) -> Result<serde_json::Value, String> {
    let url = tauri::Url::parse(&url).ok().filter(is_service).ok_or("The app does not use this service.")?;
    match answer(client()?.get(url)).await? {
        (200, body) => serde_json::from_slice(&body).map_err(|_| "The service sent something unexpected.".into()),
        (429, _) => Err("The service has had too many requests for now.".into()),
        (code, _) => Err(format!("The service answered with error {code}.")),
    }
}

#[cfg(test)]
mod tests {
    use super::{fetch_json, is_service, is_web_address, maps_url};

    #[test]
    fn data_comes_from_the_known_services_only() {
        let ok = |u: &str| is_service(&tauri::Url::parse(u).unwrap());
        assert!(ok("https://api.open-meteo.com/v1/forecast?latitude=1"));
        for bad in [
            "http://api.open-meteo.com/",
            "https://api.open-meteo.com:8443/",
            "https://api.open-meteo.com.example.org/",
            "https://example.org/?x=api.open-meteo.com",
            "https://api.open-meteo.com@example.org/",
        ] {
            assert!(!ok(bad), "{bad}");
        }
    }

    #[test]
    fn a_search_cannot_change_the_maps_address() {
        assert_eq!(maps_url("Example Park & Ride, Denver"), "maps://?q=Example+Park+%26+Ride%2C+Denver");
    }

    #[tokio::test]
    async fn an_unknown_service_is_refused() {
        assert_eq!(fetch_json("https://example.org/".into()).await.unwrap_err(), "The app does not use this service.");
    }

    #[test]
    fn only_web_addresses_are_opened() {
        assert!(is_web_address("https://example.org/renew?id=1"));
        for bad in ["file:///Applications/Mail.app", "/etc/passwd", "-a Calculator", "javascript:alert(1)", "tel:1", ""]
        {
            assert!(!is_web_address(bad), "{bad}");
        }
    }
}
