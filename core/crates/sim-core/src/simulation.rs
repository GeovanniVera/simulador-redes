//! Pure Rust network & hardware simulation engine.

use crate::hardware::{
    build_interfaces_from_hardware, builtin_os_isos, BiosState, InstalledComponent,
    NodeHardwareBuild, PostErrorCode, WorkbenchBuild,
};
use crate::ip::{
    is_same_subnet, is_usable_host_ip, parse_ipv4, parse_subnet_mask,
};
use crate::netplan::{generate_netplan_yaml, parse_netplan_yaml, NetplanConfigInput};
use crate::types::{
    AssetCategory, AssetRecord, AssetStatus, CatalogItem, ChassisKind, ComponentSpec,
    CpuSocket, DnsResolutionResult, DnsSource, Employee, FirewallAction, FirewallRule,
    FormFactor, HardwareSpec, LinkHealthState, NetworkHealthSnapshot, NetworkInterface,
    NetworkLink, NetworkNode, NodeStatus, NodeType, PacketResult, PacketStatus, Protocol, PsuFormFactor,
    RamType, RouteEntry, ServerRack, Service, SimulationErrorCode, StorageInterface, Ticket,
    TicketStatus, TicketValidationResult, TicketValidationRule,
};
use crate::vfs::NodeVfs;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

