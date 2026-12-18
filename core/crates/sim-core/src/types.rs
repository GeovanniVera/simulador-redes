//! Pure domain types for the NetPulse network & hardware simulation engine.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum NodeType {
    Isp,
    Router,
    Switch,
    Pc,
    Server,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum NodeStatus {
    Online,
    Error,
    Offline,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum Protocol {
    Tcp,
    Udp,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum FirewallAction {
    Allow,
    Deny,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HardwareSpec {
    pub cpu_cores: u8,
    pub cpu_mhz: u32,
    pub ram_mb: u32,
    pub base_os_ram_mb: u32,
    pub nic_slots: u8,
    pub cost: u32,
}

impl Default for HardwareSpec {
    fn default() -> Self {
        Self {
            cpu_cores: 2,
            cpu_mhz: 2400,
            ram_mb: 2048,
            base_os_ram_mb: 384,
            nic_slots: 1,
            cost: 350,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HardwareTelemetry {
    pub used_ram_mb: u32,
    pub total_ram_mb: u32,
    pub cpu_load_pct: f32,
    pub used_nic_slots: u8,
    pub total_nic_slots: u8,
    pub ram_exhausted: bool,
    pub cpu_saturated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NetworkInterface {
    pub id: String,
    pub name: String,
    pub mac: String,
    pub speed_mbps: u32,
    pub ip: Option<String>,
    pub subnet_mask: Option<String>,
    pub enabled: bool,
    pub link_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RouteEntry {
    pub destination: String,
    pub gateway: String,
    pub interface_name: String,
    pub metric: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FirewallRule {
    pub port: u16,
    pub protocol: Protocol,
    pub action: FirewallAction,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Service {
    pub id: String,
    pub name: String,
    pub port: u16,
    pub protocol: Protocol,
    pub enabled: bool,
    #[serde(default = "default_service_ram_mb")]
    pub ram_mb: u32,
    #[serde(default = "default_service_cpu_load")]
    pub cpu_load: f32,
}

fn default_service_ram_mb() -> u32 {
    128
}

fn default_service_cpu_load() -> f32 {
    5.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ServerRack {
    pub id: String,
    pub name: String,
    pub units: u8,
    pub asset_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkNode {
    pub id: String,
    pub hostname: String,
    pub name: String,
    #[serde(rename = "type")]
    pub node_type: NodeType,
    pub x: f32,
    pub y: f32,
    #[serde(default)]
    pub rack_id: Option<String>,
    #[serde(default)]
    pub rack_u: Option<u8>,
    pub hardware: HardwareSpec,
    pub interfaces: Vec<NetworkInterface>,
    pub routes: Vec<RouteEntry>,
    pub firewall_rules: Vec<FirewallRule>,
    pub dns: Option<String>,
    pub services: Vec<Service>,
    pub employee_id: Option<String>,
    pub status: NodeStatus,
    pub description: Option<String>,
    #[serde(default)]
    pub hardware_build: Option<crate::hardware::NodeHardwareBuild>,
    #[serde(default)]
    pub bios: Option<crate::hardware::BiosState>,
}

impl NetworkNode {
    pub fn primary_interface(&self) -> Option<&NetworkInterface> {
        self.interfaces.first()
    }

    pub fn primary_interface_mut(&mut self) -> Option<&mut NetworkInterface> {
        self.interfaces.first_mut()
    }

    pub fn primary_ip(&self) -> Option<&str> {
        self.primary_interface().and_then(|i| i.ip.as_deref())
    }

    pub fn primary_mask(&self) -> Option<&str> {
        self.primary_interface()
            .and_then(|i| i.subnet_mask.as_deref())
    }

    pub fn default_gateway(&self) -> Option<&str> {
        self.routes
            .iter()
            .find(|r| r.destination == "0.0.0.0/0" || r.destination == "default")
            .map(|r| r.gateway.as_str())
    }

    pub fn blocked_ports(&self) -> Vec<u16> {
        self.firewall_rules
            .iter()
            .filter(|r| r.action == FirewallAction::Deny)
            .map(|r| r.port)
            .collect()
    }

    pub fn is_port_blocked(&self, port: u16) -> bool {
        self.firewall_rules
            .iter()
            .any(|r| r.action == FirewallAction::Deny && r.port == port)
    }

    pub fn compute_hardware_telemetry(&self, active_traffic_mbps: f32) -> HardwareTelemetry {
        let services_ram: u32 = self
            .services
            .iter()
            .filter(|s| s.enabled)
            .map(|s| s.ram_mb)
            .sum();
        let used_ram_mb = self.hardware.base_os_ram_mb.saturating_add(services_ram);
        let ram_exhausted = used_ram_mb > self.hardware.ram_mb;

        let services_cpu: f32 = self
            .services
            .iter()
            .filter(|s| s.enabled)
            .map(|s| s.cpu_load)
            .sum();
        let traffic_cpu = (active_traffic_mbps / (self.hardware.cpu_cores.max(1) as f32 * 50.0)) * 12.0;
        let cpu_load_pct = (4.0 + services_cpu + traffic_cpu).min(100.0);
        let cpu_saturated = cpu_load_pct >= 85.0;

        let used_nic_slots = self
            .interfaces
            .iter()
            .filter(|i| i.link_id.is_some())
            .count() as u8;

        HardwareTelemetry {
            used_ram_mb,
            total_ram_mb: self.hardware.ram_mb,
            cpu_load_pct,
            used_nic_slots,
            total_nic_slots: self.hardware.nic_slots,
            ram_exhausted,
            cpu_saturated,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkLink {
    pub id: String,
    pub name: String,
    pub from: String,
    pub to: String,
    pub bandwidth_mbps: u32,
    #[serde(default)]
    pub traffic_mbps: f32,
    pub base_latency_ms: f32,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Employee {
    pub id: String,
    pub name: String,
    pub role: String,
    pub department: String,
    pub node_id: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SimulationErrorCode {
    InvalidSource,
    InvalidIp,
    InvalidSubnetMask,
    InvalidGateway,
    NoGateway,
    GatewayUnreachable,
    IpConflict,
    HostUnreachable,
    NoPhysicalRoute,
    LinkDisconnected,
    PortBlocked,
    ServiceDown,
    PacketLost,
    DnsNoServer,
    DnsUnreachable,
    DnsNxdomain,
    OutOfMemory,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum PacketStatus {
    Ok,
    Saturated,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PacketResult {
    pub ok: bool,
    pub status: PacketStatus,
    pub error_code: Option<SimulationErrorCode>,
    pub reason: String,
    pub latency_ms: f32,
    pub ttl: Option<u8>,
    pub max_utilization: Option<f32>,
    pub path: Vec<String>,
    pub link_ids: Vec<String>,
    pub source_id: String,
    pub target_id: Option<String>,
    pub target_ip: String,
    pub port: Option<u16>,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum DnsSource {
    Ip,
    Hosts,
    Dns,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DnsResolutionResult {
    pub ok: bool,
    pub query: String,
    pub resolved_ip: Option<String>,
    pub source: DnsSource,
    pub dns_server_ip: Option<String>,
    pub dns_latency_ms: Option<f32>,
    pub dns_packet: Option<PacketResult>,
    pub error_code: Option<SimulationErrorCode>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TicketValidationRule {
    pub source_node_id: String,
    pub target_node_id: String,
    pub port: u16,
    #[serde(default)]
    pub require_service_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TicketValidationResult {
    pub passed: bool,
    pub message: String,
    pub checked_at: u64,
    pub packet_result: Option<PacketResult>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TicketStatus {
    Open,
    InProgress,
    Resolved,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Ticket {
    pub id: String,
    pub title: String,
    pub requester: String,
    pub category: String,
    pub status: TicketStatus,
    pub description: String,
    pub requirements: Vec<String>,
    pub reward: u32,
    pub validation: TicketValidationRule,
    pub last_validation: Option<TicketValidationResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkHealthState {
    pub link_id: String,
    pub utilization: f32,
    pub effective_bandwidth_mbps: u32,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkHealthSnapshot {
    pub online_nodes: usize,
    pub error_nodes: usize,
    pub offline_nodes: usize,
    pub disconnected_links: usize,
    pub saturated_links: usize,
    pub resolved_tickets: usize,
    pub total_tickets: usize,
    pub link_states: Vec<LinkHealthState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandExecutionResult {
    pub ok: bool,
    pub output: Vec<String>,
    pub mutated_network: bool,
    pub clear_terminal: bool,
    pub new_cwd: Option<String>,
    pub open_editor_path: Option<String>,
    pub editor_content: Option<String>,
    pub editor_is_new: bool,
    pub packets: Vec<PacketResult>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum AssetCategory {
    Chassis,
    Motherboard,
    Ram,
    Cpu,
    Storage,
    Psu,
    Nic,
    Rack,
    Server,
    Switch,
    Router,
    Pc,
    Cable,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FormFactor {
    Atx,
    Matx,
    Rack1u,
    Rack2u,
    Embedded,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ChassisKind {
    DesktopTower,
    RackServer,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CpuSocket {
    Lga1200,
    Am4,
    Sp3,
    Embedded,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RamType {
    Ddr4,
    Ddr4Ecc,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StorageInterface {
    SataHdd,
    SataSsd,
    M2Nvme,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PsuFormFactor {
    Atx,
    RackRedundant,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OsEdition {
    UbuntuDesktopLite,
    UbuntuServerLite,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OsIsoImage {
    pub id: String,
    pub name: String,
    pub edition: OsEdition,
    pub version: String,
    pub min_ram_mb: u32,
    pub min_storage_gb: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstalledOs {
    pub edition: OsEdition,
    pub version: String,
    pub hostname: String,
    pub mount_root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "component_type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ComponentSpec {
    Chassis {
        kind: ChassisKind,
        supported_form_factors: Vec<FormFactor>,
        psu_form_factor: PsuFormFactor,
        drive_bays_sata: u8,
        rack_units: Option<u8>,
    },
    Motherboard {
        form_factor: FormFactor,
        socket: CpuSocket,
        ram_type: RamType,
        ram_slots: u8,
        max_ram_mb: u32,
        pcie_slots: u8,
        sata_slots: u8,
        nvme_slots: u8,
        onboard_nics: u8,
        onboard_nic_speed_mbps: u32,
        tdp_watts: u16,
    },
    Cpu {
        socket: CpuSocket,
        cores: u8,
        mhz: u32,
        tdp_watts: u16,
        supports_ecc: bool,
    },
    Ram {
        ram_type: RamType,
        capacity_mb: u32,
        speed_mhz: u32,
        tdp_watts: u16,
    },
    Storage {
        interface: StorageInterface,
        capacity_gb: u32,
        read_mbps: u32,
        tdp_watts: u16,
    },
    Psu {
        watts: u16,
        form_factor: PsuFormFactor,
    },
    Nic {
        speed_mbps: u32,
        tdp_watts: u16,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AssetStatus {
    InStock,
    Installed,
    Retired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogItem {
    pub id: String,
    pub name: String,
    pub kind: AssetCategory,
    pub description: String,
    pub cost: u32,
    pub ram_delta_mb: Option<u32>,
    pub cpu_cores_set: Option<u8>,
    pub cpu_mhz_set: Option<u32>,
    pub nic_speed_mbps: Option<u32>,
    pub link_bandwidth_mbps: Option<u32>,
    pub hardware: Option<HardwareSpec>,
    #[serde(default)]
    pub component: Option<ComponentSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareCatalog {
    pub items: Vec<CatalogItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetRecord {
    pub id: String,
    pub catalog_id: String,
    pub name: String,
    pub category: AssetCategory,
    pub specs_summary: String,
    pub cost: u32,
    pub status: AssetStatus,
    pub assigned_node_id: Option<String>,
    pub assigned_node_name: Option<String>,
    pub purchased_at: String,
    pub installed_at: Option<String>,
    pub ram_delta_mb: Option<u32>,
    pub cpu_cores_set: Option<u8>,
    pub cpu_mhz_set: Option<u32>,
    pub nic_speed_mbps: Option<u32>,
    pub link_bandwidth_mbps: Option<u32>,
    pub hardware: Option<HardwareSpec>,
    #[serde(default)]
    pub component: Option<ComponentSpec>,
}
