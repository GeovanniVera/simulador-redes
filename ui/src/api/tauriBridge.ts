import { invoke } from '@tauri-apps/api/core';
import type { ManualModule } from '../data/manual';
import type {
  AssetRecord,
  BiosState,
  CatalogItem,
  Employee,
  HardwareSpec,
  HardwareTelemetry,
  NetworkHealthSnapshot,
  NetworkLink,
  NetworkNode,
  NodeHardwareBuild,
  NodeStatus,
  NodeType,
  OsIsoImage,
  PacketResult,
  ServerRack,
  Service,
  Ticket,
  TicketStatus,
  TicketValidationResult,
  WorkbenchBuild,
} from '../types/domain';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface UserProfileDto {
  id: string;
  username: string;
  display_name: string;
  theme: string;
  created_at: string;
}

export interface SaveSlotSummaryDto {
  id: string;
  user_id: string;
  mission_id: string;
  slot_name: string;
  updated_at: string;
}

export interface BackendCommandResult {
  ok: boolean;
  output: string[];
  mutated_network: boolean;
  clear_terminal: boolean;
  new_cwd: string | null;
  open_editor_path: string | null;
  editor_content: string | null;
  editor_is_new: boolean;
  packets: RawPacket[];
}

interface RawInterface {
  ip: string | null;
  subnet_mask: string | null;
}

interface RawRoute {
  destination: string;
  gateway: string;
}

interface RawFirewallRule {
  port: number;
  action: 'ALLOW' | 'DENY';
}

interface RawNodeView {
  id: string;
  hostname: string;
  name: string;
  type: NodeType;
  x: number;
  y: number;
  rack_id?: string | null;
  rack_u?: number | null;
  hardware: HardwareSpec;
  telemetry: HardwareTelemetry;
  interfaces: RawInterface[];
  routes: RawRoute[];
  firewall_rules: RawFirewallRule[];
  dns: string | null;
  services: Service[];
  employee_id: string | null;
  status: NodeStatus;
  description?: string | null;
  hardware_build?: NodeHardwareBuild | null;
  bios?: BiosState | null;
}

interface RawLink {
  id: string;
  name: string;
  from: string;
  to: string;
  bandwidth_mbps: number;
  traffic_mbps: number;
  base_latency_ms: number;
  connected: boolean;
}

interface RawEmployee {
  id: string;
  name: string;
  role: string;
  department: string;
  node_id: string;
}

interface RawPacket {
  ok: boolean;
  status: 'OK' | 'SATURATED' | 'ERROR';
  error_code?: string | null;
  reason: string;
  latency_ms: number;
  ttl?: number | null;
  max_utilization?: number | null;
  path: string[];
  link_ids: string[];
  source_id: string;
  target_id: string | null;
  target_ip: string;
  port: number | null;
  timestamp: number;
}

interface RawTicketValidation {
  passed: boolean;
  message: string;
  checked_at: number;
  packet_result?: RawPacket | null;
}

interface RawTicket {
  id: string;
  title: string;
  requester: string;
  category: string;
  status: TicketStatus;
  description: string;
  requirements: string[];
  reward: number;
  last_validation?: RawTicketValidation | null;
}

interface RawHealth {
  online_nodes: number;
  error_nodes: number;
  offline_nodes: number;
  disconnected_links: number;
  saturated_links: number;
  resolved_tickets: number;
  total_tickets: number;
  link_states: Array<{
    link_id: string;
    utilization: number;
    status: 'OK' | 'SATURATED' | 'DISCONNECTED';
  }>;
}

interface RawSimulationSnapshot {
  nodes: RawNodeView[];
  links: RawLink[];
  employees: RawEmployee[];
  tickets: RawTicket[];
  assets: AssetRecord[];
  workbench_builds?: WorkbenchBuild[];
  racks?: ServerRack[];
  health: RawHealth;
  budget: number;
}

export interface MappedSimulationState {
  nodes: NetworkNode[];
  links: NetworkLink[];
  employees: Employee[];
  tickets: Ticket[];
  assets: AssetRecord[];
  workbenchBuilds: WorkbenchBuild[];
  racks: ServerRack[];
  health: NetworkHealthSnapshot;
  budget: number;
}

export function mapPacket(raw: RawPacket): PacketResult {
  return {
    ok: raw.ok,
    status: raw.status,
    errorCode: raw.error_code ?? undefined,
    reason: raw.reason,
    latencyMs: raw.latency_ms,
    ttl: raw.ttl ?? undefined,
    maxUtilization: raw.max_utilization ?? undefined,
    path: raw.path,
    linkIds: raw.link_ids,
    sourceId: raw.source_id,
    targetId: raw.target_id,
    targetIp: raw.target_ip,
    port: raw.port,
    timestamp: raw.timestamp,
  };
}

