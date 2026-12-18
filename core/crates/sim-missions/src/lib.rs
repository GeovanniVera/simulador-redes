//! Declarative mission, hardware catalog, and Markdown manual loader for NetPulse.

pub mod manual;

pub use manual::{load_manual_from_dir, ManualDocSection, ManualModule, ManualTopic, ManualTopicMeta};
use serde::{Deserialize, Serialize};
use sim_core::{
    Employee, HardwareCatalog, NetworkLink, NetworkNode, NetworkSimulation, Ticket,
};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MissionDefinition {
    pub id: String,
    pub title: String,
    pub initial_budget: u32,
    pub nodes: Vec<NetworkNode>,
    pub links: Vec<NetworkLink>,
    pub employees: Vec<Employee>,
    pub tickets: Vec<Ticket>,
    #[serde(default)]
    pub dns_records: BTreeMap<String, String>,
}

impl MissionDefinition {
    pub fn from_toml(raw: &str) -> Result<Self, toml::de::Error> {
        toml::from_str(raw)
    }

    pub fn into_simulation(self) -> NetworkSimulation {
        NetworkSimulation::new(
            self.nodes,
            self.links,
            self.employees,
            self.tickets,
            self.dns_records,
        )
    }
}

pub fn load_catalog_from_file(path: impl AsRef<Path>) -> Result<HardwareCatalog, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Error leyendo catalog.toml: {e}"))?;
    toml::from_str::<HardwareCatalog>(&raw).map_err(|e| format!("Error parseando catalog.toml: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_hardware_catalog_toml() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../content/catalog.toml");
        let catalog = load_catalog_from_file(path).unwrap();
        assert!(catalog.items.len() >= 10);
        assert!(catalog.items.iter().any(|i| i.id == "ram-samsung-16g"));
    }
}
