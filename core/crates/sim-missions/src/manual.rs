//! Markdown manual loader with YAML frontmatter parsing.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualDocSection {
    pub heading: String,
    pub paragraphs: Vec<String>,
    pub bullets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualTopicMeta {
    pub from: Option<String>,
    pub to: Option<String>,
    pub date: Option<String>,
    pub subject: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualTopic {
    pub id: String,
    pub kind: String,
    pub code: Option<String>,
    pub title: String,
    pub tag: String,
    pub summary: String,
    pub objective: Option<String>,
    pub meta: Option<ManualTopicMeta>,
    pub body: Option<Vec<String>>,
    pub sections: Option<Vec<ManualDocSection>>,
    pub examples: Vec<serde_json::Value>,
    pub cases: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualModule {
    pub id: String,
    pub number: String,
    pub title: String,
    pub subtitle: String,
    pub topics: Vec<ManualTopic>,
}

fn collect_md_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if path.is_dir() {
            collect_md_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "md") {
            out.push(path);
        }
    }
}

fn parse_frontmatter(raw: &str) -> (HashMap<String, String>, String) {
    let normalized = raw.replace("\r\n", "\n");
    if !normalized.starts_with("---\n") {
        return (HashMap::new(), normalized);
    }
    let Some(end_idx) = normalized[4..].find("\n---\n") else {
        return (HashMap::new(), normalized);
    };
    let fm_raw = &normalized[4..4 + end_idx];
    let body = normalized[4 + end_idx + 5..].trim().to_string();

    let mut meta = HashMap::new();
    for line in fm_raw.lines() {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_string();
            let val = v.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
            meta.insert(key, val);
        }
    }
    (meta, body)
}

fn parse_markdown_sections(body: &str) -> Vec<ManualDocSection> {
    let mut sections: Vec<ManualDocSection> = Vec::new();
    let mut current: Option<ManualDocSection> = None;

    for raw_line in body.lines() {
        let line = raw_line.trim();
        if let Some(heading) = line.strip_prefix("## ") {
            if let Some(sec) = current.take() {
                sections.push(sec);
            }
            current = Some(ManualDocSection {
                heading: heading.trim().to_string(),
                paragraphs: Vec::new(),
                bullets: Vec::new(),
            });
            continue;
        }
        if line.is_empty() {
            continue;
        }
        let sec = current.get_or_insert_with(|| ManualDocSection {
            heading: "Contenido".to_string(),
            paragraphs: Vec::new(),
            bullets: Vec::new(),
        });
        if let Some(bullet) = line.strip_prefix("- ") {
            sec.bullets.push(bullet.trim().to_string());
        } else {
            sec.paragraphs.push(line.to_string());
        }
    }

    if let Some(sec) = current {
        sections.push(sec);
    }
    sections
}

pub fn load_manual_from_dir(dir: impl AsRef<Path>) -> Vec<ManualModule> {
    let mut files = Vec::new();
    collect_md_files(dir.as_ref(), &mut files);

    let mut modules: BTreeMap<String, ManualModule> = BTreeMap::new();

    for file in files {
        let Ok(raw) = fs::read_to_string(&file) else {
            continue;
        };
        let (meta, body) = parse_frontmatter(&raw);
        let Some(id) = meta.get("id").cloned() else { continue };
        let Some(module_id) = meta.get("moduleId").cloned() else { continue };
        let Some(title) = meta.get("title").cloned() else { continue };

        let number = meta
            .get("moduleNumber")
            .cloned()
            .unwrap_or_else(|| "00".to_string());
        let module_title = meta
            .get("moduleTitle")
            .cloned()
            .unwrap_or_else(|| module_id.clone());
        let module_subtitle = meta.get("moduleSubtitle").cloned().unwrap_or_default();

        let key = format!("{number}::{module_id}");
        let module = modules.entry(key).or_insert_with(|| ManualModule {
            id: module_id.clone(),
            number,
            title: module_title,
            subtitle: module_subtitle,
            topics: Vec::new(),
        });

        let kind = meta
            .get("kind")
            .cloned()
            .unwrap_or_else(|| "lesson".to_string());
        let is_letter = kind == "letter";

        let topic = ManualTopic {
            id,
            kind,
            code: meta.get("code").cloned(),
            title,
            tag: meta
                .get("tag")
                .cloned()
                .unwrap_or_else(|| "Manual".to_string()),
            summary: meta.get("summary").cloned().unwrap_or_default(),
            objective: meta.get("objective").cloned(),
            meta: if is_letter {
                Some(ManualTopicMeta {
                    from: meta.get("from").cloned(),
                    to: meta.get("to").cloned(),
                    date: meta.get("date").cloned(),
                    subject: meta.get("subject").cloned(),
                })
            } else {
                None
            },
            body: if is_letter {
                Some(
                    body.split("\n\n")
                        .map(|p| p.trim().to_string())
                        .filter(|p| !p.is_empty())
                        .collect(),
                )
            } else {
                None
            },
            sections: if !is_letter {
                Some(parse_markdown_sections(&body))
            } else {
                None
            },
            examples: Vec::new(),
            cases: Vec::new(),
        };

        module.topics.push(topic);
    }

    modules.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_content_manual_markdown_files() {
        let manual_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../content/manual");
        let modules = load_manual_from_dir(&manual_dir);
        assert_eq!(modules.len(), 4);
        assert_eq!(modules[0].number, "01");
        assert_eq!(modules[0].topics[0].id, "rh-01");
    }
}