function mapSnapshot(raw: RawSimulationSnapshot): MappedSimulationState {
  const nodes: NetworkNode[] = raw.nodes.map((n) => {
    const primary = n.interfaces[0];
    const defaultRoute = n.routes.find(
      (r) => r.destination === '0.0.0.0/0' || r.destination === 'default',
    );
    return {
      id: n.id,
      hostname: n.hostname,
      name: n.name,
      type: n.type,
      x: n.x,
      y: n.y,
      rackId: n.rack_id ?? (typeof n.rack_u === 'number' ? 'rack-01' : null),
      rackU: n.rack_u ?? null,
      ip: primary?.ip ?? null,
      subnetMask: primary?.subnet_mask ?? null,
      gateway: defaultRoute?.gateway ?? null,
      dns: n.dns,
      services: n.services,
      blockedPorts: n.firewall_rules.filter((r) => r.action === 'DENY').map((r) => r.port),
      employeeId: n.employee_id,
      status: n.status,
      description: n.description ?? undefined,
      hardware: n.hardware,
      telemetry: n.telemetry,
      hardwareBuild: n.hardware_build ?? null,
      bios: n.bios ?? null,
    };
  });

  const links: NetworkLink[] = raw.links.map((l) => ({
    id: l.id,
    name: l.name,
    from: l.from,
    to: l.to,
    bandwidthMbps: l.bandwidth_mbps,
    trafficMbps: l.traffic_mbps,
    baseLatencyMs: l.base_latency_ms,
    connected: l.connected,
  }));

  const employees: Employee[] = raw.employees.map((e) => ({
    id: e.id,
    name: e.name,
    role: e.role,
    department: e.department,
    nodeId: e.node_id,
  }));

  const tickets: Ticket[] = raw.tickets.map((t) => ({
    id: t.id,
    title: t.title,
    requester: t.requester,
    origin: t.requester,
    category: t.category,
    status: t.status,
    summary: t.description,
    description: t.description,
    requirements: t.requirements,
    reward: t.reward,
    lastValidation: t.last_validation
      ? {
          passed: t.last_validation.passed,
          message: t.last_validation.message,
          checkedAt: t.last_validation.checked_at,
          packetResult: t.last_validation.packet_result
            ? mapPacket(t.last_validation.packet_result)
            : undefined,
        }
      : undefined,
  }));

  const linkStates: Record<string, 'OK' | 'SATURATED' | 'ERROR' | 'DISCONNECTED'> = {};
  for (const ls of raw.health.link_states) {
    linkStates[ls.link_id] = ls.status;
  }

  const health: NetworkHealthSnapshot = {
    onlineNodes: raw.health.online_nodes,
    errorNodes: raw.health.error_nodes,
    offlineNodes: raw.health.offline_nodes,
    disconnectedLinks: raw.health.disconnected_links,
    saturatedLinks: raw.health.saturated_links,
    alertCount:
      raw.health.error_nodes +
      raw.health.offline_nodes +
      raw.health.disconnected_links +
      raw.health.saturated_links,
    resolvedTickets: raw.health.resolved_tickets,
    totalTickets: raw.health.total_tickets,
    linkStates,
  };

  return {
    nodes,
    links,
    employees,
    tickets,
    assets: raw.assets ?? [],
    workbenchBuilds: raw.workbench_builds ?? [],
    racks: raw.racks ?? [{ id: 'rack-01', name: 'Rack Principal 12U', units: 12, asset_id: null }],
    health,
    budget: raw.budget,
  };
}

