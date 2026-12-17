/** Pure domain types for the SysAdmin OS network simulation engine. */

export type NodeType = 'ISP' | 'ROUTER' | 'SWITCH' | 'PC' | 'SERVER';

export type NodeStatus = 'ONLINE' | 'ERROR' | 'OFFLINE';

export interface Service {
  id: string;
  name: string;
  port: number;
  protocol: 'TCP' | 'UDP';
  enabled: boolean;
}

export interface NetworkNode {
  id: string;
  hostname: string;
  name: string;
  type: NodeType;
  /** Fixed SVG X coordinate in viewBox units. */
  x: number;
  /** Fixed SVG Y coordinate in viewBox units. */
  y: number;
  /** IPv4 address, or null for pure Layer 2 devices such as switches. */
  ip: string | null;
  /** Dotted-quad subnet mask, e.g. "255.255.255.0". */
  subnetMask: string | null;
  /** Default gateway IPv4 address. */
  gateway: string | null;
  /** Primary DNS IPv4 address. */
  dns: string | null;
  /** Active/configured services hosted on this node. */
  services: Service[];
  /** TCP/UDP ports blocked by this node's firewall. */
  blockedPorts: number[];
  /** Assigned employee ID, if any. */
  employeeId: string | null;
  /** Current computed operational state. */
  status: NodeStatus;
  /** Optional descriptive role/note. */
  description?: string;
}

export interface NetworkLink {
  id: string;
  name: string;
  from: string;
  to: string;
  /** Link capacity in Mbps. */
  bandwidthMbps: number;
  /** Current background + active traffic load in Mbps (used for saturation & packet loss). */
  trafficMbps?: number;
  /** Base one-way / hop latency contribution in ms. */
  baseLatencyMs: number;
  /** Whether the cable is physically connected. */
  connected: boolean;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  department: string;
  nodeId: string;
}

export interface TicketValidationRule {
  type: 'REACHABILITY';
  sourceNodeId: string;
  targetNodeId: string;
  port: number;
  requireServiceEnabled?: boolean;
}

export type SimulationErrorCode =
  | 'INVALID_SOURCE'
  | 'INVALID_IP'
  | 'INVALID_SUBNET_MASK'
  | 'INVALID_GATEWAY'
  | 'NO_GATEWAY'
  | 'GATEWAY_UNREACHABLE'
  | 'IP_CONFLICT'
  | 'HOST_UNREACHABLE'
  | 'NO_PHYSICAL_ROUTE'
  | 'LINK_DISCONNECTED'
  | 'PORT_BLOCKED'
  | 'SERVICE_DOWN'
  | 'PACKET_LOST'
  | 'DNS_NO_SERVER'
  | 'DNS_UNREACHABLE'
  | 'DNS_NXDOMAIN';

export interface PacketResult {
  ok: boolean;
  status: 'OK' | 'SATURATED' | 'ERROR';
  errorCode?: SimulationErrorCode;
  reason: string;
  latencyMs: number;
  /** TTL value reported in Linux ICMP replies (e.g. 64). */
  ttl?: number;
  /** Peak link utilization (0..2+) along the path. */
  maxUtilization?: number;
  /** Ordered node IDs traversed by the packet. */
  path: string[];
  /** Ordered link IDs traversed by the packet. */
  linkIds: string[];
  sourceId: string;
  targetId: string | null;
  targetIp: string;
  port: number | null;
  timestamp: number;
}

export interface DnsResolutionResult {
  ok: boolean;
  query: string;
  resolvedIp: string | null;
  source: 'IP' | 'HOSTS' | 'DNS' | 'NONE';
  dnsServerIp?: string;
  dnsLatencyMs?: number;
  dnsPacket?: PacketResult;
  errorCode?: SimulationErrorCode;
  reason?: string;
}

export interface PingSessionPlan {
  targetRaw: string;
  resolvedIp: string;
  resolution: DnsResolutionResult;
  count: number;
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
  origin: string;
  title: string;
  summary: string;
  requirements: string[];
  status: TicketStatus;
  reward: number;
  manualRef?: string;
  manualRefs?: TicketManualRef[];
  validation: TicketValidationRule;
  lastValidation?: TicketValidationResult;
}

export interface NetworkLogEntry {
  id: string;
  timestamp: number;
  level: 'OK' | 'ERR' | 'WARN' | 'INFO';
  sourceId?: string;
  targetId?: string;
  message: string;
}

export type LinkHealthState = 'OK' | 'SATURATED' | 'ERROR' | 'DISCONNECTED';

export interface NetworkHealthSnapshot {
  overallOk: boolean;
  alertCount: number;
  nodeStatuses: Record<string, NodeStatus>;
  linkStates: Record<string, LinkHealthState>;
  primaryCheck: PacketResult;
}

export interface EditorLaunchRequest {
  path: string;
  content: string;
  isNewFile: boolean;
}

export interface CommandExecutionResult {
  output: string[];
  ok: boolean;
  mutatedNetwork: boolean;
  clearScreen?: boolean;
  nextCwd?: string;
  openEditor?: EditorLaunchRequest;
  packetResult?: PacketResult;
  dnsPacket?: PacketResult;
  pingPlan?: PingSessionPlan;
  logEntry?: Omit<NetworkLogEntry, 'id'>;
}
