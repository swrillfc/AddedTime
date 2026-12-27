//! Backup files: making them, keeping copies in several places, and importing them.

pub mod archive;
pub mod places;
pub mod restore;
#[cfg(test)]
mod testing;

use serde::Serialize;
use std::io;

#[derive(Debug, Clone, PartialEq)]
pub enum BackupError {
    NotABackup,
    PasswordNeeded,
    WrongPassword,
    Damaged { detail: String },
    TooNew { app_version: String },
    NoPassword,
    Io { detail: String },
}

impl BackupError {
    pub fn damaged(detail: impl ToString) -> Self {
        Self::Damaged { detail: detail.to_string() }
    }

    fn kind(&self) -> &'static str {
        match self {
            Self::NotABackup => "notABackup",
            Self::PasswordNeeded => "passwordNeeded",
            Self::WrongPassword => "wrongPassword",
            Self::Damaged { .. } => "damaged",
            Self::TooNew { .. } => "tooNew",
            Self::NoPassword => "noPassword",
            Self::Io { .. } => "io",
        }
    }
}

/// The words the owner sees.
impl std::fmt::Display for BackupError {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Self::NotABackup => f.write_str("This is not an Added Time backup."),
            Self::PasswordNeeded => f.write_str("This backup has a password."),
            Self::WrongPassword => f.write_str("That password does not open this backup."),
            Self::Damaged { .. } => f.write_str("This backup is damaged and cannot be imported. Try an older one."),
            Self::TooNew { app_version } => write!(
                f,
                "This backup was made by a newer version of the app ({app_version}). Update the app, then import it."
            ),
            Self::NoPassword => f.write_str(
                "Your backup password could not be read from the Keychain, so no backup was made. Set it again below.",
            ),
            Self::Io { detail } => f.write_str(detail),
        }
    }
}

/// Reaches the page as `{ kind, message, detail }`.
impl Serialize for BackupError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let detail = match self {
            Self::Damaged { detail } => Some(detail),
            _ => None,
        };
        let mut o = s.serialize_struct("BackupError", 3)?;
        o.serialize_field("kind", self.kind())?;
        o.serialize_field("message", &self.to_string())?;
        o.serialize_field("detail", &detail)?;
        o.end()
    }
}

impl From<io::Error> for BackupError {
    fn from(e: io::Error) -> Self {
        Self::Io { detail: e.to_string() }
    }
}

impl From<sqlx::Error> for BackupError {
    fn from(e: sqlx::Error) -> Self {
        Self::Io { detail: e.to_string() }
    }
}
