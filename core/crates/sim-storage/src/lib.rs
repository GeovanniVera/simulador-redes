//! Local SQLite persistence for user profiles, password auth, progress, and save slots.

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Authentication error: {0}")]
    Auth(String),
}

pub type Result<T> = std::result::Result<T, StorageError>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub theme: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MissionProgress {
    pub user_id: String,
    pub mission_id: String,
    pub status: String,
    pub best_budget_left: Option<i64>,
    pub attempts: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveSlot {
    pub id: String,
    pub user_id: String,
    pub mission_id: String,
    pub slot_name: String,
    pub snapshot_json: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveSlotSummary {
    pub id: String,
    pub user_id: String,
    pub mission_id: String,
    pub slot_name: String,
    pub updated_at: String,
}

/// Pure-Rust SHA-256 implementation for password hashing without external crypto crates.
fn sha256_hex(input: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (input.len() as u64) * 8;
    let mut padded = input.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    h.iter().map(|v| format!("{v:08x}")).collect()
}

fn hash_password(password: &str) -> String {
    let salt = Uuid::new_v4().to_string();
    let digest = sha256_hex(format!("{salt}:{password}").as_bytes());
    format!("{salt}${digest}")
}

fn verify_password(password: &str, stored: &str) -> bool {
    if stored.is_empty() {
        return true;
    }
    let Some((salt, expected)) = stored.split_once('$') else {
        return false;
    };
    let actual = sha256_hex(format!("{salt}:{password}").as_bytes());
    actual == expected
}

pub struct Storage {
    conn: Connection,
}

impl Storage {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
        let storage = Self { conn };
        storage.migrate()?;
        Ok(storage)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let storage = Self { conn };
        storage.migrate()?;
        Ok(storage)
    }

    fn migrate(&self) -> Result<()> {
        self.conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL DEFAULT '',
                theme TEXT NOT NULL DEFAULT 'studio',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS manual_progress (
                user_id TEXT NOT NULL,
                topic_id TEXT NOT NULL,
                read_at TEXT NOT NULL,
                PRIMARY KEY (user_id, topic_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS mission_progress (
                user_id TEXT NOT NULL,
                mission_id TEXT NOT NULL,
                status TEXT NOT NULL,
                best_budget_left INTEGER,
                attempts INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (user_id, mission_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS save_slots (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                mission_id TEXT NOT NULL,
                slot_name TEXT NOT NULL,
                snapshot_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE (user_id, mission_id, slot_name),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            ",
        )?;

        // Backwards-compatible migration for DBs created before password_hash existed
        let has_col: bool = self
            .conn
            .prepare("PRAGMA table_info(users)")?
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .any(|name| name == "password_hash");
        if !has_col {
            self.conn.execute(
                "ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''",
                [],
            )?;
        }

        Ok(())
    }

    pub fn register_user(
        &self,
        username: &str,
        display_name: &str,
        password: &str,
    ) -> Result<UserProfile> {
        let clean_user = username.trim().to_lowercase();
        let clean_name = display_name.trim();
        if clean_user.is_empty() {
            return Err(StorageError::Auth("El nombre de usuario no puede estar vacío.".into()));
        }
        if password.trim().len() < 3 {
            return Err(StorageError::Auth("La contraseña/código debe tener al menos 3 caracteres.".into()));
        }

        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let password_hash = hash_password(password);
        let final_name = if clean_name.is_empty() {
            clean_user.clone()
        } else {
            clean_name.to_string()
        };

        self.conn.execute(
            "INSERT INTO users (id, username, display_name, password_hash, theme, created_at) VALUES (?1, ?2, ?3, ?4, 'studio', ?5)",
            params![id, clean_user, final_name, password_hash, now],
        )?;

        Ok(UserProfile {
            id,
            username: clean_user,
            display_name: final_name,
            theme: "studio".to_string(),
            created_at: now,
        })
    }

    pub fn authenticate_user(&self, username: &str, password: &str) -> Result<UserProfile> {
        let clean_user = username.trim().to_lowercase();
        let row: Option<(UserProfile, String)> = self
            .conn
            .query_row(
                "SELECT id, username, display_name, theme, created_at, password_hash FROM users WHERE username = ?1",
                params![clean_user],
                |r| {
                    Ok((
                        UserProfile {
                            id: r.get(0)?,
                            username: r.get(1)?,
                            display_name: r.get(2)?,
                            theme: r.get(3)?,
                            created_at: r.get(4)?,
                        },
                        r.get(5)?,
                    ))
                },
            )
            .optional()?;

        let Some((profile, stored_hash)) = row else {
            return Err(StorageError::Auth("Usuario no encontrado.".into()));
        };

        if !verify_password(password, &stored_hash) {
            return Err(StorageError::Auth("Contraseña o código incorrecto.".into()));
        }

        Ok(profile)
    }

    pub fn list_users(&self) -> Result<Vec<UserProfile>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, username, display_name, theme, created_at FROM users ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(UserProfile {
                id: row.get(0)?,
                username: row.get(1)?,
                display_name: row.get(2)?,
                theme: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?;
        let mut users = Vec::new();
        for u in rows {
            users.push(u?);
        }
        Ok(users)
    }

    pub fn get_user_by_id(&self, user_id: &str) -> Result<Option<UserProfile>> {
        self.conn
            .query_row(
                "SELECT id, username, display_name, theme, created_at FROM users WHERE id = ?1",
                params![user_id],
                |row| {
                    Ok(UserProfile {
                        id: row.get(0)?,
                        username: row.get(1)?,
                        display_name: row.get(2)?,
                        theme: row.get(3)?,
                        created_at: row.get(4)?,
                    })
                },
            )
            .optional()
            .map_err(StorageError::from)
    }

    pub fn set_user_theme(&self, user_id: &str, theme: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE users SET theme = ?1 WHERE id = ?2",
            params![theme, user_id],
        )?;
        Ok(())
    }

    pub fn mark_manual_topic_read(&self, user_id: &str, topic_id: &str, read: bool) -> Result<()> {
        if read {
            let now = Utc::now().to_rfc3339();
            self.conn.execute(
                "INSERT OR REPLACE INTO manual_progress (user_id, topic_id, read_at) VALUES (?1, ?2, ?3)",
                params![user_id, topic_id, now],
            )?;
        } else {
            self.conn.execute(
                "DELETE FROM manual_progress WHERE user_id = ?1 AND topic_id = ?2",
                params![user_id, topic_id],
            )?;
        }
        Ok(())
    }

    pub fn get_read_manual_topics(&self, user_id: &str) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT topic_id FROM manual_progress WHERE user_id = ?1 ORDER BY read_at ASC")?;
        let rows = stmt.query_map(params![user_id], |row| row.get(0))?;
        let mut topics = Vec::new();
        for t in rows {
            topics.push(t?);
        }
        Ok(topics)
    }

    pub fn save_snapshot(
        &self,
        user_id: &str,
        mission_id: &str,
        slot_name: &str,
        snapshot_json: &str,
    ) -> Result<SaveSlot> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "
            INSERT INTO save_slots (id, user_id, mission_id, slot_name, snapshot_json, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(user_id, mission_id, slot_name) DO UPDATE SET
                snapshot_json = excluded.snapshot_json,
                updated_at = excluded.updated_at
            ",
            params![id, user_id, mission_id, slot_name, snapshot_json, now],
        )?;
        Ok(SaveSlot {
            id,
            user_id: user_id.to_string(),
            mission_id: mission_id.to_string(),
            slot_name: slot_name.to_string(),
            snapshot_json: snapshot_json.to_string(),
            updated_at: now,
        })
    }

    pub fn load_snapshot(
        &self,
        user_id: &str,
        mission_id: &str,
        slot_name: &str,
    ) -> Result<Option<SaveSlot>> {
        self.conn
            .query_row(
                "SELECT id, user_id, mission_id, slot_name, snapshot_json, updated_at FROM save_slots WHERE user_id = ?1 AND mission_id = ?2 AND slot_name = ?3",
                params![user_id, mission_id, slot_name],
                |row| {
                    Ok(SaveSlot {
                        id: row.get(0)?,
                        user_id: row.get(1)?,
                        mission_id: row.get(2)?,
                        slot_name: row.get(3)?,
                        snapshot_json: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(StorageError::from)
    }

    pub fn list_save_slots(&self, user_id: &str) -> Result<Vec<SaveSlotSummary>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, mission_id, slot_name, updated_at FROM save_slots WHERE user_id = ?1 ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map(params![user_id], |row| {
            Ok(SaveSlotSummary {
                id: row.get(0)?,
                user_id: row.get(1)?,
                mission_id: row.get(2)?,
                slot_name: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?;
        let mut slots = Vec::new();
        for s in rows {
            slots.push(s?);
        }
        Ok(slots)
    }

    pub fn delete_save_slot(&self, slot_id: &str) -> Result<bool> {
        let affected = self.conn.execute(
            "DELETE FROM save_slots WHERE id = ?1",
            params![slot_id],
        )?;
        Ok(affected > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_authenticates_and_persists_user_state() {
        let storage = Storage::open_in_memory().unwrap();
        let user = storage.register_user("ana", "Ana García", "1234").unwrap();
        assert_eq!(storage.list_users().unwrap().len(), 1);

        assert!(storage.authenticate_user("ana", "wrong").is_err());
        let authed = storage.authenticate_user("ana", "1234").unwrap();
        assert_eq!(authed.id, user.id);

        storage.set_user_theme(&user.id, "paper").unwrap();
        storage.mark_manual_topic_read(&user.id, "net-01", true).unwrap();
        storage
            .save_snapshot(&user.id, "default", "autosave", "{\"budget\":2500}")
            .unwrap();

        let loaded = storage
            .load_snapshot(&user.id, "default", "autosave")
            .unwrap()
            .unwrap();
        assert_eq!(loaded.snapshot_json, "{\"budget\":2500}");

        let manual = storage
            .save_snapshot(&user.id, "default", "checkpoint-1", "{\"budget\":1800}")
            .unwrap();
        let listed = storage.list_save_slots(&user.id).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].slot_name, "checkpoint-1");

        assert!(storage.delete_save_slot(&manual.id).unwrap());
        assert_eq!(storage.list_save_slots(&user.id).unwrap().len(), 1);
        assert!(storage.get_user_by_id(&user.id).unwrap().is_some());
    }
}
