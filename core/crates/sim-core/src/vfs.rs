//! Lightweight Linux virtual filesystem (VFS) per host node.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VfsEntry {
    pub name: String,
    pub path: String,
    pub kind: VfsEntryKind,
    pub size: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum VfsEntryKind {
    File,
    Dir,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NodeVfs {
    dirs: BTreeSet<String>,
    files: BTreeMap<String, String>,
}

/// Resolves a relative or absolute POSIX path against `cwd` (supporting `~`, `.`, `..`).
pub fn resolve_vfs_path(cwd: &str, target: &str, home_dir: &str) -> String {
    let raw = target.trim();
    if raw.is_empty() || raw == "~" {
        return home_dir.to_string();
    }

    let expanded = if let Some(rest) = raw.strip_prefix("~/") {
        format!("{home_dir}/{rest}")
    } else {
        raw.to_string()
    };

    let combined = if expanded.starts_with('/') {
        expanded
    } else {
        format!("{cwd}/{expanded}")
    };

    let mut resolved: Vec<&str> = Vec::new();
    for segment in combined.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            resolved.pop();
        } else {
            resolved.push(segment);
        }
    }

    if resolved.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", resolved.join("/"))
    }
}

pub fn get_parent_path(path: &str) -> String {
    let normalized = resolve_vfs_path("/", path, "/root");
    if normalized == "/" {
        return "/".to_string();
    }
    match normalized.rfind('/') {
        Some(0) | None => "/".to_string(),
        Some(idx) => normalized[..idx].to_string(),
    }
}

impl NodeVfs {
    pub fn new() -> Self {
        let mut dirs = BTreeSet::new();
        dirs.insert("/".to_string());
        Self {
            dirs,
            files: BTreeMap::new(),
        }
    }

    pub fn mkdirp(&mut self, raw_path: &str) {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        if normalized == "/" {
            return;
        }
        let mut cursor = String::new();
        for part in normalized.split('/').filter(|p| !p.is_empty()) {
            cursor.push('/');
            cursor.push_str(part);
            self.dirs.insert(cursor.clone());
        }
    }

    pub fn is_dir(&self, raw_path: &str) -> bool {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        self.dirs.contains(&normalized)
    }

    pub fn is_file(&self, raw_path: &str) -> bool {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        self.files.contains_key(&normalized)
    }

    pub fn exists(&self, raw_path: &str) -> bool {
        self.is_dir(raw_path) || self.is_file(raw_path)
    }

    pub fn read_file(&self, raw_path: &str) -> Option<&str> {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        self.files.get(&normalized).map(String::as_str)
    }

    pub fn write_file(&mut self, raw_path: &str, content: impl Into<String>) {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        let parent = get_parent_path(&normalized);
        self.mkdirp(&parent);
        self.files.insert(normalized, content.into());
    }

    pub fn append_file(&mut self, raw_path: &str, line: &str) {
        let next = match self.read_file(raw_path) {
            Some(existing) if !existing.is_empty() => {
                format!("{}\n{}\n", existing.trim_end_matches('\n'), line)
            }
            _ => format!("{line}\n"),
        };
        self.write_file(raw_path, next);
    }

    pub fn list_dir(&self, raw_path: &str) -> Option<Vec<VfsEntry>> {
        let normalized = resolve_vfs_path("/", raw_path, "/root");
        if !self.dirs.contains(&normalized) {
            return None;
        }

        let prefix = if normalized == "/" {
            "/".to_string()
        } else {
            format!("{normalized}/")
        };

        let mut entries: BTreeMap<String, VfsEntry> = BTreeMap::new();

        for dir in &self.dirs {
            if dir == &normalized || !dir.starts_with(&prefix) {
                continue;
            }
            let remainder = &dir[prefix.len()..];
            if remainder.contains('/') {
                continue;
            }
            entries.insert(
                remainder.to_string(),
                VfsEntry {
                    name: remainder.to_string(),
                    path: dir.clone(),
                    kind: VfsEntryKind::Dir,
                    size: 4096,
                },
            );
        }

        for (file_path, content) in &self.files {
            if !file_path.starts_with(&prefix) {
                continue;
            }
            let remainder = &file_path[prefix.len()..];
            if remainder.contains('/') {
                continue;
            }
            entries.insert(
                remainder.to_string(),
                VfsEntry {
                    name: remainder.to_string(),
                    path: file_path.clone(),
                    kind: VfsEntryKind::File,
                    size: content.len(),
                },
            );
        }

        Some(entries.into_values().collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_paths_and_lists_entries() {
        assert_eq!(
            resolve_vfs_path("/root", "../etc/netplan/01-netcfg.yaml", "/root"),
            "/etc/netplan/01-netcfg.yaml"
        );
        let mut vfs = NodeVfs::new();
        vfs.write_file("/etc/netplan/01-netcfg.yaml", "network:\n  version: 2\n");
        let entries = vfs.list_dir("/etc/netplan").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "01-netcfg.yaml");
    }
}