pub const NETPLAN_CONFIG_PATH: &str = "/etc/netplan/01-netcfg.yaml";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendPacketOptions {
    pub source_id: String,
    pub target_ip: String,
    pub port: Option<u16>,
    pub check_service: bool,
    pub seq: Option<u32>,
    pub simulate_loss: bool,
    pub now: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyNetplanResult {
    pub ok: bool,
    pub message: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetIpConfigResult {
    pub ok: bool,
    pub error_code: Option<SimulationErrorCode>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkSimulation {
    nodes: BTreeMap<String, NetworkNode>,
    node_order: Vec<String>,
    links: BTreeMap<String, NetworkLink>,
    link_order: Vec<String>,
    employees: BTreeMap<String, Employee>,
    employee_order: Vec<String>,
    tickets: BTreeMap<String, Ticket>,
    ticket_order: Vec<String>,
    vfs_map: BTreeMap<String, NodeVfs>,
    dns_zone: BTreeMap<String, String>,
    #[serde(default)]
    assets: Vec<AssetRecord>,
    #[serde(default = "default_asset_seq")]
    next_asset_seq: u32,
    #[serde(default)]
    workbench_builds: Vec<WorkbenchBuild>,
    #[serde(default = "default_asset_seq")]
    next_workbench_seq: u32,
    #[serde(default = "default_racks")]
    racks: Vec<ServerRack>,
    #[serde(default = "default_next_rack_seq")]
    next_rack_seq: u32,
}

fn default_racks() -> Vec<ServerRack> {
    vec![
        ServerRack {
            id: "rack-01".into(),
            name: "Rack A1 · MDF (PB)".into(),
            units: 12,
            asset_id: None,
        },
        ServerRack {
            id: "rack-c1".into(),
            name: "Rack C1 · IDF-2 (P2)".into(),
            units: 12,
            asset_id: None,
        },
    ]
}

fn default_next_rack_seq() -> u32 {
    2
}

fn default_asset_seq() -> u32 {
    1
}

/// Resolves a ComponentSpec from an AssetRecord, synthesizing defaults for legacy RAM/CPU/NIC records.
fn resolve_component_spec(asset: &AssetRecord) -> Result<ComponentSpec, String> {
    if let Some(spec) = &asset.component {
        return Ok(spec.clone());
    }
    match asset.category {
        AssetCategory::Ram => Ok(ComponentSpec::Ram {
            ram_type: if asset.name.to_uppercase().contains("ECC") {
                RamType::Ddr4Ecc
            } else {
                RamType::Ddr4
            },
            capacity_mb: asset.ram_delta_mb.unwrap_or(4096),
            speed_mhz: 3200,
            tdp_watts: 5,
        }),
        AssetCategory::Cpu => {
            let upper = asset.name.to_uppercase();
            let is_epyc = upper.contains("EPYC");
            let is_xeon = upper.contains("XEON");
            Ok(ComponentSpec::Cpu {
                socket: if is_epyc { CpuSocket::Sp3 } else { CpuSocket::Lga1200 },
                cores: asset.cpu_cores_set.unwrap_or(4),
                mhz: asset.cpu_mhz_set.unwrap_or(3100),
                tdp_watts: if is_epyc { 120 } else if is_xeon { 80 } else { 65 },
                supports_ecc: is_epyc || is_xeon,
            })
        }
        AssetCategory::Nic => Ok(ComponentSpec::Nic {
            speed_mbps: asset.nic_speed_mbps.unwrap_or(1000),
            tdp_watts: if asset.nic_speed_mbps.unwrap_or(1000) >= 10000 { 15 } else { 6 },
        }),
        _ => Err("El activo no tiene especificación modular.".to_string()),
    }
}

impl NetworkSimulation {
    pub fn new(
        nodes: Vec<NetworkNode>,
        links: Vec<NetworkLink>,
        employees: Vec<Employee>,
        tickets: Vec<Ticket>,
        dns_records: BTreeMap<String, String>,
    ) -> Self {
        let mut sim = Self {
            nodes: BTreeMap::new(),
            node_order: Vec::new(),
            links: BTreeMap::new(),
            link_order: Vec::new(),
            employees: BTreeMap::new(),
            employee_order: Vec::new(),
            tickets: BTreeMap::new(),
            ticket_order: Vec::new(),
            vfs_map: BTreeMap::new(),
            dns_zone: dns_records,
            assets: Vec::new(),
            next_asset_seq: 1,
            workbench_builds: Vec::new(),
            next_workbench_seq: 1,
            racks: default_racks(),
            next_rack_seq: 2,
        };

        for node in nodes {
            let id = node.id.clone();
            sim.node_order.push(id.clone());
            sim.nodes.insert(id, node);
        }
        for link in links {
            let id = link.id.clone();
            sim.link_order.push(id.clone());
            sim.links.insert(id, link);
        }
        for emp in employees {
            let id = emp.id.clone();
            sim.employee_order.push(id.clone());
            sim.employees.insert(id, emp);
        }
        for ticket in tickets {
            let id = ticket.id.clone();
            sim.ticket_order.push(id.clone());
            sim.tickets.insert(id, ticket);
        }

        let ids = sim.node_order.clone();
        for id in ids {
            sim.init_node_vfs(&id);
        }
        sim.recompute_all_node_statuses();
        sim
    }

    fn init_node_vfs(&mut self, node_id: &str) {
        let Some(node) = self.nodes.get(node_id).cloned() else {
            return;
        };
        let mut vfs = NodeVfs::new();
        vfs.mkdirp("/root");
        vfs.mkdirp("/etc/netplan");
        vfs.mkdirp("/var/log");

        let mut hosts_lines = vec![
            "127.0.0.1 localhost".to_string(),
            format!("127.0.1.1 {}", node.hostname),
        ];
        if let Some(srv) = self.nodes.get("srv-01")
            && let Some(ip) = srv.primary_ip()
        {
            hosts_lines.push(format!("{ip} tickets.vertice.local srv-01"));
        }
        vfs.write_file("/etc/hosts", format!("{}\n", hosts_lines.join("\n")));
        vfs.write_file("/etc/hostname", format!("{}\n", node.hostname));

        if node.node_type != NodeType::Switch {
            let yaml = generate_netplan_yaml(&NetplanConfigInput {
                ip: node.primary_ip().map(str::to_string),
                subnet_mask: node.primary_mask().map(str::to_string),
                gateway: node.default_gateway().map(str::to_string),
                dns: node.dns.clone(),
                dhcp4: false,
            });
            vfs.write_file(NETPLAN_CONFIG_PATH, yaml);
        }

        self.vfs_map.insert(node_id.to_string(), vfs);
    }

    pub fn nodes(&self) -> Vec<&NetworkNode> {
        self.node_order
            .iter()
            .filter_map(|id| self.nodes.get(id))
            .collect()
    }

    pub fn links(&self) -> Vec<&NetworkLink> {
        self.link_order
            .iter()
            .filter_map(|id| self.links.get(id))
            .collect()
    }

    pub fn employees(&self) -> Vec<&Employee> {
        self.employee_order
            .iter()
            .filter_map(|id| self.employees.get(id))
            .collect()
    }

    pub fn tickets(&self) -> Vec<&Ticket> {
        self.ticket_order
            .iter()
            .filter_map(|id| self.tickets.get(id))
            .collect()
    }

    pub fn assets(&self) -> &[AssetRecord] {
        &self.assets
    }

    pub fn workbench_builds(&self) -> &[WorkbenchBuild] {
        &self.workbench_builds
    }

    pub fn racks(&self) -> &[ServerRack] {
        &self.racks
    }

    pub fn add_rack_from_asset(&mut self, asset_id: &str, date_label: &str) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;
        if self.assets[idx].category != AssetCategory::Rack || self.assets[idx].status != AssetStatus::InStock {
            return Err("El activo seleccionado no es un Rack disponible en almacén.".into());
        }

        let rack_id = format!("rack-{:02}", self.next_rack_seq);
        self.next_rack_seq += 1;
        let rack_name = format!("{} (12U)", rack_id.to_uppercase());

        self.racks.push(ServerRack {
            id: rack_id.clone(),
            name: rack_name.clone(),
            units: 12,
            asset_id: Some(asset_id.to_string()),
        });

        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(rack_id);
        self.assets[idx].assigned_node_name = Some(rack_name.clone());
        self.assets[idx].installed_at = Some(date_label.to_string());

        Ok(format!("{rack_name} instalado en la Sala de Servidores."))
    }

    pub fn remove_rack(&mut self, rack_id: &str) -> Result<String, String> {
        if self.racks.len() <= 1 {
            return Err("Debe permanecer al menos un Rack en la Sala de Servidores.".into());
        }
        let has_nodes = self.nodes.values().any(|n| {
            let effective_rack = n.rack_id.as_deref().or(if n.rack_u.is_some() { Some("rack-01") } else { None });
            effective_rack == Some(rack_id)
        });
        if has_nodes {
            return Err("No puedes retirar un Rack que tiene equipos montados. Desmóntalos primero.".into());
        }
        let pos = self
            .racks
            .iter()
            .position(|r| r.id == rack_id)
            .ok_or_else(|| format!("Rack no encontrado: {rack_id}"))?;
        let removed = self.racks.remove(pos);

        if let Some(asset_id) = removed.asset_id {
            if let Some(asset) = self.assets.iter_mut().find(|a| a.id == asset_id) {
                asset.status = AssetStatus::InStock;
                asset.assigned_node_id = None;
                asset.assigned_node_name = None;
                asset.installed_at = None;
            }
        }

        Ok(format!("{} retirado y devuelto al Almacén.", removed.name))
    }

    pub fn seed_assets(&mut self, initial_assets: Vec<AssetRecord>) {
        self.next_asset_seq = (initial_assets.len() as u32) + 1;
        self.assets = initial_assets;
    }

    /// Ensures pre-existing saved snapshots from before the ITAM/Rack update get default rack_u & initial assets.
    pub fn backfill_initial_racks_and_assets(&mut self) {
        if let Some(n) = self.nodes.get_mut("router-01")
            && n.rack_u.is_none()
        {
            n.rack_u = Some(1);
        }
        if let Some(n) = self.nodes.get_mut("sw-core")
            && n.rack_u.is_none()
        {
            n.rack_u = Some(2);
        }
        if let Some(n) = self.nodes.get_mut("srv-01")
            && n.rack_u.is_none()
        {
            n.rack_u = Some(3);
        }
        if !self.racks.iter().any(|r| r.id == "rack-c1") {
            self.racks.push(ServerRack {
                id: "rack-c1".into(),
                name: "Rack C1 · IDF-2 (P2)".into(),
                units: 12,
                asset_id: None,
            });
        }
        let seed = create_seed_simulation();
        for node_id in ["sw-acc-01", "sw-acc-02"] {
            if !self.nodes.contains_key(node_id)
                && let Some(seed_node) = seed.nodes.get(node_id)
            {
                self.nodes.insert(node_id.to_string(), seed_node.clone());
                self.node_order.push(node_id.to_string());
            }
        }
        for link_id in ["link-core-acc01", "link-core-acc02"] {
            if !self.links.contains_key(link_id)
                && let Some(seed_link) = seed.links.get(link_id)
            {
                self.links.insert(link_id.to_string(), seed_link.clone());
                self.link_order.push(link_id.to_string());
            }
        }
        // Migrate legacy client links from sw-core to local access switch sw-acc-01
        for link_id in ["link-sw-pc04", "link-sw-pc05"] {
            if let Some(link) = self.links.get_mut(link_id)
                && link.from == "sw-core"
            {
                link.from = "sw-acc-01".into();
                if link.name.contains("Switch Core") {
                    link.name = link.name.replace("Switch Core", "SW-ACC-01");
                }
            }
        }
        // Migrate legacy pc-04 owner ("Ana G." -> "Ing. Mendoza")
        if let Some(pc04) = self.nodes.get_mut("pc-04")
            && pc04.name.contains("Ana G.")
        {
            pc04.name = "PC-04 · Ing. Mendoza".into();
            pc04.employee_id = Some("emp-mendoza".into());
            pc04.description = Some("Estación de trabajo del Ing. Mendoza (Dirección / Jefe)".into());
        }
        for emp in self.employees.values_mut() {
            if emp.node_id == "pc-04" && emp.name == "Ana García" {
                emp.name = "Ing. Mendoza".into();
                emp.role = "Director / Jefe".into();
                emp.department = "Dirección".into();
            }
        }
        for asset in &mut self.assets {
            if asset.assigned_node_id.as_deref() == Some("pc-04")
                && asset.assigned_node_name.as_deref() == Some("PC-04 · Ana G.")
            {
                asset.assigned_node_name = Some("PC-04 · Ing. Mendoza".into());
            }
        }
        if self.assets.is_empty() {
            self.seed_assets(seed.assets().to_vec());
        }
    }

    pub fn add_purchased_asset(&mut self, item: &CatalogItem, date_label: &str) -> AssetRecord {
        let id = format!("AST-{:04}", self.next_asset_seq);
        self.next_asset_seq += 1;

        let specs_summary = match item.kind {
            AssetCategory::Ram => format!("+{} MB RAM", item.ram_delta_mb.unwrap_or(0)),
            AssetCategory::Cpu => format!(
                "{}C @ {} MHz",
                item.cpu_cores_set.unwrap_or(2),
                item.cpu_mhz_set.unwrap_or(2400)
            ),
            AssetCategory::Nic => format!("{} Mbps NIC", item.nic_speed_mbps.unwrap_or(1000)),
            AssetCategory::Cable => format!("Enlace {} Mbps", item.link_bandwidth_mbps.unwrap_or(1000)),
            _ => item
                .hardware
                .as_ref()
                .map(|h| format!("{}C / {}MB / {} NICs", h.cpu_cores, h.ram_mb, h.nic_slots))
                .unwrap_or_else(|| item.description.clone()),
        };

        let record = AssetRecord {
            id,
            catalog_id: item.id.clone(),
            name: item.name.clone(),
            category: item.kind,
            specs_summary,
            cost: item.cost,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: date_label.to_string(),
            installed_at: None,
            ram_delta_mb: item.ram_delta_mb,
            cpu_cores_set: item.cpu_cores_set,
            cpu_mhz_set: item.cpu_mhz_set,
            nic_speed_mbps: item.nic_speed_mbps,
            link_bandwidth_mbps: item.link_bandwidth_mbps,
            hardware: item.hardware.clone(),
            component: item.component.clone(),
        };
        self.assets.push(record.clone());
        record
    }

    pub fn install_asset(
        &mut self,
        asset_id: &str,
        target_node_id: &str,
        date_label: &str,
    ) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;

        if self.assets[idx].status != AssetStatus::InStock {
            return Err(format!("El activo {asset_id} no está en almacén."));
        }

        let asset = self.assets[idx].clone();
        let node = self
            .nodes
            .get_mut(target_node_id)
            .ok_or_else(|| format!("Nodo destino no encontrado: {target_node_id}"))?;

        match asset.category {
            AssetCategory::Ram => {
                let delta = asset.ram_delta_mb.unwrap_or(0);
                node.hardware.ram_mb = node.hardware.ram_mb.saturating_add(delta);
            }
            AssetCategory::Cpu => {
                if let Some(cores) = asset.cpu_cores_set {
                    node.hardware.cpu_cores = cores;
                }
                if let Some(mhz) = asset.cpu_mhz_set {
                    node.hardware.cpu_mhz = mhz;
                }
            }
            AssetCategory::Nic => {
                if node.interfaces.len() >= node.hardware.nic_slots as usize {
                    return Err(format!(
                        "{} no tiene slots NIC libres ({}/{}).",
                        node.hostname,
                        node.interfaces.len(),
                        node.hardware.nic_slots
                    ));
                }
                let next_idx = node.interfaces.len();
                let iface_name = format!("eth{next_idx}");
                let mac = format!("02:00:00:{:02x}:{:02x}:01", (idx + 10) & 0xff, next_idx & 0xff);
                node.interfaces.push(NetworkInterface {
                    id: iface_name.clone(),
                    name: iface_name,
                    mac,
                    speed_mbps: asset.nic_speed_mbps.unwrap_or(1000),
                    ip: None,
                    subnet_mask: None,
                    enabled: true,
                    link_id: None,
                });
            }
            _ => {
                return Err("Usa montar en rack o cablear para equipos/cables.".to_string());
            }
        }

        let node_name = node.name.clone();
        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(target_node_id.to_string());
        self.assets[idx].assigned_node_name = Some(node_name.clone());
        self.assets[idx].installed_at = Some(date_label.to_string());

        self.recompute_all_node_statuses();
        Ok(format!("{} instalado en {}.", asset.name, node_name))
    }

    pub fn uninstall_asset(&mut self, asset_id: &str) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;

        if self.assets[idx].status != AssetStatus::Installed {
            return Err("El activo no está instalado.".to_string());
        }
        let Some(node_id) = self.assets[idx].assigned_node_id.clone() else {
            return Err("El activo no tiene nodo asignado.".to_string());
        };
        let asset = self.assets[idx].clone();

        let node = self
            .nodes
            .get_mut(&node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;

        match asset.category {
            AssetCategory::Ram => {
                let delta = asset.ram_delta_mb.unwrap_or(0);
                if node.hardware.ram_mb <= delta || node.hardware.ram_mb - delta < node.hardware.base_os_ram_mb {
                    return Err("No se puede retirar esta RAM porque dejaría al SO sin memoria mínima.".into());
                }
                node.hardware.ram_mb -= delta;
            }
            AssetCategory::Nic => {
                if let Some(pos) = node.interfaces.iter().rposition(|i| i.link_id.is_none() && i.name != "eth0") {
                    node.interfaces.remove(pos);
                } else {
                    return Err("Desconecta el cable o libera una NIC secundaria antes de retirarla.".into());
                }
            }
            _ => {
                return Err("Solo componentes modulares (RAM/NIC) pueden retirarse al almacén.".into());
            }
        }

        self.assets[idx].status = AssetStatus::InStock;
        self.assets[idx].assigned_node_id = None;
        self.assets[idx].assigned_node_name = None;
        self.assets[idx].installed_at = None;

        self.recompute_all_node_statuses();
        Ok(format!("{} devuelto al Almacén.", asset.name))
    }

    pub fn mount_rack_asset(
        &mut self,
        asset_id: &str,
        rack_u: u8,
        date_label: &str,
    ) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;
        if self.assets[idx].status != AssetStatus::InStock {
            return Err("El equipo no está disponible en almacén.".into());
        }
        if self.nodes.values().any(|n| n.rack_u == Some(rack_u)) {
            return Err(format!("La bahía U{rack_u} del rack ya está ocupada."));
        }

        let asset = self.assets[idx].clone();
        let node_type = match asset.category {
            AssetCategory::Server => NodeType::Server,
            AssetCategory::Switch => NodeType::Switch,
            AssetCategory::Router => NodeType::Router,
            _ => return Err("Solo servidores, switches o routers pueden montarse en el rack.".into()),
        };

        let count = self.node_order.len() + 1;
        let prefix = match node_type {
            NodeType::Server => "srv",
            NodeType::Switch => "sw",
            NodeType::Router => "router",
            _ => "node",
        };
        let node_id = format!("{prefix}-{count:02}");
        let hw = asset.hardware.clone().unwrap_or_default();
        let interfaces = if node_type == NodeType::Switch {
            Vec::new()
        } else {
            vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: format!("02:00:00:00:{:02x}:01", count & 0xff),
                speed_mbps: 1000,
                ip: None,
                subnet_mask: None,
                enabled: true,
                link_id: None,
            }]
        };

        let new_node = NetworkNode {
            id: node_id.clone(),
            hostname: node_id.clone(),
            name: format!("{} ({})", node_id.to_uppercase(), asset.name),
            node_type,
            x: match node_type {
                NodeType::Router => 230.0,
                NodeType::Switch => 420.0,
                NodeType::Server => 580.0,
                _ => 180.0 + ((count as f32 % 4.0) * 140.0),
            },
            y: 165.0 + ((rack_u as f32) * 52.0),
            rack_id: Some("rack-01".into()),
            rack_u: Some(rack_u),
            hardware: hw,
            interfaces,
            routes: Vec::new(),
            firewall_rules: Vec::new(),
            dns: Some("192.168.10.50".into()),
            services: Vec::new(),
            employee_id: None,
            status: NodeStatus::Offline,
            description: Some(format!("Montado en Rack U{rack_u}")),
            hardware_build: None,
            bios: None,
        };

        let node_name = new_node.name.clone();
        self.node_order.push(node_id.clone());
        self.nodes.insert(node_id.clone(), new_node);
        self.init_node_vfs(&node_id);

        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(node_id.clone());
        self.assets[idx].assigned_node_name = Some(node_name.clone());
        self.assets[idx].installed_at = Some(date_label.to_string());

        self.recompute_all_node_statuses();
        Ok(format!("{node_name} montado en U{rack_u}."))
    }

    /// Creates a new modular PC or Server node starting from an in-stock Chassis asset.
    pub fn create_node_from_chassis(
        &mut self,
        asset_id: &str,
        rack_u: Option<u8>,
        date_label: &str,
    ) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;
        if self.assets[idx].status != AssetStatus::InStock {
            return Err("El gabinete no está disponible en almacén.".into());
        }
        let asset = self.assets[idx].clone();
        let chassis_spec = resolve_component_spec(&asset)?;

        let chassis_kind = match &chassis_spec {
            ComponentSpec::Chassis { kind, .. } => *kind,
            _ => return Err("Solo se puede iniciar un nodo modular desde un Gabinete/Chasis.".into()),
        };

        let (node_type, prefix, resolved_rack_u) = match chassis_kind {
            ChassisKind::RackServer => {
                let u = rack_u.ok_or_else(|| "Un chasis Rack requiere especificar la bahía U.".to_string())?;
                if self.nodes.values().any(|n| n.rack_u == Some(u)) {
                    return Err(format!("La bahía U{u} del rack ya está ocupada."));
                }
                (NodeType::Server, "srv", Some(u))
            }
            ChassisKind::DesktopTower => (NodeType::Pc, "pc", None),
        };

        let count = self.node_order.len() + 1;
        let node_id = format!("{prefix}-{count:02}");
        let mut build = NodeHardwareBuild::new();
        build.install_chassis(InstalledComponent {
            asset_id: asset.id.clone(),
            catalog_id: asset.catalog_id.clone(),
            name: asset.name.clone(),
            spec: chassis_spec,
        })?;

        let hw = build.effective_hardware_spec(asset.cost);
        let new_node = NetworkNode {
            id: node_id.clone(),
            hostname: node_id.clone(),
            name: format!("{} ({})", node_id.to_uppercase(), asset.name),
            node_type,
            x: if resolved_rack_u.is_some() {
                580.0
            } else {
                160.0 + ((count as f32 % 4.0) * 140.0)
            },
            y: resolved_rack_u.map(|u| 165.0 + (u as f32 * 52.0)).unwrap_or(390.0),
            rack_id: resolved_rack_u.map(|_| "rack-01".into()),
            rack_u: resolved_rack_u,
            hardware: hw,
            interfaces: Vec::new(),
            routes: Vec::new(),
            firewall_rules: Vec::new(),
            dns: Some("192.168.10.50".into()),
            services: Vec::new(),
            employee_id: None,
            status: NodeStatus::Offline,
            description: Some(match resolved_rack_u {
                Some(u) => format!("Servidor modular en Rack U{u} (pendiente de ensamblado)"),
                None => "PC modular de escritorio (pendiente de ensamblado)".into(),
            }),
            hardware_build: Some(build),
            bios: Some(BiosState::default()),
        };

        let node_name = new_node.name.clone();
        self.node_order.push(node_id.clone());
        self.nodes.insert(node_id.clone(), new_node);

        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(node_id.clone());
        self.assets[idx].assigned_node_name = Some(node_name.clone());
        self.assets[idx].installed_at = Some(date_label.to_string());

        Ok(format!("{node_name} creado. Listo para ensamblar componentes."))
    }

    /// Installs a modular component (Motherboard, PSU, CPU, RAM, Storage, NIC) into a modular node.
    pub fn install_component_on_node(
        &mut self,
        asset_id: &str,
        target_node_id: &str,
        date_label: &str,
    ) -> Result<String, String> {
        let asset_idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;
        if self.assets[asset_idx].status != AssetStatus::InStock {
            return Err("El componente no está disponible en almacén.".into());
        }
        let asset = self.assets[asset_idx].clone();
        let comp_spec = resolve_component_spec(&asset)?;

        let node = self
            .nodes
            .get_mut(target_node_id)
            .ok_or_else(|| format!("Equipo destino no encontrado: {target_node_id}"))?;
        let build = node
            .hardware_build
            .as_mut()
            .ok_or_else(|| "Este nodo es un equipo cerrado o prearmado; no admite ensamblado modular.".to_string())?;

        let installed_comp = InstalledComponent {
            asset_id: asset.id.clone(),
            catalog_id: asset.catalog_id.clone(),
            name: asset.name.clone(),
            spec: comp_spec.clone(),
        };

        let detail = match &comp_spec {
            ComponentSpec::Motherboard {
                onboard_nics,
                onboard_nic_speed_mbps,
                ..
            } => {
                let nics = *onboard_nics;
                let speed = *onboard_nic_speed_mbps;
                build.install_motherboard(installed_comp)?;
                for i in 0..nics {
                    let iface_name = format!("eth{}", node.interfaces.len());
                    node.interfaces.push(NetworkInterface {
                        id: iface_name.clone(),
                        name: iface_name,
                        mac: format!("02:10:00:{:02x}:00:{:02x}", node.interfaces.len() & 0xff, i & 0xff),
                        speed_mbps: speed,
                        ip: None,
                        subnet_mask: None,
                        enabled: true,
                        link_id: None,
                    });
                }
                "Placa base instalada".to_string()
            }
            ComponentSpec::Psu { watts, .. } => {
                let w = *watts;
                build.install_psu(installed_comp)?;
                format!("Fuente de poder ({w}W) instalada")
            }
            ComponentSpec::Cpu { cores, mhz, .. } => {
                let (c, m) = (*cores, *mhz);
                build.install_cpu(installed_comp)?;
                format!("CPU ({c}C @ {m} MHz) instalada")
            }
            ComponentSpec::Ram { capacity_mb, .. } => {
                let cap = *capacity_mb;
                let slot = build.install_ram(installed_comp)?;
                format!("RAM +{cap} MB instalada en DIMM_{slot}")
            }
            ComponentSpec::Storage { .. } => {
                let slot = build.install_storage(installed_comp)?;
                format!("Almacenamiento montado en {slot}")
            }
            ComponentSpec::Nic { speed_mbps, .. } => {
                let speed = *speed_mbps;
                let slot = build.install_nic(installed_comp)?;
                let iface_name = format!("eth{}", node.interfaces.len());
                node.interfaces.push(NetworkInterface {
                    id: iface_name.clone(),
                    name: iface_name,
                    mac: format!("02:20:00:{:02x}:00:{:02x}", node.interfaces.len() & 0xff, slot & 0xff),
                    speed_mbps: speed,
                    ip: None,
                    subnet_mask: None,
                    enabled: true,
                    link_id: None,
                });
                format!("NIC {speed} Mbps instalada en PCIe_{slot}")
            }
            ComponentSpec::Chassis { .. } => {
                return Err("El gabinete ya está definido al crear el nodo.".into());
            }
        };

        node.hardware = build.effective_hardware_spec(node.hardware.cost.saturating_add(asset.cost));
        let node_name = node.name.clone();

        self.assets[asset_idx].status = AssetStatus::Installed;
        self.assets[asset_idx].assigned_node_id = Some(target_node_id.to_string());
        self.assets[asset_idx].assigned_node_name = Some(node_name.clone());
        self.assets[asset_idx].installed_at = Some(date_label.to_string());

        Ok(format!("{detail} en {node_name}."))
    }

    /// Powers on a modular node, runs POST, and attempts to boot an installed OS.
    pub fn power_on_node_bios(&mut self, node_id: &str) -> Result<String, String> {
        let node = self
            .nodes
            .get_mut(node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
        let build = node
            .hardware_build
            .as_ref()
            .ok_or_else(|| "Este nodo no utiliza BIOS modular.".to_string())?;
        let mut bios = node.bios.clone().unwrap_or_default();

        match build.power_on_and_post(&mut bios) {
            Err(errors) => {
                node.bios = Some(bios);
                node.status = NodeStatus::Error;
                let summary: Vec<String> = errors
                    .iter()
                    .map(|e| match e {
                        PostErrorCode::NoChassis => "Sin gabinete".into(),
                        PostErrorCode::NoMotherboard => "Sin placa base".into(),
                        PostErrorCode::NoPsu => "Sin fuente de poder (PSU)".into(),
                        PostErrorCode::InsufficientPower { required_w, available_w } => {
                            format!("Energía insuficiente: requiere {required_w}W, PSU entrega {available_w}W")
                        }
                        PostErrorCode::NoCpu => "Sin procesador (CPU)".into(),
                        PostErrorCode::CpuEccMismatch => "CPU no soporta memoria ECC de la placa".into(),
                        PostErrorCode::NoRam => "Sin módulos de RAM".into(),
                        PostErrorCode::NoBootableDevice => "Sin dispositivo de arranque".into(),
                    })
                    .collect();
                Err(format!("Fallo de POST: {}", summary.join(" | ")))
            }
            Ok(()) => match build.boot_os(&mut bios) {
                Ok(os) => {
                    node.bios = Some(bios);
                    node.status = NodeStatus::Online;
                    let needs_vfs = !self.vfs_map.contains_key(node_id);
                    if needs_vfs {
                        self.init_node_vfs(node_id);
                    }
                    self.recompute_all_node_statuses();
                    Ok(format!("POST OK. Sistema operativo iniciado: {:?} ({}).", os.edition, os.hostname))
                }
                Err(PostErrorCode::NoBootableDevice) => {
                    node.bios = Some(bios);
                    node.status = NodeStatus::Offline;
                    Ok("POST OK. BIOS lista, sin SO instalado (monta una ISO para instalar).".into())
                }
                Err(other) => {
                    node.bios = Some(bios);
                    node.status = NodeStatus::Error;
                    Err(format!("Error de arranque: {:?}", other))
                }
            },
        }
    }

    pub fn mount_iso_on_node(&mut self, node_id: &str, iso_id: &str) -> Result<String, String> {
        let iso = builtin_os_isos()
            .into_iter()
            .find(|i| i.id == iso_id)
            .ok_or_else(|| format!("Imagen ISO no encontrada: {iso_id}"))?;
        let node = self
            .nodes
            .get_mut(node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
        let build = node
            .hardware_build
            .as_ref()
            .ok_or_else(|| "Este nodo no utiliza BIOS modular.".to_string())?;
        let mut bios = node.bios.clone().unwrap_or_default();
        build.mount_iso(&mut bios, iso.clone())?;
        node.bios = Some(bios);
        Ok(format!("ISO montada en BIOS: {}", iso.name))
    }

    pub fn install_os_on_node(&mut self, node_id: &str, slot_name: &str) -> Result<String, String> {
        let (os_name, hostname) = {
            let node = self
                .nodes
                .get_mut(node_id)
                .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
            let hostname = node.hostname.clone();
            let build = node
                .hardware_build
                .as_mut()
                .ok_or_else(|| "Este nodo no utiliza BIOS modular.".to_string())?;
            let mut bios = node.bios.clone().unwrap_or_default();
            let installed = build.install_os_from_iso(&mut bios, slot_name, &hostname)?;
            build
                .boot_os(&mut bios)
                .map_err(|e| format!("Error al arrancar tras instalar: {:?}", e))?;
            node.bios = Some(bios);
            node.status = NodeStatus::Online;
            (format!("{:?}", installed.edition), installed.hostname)
        };
        if !self.vfs_map.contains_key(node_id) {
            self.init_node_vfs(node_id);
        }
        self.recompute_all_node_statuses();
        Ok(format!(
            "Sistema {os_name} instalado en {slot_name} y arrancado ({hostname})."
        ))
    }

    /// Starts a modular PC or Server build in the Workbench staging area from an in-stock Chassis.
    pub fn start_workbench_build(
        &mut self,
        chassis_asset_id: &str,
        date_label: &str,
    ) -> Result<String, String> {
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == chassis_asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {chassis_asset_id}"))?;
        if self.assets[idx].status != AssetStatus::InStock {
            return Err("El gabinete no está disponible en almacén.".into());
        }
        let asset = self.assets[idx].clone();
        let chassis_spec = resolve_component_spec(&asset)?;
        let target_type = match &chassis_spec {
            ComponentSpec::Chassis {
                kind: ChassisKind::RackServer,
                ..
            } => NodeType::Server,
            ComponentSpec::Chassis {
                kind: ChassisKind::DesktopTower,
                ..
            } => NodeType::Pc,
            _ => return Err("Solo se puede iniciar un ensamblado desde un Gabinete/Chasis.".into()),
        };

        let wb_id = format!("WB-{:02}", self.next_workbench_seq);
        self.next_workbench_seq += 1;

        let mut build = NodeHardwareBuild::new();
        build.install_chassis(InstalledComponent {
            asset_id: asset.id.clone(),
            catalog_id: asset.catalog_id.clone(),
            name: asset.name.clone(),
            spec: chassis_spec,
        })?;

        let label = match target_type {
            NodeType::Server => "Servidor Modular",
            _ => "PC Modular",
        };
        let wb_name = format!("{wb_id} · {label}");

        self.workbench_builds.push(WorkbenchBuild {
            id: wb_id.clone(),
            name: wb_name.clone(),
            target_type,
            build,
            total_cost: asset.cost,
        });

        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(wb_id);
        self.assets[idx].assigned_node_name = Some(wb_name.clone());
        self.assets[idx].installed_at = Some(date_label.to_string());

        Ok(format!("{wb_name} iniciado en la Mesa de Ensamblado."))
    }

    /// Installs a modular component into a Workbench build in staging.
    pub fn install_component_on_workbench(
        &mut self,
        asset_id: &str,
        workbench_id: &str,
        date_label: &str,
    ) -> Result<String, String> {
        let asset_idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Activo no encontrado: {asset_id}"))?;
        if self.assets[asset_idx].status != AssetStatus::InStock {
            return Err("El componente no está disponible en almacén.".into());
        }
        let asset = self.assets[asset_idx].clone();
        let comp_spec = resolve_component_spec(&asset)?;

        let wb = self
            .workbench_builds
            .iter_mut()
            .find(|w| w.id == workbench_id)
            .ok_or_else(|| format!("Ensamblado no encontrado: {workbench_id}"))?;

        let installed_comp = InstalledComponent {
            asset_id: asset.id.clone(),
            catalog_id: asset.catalog_id.clone(),
            name: asset.name.clone(),
            spec: comp_spec.clone(),
        };

        let detail = match &comp_spec {
            ComponentSpec::Motherboard { .. } => {
                wb.build.install_motherboard(installed_comp)?;
                "Placa base instalada".to_string()
            }
            ComponentSpec::Psu { watts, .. } => {
                let w = *watts;
                wb.build.install_psu(installed_comp)?;
                format!("Fuente de poder ({w}W) instalada")
            }
            ComponentSpec::Cpu { cores, mhz, .. } => {
                let (c, m) = (*cores, *mhz);
                wb.build.install_cpu(installed_comp)?;
                format!("CPU ({c}C @ {m} MHz) instalada")
            }
            ComponentSpec::Ram { capacity_mb, .. } => {
                let cap = *capacity_mb;
                let slot = wb.build.install_ram(installed_comp)?;
                format!("RAM +{cap} MB instalada en DIMM_{slot}")
            }
            ComponentSpec::Storage { .. } => {
                let slot = wb.build.install_storage(installed_comp)?;
                format!("Almacenamiento montado en {slot}")
            }
            ComponentSpec::Nic { speed_mbps, .. } => {
                let speed = *speed_mbps;
                let slot = wb.build.install_nic(installed_comp)?;
                format!("NIC {speed} Mbps instalada en PCIe_{slot}")
            }
            ComponentSpec::Chassis { .. } => {
                return Err("El gabinete ya está instalado en este ensamblado.".into());
            }
        };

        wb.total_cost = wb.total_cost.saturating_add(asset.cost);
        let wb_name = wb.name.clone();

        self.assets[asset_idx].status = AssetStatus::Installed;
        self.assets[asset_idx].assigned_node_id = Some(workbench_id.to_string());
        self.assets[asset_idx].assigned_node_name = Some(wb_name.clone());
        self.assets[asset_idx].installed_at = Some(date_label.to_string());

        Ok(format!("{detail} en {wb_name}."))
    }

    /// Removes an installed component from a Workbench build and returns it to InStock.
    pub fn remove_component_from_workbench(
        &mut self,
        workbench_id: &str,
        slot_key: &str,
    ) -> Result<String, String> {
        let wb = self
            .workbench_builds
            .iter_mut()
            .find(|w| w.id == workbench_id)
            .ok_or_else(|| format!("Ensamblado no encontrado: {workbench_id}"))?;

        let removed = if slot_key == "motherboard" {
            let has_children = wb.build.cpu.is_some()
                || wb.build.ram_slots.iter().any(Option::is_some)
                || wb.build.storage_slots.iter().any(|s| s.drive.is_some())
                || wb.build.pcie_nics.iter().any(Option::is_some);
            if has_children {
                return Err("Retira primero CPU, RAM, Discos y NICs antes de quitar la placa base.".into());
            }
            wb.build.ram_slots.clear();
            wb.build.storage_slots.clear();
            wb.build.pcie_nics.clear();
            wb.build
                .motherboard
                .take()
                .ok_or_else(|| "No hay placa base instalada.".to_string())?
        } else if slot_key == "psu" {
            wb.build
                .psu
                .take()
                .ok_or_else(|| "No hay fuente PSU instalada.".to_string())?
        } else if slot_key == "cpu" {
            wb.build
                .cpu
                .take()
                .ok_or_else(|| "No hay CPU instalada.".to_string())?
        } else if let Some(idx_str) = slot_key.strip_prefix("ram:") {
            let idx: usize = idx_str
                .parse()
                .map_err(|_| format!("Índice de RAM inválido: {idx_str}"))?;
            wb.build
                .ram_slots
                .get_mut(idx)
                .and_then(Option::take)
                .ok_or_else(|| format!("No hay RAM en DIMM_{idx}."))?
        } else if let Some(slot_name) = slot_key.strip_prefix("storage:") {
            wb.build
                .storage_slots
                .iter_mut()
                .find(|s| s.slot_name == slot_name)
                .and_then(|s| s.drive.take())
                .map(|d| d.component)
                .ok_or_else(|| format!("No hay disco en {slot_name}."))?
        } else if let Some(idx_str) = slot_key.strip_prefix("nic:") {
            let idx: usize = idx_str
                .parse()
                .map_err(|_| format!("Índice de NIC inválido: {idx_str}"))?;
            wb.build
                .pcie_nics
                .get_mut(idx)
                .and_then(Option::take)
                .ok_or_else(|| format!("No hay NIC en PCIe_{idx}."))?
        } else {
            return Err(format!("Ranura desconocida: {slot_key}"));
        };

        if let Some(asset) = self.assets.iter_mut().find(|a| a.id == removed.asset_id) {
            wb.total_cost = wb.total_cost.saturating_sub(asset.cost);
            asset.status = AssetStatus::InStock;
            asset.assigned_node_id = None;
            asset.assigned_node_name = None;
            asset.installed_at = None;
        }

        Ok(format!("{} devuelto al Almacén.", removed.name))
    }

    /// Deploys a Workbench build into the network (Rack U for Server, Workstation for PC).
    pub fn deploy_workbench_to_network(
        &mut self,
        workbench_id: &str,
        rack_id: Option<&str>,
        rack_u: Option<u8>,
        date_label: &str,
    ) -> Result<String, String> {
        let wb_idx = self
            .workbench_builds
            .iter()
            .position(|w| w.id == workbench_id)
            .ok_or_else(|| format!("Ensamblado no encontrado: {workbench_id}"))?;

        let target_type = self.workbench_builds[wb_idx].target_type;
        let (resolved_rack_id, resolved_rack_u) = match target_type {
            NodeType::Server => {
                let target_rack = rack_id.unwrap_or("rack-01");
                if !self.racks.iter().any(|r| r.id == target_rack) {
                    return Err(format!("Rack no encontrado: {target_rack}"));
                }
                let u = rack_u.ok_or_else(|| "Un servidor requiere especificar la bahía U del rack.".to_string())?;
                if self.nodes.values().any(|n| {
                    let eff = n.rack_id.as_deref().or(if n.rack_u.is_some() { Some("rack-01") } else { None });
                    eff == Some(target_rack) && n.rack_u == Some(u)
                }) {
                    return Err(format!("La bahía U{u} de {target_rack} ya está ocupada."));
                }
                (Some(target_rack.to_string()), Some(u))
            }
            _ => (None, None),
        };

        let wb = self.workbench_builds.remove(wb_idx);
        let count = self.node_order.len() + 1;
        let prefix = if target_type == NodeType::Server { "srv" } else { "pc" };
        let node_id = format!("{prefix}-{count:02}");
        let interfaces = build_interfaces_from_hardware(&wb.build);
        let hw = wb.build.effective_hardware_spec(wb.total_cost);
        let chassis_name = wb
            .build
            .chassis
            .as_ref()
            .map(|c| c.name.as_str())
            .unwrap_or("Modular");
        let node_name = format!("{} ({})", node_id.to_uppercase(), chassis_name);

        for asset in &mut self.assets {
            if asset.assigned_node_id.as_deref() == Some(&wb.id) {
                asset.assigned_node_id = Some(node_id.clone());
                asset.assigned_node_name = Some(node_name.clone());
                asset.installed_at = Some(date_label.to_string());
            }
        }

        let new_node = NetworkNode {
            id: node_id.clone(),
            hostname: node_id.clone(),
            name: node_name.clone(),
            node_type: target_type,
            x: if resolved_rack_u.is_some() {
                580.0
            } else {
                160.0 + ((count as f32 % 4.0) * 140.0)
            },
            y: resolved_rack_u.map(|u| 165.0 + (u as f32 * 52.0)).unwrap_or(390.0),
            rack_id: resolved_rack_id,
            rack_u: resolved_rack_u,
            hardware: hw,
            interfaces,
            routes: Vec::new(),
            firewall_rules: Vec::new(),
            dns: Some("192.168.10.50".into()),
            services: Vec::new(),
            employee_id: None,
            status: NodeStatus::Offline,
            description: Some(match resolved_rack_u {
                Some(u) => format!("Servidor armado e insertado en Rack U{u}"),
                None => "PC armada en estación de trabajo".into(),
            }),
            hardware_build: Some(wb.build),
            bios: Some(BiosState::default()),
        };

        self.node_order.push(node_id.clone());
        self.nodes.insert(node_id, new_node);

        Ok(match resolved_rack_u {
            Some(u) => format!("{node_name} insertado en Rack U{u}. Conéctalo y presiona Encender."),
            None => format!("{node_name} ubicado en Estación PC. Conéctalo y presiona Encender."),
        })
    }

    /// Powers off a node (for modular nodes, turns off BIOS power and clears booted OS state).
    pub fn power_off_node(&mut self, node_id: &str) -> Result<String, String> {
        let node = self
            .nodes
            .get_mut(node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
        if let Some(bios) = node.bios.as_mut() {
            bios.power_on = false;
            bios.booted_os = None;
        }
        node.status = NodeStatus::Offline;
        Ok(format!("{} apagado.", node.name))
    }

    /// Unmounts a node from the Rack (or Station). Modular nodes return to the Workbench for re-assembly.
    pub fn unmount_rack_node(&mut self, node_id: &str) -> Result<String, String> {
        let node = self
            .nodes
            .remove(node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
        self.node_order.retain(|id| id != node_id);
        self.links.retain(|_, l| l.from != node_id && l.to != node_id);
        self.link_order.retain(|id| self.links.contains_key(id));

        if let Some(build) = node.hardware_build {
            let wb_id = format!("WB-{:02}", self.next_workbench_seq);
            self.next_workbench_seq += 1;
            let wb_name = format!("{wb_id} · {}", node.name);

            for asset in &mut self.assets {
                if asset.assigned_node_id.as_deref() == Some(node_id) {
                    asset.assigned_node_id = Some(wb_id.clone());
                    asset.assigned_node_name = Some(wb_name.clone());
                }
            }

            self.workbench_builds.push(WorkbenchBuild {
                id: wb_id,
                name: wb_name,
                target_type: node.node_type,
                build,
                total_cost: node.hardware.cost,
            });
            self.recompute_all_node_statuses();
            Ok(format!("{} desmontado y enviado a la Mesa de Ensamblado.", node.name))
        } else {
            for asset in &mut self.assets {
                if asset.assigned_node_id.as_deref() == Some(node_id) {
                    asset.status = AssetStatus::InStock;
                    asset.assigned_node_id = None;
                    asset.assigned_node_name = None;
                    asset.installed_at = None;
                }
            }
            self.recompute_all_node_statuses();
            Ok(format!("{} desmontado del Rack y devuelto al Almacén.", node.name))
        }
    }

    pub fn connect_cable_asset(
        &mut self,
        asset_id: &str,
        from_node_id: &str,
        to_node_id: &str,
        date_label: &str,
    ) -> Result<String, String> {
        if from_node_id == to_node_id {
            return Err("No puedes conectar un equipo consigo mismo.".into());
        }
        let idx = self
            .assets
            .iter()
            .position(|a| a.id == asset_id)
            .ok_or_else(|| format!("Cable no encontrado: {asset_id}"))?;
        if self.assets[idx].category != AssetCategory::Cable || self.assets[idx].status != AssetStatus::InStock {
            return Err("El activo seleccionado no es un cable disponible en almacén.".into());
        }

        if !self.nodes.contains_key(from_node_id) || !self.nodes.contains_key(to_node_id) {
            return Err("Nodo origen o destino inválido.".into());
        }

        let link_id = format!("link-{}-{}", from_node_id, to_node_id);
        let bw = self.assets[idx].link_bandwidth_mbps.unwrap_or(1000);
        let link = NetworkLink {
            id: link_id.clone(),
            name: format!("{} ↔ {}", from_node_id, to_node_id),
            from: from_node_id.to_string(),
            to: to_node_id.to_string(),
            bandwidth_mbps: bw,
            traffic_mbps: 2.0,
            base_latency_ms: 1.0,
            connected: true,
        };

        if let Some(n) = self.nodes.get_mut(from_node_id)
            && let Some(iface) = n.interfaces.iter_mut().find(|i| i.link_id.is_none())
        {
            iface.link_id = Some(link_id.clone());
        }
        if let Some(n) = self.nodes.get_mut(to_node_id)
            && let Some(iface) = n.interfaces.iter_mut().find(|i| i.link_id.is_none())
        {
            iface.link_id = Some(link_id.clone());
        }

        self.link_order.push(link_id.clone());
        self.links.insert(link_id, link);

        self.assets[idx].status = AssetStatus::Installed;
        self.assets[idx].assigned_node_id = Some(from_node_id.to_string());
        self.assets[idx].assigned_node_name = Some(format!("{from_node_id} ↔ {to_node_id}"));
        self.assets[idx].installed_at = Some(date_label.to_string());

        self.recompute_all_node_statuses();
        Ok(format!("Cable conectado: {from_node_id} ↔ {to_node_id} ({bw} Mbps)."))
    }

    /// Disconnects a physical link and returns any associated cable asset to InStock.
    pub fn disconnect_link(&mut self, link_id: &str) -> Result<String, String> {
        let link = self
            .links
            .remove(link_id)
            .ok_or_else(|| format!("Enlace no encontrado: {link_id}"))?;
        self.link_order.retain(|id| id != link_id);

        for node in self.nodes.values_mut() {
            for iface in &mut node.interfaces {
                if iface.link_id.as_deref() == Some(link_id) {
                    iface.link_id = None;
                }
            }
        }

        let mut returned_asset = false;
        for asset in &mut self.assets {
            if asset.category == AssetCategory::Cable
                && asset.status == AssetStatus::Installed
                && (asset.assigned_node_id.as_deref() == Some(link.from.as_str())
                    || asset.assigned_node_id.as_deref() == Some(link.to.as_str()))
            {
                asset.status = AssetStatus::InStock;
                asset.assigned_node_id = None;
                asset.assigned_node_name = None;
                asset.installed_at = None;
                returned_asset = true;
                break;
            }
        }
        if !returned_asset {
            let id = format!("AST-{:04}", self.next_asset_seq);
            self.next_asset_seq += 1;
            self.assets.push(AssetRecord {
                id,
                catalog_id: "cable-cat6-1g".into(),
                name: "Cable Patch Cat6 UTP (1 Gbps)".into(),
                category: AssetCategory::Cable,
                specs_summary: format!("Enlace {} Mbps", link.bandwidth_mbps),
                cost: 35,
                status: AssetStatus::InStock,
                assigned_node_id: None,
                assigned_node_name: None,
                purchased_at: "Preinstalado".into(),
                installed_at: None,
                ram_delta_mb: None,
                cpu_cores_set: None,
                cpu_mhz_set: None,
                nic_speed_mbps: None,
                link_bandwidth_mbps: Some(link.bandwidth_mbps),
                hardware: None,
                component: None,
            });
        }

        self.recompute_all_node_statuses();
        Ok(format!("Cable desconectado: {}.", link.name))
    }

    pub fn move_node(&mut self, node_id: &str, x: f32, y: f32) -> Result<(), String> {
        let node = self
            .nodes
            .get_mut(node_id)
            .ok_or_else(|| format!("Nodo no encontrado: {node_id}"))?;
        node.x = x;
        node.y = y;
        Ok(())
    }

    pub fn get_node(&self, node_id: &str) -> Option<&NetworkNode> {
        self.nodes.get(node_id)
    }

    pub fn get_node_mut(&mut self, node_id: &str) -> Option<&mut NetworkNode> {
        self.nodes.get_mut(node_id)
    }

    pub fn get_node_vfs(&self, node_id: &str) -> Option<&NodeVfs> {
        self.vfs_map.get(node_id)
    }

    pub fn get_node_vfs_mut(&mut self, node_id: &str) -> Option<&mut NodeVfs> {
        self.vfs_map.get_mut(node_id)
    }

    pub fn get_link(&self, link_id: &str) -> Option<&NetworkLink> {
        self.links.get(link_id)
    }

    pub fn effective_link_bandwidth_mbps(&self, link: &NetworkLink) -> u32 {
        let speed_a = self
            .nodes
            .get(&link.from)
            .and_then(|n| {
                n.interfaces
                    .iter()
                    .find(|i| i.link_id.as_deref() == Some(&link.id))
                    .or_else(|| n.primary_interface())
            })
            .map(|i| i.speed_mbps)
            .unwrap_or(link.bandwidth_mbps);

        let speed_b = self
            .nodes
            .get(&link.to)
            .and_then(|n| {
                n.interfaces
                    .iter()
                    .find(|i| i.link_id.as_deref() == Some(&link.id))
                    .or_else(|| n.primary_interface())
            })
            .map(|i| i.speed_mbps)
            .unwrap_or(link.bandwidth_mbps);

        link.bandwidth_mbps.min(speed_a).min(speed_b)
    }

    pub fn node_traffic_mbps(&self, node_id: &str) -> f32 {
        self.links
            .values()
            .filter(|l| l.connected && (l.from == node_id || l.to == node_id))
            .map(|l| l.traffic_mbps)
            .sum()
    }

    pub fn find_ip_conflicts(&self, ip: &str, exclude_node_id: Option<&str>) -> Vec<String> {
        let Some(parsed) = parse_ipv4(ip) else {
            return Vec::new();
        };
        let norm = parsed.normalized();
        self.nodes
            .values()
            .filter(|n| Some(n.id.as_str()) != exclude_node_id)
            .filter(|n| n.primary_ip() == Some(norm.as_str()))
            .map(|n| n.id.clone())
            .collect()
    }

    pub fn set_ip_config(
        &mut self,
        node_id: &str,
        ip: Option<String>,
        subnet_mask: Option<String>,
        gateway: Option<String>,
        dns: Option<String>,
    ) -> SetIpConfigResult {
        if !self.nodes.contains_key(node_id) {
            return SetIpConfigResult {
                ok: false,
                error_code: Some(SimulationErrorCode::InvalidSource),
                message: format!("Nodo desconocido: {node_id}"),
            };
        }

        let norm_ip = if let Some(ref raw) = ip {
            let Some(p) = parse_ipv4(raw) else {
                return SetIpConfigResult {
                    ok: false,
                    error_code: Some(SimulationErrorCode::InvalidIp),
                    message: format!("IPv4 inválida: {raw}"),
                };
            };
            Some(p.normalized())
        } else {
            None
        };

        let norm_mask = if let Some(ref raw) = subnet_mask {
            let Some(p) = parse_subnet_mask(raw) else {
                return SetIpConfigResult {
                    ok: false,
                    error_code: Some(SimulationErrorCode::InvalidSubnetMask),
                    message: format!("Máscara de subred inválida: {raw}"),
                };
            };
            Some(p.normalized())
        } else {
            None
        };

        if let (Some(i), Some(m)) = (&norm_ip, &norm_mask)
            && !is_usable_host_ip(i, m)
        {
            return SetIpConfigResult {
                ok: false,
                error_code: Some(SimulationErrorCode::InvalidIp),
                message: format!("La IP {i} no es utilizable bajo la máscara {m}"),
            };
        }

        let norm_gw = if let Some(ref raw) = gateway {
            let Some(p) = parse_ipv4(raw) else {
                return SetIpConfigResult {
                    ok: false,
                    error_code: Some(SimulationErrorCode::InvalidGateway),
                    message: format!("Gateway inválido: {raw}"),
                };
            };
            Some(p.normalized())
        } else {
            None
        };

        let norm_dns = if let Some(ref raw) = dns {
            let Some(p) = parse_ipv4(raw) else {
                return SetIpConfigResult {
                    ok: false,
                    error_code: Some(SimulationErrorCode::InvalidIp),
                    message: format!("DNS inválido: {raw}"),
                };
            };
            Some(p.normalized())
        } else {
            None
        };

        if let Some(node) = self.nodes.get_mut(node_id) {
            if let Some(iface) = node.primary_interface_mut() {
                iface.ip = norm_ip.clone();
                iface.subnet_mask = norm_mask.clone();
            }
            node.routes.retain(|r| r.destination != "0.0.0.0/0");
            if let Some(gw) = norm_gw.clone() {
                let iface_name = node
                    .primary_interface()
                    .map(|i| i.name.clone())
                    .unwrap_or_else(|| "eth0".to_string());
                node.routes.push(RouteEntry {
                    destination: "0.0.0.0/0".to_string(),
                    gateway: gw,
                    interface_name: iface_name,
                    metric: 100,
                });
            }
            node.dns = norm_dns.clone();
        }

        let yaml = generate_netplan_yaml(&NetplanConfigInput {
            ip: norm_ip.clone(),
            subnet_mask: norm_mask,
            gateway: norm_gw,
            dns: norm_dns,
            dhcp4: false,
        });
        if let Some(vfs) = self.vfs_map.get_mut(node_id) {
            vfs.write_file(NETPLAN_CONFIG_PATH, yaml);
        }

        self.recompute_all_node_statuses();

        let conflicts = norm_ip
            .as_deref()
            .map(|ip_str| self.find_ip_conflicts(ip_str, Some(node_id)))
            .unwrap_or_default();

        if !conflicts.is_empty() {
            return SetIpConfigResult {
                ok: true,
                error_code: Some(SimulationErrorCode::IpConflict),
                message: format!(
                    "Configuración aplicada con conflicto de IP: {} ya está en uso por {}",
                    norm_ip.unwrap_or_default(),
                    conflicts.join(", ")
                ),
            };
        }

        SetIpConfigResult {
            ok: true,
            error_code: None,
            message: "Configuración IPv4 aplicada correctamente.".to_string(),
        }
    }

    pub fn apply_netplan(&mut self, node_id: &str) -> ApplyNetplanResult {
        let Some(node) = self.nodes.get(node_id) else {
            return ApplyNetplanResult {
                ok: false,
                message: format!("Nodo desconocido: {node_id}"),
                warnings: Vec::new(),
            };
        };
        if node.node_type == NodeType::Switch {
            return ApplyNetplanResult {
                ok: false,
                message: "Los switches Capa 2 no usan Netplan.".to_string(),
                warnings: Vec::new(),
            };
        }

        let Some(content) = self
            .vfs_map
            .get(node_id)
            .and_then(|v| v.read_file(NETPLAN_CONFIG_PATH))
            .map(str::to_string)
        else {
            return ApplyNetplanResult {
                ok: false,
                message: format!("No existe {NETPLAN_CONFIG_PATH} en {node_id}."),
                warnings: Vec::new(),
            };
        };

        let parsed = parse_netplan_yaml(&content);
        if !parsed.ok {
            return ApplyNetplanResult {
                ok: false,
                message: parsed
                    .error
                    .unwrap_or_else(|| "Error al parsear Netplan".to_string()),
                warnings: parsed.warnings,
            };
        }
        let cfg = parsed.config.unwrap();
        let res = self.set_ip_config(node_id, cfg.ip, cfg.subnet_mask, cfg.gateway, cfg.dns);
        ApplyNetplanResult {
            ok: res.ok,
            message: res.message,
            warnings: parsed.warnings,
        }
    }

    pub fn toggle_service(&mut self, node_id: &str, service_id: &str, enabled: bool) -> Result<(), String> {
        let traffic = self.node_traffic_mbps(node_id);
        let node = self
            .nodes
            .get_mut(node_id)
            .ok_or_else(|| format!("Nodo desconocido: {node_id}"))?;

        if enabled {
            let current_used: u32 = node.hardware.base_os_ram_mb
                + node
                    .services
                    .iter()
                    .filter(|s| s.enabled && s.id != service_id)
                    .map(|s| s.ram_mb)
                    .sum::<u32>();
            let target_ram = node
                .services
                .iter()
                .find(|s| s.id == service_id || s.name.eq_ignore_ascii_case(service_id))
                .map(|s| s.ram_mb)
                .unwrap_or(0);
            if current_used + target_ram > node.hardware.ram_mb {
                return Err(format!(
                    "RAM insuficiente en {}: requiere {} MB, disponible {} MB",
                    node.hostname,
                    current_used + target_ram,
                    node.hardware.ram_mb
                ));
            }
        }

        if let Some(svc) = node
            .services
            .iter_mut()
            .find(|s| s.id == service_id || s.name.eq_ignore_ascii_case(service_id))
        {
            svc.enabled = enabled;
        } else {
            return Err(format!("Servicio no encontrado: {service_id}"));
        }

        let _ = traffic;
        self.recompute_all_node_statuses();
        Ok(())
    }

    pub fn set_link_connected(&mut self, link_id: &str, connected: bool) {
        if let Some(link) = self.links.get_mut(link_id) {
            link.connected = connected;
        }
        self.recompute_all_node_statuses();
    }

    pub fn set_link_traffic(&mut self, link_id: &str, traffic_mbps: f32) {
        if let Some(link) = self.links.get_mut(link_id) {
            link.traffic_mbps = traffic_mbps.max(0.0);
        }
    }

    pub fn recompute_all_node_statuses(&mut self) {
        let ids = self.node_order.clone();
        for id in ids {
            let status = self.compute_node_status(&id);
            if let Some(node) = self.nodes.get_mut(&id) {
                node.status = status;
            }
        }
    }

    fn compute_node_status(&self, node_id: &str) -> NodeStatus {
        let Some(node) = self.nodes.get(node_id) else {
            return NodeStatus::Offline;
        };

        if node.hardware_build.is_some() {
            if let Some(bios) = &node.bios {
                if !bios.post_errors.is_empty() {
                    return NodeStatus::Error;
                }
                if bios.booted_os.is_none() {
                    return NodeStatus::Offline;
                }
            } else {
                return NodeStatus::Offline;
            }
        }

        let has_connected_link = self
            .links
            .values()
            .any(|l| l.connected && (l.from == node_id || l.to == node_id));
        if !has_connected_link {
            return NodeStatus::Offline;
        }

        let telemetry = node.compute_hardware_telemetry(self.node_traffic_mbps(node_id));
        if telemetry.ram_exhausted {
            return NodeStatus::Error;
        }

        if node.node_type == NodeType::Switch {
            return NodeStatus::Online;
        }

        let (Some(ip), Some(mask)) = (node.primary_ip(), node.primary_mask()) else {
            return NodeStatus::Error;
        };
        if parse_ipv4(ip).is_none() || parse_subnet_mask(mask).is_none() || !is_usable_host_ip(ip, mask)
        {
            return NodeStatus::Error;
        }
        if !self.find_ip_conflicts(ip, Some(node_id)).is_empty() {
            return NodeStatus::Error;
        }

        NodeStatus::Online
    }

    fn find_shortest_path(&self, source_id: &str, target_id: &str) -> Option<(Vec<String>, Vec<String>)> {
        if source_id == target_id {
            return Some((vec![source_id.to_string()], Vec::new()));
        }
        let mut queue = VecDeque::new();
        let mut visited = HashSet::new();
        let mut prev_node: HashMap<String, String> = HashMap::new();
        let mut prev_link: HashMap<String, String> = HashMap::new();

        visited.insert(source_id.to_string());
        queue.push_back(source_id.to_string());

        while let Some(curr) = queue.pop_front() {
            if curr == target_id {
                let mut node_ids = Vec::new();
                let mut link_ids = Vec::new();
                let mut cursor = target_id.to_string();
                node_ids.push(cursor.clone());
                while let Some(p) = prev_node.get(&cursor) {
                    if let Some(lid) = prev_link.get(&cursor) {
                        link_ids.push(lid.clone());
                    }
                    node_ids.push(p.clone());
                    cursor = p.clone();
                }
                node_ids.reverse();
                link_ids.reverse();
                return Some((node_ids, link_ids));
            }

            for link in self.links.values() {
                if !link.connected {
                    continue;
                }
                let neighbor = if link.from == curr {
                    &link.to
                } else if link.to == curr {
                    &link.from
                } else {
                    continue;
                };
                if visited.insert(neighbor.clone()) {
                    prev_node.insert(neighbor.clone(), curr.clone());
                    prev_link.insert(neighbor.clone(), link.id.clone());
                    queue.push_back(neighbor.clone());
                }
            }
        }
        None
    }

    pub fn resolve_name(&self, source_id: &str, query_raw: &str, now: u64) -> DnsResolutionResult {
        let query = query_raw.trim().to_string();
        if let Some(parsed) = parse_ipv4(&query) {
            return DnsResolutionResult {
                ok: true,
                query: query.clone(),
                resolved_ip: Some(parsed.normalized()),
                source: DnsSource::Ip,
                dns_server_ip: None,
                dns_latency_ms: None,
                dns_packet: None,
                error_code: None,
                reason: None,
            };
        }

        // Check /etc/hosts
        if let Some(hosts_content) = self
            .vfs_map
            .get(source_id)
            .and_then(|v| v.read_file("/etc/hosts"))
        {
            for line in hosts_content.lines() {
                let clean = line.split('#').next().unwrap_or("").trim();
                if clean.is_empty() {
                    continue;
                }
                let mut parts = clean.split_whitespace();
                if let Some(ip) = parts.next()
                    && parts.any(|h| h.eq_ignore_ascii_case(&query))
                    && let Some(parsed) = parse_ipv4(ip)
                {
                    return DnsResolutionResult {
                        ok: true,
                        query,
                        resolved_ip: Some(parsed.normalized()),
                        source: DnsSource::Hosts,
                        dns_server_ip: None,
                        dns_latency_ms: Some(0.4),
                        dns_packet: None,
                        error_code: None,
                        reason: None,
                    };
                }
            }
        }

        let Some(source) = self.nodes.get(source_id) else {
            return DnsResolutionResult {
                ok: false,
                query,
                resolved_ip: None,
                source: DnsSource::None,
                dns_server_ip: None,
                dns_latency_ms: None,
                dns_packet: None,
                error_code: Some(SimulationErrorCode::InvalidSource),
                reason: Some("Nodo origen inválido.".to_string()),
            };
        };

        let Some(dns_ip) = source.dns.clone() else {
            return DnsResolutionResult {
                ok: false,
                query,
                resolved_ip: None,
                source: DnsSource::None,
                dns_server_ip: None,
                dns_latency_ms: None,
                dns_packet: None,
                error_code: Some(SimulationErrorCode::DnsNoServer),
                reason: Some("Sin servidor DNS configurado en el nodo origen.".to_string()),
            };
        };

        let dns_packet = self.send_packet(SendPacketOptions {
            source_id: source_id.to_string(),
            target_ip: dns_ip.clone(),
            port: Some(53),
            check_service: true,
            seq: None,
            simulate_loss: false,
            now,
        });

        if !dns_packet.ok {
            return DnsResolutionResult {
                ok: false,
                query,
                resolved_ip: None,
                source: DnsSource::Dns,
                dns_server_ip: Some(dns_ip),
                dns_latency_ms: Some(dns_packet.latency_ms),
                dns_packet: Some(dns_packet.clone()),
                error_code: Some(SimulationErrorCode::DnsUnreachable),
                reason: Some(format!("DNS inalcanzable: {}", dns_packet.reason)),
            };
        }

        let key = query.to_lowercase();
        let resolved = self
            .dns_zone
            .get(&key)
            .cloned()
            .or_else(|| {
                self.nodes
                    .values()
                    .find(|n| n.hostname.eq_ignore_ascii_case(&key))
                    .and_then(|n| n.primary_ip().map(str::to_string))
            });

        if let Some(ip) = resolved {
            DnsResolutionResult {
                ok: true,
                query,
                resolved_ip: Some(ip),
                source: DnsSource::Dns,
                dns_server_ip: Some(dns_ip),
                dns_latency_ms: Some(dns_packet.latency_ms),
                dns_packet: Some(dns_packet),
                error_code: None,
                reason: None,
            }
        } else {
            DnsResolutionResult {
                ok: false,
                query: query.clone(),
                resolved_ip: None,
                source: DnsSource::Dns,
                dns_server_ip: Some(dns_ip),
                dns_latency_ms: Some(dns_packet.latency_ms),
                dns_packet: Some(dns_packet),
                error_code: Some(SimulationErrorCode::DnsNxdomain),
                reason: Some(format!("NXDOMAIN: {query} no existe en la zona DNS.")),
            }
        }
    }

    pub fn send_packet(&self, opts: SendPacketOptions) -> PacketResult {
        let Some(source) = self.nodes.get(&opts.source_id) else {
            return PacketResult {
                ok: false,
                status: PacketStatus::Error,
                error_code: Some(SimulationErrorCode::InvalidSource),
                reason: "Nodo origen inexistente.".to_string(),
                latency_ms: 0.0,
                ttl: None,
                max_utilization: None,
                path: vec![opts.source_id],
                link_ids: Vec::new(),
                source_id: String::new(),
                target_id: None,
                target_ip: opts.target_ip,
                port: opts.port,
                timestamp: opts.now,
            };
        };

        let Some(src_ip) = source.primary_ip() else {
            return self.err_pkt(
                &opts,
                None,
                SimulationErrorCode::InvalidIp,
                format!("{} no tiene IP configurada.", source.hostname),
            );
        };
        let Some(src_mask) = source.primary_mask() else {
            return self.err_pkt(
                &opts,
                None,
                SimulationErrorCode::InvalidSubnetMask,
                format!("{} no tiene máscara de subred.", source.hostname),
            );
        };

        let Some(parsed_target) = parse_ipv4(&opts.target_ip) else {
            return self.err_pkt(
                &opts,
                None,
                SimulationErrorCode::InvalidIp,
                format!("IP destino inválida: {}", opts.target_ip),
            );
        };
        let target_ip = parsed_target.normalized();

        if !self.find_ip_conflicts(src_ip, Some(&source.id)).is_empty() {
            return self.err_pkt(
                &opts,
                None,
                SimulationErrorCode::IpConflict,
                format!("Conflicto de IP en origen ({src_ip})."),
            );
        }

        let target_node = self
            .nodes
            .values()
            .find(|n| n.primary_ip() == Some(target_ip.as_str()));

        let Some(target) = target_node else {
            return self.err_pkt(
                &opts,
                None,
                SimulationErrorCode::HostUnreachable,
                format!("Host {target_ip} no responde (Destination Host Unreachable)."),
            );
        };

        let same_subnet = is_same_subnet(src_ip, &target_ip, src_mask);
        if !same_subnet {
            let Some(gw_ip) = source.default_gateway() else {
                return self.err_pkt(
                    &opts,
                    Some(target.id.clone()),
                    SimulationErrorCode::NoGateway,
                    format!(
                        "{} no tiene gateway por defecto para alcanzar {target_ip}.",
                        source.hostname
                    ),
                );
            };
            if !is_same_subnet(src_ip, gw_ip, src_mask) {
                return self.err_pkt(
                    &opts,
                    Some(target.id.clone()),
                    SimulationErrorCode::GatewayUnreachable,
                    format!("El gateway {gw_ip} no pertenece a la subred de {src_ip}."),
                );
            }
            let gw_exists = self
                .nodes
                .values()
                .any(|n| n.primary_ip() == Some(gw_ip) && self.find_shortest_path(&source.id, &n.id).is_some());
            if !gw_exists {
                return self.err_pkt(
                    &opts,
                    Some(target.id.clone()),
                    SimulationErrorCode::GatewayUnreachable,
                    format!("Gateway {gw_ip} inalcanzable desde {}.", source.hostname),
                );
            }
        }

        let Some((path, link_ids)) = self.find_shortest_path(&source.id, &target.id) else {
            return self.err_pkt(
                &opts,
                Some(target.id.clone()),
                SimulationErrorCode::NoPhysicalRoute,
                format!("Sin ruta física entre {} y {}.", source.hostname, target.hostname),
            );
        };

        let mut total_latency = 0.0f32;
        let mut max_util = 0.0f32;
        for lid in &link_ids {
            if let Some(link) = self.links.get(lid) {
                let eff_bw = self.effective_link_bandwidth_mbps(link).max(1) as f32;
                let util = link.traffic_mbps / eff_bw;
                if util > max_util {
                    max_util = util;
                }
                let congestion_penalty = if util > 0.75 {
                    (util - 0.75) * 80.0
                } else {
                    0.0
                };
                total_latency += link.base_latency_ms + congestion_penalty;
            }
        }

        // CPU saturation latency penalty on traversed nodes
        for nid in &path {
            if let Some(n) = self.nodes.get(nid) {
                let tel = n.compute_hardware_telemetry(self.node_traffic_mbps(nid));
                if tel.cpu_saturated {
                    total_latency += 18.0;
                }
            }
        }

        if opts.simulate_loss && max_util >= 1.0 {
            let seq = opts.seq.unwrap_or(1);
            if seq % 3 == 0 {
                return PacketResult {
                    ok: false,
                    status: PacketStatus::Error,
                    error_code: Some(SimulationErrorCode::PacketLost),
                    reason: format!("Paquete perdido por saturación en enlace ({:.0}% uso).", max_util * 100.0),
                    latency_ms: total_latency,
                    ttl: None,
                    max_utilization: Some(max_util),
                    path,
                    link_ids,
                    source_id: source.id.clone(),
                    target_id: Some(target.id.clone()),
                    target_ip,
                    port: opts.port,
                    timestamp: opts.now,
                };
            }
        }

        if let Some(port) = opts.port {
            if target.is_port_blocked(port) {
                return PacketResult {
                    ok: false,
                    status: PacketStatus::Error,
                    error_code: Some(SimulationErrorCode::PortBlocked),
                    reason: format!("Puerto {port} bloqueado por firewall en {}.", target.hostname),
                    latency_ms: total_latency,
                    ttl: Some(64),
                    max_utilization: Some(max_util),
                    path,
                    link_ids,
                    source_id: source.id.clone(),
                    target_id: Some(target.id.clone()),
                    target_ip,
                    port: Some(port),
                    timestamp: opts.now,
                };
            }

            if opts.check_service {
                let tel = target.compute_hardware_telemetry(self.node_traffic_mbps(&target.id));
                if tel.ram_exhausted {
                    return PacketResult {
                        ok: false,
                        status: PacketStatus::Error,
                        error_code: Some(SimulationErrorCode::OutOfMemory),
                        reason: format!("{} sin memoria RAM suficiente para atender el servicio.", target.hostname),
                        latency_ms: total_latency,
                        ttl: Some(64),
                        max_utilization: Some(max_util),
                        path,
                        link_ids,
                        source_id: source.id.clone(),
                        target_id: Some(target.id.clone()),
                        target_ip,
                        port: Some(port),
                        timestamp: opts.now,
                    };
                }
                let svc_up = target.services.iter().any(|s| s.port == port && s.enabled);
                if !svc_up {
                    return PacketResult {
                        ok: false,
                        status: PacketStatus::Error,
                        error_code: Some(SimulationErrorCode::ServiceDown),
                        reason: format!("No hay servicio escuchando en {}:{port}.", target.hostname),
                        latency_ms: total_latency,
                        ttl: Some(64),
                        max_utilization: Some(max_util),
                        path,
                        link_ids,
                        source_id: source.id.clone(),
                        target_id: Some(target.id.clone()),
                        target_ip,
                        port: Some(port),
                        timestamp: opts.now,
                    };
                }
            }
        }

        let hops = path.len().saturating_sub(1) as u8;
        let status = if max_util >= 0.85 {
            PacketStatus::Saturated
        } else {
            PacketStatus::Ok
        };

        PacketResult {
            ok: true,
            status,
            error_code: None,
            reason: format!(
                "Respuesta desde {target_ip} en {:.1} ms (TTL={})",
                total_latency.max(0.5),
                64u8.saturating_sub(hops)
            ),
            latency_ms: total_latency.max(0.5),
            ttl: Some(64u8.saturating_sub(hops)),
            max_utilization: Some(max_util),
            path,
            link_ids,
            source_id: source.id.clone(),
            target_id: Some(target.id.clone()),
            target_ip,
            port: opts.port,
            timestamp: opts.now,
        }
    }

    fn err_pkt(
        &self,
        opts: &SendPacketOptions,
        target_id: Option<String>,
        code: SimulationErrorCode,
        reason: String,
    ) -> PacketResult {
        PacketResult {
            ok: false,
            status: PacketStatus::Error,
            error_code: Some(code),
            reason,
            latency_ms: 0.0,
            ttl: None,
            max_utilization: None,
            path: vec![opts.source_id.clone()],
            link_ids: Vec::new(),
            source_id: opts.source_id.clone(),
            target_id,
            target_ip: opts.target_ip.clone(),
            port: opts.port,
            timestamp: opts.now,
        }
    }

    pub fn validate_ticket(&mut self, ticket_id: &str, now: u64) -> TicketValidationResult {
        let Some(ticket) = self.tickets.get(ticket_id).cloned() else {
            return TicketValidationResult {
                passed: false,
                message: format!("Ticket no encontrado: {ticket_id}"),
                checked_at: now,
                packet_result: None,
            };
        };

        let target_ip = self
            .nodes
            .get(&ticket.validation.target_node_id)
            .and_then(|n| n.primary_ip().map(str::to_string))
            .unwrap_or_default();

        let pkt = self.send_packet(SendPacketOptions {
            source_id: ticket.validation.source_node_id.clone(),
            target_ip,
            port: Some(ticket.validation.port),
            check_service: ticket.validation.require_service_enabled,
            seq: None,
            simulate_loss: false,
            now,
        });

        let result = TicketValidationResult {
            passed: pkt.ok,
            message: if pkt.ok {
                format!("Validación exitosa: {}", pkt.reason)
            } else {
                format!("Validación fallida: {}", pkt.reason)
            },
            checked_at: now,
            packet_result: Some(pkt),
        };

        if let Some(t) = self.tickets.get_mut(ticket_id) {
            t.status = if result.passed {
                TicketStatus::Resolved
            } else {
                TicketStatus::InProgress
            };
            t.last_validation = Some(result.clone());
        }

        result
    }

    pub fn get_health_snapshot(&self) -> NetworkHealthSnapshot {
        let mut online_nodes = 0;
        let mut error_nodes = 0;
        let mut offline_nodes = 0;
        for node in self.nodes.values() {
            match node.status {
                NodeStatus::Online => online_nodes += 1,
                NodeStatus::Error => error_nodes += 1,
                NodeStatus::Offline => offline_nodes += 1,
            }
        }

        let mut disconnected_links = 0;
        let mut saturated_links = 0;
        let mut link_states = Vec::new();
        for lid in &self.link_order {
            if let Some(link) = self.links.get(lid) {
                let eff_bw = self.effective_link_bandwidth_mbps(link).max(1);
                let util = link.traffic_mbps / (eff_bw as f32);
                let status = if !link.connected {
                    disconnected_links += 1;
                    "DISCONNECTED"
                } else if util >= 0.85 {
                    saturated_links += 1;
                    "SATURATED"
                } else {
                    "OK"
                };
                link_states.push(LinkHealthState {
                    link_id: link.id.clone(),
                    utilization: util,
                    effective_bandwidth_mbps: eff_bw,
                    status: status.to_string(),
                });
            }
        }

        let resolved_tickets = self
            .tickets
            .values()
            .filter(|t| t.status == TicketStatus::Resolved)
            .count();

        NetworkHealthSnapshot {
            online_nodes,
            error_nodes,
            offline_nodes,
            disconnected_links,
            saturated_links,
            resolved_tickets,
            total_tickets: self.tickets.len(),
            link_states,
        }
    }
}

/// Creates the initial Vértice Sistemas PoC scenario in Rust (with HardwareSpec + Interfaces).
pub fn create_seed_simulation() -> NetworkSimulation {
    let nodes = vec![
        NetworkNode {
            id: "isp-telinfra".into(),
            hostname: "isp-telinfra".into(),
            name: "TelInfra · ODF (B1)".into(),
            node_type: NodeType::Isp,
            x: 240.0,
            y: 36.0,
            rack_id: None,
            rack_u: None,
            hardware: HardwareSpec {
                cpu_cores: 8,
                cpu_mhz: 3200,
                ram_mb: 16384,
                base_os_ram_mb: 512,
                nic_slots: 4,
                cost: 0,
            },
            interfaces: vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: "02:00:00:00:00:01".into(),
                speed_mbps: 1000,
                ip: Some("200.45.10.1".into()),
                subnet_mask: Some("255.255.255.0".into()),
                enabled: true,
                link_id: Some("link-isp-router".into()),
            }],
            routes: vec![],
            firewall_rules: vec![],
            dns: Some("8.8.8.8".into()),
            services: vec![],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Acometida WAN Fibra TelInfra (B1 · demarc-telinfra / odf-fibra)".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "router-01".into(),
            hostname: "router-01".into(),
            name: "Router / FW (PB)".into(),
            node_type: NodeType::Router,
            x: 240.0,
            y: 126.0,
            rack_id: Some("rack-01".into()),
            rack_u: Some(1),
            hardware: HardwareSpec {
                cpu_cores: 2,
                cpu_mhz: 2000,
                ram_mb: 1024,
                base_os_ram_mb: 256,
                nic_slots: 2,
                cost: 420,
            },
            interfaces: vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: "02:00:00:00:01:01".into(),
                speed_mbps: 1000,
                ip: Some("192.168.10.1".into()),
                subnet_mask: Some("255.255.255.0".into()),
                enabled: true,
                link_id: Some("link-router-sw".into()),
            }],
            routes: vec![RouteEntry {
                destination: "0.0.0.0/0".into(),
                gateway: "200.45.10.1".into(),
                interface_name: "eth0".into(),
                metric: 100,
            }],
            firewall_rules: vec![],
            dns: Some("192.168.10.50".into()),
            services: vec![],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Gateway LAN 192.168.10.0/24 · Rack A1 (PB)".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "sw-core".into(),
            hostname: "sw-core-01".into(),
            name: "SW-CORE-01 (MDF)".into(),
            node_type: NodeType::Switch,
            x: 240.0,
            y: 218.0,
            rack_id: Some("rack-01".into()),
            rack_u: Some(2),
            hardware: HardwareSpec {
                cpu_cores: 1,
                cpu_mhz: 800,
                ram_mb: 512,
                base_os_ram_mb: 128,
                nic_slots: 24,
                cost: 300,
            },
            interfaces: vec![],
            routes: vec![],
            firewall_rules: vec![],
            dns: None,
            services: vec![],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Switch Core MDF · Rack A1 (PB) · Troncales hacia SW-ACC-01 y SW-ACC-02".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "sw-acc-01".into(),
            hostname: "sw-acc-01".into(),
            name: "SW-ACC-01 (PB/B1)".into(),
            node_type: NodeType::Switch,
            x: 468.0,
            y: 218.0,
            rack_id: Some("rack-01".into()),
            rack_u: Some(4),
            hardware: HardwareSpec {
                cpu_cores: 1,
                cpu_mhz: 600,
                ram_mb: 256,
                base_os_ram_mb: 96,
                nic_slots: 24,
                cost: 240,
            },
            interfaces: vec![],
            routes: vec![],
            firewall_rules: vec![],
            dns: None,
            services: vec![],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Switch Acceso L2 24p · Rack A1 · Patch Panel P1 + Lab B1 (VLAN 99)".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "sw-acc-02".into(),
            hostname: "sw-acc-02".into(),
            name: "SW-ACC-02 (P2 IDF)".into(),
            node_type: NodeType::Switch,
            x: 468.0,
            y: 126.0,
            rack_id: Some("rack-c1".into()),
            rack_u: Some(1),
            hardware: HardwareSpec {
                cpu_cores: 1,
                cpu_mhz: 600,
                ram_mb: 256,
                base_os_ram_mb: 96,
                nic_slots: 24,
                cost: 260,
            },
            interfaces: vec![],
            routes: vec![],
            firewall_rules: vec![],
            dns: None,
            services: vec![],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Switch Acceso L2 24p · Rack C1 (IDF-2 · P2) · Trunk Fibra 10G a SW-CORE-01".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "pc-04".into(),
            hostname: "pc-04".into(),
            name: "PC-04 · Ing. Mendoza".into(),
            node_type: NodeType::Pc,
            x: 468.0,
            y: 318.0,
            rack_id: None,
            rack_u: None,
            hardware: HardwareSpec::default(),
            interfaces: vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: "02:00:00:00:04:01".into(),
                speed_mbps: 1000,
                ip: Some("192.168.10.20".into()),
                subnet_mask: Some("255.255.255.0".into()),
                enabled: true,
                link_id: Some("link-sw-pc04".into()),
            }],
            routes: vec![RouteEntry {
                destination: "0.0.0.0/0".into(),
                gateway: "192.168.10.1".into(),
                interface_name: "eth0".into(),
                metric: 100,
            }],
            firewall_rules: vec![],
            dns: Some("192.168.10.50".into()),
            services: vec![],
            employee_id: Some("emp-mendoza".into()),
            status: NodeStatus::Online,
            description: Some("Estación de trabajo del Ing. Mendoza (Dirección / Jefe)".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "pc-05".into(),
            hostname: "pc-05".into(),
            name: "PC-05 · Luis P.".into(),
            node_type: NodeType::Pc,
            x: 468.0,
            y: 406.0,
            rack_id: None,
            rack_u: None,
            hardware: HardwareSpec::default(),
            interfaces: vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: "02:00:00:00:05:01".into(),
                speed_mbps: 1000,
                ip: None,
                subnet_mask: None,
                enabled: true,
                link_id: Some("link-sw-pc05".into()),
            }],
            routes: vec![],
            firewall_rules: vec![],
            dns: None,
            services: vec![],
            employee_id: Some("emp-luis".into()),
            status: NodeStatus::Error,
            description: Some("Estación Ubuntu nueva de Luis Pérez (pendiente de configurar Netplan)".into()),
            hardware_build: None,
            bios: None,
        },
        NetworkNode {
            id: "srv-01".into(),
            hostname: "srv-01".into(),
            name: "SRV-01 (Tickets)".into(),
            node_type: NodeType::Server,
            x: 240.0,
            y: 356.0,
            rack_id: Some("rack-01".into()),
            rack_u: Some(3),
            hardware: HardwareSpec {
                cpu_cores: 4,
                cpu_mhz: 3000,
                ram_mb: 4096,
                base_os_ram_mb: 512,
                nic_slots: 2,
                cost: 1200,
            },
            interfaces: vec![NetworkInterface {
                id: "eth0".into(),
                name: "eth0".into(),
                mac: "02:00:00:00:50:01".into(),
                speed_mbps: 1000,
                ip: Some("192.168.10.50".into()),
                subnet_mask: Some("255.255.255.0".into()),
                enabled: true,
                link_id: Some("link-sw-srv01".into()),
            }],
            routes: vec![RouteEntry {
                destination: "0.0.0.0/0".into(),
                gateway: "192.168.10.1".into(),
                interface_name: "eth0".into(),
                metric: 100,
            }],
            firewall_rules: vec![FirewallRule {
                port: 5432,
                protocol: Protocol::Tcp,
                action: FirewallAction::Deny,
            }],
            dns: Some("192.168.10.50".into()),
            services: vec![
                Service {
                    id: "svc-http-443".into(),
                    name: "HTTP".into(),
                    port: 443,
                    protocol: Protocol::Tcp,
                    enabled: true,
                    ram_mb: 256,
                    cpu_load: 8.0,
                },
                Service {
                    id: "svc-dns-53".into(),
                    name: "DNS".into(),
                    port: 53,
                    protocol: Protocol::Udp,
                    enabled: true,
                    ram_mb: 128,
                    cpu_load: 4.0,
                },
            ],
            employee_id: None,
            status: NodeStatus::Online,
            description: Some("Servidor interno de tickets y portal HTTP:443".into()),
            hardware_build: None,
            bios: None,
        },
    ];

    let links = vec![
        NetworkLink {
            id: "link-isp-router".into(),
            name: "Troncal WAN Fibra · B1 ODF ↔ PB Rack A1".into(),
            from: "isp-telinfra".into(),
            to: "router-01".into(),
            bandwidth_mbps: 100,
            traffic_mbps: 18.0,
            base_latency_ms: 12.0,
            connected: true,
        },
        NetworkLink {
            id: "link-router-sw".into(),
            name: "Troncal Router ↔ SW-CORE-01".into(),
            from: "router-01".into(),
            to: "sw-core".into(),
            bandwidth_mbps: 1000,
            traffic_mbps: 120.0,
            base_latency_ms: 1.0,
            connected: true,
        },
        NetworkLink {
            id: "link-core-acc01".into(),
            name: "Uplink MDF · SW-CORE-01 ↔ SW-ACC-01 (PB/B1)".into(),
            from: "sw-core".into(),
            to: "sw-acc-01".into(),
            bandwidth_mbps: 1000,
            traffic_mbps: 55.0,
            base_latency_ms: 0.8,
            connected: true,
        },
        NetworkLink {
            id: "link-core-acc02".into(),
            name: "Trunk Fibra 10G · PB SW-CORE-01 ↔ P2 SW-ACC-02".into(),
            from: "sw-core".into(),
            to: "sw-acc-02".into(),
            bandwidth_mbps: 10000,
            traffic_mbps: 35.0,
            base_latency_ms: 0.6,
            connected: true,
        },
        NetworkLink {
            id: "link-sw-pc04".into(),
            name: "Patch P1-05 · SW-ACC-01 ↔ PC-04 (Jefe)".into(),
            from: "sw-acc-01".into(),
            to: "pc-04".into(),
            bandwidth_mbps: 1000,
            traffic_mbps: 45.0,
            base_latency_ms: 1.0,
            connected: true,
        },
        NetworkLink {
            id: "link-sw-pc05".into(),
            name: "Patch P1-07 · SW-ACC-01 ↔ PC-05 (Ventas)".into(),
            from: "sw-acc-01".into(),
            to: "pc-05".into(),
            bandwidth_mbps: 1000,
            traffic_mbps: 10.0,
            base_latency_ms: 1.0,
            connected: true,
        },
        NetworkLink {
            id: "link-sw-srv01".into(),
            name: "Puerto 1 · SW-CORE-01 ↔ SRV-01".into(),
            from: "sw-core".into(),
            to: "srv-01".into(),
            bandwidth_mbps: 1000,
            traffic_mbps: 90.0,
            base_latency_ms: 1.0,
            connected: true,
        },
    ];

    let employees = vec![
        Employee {
            id: "emp-mendoza".into(),
            name: "Ing. Mendoza".into(),
            role: "Director / Jefe".into(),
            department: "Dirección".into(),
            node_id: "pc-04".into(),
        },
        Employee {
            id: "emp-luis".into(),
            name: "Luis Pérez".into(),
            role: "Analista de Soporte".into(),
            department: "Operaciones".into(),
            node_id: "pc-05".into(),
        },
    ];

    let tickets = vec![Ticket {
        id: "TKT-001".into(),
        title: "Alta de red para PC-05 (Luis Pérez)".into(),
        requester: "Luis Pérez".into(),
        category: "Configuración IP / Netplan".into(),
        status: TicketStatus::Open,
        description: "PC-05 no tiene dirección IP configurada en /etc/netplan/01-netcfg.yaml y no puede acceder al portal de tickets.".into(),
        requirements: vec![
            "Asignar IP libre en 192.168.10.0/24".into(),
            "Configurar gateway 192.168.10.1 y DNS 192.168.10.50".into(),
            "Validar conectividad hacia srv-01:443".into(),
        ],
        reward: 250,
        validation: TicketValidationRule {
            source_node_id: "pc-05".into(),
            target_node_id: "srv-01".into(),
            port: 443,
            require_service_enabled: true,
        },
        last_validation: None,
    }];

    let mut dns_records = BTreeMap::new();
    dns_records.insert("tickets.vertice.local".into(), "192.168.10.50".into());
    dns_records.insert("srv-01".into(), "192.168.10.50".into());
    dns_records.insert("router-01".into(), "192.168.10.1".into());
    dns_records.insert("pc-04".into(), "192.168.10.20".into());

    let mut sim = NetworkSimulation::new(nodes, links, employees, tickets, dns_records);
    sim.seed_assets(vec![
        AssetRecord {
            id: "AST-0001".into(),
            catalog_id: "ram-samsung-4g".into(),
            name: "RAM Samsung ECC 4 GB DDR4".into(),
            category: AssetCategory::Ram,
            specs_summary: "+4096 MB RAM".into(),
            cost: 150,
            status: AssetStatus::Installed,
            assigned_node_id: Some("srv-01".into()),
            assigned_node_name: Some("SRV-01 (Tickets)".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: Some(4096),
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0002".into(),
            catalog_id: "nic-intel-1g".into(),
            name: "NIC Intel I210-T1 Gigabit PCIe".into(),
            category: AssetCategory::Nic,
            specs_summary: "1000 Mbps NIC".into(),
            cost: 110,
            status: AssetStatus::Installed,
            assigned_node_id: Some("srv-01".into()),
            assigned_node_name: Some("SRV-01 (Tickets)".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: Some(1000),
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0003".into(),
            catalog_id: "sw-tp-8p".into(),
            name: "Switch Core L2 24p".into(),
            category: AssetCategory::Switch,
            specs_summary: "24 puertos 1GbE".into(),
            cost: 300,
            status: AssetStatus::Installed,
            assigned_node_id: Some("sw-core".into()),
            assigned_node_name: Some("Switch Core".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0004".into(),
            catalog_id: "router-mikrotik-4p".into(),
            name: "Router Principal".into(),
            category: AssetCategory::Router,
            specs_summary: "2C / 1024MB / 2 NICs".into(),
            cost: 420,
            status: AssetStatus::Installed,
            assigned_node_id: Some("router-01".into()),
            assigned_node_name: Some("Router Principal".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0005".into(),
            catalog_id: "cpu-xeon-4c".into(),
            name: "CPU Intel Xeon E-2324G (4C @ 3.0 GHz)".into(),
            category: AssetCategory::Cpu,
            specs_summary: "4C @ 3000 MHz".into(),
            cost: 260,
            status: AssetStatus::Installed,
            assigned_node_id: Some("srv-01".into()),
            assigned_node_name: Some("SRV-01 (Tickets)".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: Some(4),
            cpu_mhz_set: Some(3000),
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0006".into(),
            catalog_id: "ram-kingston-2g".into(),
            name: "RAM Kingston ValueRAM 2 GB DDR4".into(),
            category: AssetCategory::Ram,
            specs_summary: "+2048 MB RAM".into(),
            cost: 75,
            status: AssetStatus::Installed,
            assigned_node_id: Some("pc-04".into()),
            assigned_node_name: Some("PC-04 · Ing. Mendoza".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: Some(2048),
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0007".into(),
            catalog_id: "nic-intel-1g".into(),
            name: "NIC Integrada Gigabit 1000 Mbps".into(),
            category: AssetCategory::Nic,
            specs_summary: "1000 Mbps NIC".into(),
            cost: 110,
            status: AssetStatus::Installed,
            assigned_node_id: Some("pc-04".into()),
            assigned_node_name: Some("PC-04 · Ing. Mendoza".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: Some(1000),
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0008".into(),
            catalog_id: "ram-kingston-2g".into(),
            name: "RAM Kingston ValueRAM 2 GB DDR4".into(),
            category: AssetCategory::Ram,
            specs_summary: "+2048 MB RAM".into(),
            cost: 75,
            status: AssetStatus::Installed,
            assigned_node_id: Some("pc-05".into()),
            assigned_node_name: Some("PC-05 · Luis P.".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: Some(2048),
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0009".into(),
            catalog_id: "nic-intel-1g".into(),
            name: "NIC Integrada Gigabit 1000 Mbps".into(),
            category: AssetCategory::Nic,
            specs_summary: "1000 Mbps NIC".into(),
            cost: 110,
            status: AssetStatus::Installed,
            assigned_node_id: Some("pc-05".into()),
            assigned_node_name: Some("PC-05 · Luis P.".into()),
            purchased_at: "Día 1".into(),
            installed_at: Some("Día 1".into()),
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: Some(1000),
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
        // --- Stock inicial en Almacén para ensamblar un Servidor Rack 2U o PC ---
        AssetRecord {
            id: "AST-0010".into(),
            catalog_id: "chassis-rack-2u".into(),
            name: "Chasis Rack 2U Enterprise".into(),
            category: AssetCategory::Chassis,
            specs_summary: "Rack 2U · 4 bahías SATA".into(),
            cost: 190,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Chassis {
                kind: ChassisKind::RackServer,
                supported_form_factors: vec![FormFactor::Rack2u, FormFactor::Atx],
                psu_form_factor: PsuFormFactor::RackRedundant,
                drive_bays_sata: 4,
                rack_units: Some(2),
            }),
        },
        AssetRecord {
            id: "AST-0011".into(),
            catalog_id: "mb-server-xeon-c256".into(),
            name: "Placa Servidor Supermicro X12 (LGA1200 / DDR4 ECC)".into(),
            category: AssetCategory::Motherboard,
            specs_summary: "LGA1200 · 4x DDR4 ECC · 2x 1GbE".into(),
            cost: 290,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Motherboard {
                form_factor: FormFactor::Rack2u,
                socket: CpuSocket::Lga1200,
                ram_type: RamType::Ddr4Ecc,
                ram_slots: 4,
                max_ram_mb: 131072,
                pcie_slots: 3,
                sata_slots: 4,
                nvme_slots: 2,
                onboard_nics: 2,
                onboard_nic_speed_mbps: 1000,
                tdp_watts: 55,
            }),
        },
        AssetRecord {
            id: "AST-0012".into(),
            catalog_id: "cpu-xeon-4c".into(),
            name: "CPU Intel Xeon E-2324G (4C @ 3.1 GHz)".into(),
            category: AssetCategory::Cpu,
            specs_summary: "4C @ 3100 MHz · ECC".into(),
            cost: 260,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: Some(4),
            cpu_mhz_set: Some(3100),
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Cpu {
                socket: CpuSocket::Lga1200,
                cores: 4,
                mhz: 3100,
                tdp_watts: 80,
                supports_ecc: true,
            }),
        },
        AssetRecord {
            id: "AST-0013".into(),
            catalog_id: "ram-samsung-16g".into(),
            name: "RAM Samsung ECC 16 GB DDR4".into(),
            category: AssetCategory::Ram,
            specs_summary: "16 GB DDR4 ECC".into(),
            cost: 480,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: Some(16384),
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Ram {
                ram_type: RamType::Ddr4Ecc,
                capacity_mb: 16384,
                speed_mhz: 3200,
                tdp_watts: 7,
            }),
        },
        AssetRecord {
            id: "AST-0014".into(),
            catalog_id: "nvme-samsung-500g".into(),
            name: "SSD Samsung 980 500 GB M.2 NVMe".into(),
            category: AssetCategory::Storage,
            specs_summary: "500 GB M.2 NVMe".into(),
            cost: 95,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Storage {
                interface: StorageInterface::M2Nvme,
                capacity_gb: 500,
                read_mbps: 3100,
                tdp_watts: 5,
            }),
        },
        AssetRecord {
            id: "AST-0015".into(),
            catalog_id: "psu-rack-650w".into(),
            name: "Fuente Redundante Rack 650W 80+ Gold".into(),
            category: AssetCategory::Psu,
            specs_summary: "650W Rack Redundant".into(),
            cost: 180,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: Some(ComponentSpec::Psu {
                watts: 650,
                form_factor: PsuFormFactor::RackRedundant,
            }),
        },
        AssetRecord {
            id: "AST-0016".into(),
            catalog_id: "cable-cat6-1g".into(),
            name: "Cable Patch Cat6 UTP (1 Gbps)".into(),
            category: AssetCategory::Cable,
            specs_summary: "Enlace 1000 Mbps".into(),
            cost: 35,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: Some(1000),
            hardware: None,
            component: None,
        },
        AssetRecord {
            id: "AST-0017".into(),
            catalog_id: "rack-12u".into(),
            name: "Gabinete Rack 12U Estándar (19\")".into(),
            category: AssetCategory::Rack,
            specs_summary: "Armario Rack 12U".into(),
            cost: 380,
            status: AssetStatus::InStock,
            assigned_node_id: None,
            assigned_node_name: None,
            purchased_at: "Día 1".into(),
            installed_at: None,
            ram_delta_mb: None,
            cpu_cores_set: None,
            cpu_mhz_set: None,
            nic_speed_mbps: None,
            link_bandwidth_mbps: None,
            hardware: None,
            component: None,
        },
    ]);
    sim
}
