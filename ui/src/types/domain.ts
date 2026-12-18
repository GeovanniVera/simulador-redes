/** Pure UI/View DTO types received from the Rust backend (no simulation logic). */

export type NodeType = 'ISP' | 'ROUTER' | 'SWITCH' | 'PC' | 'SERVER';
export type NodeStatus = 'ONLINE' | 'ERROR' | 'OFFLINE';

export interface HardwareSpec {
  cpu_cores: number;
  cpu_mhz: number;
  ram_mb: number;
  base_os_ram_mb: number;
  nic_slots: number;
  cost: number;
}

export interface HardwareTelemetry {
  used_ram_mb: number;
  total_ram_mb: number;
  cpu_load_pct: number;
  used_nic_slots: number;
  total_nic_slots: number;
  ram_exhausted: boolean;
  cpu_saturated: boolean;
}

export interface Service {
  id: string;
  name: string;
  port: number;
  protocol: 'TCP' | 'UDP';
  enabled: boolean;
  ram_mb?: number;
  cpu_load?: number;
}

export interface NetworkNode {
  id: string;
  hostname: string;
  name: string;
  type: NodeType;
  x: number;
  y: number;
  rackId?: string | null;
  rackU?: number | null;
  ip: string | null;
  subnetMask: string | null;
  gateway: string | null;
  dns: string | null;
  services: Service[];
  blockedPorts: number[];
  employeeId: string | null;
  status: NodeStatus;
  description?: string;
  hardware?: HardwareSpec;
  telemetry?: HardwareTelemetry;
  hardwareBuild?: NodeHardwareBuild | null;
  bios?: BiosState | null;
}

export interface NetworkLink {
  id: string;
  name: string;
  from: string;
  to: string;
  bandwidthMbps: number;
  trafficMbps?: number;
  baseLatencyMs: number;
  connected: boolean;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  department: string;
  nodeId: string;
}

export interface PacketResult {
  ok: boolean;
  status: 'OK' | 'SATURATED' | 'ERROR';
  errorCode?: string;
  reason: string;
  latencyMs: number;
  ttl?: number;
  maxUtilization?: number;
  path: string[];
  linkIds: string[];
  sourceId: string;
  targetId: string | null;
  targetIp: string;
  port: number | null;
  timestamp: number;
}

export interface TicketValidationResult {
  passed: boolean;
  message: string;
  checkedAt: number;
  packetResult?: PacketResult;
}

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

export interface TicketManualRef {
  code: string;
  label: string;
  moduleId: string;
  topicId: string;
}

export interface Ticket {
  id: string;
  title: string;
  requester: string;
  origin: string;
  category: string;
  status: TicketStatus;
  summary: string;
  description: string;
  requirements: string[];
  reward: number;
  manualRef?: string;
  manualRefs?: TicketManualRef[];
  lastValidation?: TicketValidationResult;
}

export interface NetworkHealthSnapshot {
  onlineNodes: number;
  errorNodes: number;
  offlineNodes: number;
  disconnectedLinks: number;
  saturatedLinks: number;
  alertCount: number;
  resolvedTickets: number;
  totalTickets: number;
  linkStates: Record<string, 'OK' | 'SATURATED' | 'ERROR' | 'DISCONNECTED'>;
}

export interface NetworkLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERR';
  source: string;
  message: string;
}

export function formatPromptPath(cwd: string): string {
  if (cwd === '/root') return '~';
  if (cwd.startsWith('/root/')) return `~/${cwd.slice('/root/'.length)}`;
  return cwd;
}

export type AssetCategory =
  | 'CHASSIS'
  | 'MOTHERBOARD'
  | 'RAM'
  | 'CPU'
  | 'STORAGE'
  | 'PSU'
  | 'NIC'
  | 'RACK'
  | 'SERVER'
  | 'SWITCH'
  | 'ROUTER'
  | 'PC'
  | 'CABLE';

export interface InstalledComponent {
  asset_id: string;
  catalog_id: string;
  name: string;
  spec: Record<string, unknown>;
}

export interface InstalledOs {
  edition: 'UBUNTU_DESKTOP_LITE' | 'UBUNTU_SERVER_LITE';
  version: string;
  hostname: string;
  mount_root: string;
}

export interface InstalledStorage {
  component: InstalledComponent;
  interface: 'SATA_HDD' | 'SATA_SSD' | 'M2_NVME';
  capacity_gb: number;
  read_mbps: number;
  tdp_watts: number;
  installed_os: InstalledOs | null;
}

export interface StorageSlotEntry {
  slot_name: string;
  accepted_interface: 'SATA' | 'M2_NVME';
  drive: InstalledStorage | null;
}

export interface NodeHardwareBuild {
  chassis: InstalledComponent | null;
  motherboard: InstalledComponent | null;
  psu: InstalledComponent | null;
  cpu: InstalledComponent | null;
  ram_slots: Array<InstalledComponent | null>;
  storage_slots: StorageSlotEntry[];
  pcie_nics: Array<InstalledComponent | null>;
}

export interface PostErrorCode {
  code: string;
  required_w?: number;
  available_w?: number;
}

export interface OsIsoImage {
  id: string;
  name: string;
  edition: 'UBUNTU_DESKTOP_LITE' | 'UBUNTU_SERVER_LITE';
  version: string;
  min_ram_mb: number;
  min_storage_gb: number;
}

export interface BiosState {
  power_on: boolean;
  post_passed: boolean;
  post_errors: PostErrorCode[];
  mounted_iso: OsIsoImage | null;
  boot_order: string[];
  booted_os: InstalledOs | null;
}

export interface ServerRack {
  id: string;
  name: string;
  units: number;
  asset_id: string | null;
}

export interface WorkbenchBuild {
  id: string;
  name: string;
  target_type: NodeType;
  build: NodeHardwareBuild;
  total_cost: number;
}

export type AssetStatus = 'IN_STOCK' | 'INSTALLED' | 'RETIRED';

export interface CatalogItem {
  id: string;
  name: string;
  kind: AssetCategory;
  description: string;
  cost: number;
  ram_delta_mb?: number | null;
  cpu_cores_set?: number | null;
  cpu_mhz_set?: number | null;
  nic_speed_mbps?: number | null;
  link_bandwidth_mbps?: number | null;
  hardware?: HardwareSpec | null;
}

export interface AssetRecord {
  id: string;
  catalog_id: string;
  name: string;
  category: AssetCategory;
  specs_summary: string;
  cost: number;
  status: AssetStatus;
  assigned_node_id: string | null;
  assigned_node_name: string | null;
  purchased_at: string;
  installed_at: string | null;
}