export const tauriApi = {
  healthCheck: () => invoke<string>('health_check'),
  getSimulationState: async (): Promise<MappedSimulationState> => {
    const raw = await invoke<RawSimulationSnapshot>('get_simulation_state');
    return mapSnapshot(raw);
  },
  runTerminalCommand: async (nodeId: string, command: string, cwd: string) => {
    const res = await invoke<{ result: BackendCommandResult; state: RawSimulationSnapshot }>(
      'run_terminal_command',
      { nodeId, command, cwd },
    );
    return {
      result: res.result,
      state: mapSnapshot(res.state),
    };
  },
  saveVfsFile: (nodeId: string, path: string, content: string) =>
    invoke<number>('save_vfs_file', { nodeId, path, content }),
  validateTicket: async (
    ticketId: string,
  ): Promise<{ validation: TicketValidationResult; state: MappedSimulationState }> => {
    const res = await invoke<{
      validation: RawTicketValidation;
      state: RawSimulationSnapshot;
    }>('validate_ticket', { ticketId });
    return {
      validation: {
        passed: res.validation.passed,
        message: res.validation.message,
        checkedAt: res.validation.checked_at,
        packetResult: res.validation.packet_result
          ? mapPacket(res.validation.packet_result)
          : undefined,
      },
      state: mapSnapshot(res.state),
    };
  },
  toggleService: async (nodeId: string, serviceId: string, enabled: boolean) => {
    const raw = await invoke<RawSimulationSnapshot>('toggle_service', {
      nodeId,
      serviceId,
      enabled,
    });
    return mapSnapshot(raw);
  },
  resetScenario: async () => {
    const raw = await invoke<RawSimulationSnapshot>('reset_scenario');
    return mapSnapshot(raw);
  },
  listUsers: () => invoke<UserProfileDto[]>('list_users'),
  getSessionUser: () => invoke<UserProfileDto | null>('get_session_user'),
  registerUser: async (username: string, displayName: string, password: string) => {
    const res = await invoke<{
      user: UserProfileDto;
      state: RawSimulationSnapshot;
      read_manual_topics: string[];
    }>('register_user', { username, displayName, password });
    return {
      user: res.user,
      state: mapSnapshot(res.state),
      readManualTopics: res.read_manual_topics,
    };
  },
  loginUser: async (username: string, password: string) => {
    const res = await invoke<{
      user: UserProfileDto;
      state: RawSimulationSnapshot;
      read_manual_topics: string[];
    }>('login_user', { username, password });
    return {
      user: res.user,
      state: mapSnapshot(res.state),
      readManualTopics: res.read_manual_topics,
    };
  },
  logoutUser: () => invoke<void>('logout_user'),
  listSaveSlots: (userId: string) =>
    invoke<SaveSlotSummaryDto[]>('list_save_slots', { userId }),
  loadSaveSlot: async (userId: string, missionId: string, slotName: string) => {
    const res = await invoke<{
      user: UserProfileDto;
      state: RawSimulationSnapshot;
      read_manual_topics: string[];
    }>('load_save_slot', { userId, missionId, slotName });
    return {
      user: res.user,
      state: mapSnapshot(res.state),
      readManualTopics: res.read_manual_topics,
    };
  },
  saveNamedSlot: (slotName: string) =>
    invoke<SaveSlotSummaryDto>('save_named_slot', { slotName }),
  deleteSaveSlot: (slotId: string) =>
    invoke<boolean>('delete_save_slot', { slotId }),
  exitApp: () => invoke<void>('exit_app'),
  setUserTheme: (theme: string) => invoke<void>('set_user_theme', { theme }),
  getReadManualTopics: (userId: string) =>
    invoke<string[]>('get_read_manual_topics', { userId }),
  markManualTopicRead: (userId: string, topicId: string, read: boolean) =>
    invoke<void>('mark_manual_topic_read', { userId, topicId, read }),
  getManualModules: () => invoke<ManualModule[]>('get_manual_modules'),
  getHardwareCatalog: () => invoke<CatalogItem[]>('get_hardware_catalog'),
  buyCatalogItem: async (catalogId: string, dateLabel: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'buy_catalog_item',
      { catalogId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  installAsset: async (assetId: string, nodeId: string, dateLabel: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'install_asset',
      { assetId, nodeId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  uninstallAsset: async (assetId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'uninstall_asset',
      { assetId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  mountRackAsset: async (assetId: string, rackU: number, dateLabel: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'mount_rack_asset',
      { assetId, rackU, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  connectCableAsset: async (
    assetId: string,
    fromNodeId: string,
    toNodeId: string,
    dateLabel: string,
  ) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'connect_cable_asset',
      { assetId, fromNodeId, toNodeId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  disconnectLink: async (linkId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'disconnect_link',
      { linkId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  moveNode: (nodeId: string, x: number, y: number) =>
    invoke<void>('move_node', { nodeId, x, y }),
  getOsIsos: () => invoke<OsIsoImage[]>('get_os_isos'),
  createNodeFromChassis: async (
    assetId: string,
    rackU: number | null,
    dateLabel: string,
  ) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'create_node_from_chassis',
      { assetId, rackU, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  installComponentOnNode: async (
    assetId: string,
    targetNodeId: string,
    dateLabel: string,
  ) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'install_component_on_node',
      { assetId, targetNodeId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  powerOnNodeBios: async (nodeId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'power_on_node_bios',
      { nodeId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  powerOffNode: async (nodeId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'power_off_node',
      { nodeId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  unmountRackNode: async (nodeId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'unmount_rack_node',
      { nodeId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  mountIsoOnNode: async (nodeId: string, isoId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'mount_iso_on_node',
      { nodeId, isoId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  installOsOnNode: async (nodeId: string, slotName: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'install_os_on_node',
      { nodeId, slotName },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  startWorkbenchBuild: async (chassisAssetId: string, dateLabel: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'start_workbench_build',
      { chassisAssetId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  installComponentOnWorkbench: async (
    assetId: string,
    workbenchId: string,
    dateLabel: string,
  ) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'install_component_on_workbench',
      { assetId, workbenchId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  removeComponentFromWorkbench: async (workbenchId: string, slotKey: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'remove_component_from_workbench',
      { workbenchId, slotKey },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  deployWorkbenchToNetwork: async (
    workbenchId: string,
    rackId: string | null,
    rackU: number | null,
    dateLabel: string,
  ) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'deploy_workbench_to_network',
      { workbenchId, rackId, rackU, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  addRackFromAsset: async (assetId: string, dateLabel: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'add_rack_from_asset',
      { assetId, dateLabel },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
  removeRack: async (rackId: string) => {
    const res = await invoke<{ message: string; state: RawSimulationSnapshot }>(
      'remove_rack',
      { rackId },
    );
    return { message: res.message, state: mapSnapshot(res.state) };
  },
};
