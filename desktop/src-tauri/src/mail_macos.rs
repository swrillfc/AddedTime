use super::EmailResult;
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSSharingService, NSSharingServiceNameComposeEmail};
use objc2_foundation::{NSArray, NSString, NSURL};
use std::path::Path;

/// Opens a draft in the default mail app. Must run on the main thread.
pub fn compose(to: &[String], subject: &str, body: &str, pdf: &Path) -> EmailResult {
    let body = NSString::from_str(body);
    let file = NSURL::fileURLWithPath(&NSString::from_str(&pdf.to_string_lossy()));
    let items: Retained<NSArray<AnyObject>> = NSArray::from_slice(&[body.as_ref(), file.as_ref()]);
    // SAFETY: the name is one of AppKit's own, and the items are a string and a
    // file URL, which the service accepts as the text and the attachment.
    unsafe {
        let Some(service) = NSSharingService::sharingServiceNamed(NSSharingServiceNameComposeEmail) else {
            return EmailResult::NoMailApp;
        };
        if !service.canPerformWithItems(Some(&items)) {
            return EmailResult::NoMailApp;
        }
        let to: Vec<_> = to.iter().map(|a| NSString::from_str(a)).collect();
        service.setRecipients(Some(&NSArray::from_retained_slice(&to)));
        service.setSubject(Some(&NSString::from_str(subject)));
        service.performWithItems(&items);
    }
    EmailResult::Opened
}
