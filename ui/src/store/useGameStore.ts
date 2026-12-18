import { create } from 'zustand';
import {
  isTauriRuntime,
  mapPacket,
  tauriApi,
  type SaveSlotSummaryDto,
  type UserProfileDto,
} from '../api/tauriBridge';
import { MANUAL_MODULES, type ManualModule } from '../data/manual';
import type {
  AssetRecord,
  CatalogItem,
  Employee,
  NetworkHealthSnapshot,
  NetworkLink,
  NetworkLogEntry,
  NetworkNode,
  OsIsoImage,
  PacketResult,
  ServerRack,
  Ticket,
  TicketValidationResult,
  WorkbenchBuild,
} from '../types/domain';

export type WorkspaceId = 1 | 2 | 3;
export type FloorId = 'basement' | 'main-company' | 'floor-2';
export type SingletonWindowId = 'browser' | 'topology' | 'directory' | 'itroom';
export type TerminalWindowId = `terminal:${string}`;
export type WindowId = SingletonWindowId | TerminalWindowId;
export type BrowserTab = 'home' | 'tickets' | 'store' | 'inventory' | 'directory' | 'services';
export type TopologyLayer = 'topology' | 'traffic' | 'patchpanel' | 'physical';
export type ThemeId = 'studio' | 'paper';

export function getWindowWorkspace(id: WindowId): WorkspaceId {
  if (id === 'browser' || id === 'directory') return 2;
  if (id === 'itroom') return 3;
  return 1;
}

export function isTerminalWindowId(id: WindowId): id is TerminalWindowId {
  return id.startsWith('terminal:');
}

export function toTerminalWindowId(nodeId: string): TerminalWindowId {
  return `terminal:${nodeId}`;
}

export function getTerminalNodeId(id: TerminalWindowId): string {
  return id.slice('terminal:'.length);
}

export interface TerminalLine {
  id: string;
  kind: 'command' | 'output' | 'success' | 'error' | 'warn' | 'system';
  text: string;
}

export interface AnimatedPacket {
  id: string;
  kind: 'ICMP' | 'DNS';
  status: 'OK' | 'SATURATED' | 'LOSS' | 'ERROR';
  path: string[];
  roundTrip: boolean;
  createdAt: number;
  durationMs: number;
}

const packetCleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

let lineCounter = 1;
let logCounter = 1;
let packetCounter = 1;

function nextLineId(): string {
  lineCounter += 1;
  return `line-${lineCounter}`;
}

function nextLogId(): string {
  logCounter += 1;
  return `log-${logCounter}`;
}

function nextPacketId(): string {
  packetCounter += 1;
  return `pkt-${packetCounter}`;
}

function makeTerminalIntro(node: NetworkNode): TerminalLine[] {
  return [
    {
      id: nextLineId(),
      kind: 'system',
      text: `Sesión Ubuntu SSH conectada a ${node.name} (${node.hostname})`,
    },
    {
      id: nextLineId(),
      kind: 'output',
      text: 'Escribe "help" para ver los comandos disponibles (ip, netplan, ping, dig, free, lscpu, nano).',
    },
  ];
}

const EMPTY_HEALTH: NetworkHealthSnapshot = {
  onlineNodes: 0,
  errorNodes: 0,
  offlineNodes: 0,
  disconnectedLinks: 0,
  saturatedLinks: 0,
  alertCount: 0,
  resolvedTickets: 0,
  totalTickets: 0,
  linkStates: {},
};

interface GameState {
  backendConnected: boolean;
  users: UserProfileDto[];
  currentUser: UserProfileDto | null;
  activeUserId: string | null;
  authError: string | null;
  authLoading: boolean;

  nodes: NetworkNode[];
  links: NetworkLink[];
  employees: Employee[];
  tickets: Ticket[];
  assets: AssetRecord[];
  workbenchBuilds: WorkbenchBuild[];
  racks: ServerRack[];
  catalog: CatalogItem[];
  osIsos: OsIsoImage[];
  health: NetworkHealthSnapshot;
  logs: NetworkLogEntry[];
  activePackets: AnimatedPacket[];
  runningPingNodes: string[];

  budget: number;
  day: number;
  clockLabel: string;

  appMode: 'world' | 'os' | 'employee-pc';
  currentFloor: FloorId;
  activeEmployeeNodeId: string | null;
  worldIntroDone: boolean;
  worldPlayerPos: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' };
  worldObjectPositions: Record<string, { x: number; y: number }>;
  worldObjectTiers: Record<string, 1 | 2 | 3>;
  worldTileOverrides: Record<string, number>;
  worldCustomObjects: Array<{
    id: string;
    prefabId: string;
    spriteSrc: string;
    x: number;
    y: number;
    widthTiles?: number;
    heightTiles?: number;
    upgradable?: boolean;
    interactable?: {
      kind: 'sysadmin-os' | 'rack' | 'workbench' | 'warehouse' | 'employee-pc' | 'wall-jack' | 'stairs';
      label: string;
      targetId?: string;
    };
  }>;
  carryingWorkbenchId: string | null;

  activeWorkspace: WorkspaceId;
  openWindows: WindowId[];
  minimizedWindows: WindowId[];
  monocleWindow: WindowId | null;
  focusedWindow: WindowId | null;

  theme: ThemeId;
  manualDrawerOpen: boolean;
  manualModules: ManualModule[];
  manualModuleId: string;
  manualTopicId: string;
  readManualTopics: string[];

  browserTab: BrowserTab;
  topologyLayer: TopologyLayer;
  activeTerminalNodeId: string | null;
  terminalSessions: Record<string, TerminalLine[]>;
  terminalHistory: Record<string, string[]>;
  terminalCwd: Record<string, string>;
  terminalEditor: Record<
    string,
    { path: string; content: string; isNewFile: boolean } | null
  >;

  initBackend: () => Promise<void>;
  login: (username: string, password: string) => Promise<boolean>;
  register: (username: string, displayName: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  listSaveSlots: (userId: string) => Promise<SaveSlotSummaryDto[]>;
  loadSaveSlot: (userId: string, missionId: string, slotName: string) => Promise<boolean>;
  saveNamedSlot: (slotName: string) => Promise<{ ok: boolean; message: string; slot?: SaveSlotSummaryDto }>;
  deleteSaveSlot: (slotId: string) => Promise<{ ok: boolean; message: string }>;
  exitApp: () => Promise<{ ok: boolean; message?: string }>;
  clearAuthError: () => void;
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  openManualDrawer: (target?: { moduleId?: string; topicId?: string }) => void;
  closeManualDrawer: () => void;
  toggleManualDrawer: () => void;
  selectManualTopic: (moduleId: string, topicId: string) => void;
  toggleManualTopicRead: (topicId: string) => void;

  setAppMode: (mode: 'world' | 'os' | 'employee-pc') => void;
  setCurrentFloor: (floor: FloorId) => void;
  enterEmployeePc: (nodeId: string) => void;
  setWorldIntroDone: (done: boolean) => void;
  setWorldPlayerPos: (pos: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' }) => void;
  setCarryingWorkbenchId: (wbId: string | null) => void;
  setWorkspace: (ws: WorkspaceId) => void;
  switchWorkspace: (delta: -1 | 1) => void;
  openWindow: (id: WindowId) => void;
  closeWindow: (id: WindowId) => void;
  minimizeWindow: (id: WindowId) => void;
  toggleMonocleWindow: (id: WindowId) => void;
  moveWindow: (id: WindowId, direction: -1 | 1) => void;
  focusWindow: (id: WindowId) => void;

  setBrowserTab: (tab: BrowserTab) => void;
  setTopologyLayer: (layer: TopologyLayer) => void;
  openTerminalForNode: (nodeId: string) => void;
  runTerminalCommand: (nodeId: string, commandString: string) => Promise<void>;
  cancelTerminalPing: (nodeId: string) => void;
  cycleLinkCongestion: (linkId: string) => void;
  saveTerminalEditorFile: (
    nodeId: string,
    content: string,
  ) => Promise<{ ok: boolean; linesWritten: number }>;
  closeTerminalEditor: (nodeId: string) => void;
  validateTicket: (ticketId: string) => Promise<TicketValidationResult>;
  resetScenario: () => Promise<void>;
  buyCatalogItem: (catalogId: string) => Promise<{ ok: boolean; message: string }>;
  installAsset: (assetId: string, nodeId: string) => Promise<{ ok: boolean; message: string }>;
  uninstallAsset: (assetId: string) => Promise<{ ok: boolean; message: string }>;
  mountRackAsset: (assetId: string, rackU: number) => Promise<{ ok: boolean; message: string }>;
  connectCableAsset: (
    assetId: string,
    fromNodeId: string,
    toNodeId: string,
  ) => Promise<{ ok: boolean; message: string }>;
  disconnectLink: (linkId: string) => Promise<{ ok: boolean; message: string }>;
  setNodePositionLocal: (nodeId: string, x: number, y: number) => void;
  persistNodePosition: (nodeId: string, x: number, y: number) => Promise<void>;
  createNodeFromChassis: (
    assetId: string,
    rackU: number | null,
  ) => Promise<{ ok: boolean; message: string }>;
  installComponentOnNode: (
    assetId: string,
    targetNodeId: string,
  ) => Promise<{ ok: boolean; message: string }>;
  powerOnNodeBios: (nodeId: string) => Promise<{ ok: boolean; message: string }>;
  powerOffNode: (nodeId: string) => Promise<{ ok: boolean; message: string }>;
  unmountRackNode: (nodeId: string) => Promise<{ ok: boolean; message: string }>;
  mountIsoOnNode: (nodeId: string, isoId: string) => Promise<{ ok: boolean; message: string }>;
  installOsOnNode: (nodeId: string, slotName: string) => Promise<{ ok: boolean; message: string }>;
  startWorkbenchBuild: (chassisAssetId: string) => Promise<{ ok: boolean; message: string }>;
  installComponentOnWorkbench: (
    assetId: string,
    workbenchId: string,
  ) => Promise<{ ok: boolean; message: string }>;
  removeComponentFromWorkbench: (
    workbenchId: string,
    slotKey: string,
  ) => Promise<{ ok: boolean; message: string }>;
  deployWorkbenchToNetwork: (
    workbenchId: string,
    rackId: string | null,
    rackU: number | null,
  ) => Promise<{ ok: boolean; message: string }>;
  addRackFromAsset: (assetId: string) => Promise<{ ok: boolean; message: string }>;
  removeRack: (rackId: string) => Promise<{ ok: boolean; message: string }>;
  setWorldObjectPosition: (objectId: string, x: number, y: number) => void;
  upgradeWorldObject: (objectId: string, cost: number) => { ok: boolean; message: string };
  setWorldTiles: (updates: Record<string, number>) => void;
  addWorldCustomObject: (obj: GameState['worldCustomObjects'][number]) => void;
  removeWorldCustomObject: (objectId: string) => void;
  toggleService: (
    nodeId: string,
    serviceId: string,
    enabled: boolean,
  ) => Promise<{ ok: boolean; message: string }>;
}

function enqueuePacketAnimation(
  packet: PacketResult,
  set: (fn: (s: GameState) => Partial<GameState>) => void,
) {
  if (!packet.path || packet.path.length < 2) return;
  const id = nextPacketId();
  const durationMs = Math.min(2000, Math.max(550, Math.round(packet.latencyMs * 18)));
  const animated: AnimatedPacket = {
    id,
    kind: packet.port === 53 ? 'DNS' : 'ICMP',
    status: !packet.ok
      ? packet.errorCode === 'PACKET_LOST'
        ? 'LOSS'
        : 'ERROR'
      : packet.status === 'SATURATED'
        ? 'SATURATED'
        : 'OK',
    path: packet.path,
    roundTrip: packet.ok,
    createdAt: Date.now(),
    durationMs,
  };

  set((s) => ({ activePackets: [...s.activePackets, animated] }));

  const timer = setTimeout(() => {
    packetCleanupTimers.delete(id);
    set((s) => ({
      activePackets: s.activePackets.filter((p) => p.id !== id),
    }));
  }, durationMs + 150);
  packetCleanupTimers.set(id, timer);
}

export const useGameStore = create<GameState>((set, get) => ({
  backendConnected: false,
  users: [],
  currentUser: null,
  activeUserId: null,
  authError: null,
  authLoading: false,
  appMode: 'world',
  currentFloor: 'main-company',
  activeEmployeeNodeId: null,
  worldIntroDone: false,
  worldPlayerPos: { x: 13, y: 17, dir: 'up' },
  worldObjectPositions: {},
  worldObjectTiers: {},
  worldTileOverrides: {},
  worldCustomObjects: [],
  carryingWorkbenchId: null,

  nodes: [],
  links: [],
  employees: [],
  tickets: [],
  assets: [],
  workbenchBuilds: [],
  racks: [{ id: 'rack-01', name: 'Rack Principal 12U', units: 12, asset_id: null }],
  catalog: [],
  osIsos: [],
  health: EMPTY_HEALTH,
  logs: [],
  activePackets: [],
  runningPingNodes: [],

  budget: 2500,
  day: 1,
  clockLabel: '09:00',

  activeWorkspace: 1,
  openWindows: ['topology', 'browser'],
  minimizedWindows: [],
  monocleWindow: null,
  focusedWindow: 'topology',

  theme: 'studio',
  manualDrawerOpen: false,
  manualModules: MANUAL_MODULES,
  manualModuleId: MANUAL_MODULES[0]?.id ?? 'mod-induccion',
  manualTopicId: MANUAL_MODULES[0]?.topics[0]?.id ?? 'rh-01',
  readManualTopics: [],

  browserTab: 'home',
  topologyLayer: 'topology',
  activeTerminalNodeId: null,
  terminalSessions: {},
  terminalHistory: {},
  terminalCwd: {},
  terminalEditor: {},

  initBackend: async () => {
    if (!isTauriRuntime()) {
      set((s) => ({
        backendConnected: false,
        logs: [
          ...s.logs,
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'WARN',
            source: 'UI',
            message: 'Ejecutando fuera de Tauri. Usa "cargo tauri dev" en core/ para conectar el backend Rust.',
          },
        ],
      }));
      return;
    }

    try {
      const [users, sessionUser, mdModules, catalog, osIsos] = await Promise.all([
        tauriApi.listUsers(),
        tauriApi.getSessionUser(),
        tauriApi.getManualModules(),
        tauriApi.getHardwareCatalog(),
        tauriApi.getOsIsos(),
      ]);

      const modules = mdModules.length > 0 ? mdModules : MANUAL_MODULES;

      if (sessionUser) {
        const [simState, readTopics] = await Promise.all([
          tauriApi.getSimulationState(),
          tauriApi.getReadManualTopics(sessionUser.id),
        ]);
        set({
          backendConnected: true,
          users,
          catalog,
          osIsos,
          currentUser: sessionUser,
          activeUserId: sessionUser.id,
          theme: sessionUser.theme === 'paper' ? 'paper' : 'studio',
          nodes: simState.nodes,
          links: simState.links,
          employees: simState.employees,
          tickets: simState.tickets,
          assets: simState.assets,
          workbenchBuilds: simState.workbenchBuilds,
          racks: simState.racks,
          health: simState.health,
          budget: simState.budget,
          readManualTopics: readTopics,
          manualModules: modules,
          manualModuleId: modules[0]?.id ?? 'mod-induccion',
          manualTopicId: modules[0]?.topics[0]?.id ?? 'rh-01',
        });
      } else {
        set({
          backendConnected: true,
          users,
          catalog,
          osIsos,
          currentUser: null,
          activeUserId: null,
          manualModules: modules,
          manualModuleId: modules[0]?.id ?? 'mod-induccion',
          manualTopicId: modules[0]?.topics[0]?.id ?? 'rh-01',
        });
      }
    } catch (err) {
      set((s) => ({
        backendConnected: false,
        logs: [
          ...s.logs,
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'ERR',
            source: 'CORE',
            message: `Error conectando con backend Tauri: ${String(err)}`,
          },
        ],
      }));
    }
  },

  clearAuthError: () => set({ authError: null }),

  login: async (username, password) => {
    set({ authLoading: true, authError: null });
    try {
      const payload = await tauriApi.loginUser(username, password);
      const users = await tauriApi.listUsers();
      set({
        authLoading: false,
        appMode: 'world',
        currentFloor: 'main-company',
        activeEmployeeNodeId: null,
        worldIntroDone: false,
        worldPlayerPos: { x: 13, y: 17, dir: 'up' },
        worldObjectPositions: {},
        worldObjectTiers: {},
        worldTileOverrides: {},
        worldCustomObjects: [],
        carryingWorkbenchId: null,
        authError: null,
        users,
        currentUser: payload.user,
        activeUserId: payload.user.id,
        theme: payload.user.theme === 'paper' ? 'paper' : 'studio',
        nodes: payload.state.nodes,
        links: payload.state.links,
        employees: payload.state.employees,
        tickets: payload.state.tickets,
        assets: payload.state.assets,
        workbenchBuilds: payload.state.workbenchBuilds,
        racks: payload.state.racks,
        health: payload.state.health,
        budget: payload.state.budget,
        readManualTopics: payload.readManualTopics,
        terminalSessions: {},
        terminalHistory: {},
        terminalCwd: {},
        terminalEditor: {},
        activePackets: [],
        logs: [
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'SUCCESS',
            source: 'CORE',
            message: `Sesión iniciada como ${payload.user.display_name}.`,
          },
        ],
      });
      return true;
    } catch (err) {
      set({ authLoading: false, authError: String(err) });
      return false;
    }
  },

  register: async (username, displayName, password) => {
    set({ authLoading: true, authError: null });
    if (!isTauriRuntime()) {
      const cleanUser = username.trim().toLowerCase() || 'sysadmin';
      const cleanName = displayName.trim() || cleanUser;
      const guestUser: UserProfileDto = {
        id: `local-${Date.now()}`,
        username: cleanUser,
        display_name: cleanName,
        theme: 'studio',
        created_at: new Date().toISOString(),
      };
      set((s) => ({
        authLoading: false,
        authError: null,
        appMode: 'world',
        currentFloor: 'main-company',
        activeEmployeeNodeId: null,
        worldIntroDone: false,
        worldPlayerPos: { x: 13, y: 17, dir: 'up' },
        carryingWorkbenchId: null,
        users: [...s.users, guestUser],
        currentUser: guestUser,
        activeUserId: guestUser.id,
      }));
      return true;
    }
    try {
      const payload = await tauriApi.registerUser(username, displayName, password);
      const users = await tauriApi.listUsers();
      set({
        authLoading: false,
        appMode: 'world',
        currentFloor: 'main-company',
        activeEmployeeNodeId: null,
        worldIntroDone: false,
        worldPlayerPos: { x: 13, y: 17, dir: 'up' },
        worldObjectPositions: {},
        worldObjectTiers: {},
        worldTileOverrides: {},
        worldCustomObjects: [],
        carryingWorkbenchId: null,
        authError: null,
        users,
        currentUser: payload.user,
        activeUserId: payload.user.id,
        theme: 'studio',
        nodes: payload.state.nodes,
        links: payload.state.links,
        employees: payload.state.employees,
        tickets: payload.state.tickets,
        assets: payload.state.assets,
        workbenchBuilds: payload.state.workbenchBuilds,
        racks: payload.state.racks,
        health: payload.state.health,
        budget: payload.state.budget,
        readManualTopics: [],
        terminalSessions: {},
        terminalHistory: {},
        terminalCwd: {},
        terminalEditor: {},
        activePackets: [],
        logs: [
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'SUCCESS',
            source: 'CORE',
            message: `Usuario ${payload.user.username} creado. Partida iniciada.`,
          },
        ],
      });
      return true;
    } catch (err) {
      set({ authLoading: false, authError: String(err) });
      return false;
    }
  },

  logout: async () => {
    if (isTauriRuntime()) {
      await tauriApi.logoutUser();
    }
    set({
      currentUser: null,
      activeUserId: null,
      terminalSessions: {},
      terminalEditor: {},
      activePackets: [],
    });
  },

  listSaveSlots: async (userId) => {
    if (!isTauriRuntime()) return [];
    try {
      return await tauriApi.listSaveSlots(userId);
    } catch (err) {
      set({ authError: String(err) });
      return [];
    }
  },

  loadSaveSlot: async (userId, missionId, slotName) => {
    if (!isTauriRuntime()) {
      set({ authError: 'Backend Rust no conectado. Ejecuta la app con Tauri para cargar partidas.' });
      return false;
    }
    set({ authLoading: true, authError: null });
    try {
      const payload = await tauriApi.loadSaveSlot(userId, missionId, slotName);
      const users = await tauriApi.listUsers();
      set({
        authLoading: false,
        authError: null,
        appMode: 'world',
        currentFloor: 'main-company',
        activeEmployeeNodeId: null,
        worldIntroDone: false,
        worldPlayerPos: { x: 13, y: 17, dir: 'up' },
        worldObjectPositions: {},
        worldObjectTiers: {},
        worldTileOverrides: {},
        worldCustomObjects: [],
        carryingWorkbenchId: null,
        users,
        currentUser: payload.user,
        activeUserId: payload.user.id,
        theme: payload.user.theme === 'paper' ? 'paper' : 'studio',
        nodes: payload.state.nodes,
        links: payload.state.links,
        employees: payload.state.employees,
        tickets: payload.state.tickets,
        assets: payload.state.assets,
        workbenchBuilds: payload.state.workbenchBuilds,
        racks: payload.state.racks,
        health: payload.state.health,
        budget: payload.state.budget,
        readManualTopics: payload.readManualTopics,
        terminalSessions: {},
        terminalHistory: {},
        terminalCwd: {},
        terminalEditor: {},
        activePackets: [],
        logs: [
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'SUCCESS',
            source: 'SAVE',
            message: `Savepoint "${slotName}" cargado para ${payload.user.display_name}.`,
          },
        ],
      });
      return true;
    } catch (err) {
      set({ authLoading: false, authError: String(err) });
      return false;
    }
  },

  saveNamedSlot: async (slotName) => {
    if (!isTauriRuntime()) {
      return { ok: false, message: 'Backend Rust no conectado.' };
    }
    try {
      const slot = await tauriApi.saveNamedSlot(slotName);
      set((s) => ({
        logs: [
          ...s.logs,
          {
            id: nextLogId(),
            timestamp: Date.now(),
            level: 'SUCCESS',
            source: 'SAVE',
            message: `Savepoint "${slot.slot_name}" guardado correctamente.`,
          },
        ],
      }));
      return { ok: true, message: `Savepoint "${slot.slot_name}" guardado.`, slot };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  deleteSaveSlot: async (slotId) => {
    if (!isTauriRuntime()) {
      return { ok: false, message: 'Backend Rust no conectado.' };
    }
    try {
      const deleted = await tauriApi.deleteSaveSlot(slotId);
      return deleted
        ? { ok: true, message: 'Savepoint eliminado.' }
        : { ok: false, message: 'No se encontró el savepoint a eliminar.' };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  exitApp: async () => {
    if (!isTauriRuntime()) {
      return {
        ok: false,
        message: 'Ejecutando en navegador web: cierra esta pestaña para salir de la aplicación.',
      };
    }
    try {
      await tauriApi.exitApp();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  setTheme: (theme) => {
    set({ theme });
    if (isTauriRuntime() && get().currentUser) {
      void tauriApi.setUserTheme(theme);
    }
  },

  toggleTheme: () => {
    const next: ThemeId = get().theme === 'studio' ? 'paper' : 'studio';
    set({ theme: next });
    if (isTauriRuntime() && get().currentUser) {
      void tauriApi.setUserTheme(next);
    }
  },

  openManualDrawer: (target) =>
    set((state) => {
      const modules = state.manualModules;
      const targetModule = target?.moduleId
        ? modules.find((m) => m.id === target.moduleId) ?? modules[0]
        : modules.find((m) => m.topics.some((t) => t.id === target?.topicId)) ??
          modules.find((m) => m.id === state.manualModuleId) ??
          modules[0];
      if (!targetModule) return { manualDrawerOpen: true };
      const targetTopic = target?.topicId
        ? targetModule.topics.find((t) => t.id === target.topicId) ?? targetModule.topics[0]
        : targetModule.topics.find((t) => t.id === state.manualTopicId) ?? targetModule.topics[0];

      return {
        manualDrawerOpen: true,
        manualModuleId: targetModule.id,
        manualTopicId: targetTopic?.id ?? state.manualTopicId,
      };
    }),

  closeManualDrawer: () => set({ manualDrawerOpen: false }),
  toggleManualDrawer: () => set((s) => ({ manualDrawerOpen: !s.manualDrawerOpen })),
  selectManualTopic: (moduleId, topicId) =>
    set({ manualDrawerOpen: true, manualModuleId: moduleId, manualTopicId: topicId }),

  toggleManualTopicRead: (topicId) => {
    const state = get();
    const isRead = state.readManualTopics.includes(topicId);
    const next = isRead
      ? state.readManualTopics.filter((id) => id !== topicId)
      : [...state.readManualTopics, topicId];
    set({ readManualTopics: next });
    if (isTauriRuntime() && state.activeUserId) {
      void tauriApi.markManualTopicRead(state.activeUserId, topicId, !isRead);
    }
  },

  setAppMode: (mode) => set({ appMode: mode }),
  setCurrentFloor: (floor) => set({ currentFloor: floor }),
  enterEmployeePc: (nodeId) => set({ appMode: 'employee-pc', activeEmployeeNodeId: nodeId }),
  setWorldIntroDone: (done) => set({ worldIntroDone: done }),
  setWorldPlayerPos: (pos) => set({ worldPlayerPos: pos }),
  setCarryingWorkbenchId: (wbId) => set({ carryingWorkbenchId: wbId }),
  setWorldObjectPosition: (objectId, x, y) =>
    set((s) => ({
      worldObjectPositions: { ...s.worldObjectPositions, [objectId]: { x, y } },
    })),
  upgradeWorldObject: (objectId, _cost) => {
    const state = get();
    const current = state.worldObjectTiers[objectId] ?? 1;
    if (current >= 3) {
      return { ok: false, message: 'Esta estación ya está en nivel máximo (Nv.3).' };
    }
    const nextTier = (current + 1) as 1 | 2 | 3;
    set((s) => ({
      worldObjectTiers: { ...s.worldObjectTiers, [objectId]: nextTier },
    }));
    return { ok: true, message: `Estación mejorada a Nivel ${nextTier}!` };
  },
  setWorldTiles: (updates) =>
    set((s) => ({
      worldTileOverrides: { ...s.worldTileOverrides, ...updates },
    })),
  addWorldCustomObject: (obj) =>
    set((s) => ({
      worldCustomObjects: [...s.worldCustomObjects, obj],
    })),
  removeWorldCustomObject: (objectId) =>
    set((s) => ({
      worldCustomObjects: s.worldCustomObjects.filter((o) => o.id !== objectId),
    })),

  setWorkspace: (ws) =>
    set((state) => {
      const wsVisible = state.openWindows.filter(
        (w) => getWindowWorkspace(w) === ws && !state.minimizedWindows.includes(w),
      );
      return {
        activeWorkspace: ws,
        focusedWindow: wsVisible[wsVisible.length - 1] ?? null,
      };
    }),

  switchWorkspace: (delta) => {
    const cur = get().activeWorkspace;
    const nextNum = Math.max(1, Math.min(3, cur + (delta > 0 ? 1 : -1))) as WorkspaceId;
    get().setWorkspace(nextNum);
  },

  openWindow: (id) =>
    set((state) => {
      const ws = getWindowWorkspace(id);
      const nextOpen = state.openWindows.includes(id)
        ? state.openWindows
        : [...state.openWindows, id];
      return {
        activeWorkspace: ws,
        openWindows: nextOpen,
        minimizedWindows: state.minimizedWindows.filter((w) => w !== id),
        focusedWindow: id,
        activeTerminalNodeId: isTerminalWindowId(id)
          ? getTerminalNodeId(id)
          : state.activeTerminalNodeId,
      };
    }),

  closeWindow: (id) =>
    set((state) => {
      const nextOpen = state.openWindows.filter((w) => w !== id);
      const nextMinimized = state.minimizedWindows.filter((w) => w !== id);
      const nextVisible = nextOpen.filter((w) => !nextMinimized.includes(w));
      return {
        openWindows: nextOpen,
        minimizedWindows: nextMinimized,
        monocleWindow: state.monocleWindow === id ? null : state.monocleWindow,
        focusedWindow:
          state.focusedWindow === id
            ? (nextVisible[nextVisible.length - 1] ?? null)
            : state.focusedWindow,
      };
    }),

  minimizeWindow: (id) =>
    set((state) => {
      const isMin = state.minimizedWindows.includes(id);
      const nextMin = isMin
        ? state.minimizedWindows.filter((w) => w !== id)
        : [...state.minimizedWindows, id];
      return {
        minimizedWindows: nextMin,
        monocleWindow: !isMin && state.monocleWindow === id ? null : state.monocleWindow,
        focusedWindow: isMin ? id : state.focusedWindow,
      };
    }),

  toggleMonocleWindow: (id) =>
    set((state) => ({
      monocleWindow: state.monocleWindow === id ? null : id,
      focusedWindow: id,
    })),

  moveWindow: (id, direction) =>
    set((state) => {
      const visible = state.openWindows.filter((w) => !state.minimizedWindows.includes(w));
      const idx = visible.indexOf(id);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= visible.length) return state;
      const a = visible[idx]!;
      const b = visible[targetIdx]!;
      const next = [...state.openWindows];
      const ia = next.indexOf(a);
      const ib = next.indexOf(b);
      next[ia] = b;
      next[ib] = a;
      return { openWindows: next, focusedWindow: id };
    }),

  focusWindow: (id) =>
    set((state) => ({
      focusedWindow: id,
      minimizedWindows: state.minimizedWindows.filter((w) => w !== id),
      activeTerminalNodeId: isTerminalWindowId(id)
        ? getTerminalNodeId(id)
        : state.activeTerminalNodeId,
    })),

  setBrowserTab: (tab) => set({ browserTab: tab }),
  setTopologyLayer: (layer) => set({ topologyLayer: layer }),

  openTerminalForNode: (nodeId) =>
    set((state) => {
      const node = state.nodes.find((n) => n.id === nodeId);
      if (!node || node.type === 'SWITCH') return state;
      const winId = toTerminalWindowId(nodeId);
      const nextOpen = state.openWindows.includes(winId)
        ? state.openWindows
        : [...state.openWindows, winId];
      return {
        activeWorkspace: 1,
        openWindows: nextOpen,
        minimizedWindows: state.minimizedWindows.filter((w) => w !== winId),
        focusedWindow: winId,
        activeTerminalNodeId: nodeId,
        terminalSessions: state.terminalSessions[nodeId]
          ? state.terminalSessions
          : { ...state.terminalSessions, [nodeId]: makeTerminalIntro(node) },
        terminalCwd: state.terminalCwd[nodeId]
          ? state.terminalCwd
          : { ...state.terminalCwd, [nodeId]: '/root' },
      };
    }),

  runTerminalCommand: async (nodeId, commandString) => {
    const trimmed = commandString.trim();
    if (!trimmed) return;
    const state = get();
    const cwd = state.terminalCwd[nodeId] ?? '/root';
    const existingLines = state.terminalSessions[nodeId] ?? [];
    const cmdLine: TerminalLine = {
      id: nextLineId(),
      kind: 'command',
      text: `${trimmed}`,
    };

    set((s) => ({
      terminalSessions: { ...s.terminalSessions, [nodeId]: [...existingLines, cmdLine] },
      terminalHistory: {
        ...s.terminalHistory,
        [nodeId]: [...(s.terminalHistory[nodeId] ?? []), trimmed],
      },
    }));

    if (!isTauriRuntime()) {
      set((s) => ({
        terminalSessions: {
          ...s.terminalSessions,
          [nodeId]: [
            ...(s.terminalSessions[nodeId] ?? []),
            {
              id: nextLineId(),
              kind: 'error',
              text: 'Backend Rust no conectado. Ejecuta la app con Tauri para correr comandos.',
            },
          ],
        },
      }));
      return;
    }

    const { result, state: nextSimState } = await tauriApi.runTerminalCommand(
      nodeId,
      trimmed,
      cwd,
    );

    for (const rawPkt of result.packets) {
      enqueuePacketAnimation(mapPacket(rawPkt), set);
    }

    set((s) => {
      const currentLines = result.clear_terminal ? [] : (s.terminalSessions[nodeId] ?? []);
      const outLines: TerminalLine[] = result.output.map((text) => ({
        id: nextLineId(),
        kind: result.ok ? 'output' : 'error',
        text,
      }));
      return {
        nodes: nextSimState.nodes,
        links: nextSimState.links,
        employees: nextSimState.employees,
        tickets: nextSimState.tickets,
        assets: nextSimState.assets,
        health: nextSimState.health,
        budget: nextSimState.budget,
        terminalSessions: {
          ...s.terminalSessions,
          [nodeId]: [...currentLines, ...outLines],
        },
        terminalCwd: result.new_cwd
          ? { ...s.terminalCwd, [nodeId]: result.new_cwd }
          : s.terminalCwd,
        terminalEditor: result.open_editor_path
          ? {
              ...s.terminalEditor,
              [nodeId]: {
                path: result.open_editor_path,
                content: result.editor_content ?? '',
                isNewFile: result.editor_is_new,
              },
            }
          : s.terminalEditor,
      };
    });
  },

  cancelTerminalPing: () => {},
  cycleLinkCongestion: () => {},

  saveTerminalEditorFile: async (nodeId, content) => {
    const editor = get().terminalEditor[nodeId];
    if (!editor) return { ok: false, linesWritten: 0 };
    if (!isTauriRuntime()) return { ok: false, linesWritten: 0 };
    const linesWritten = await tauriApi.saveVfsFile(nodeId, editor.path, content);
    set((s) => ({
      terminalEditor: {
        ...s.terminalEditor,
        [nodeId]: { ...editor, content, isNewFile: false },
      },
    }));
    return { ok: true, linesWritten };
  },

  closeTerminalEditor: (nodeId) =>
    set((s) => ({
      terminalEditor: { ...s.terminalEditor, [nodeId]: null },
    })),

  validateTicket: async (ticketId) => {
    if (!isTauriRuntime()) {
      return {
        passed: false,
        message: 'Backend Rust no conectado.',
        checkedAt: Date.now(),
      };
    }
    const { validation, state: nextSimState } = await tauriApi.validateTicket(ticketId);
    if (validation.packetResult) {
      enqueuePacketAnimation(validation.packetResult, set);
    }
    set((s) => ({
      nodes: nextSimState.nodes,
      links: nextSimState.links,
      employees: nextSimState.employees,
      tickets: nextSimState.tickets,
      health: nextSimState.health,
      budget: nextSimState.budget,
      logs: [
        ...s.logs,
        {
          id: nextLogId(),
          timestamp: Date.now(),
          level: validation.passed ? 'SUCCESS' : 'WARN',
          source: ticketId,
          message: validation.message,
        },
      ],
    }));
    return validation;
  },

  resetScenario: async () => {
    if (!isTauriRuntime()) return;
    const nextSimState = await tauriApi.resetScenario();
    set({
      nodes: nextSimState.nodes,
      links: nextSimState.links,
      employees: nextSimState.employees,
      tickets: nextSimState.tickets,
      assets: nextSimState.assets,
      health: nextSimState.health,
      budget: nextSimState.budget,
      terminalSessions: {},
      terminalEditor: {},
      activePackets: [],
    });
  },

  buyCatalogItem: async (catalogId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.buyCatalogItem(catalogId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'STORE', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  installAsset: async (assetId, nodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.installAsset(assetId, nodeId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'IT', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  uninstallAsset: async (assetId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.uninstallAsset(assetId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'IT', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  mountRackAsset: async (assetId, rackU) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.mountRackAsset(assetId, rackU, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'RACK', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  connectCableAsset: async (assetId, fromNodeId, toNodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.connectCableAsset(assetId, fromNodeId, toNodeId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'CABLING', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  disconnectLink: async (linkId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.disconnectLink(linkId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'CABLING', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  setNodePositionLocal: (nodeId, x, y) => {
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
    }));
  },

  persistNodePosition: async (nodeId, x, y) => {
    if (!isTauriRuntime()) return;
    try {
      await tauriApi.moveNode(nodeId, x, y);
    } catch {
      // Ignore transient save errors while dragging
    }
  },

  createNodeFromChassis: async (assetId, rackU) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.createNodeFromChassis(assetId, rackU, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'ASSEMBLY', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  installComponentOnNode: async (assetId, targetNodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.installComponentOnNode(assetId, targetNodeId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'ASSEMBLY', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  powerOnNodeBios: async (nodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.powerOnNodeBios(nodeId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'BIOS', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  powerOffNode: async (nodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.powerOffNode(nodeId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'POWER', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  unmountRackNode: async (nodeId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.unmountRackNode(nodeId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'RACK', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  mountIsoOnNode: async (nodeId, isoId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.mountIsoOnNode(nodeId, isoId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'BIOS', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  installOsOnNode: async (nodeId, slotName) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.installOsOnNode(nodeId, slotName);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'OS', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  startWorkbenchBuild: async (chassisAssetId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.startWorkbenchBuild(chassisAssetId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'WORKBENCH', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  installComponentOnWorkbench: async (assetId, workbenchId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.installComponentOnWorkbench(assetId, workbenchId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'WORKBENCH', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  removeComponentFromWorkbench: async (workbenchId, slotKey) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.removeComponentFromWorkbench(workbenchId, slotKey);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'WORKBENCH', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  deployWorkbenchToNetwork: async (workbenchId, rackId, rackU) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.deployWorkbenchToNetwork(workbenchId, rackId, rackU, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        racks: res.state.racks,
        health: res.state.health,
        budget: res.state.budget,
        carryingWorkbenchId: s.carryingWorkbenchId === workbenchId ? null : s.carryingWorkbenchId,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'DEPLOY', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  addRackFromAsset: async (assetId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const dateLabel = `Día ${get().day} · ${get().clockLabel}`;
      const res = await tauriApi.addRackFromAsset(assetId, dateLabel);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        racks: res.state.racks,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'SUCCESS', source: 'RACK', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  removeRack: async (rackId) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const res = await tauriApi.removeRack(rackId);
      set((s) => ({
        nodes: res.state.nodes,
        links: res.state.links,
        employees: res.state.employees,
        tickets: res.state.tickets,
        assets: res.state.assets,
        workbenchBuilds: res.state.workbenchBuilds,
        racks: res.state.racks,
        health: res.state.health,
        budget: res.state.budget,
        logs: [
          ...s.logs,
          { id: nextLogId(), timestamp: Date.now(), level: 'INFO', source: 'RACK', message: res.message },
        ],
      }));
      return { ok: true, message: res.message };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },

  toggleService: async (nodeId, serviceId, enabled) => {
    if (!isTauriRuntime()) return { ok: false, message: 'Backend no conectado.' };
    try {
      const next = await tauriApi.toggleService(nodeId, serviceId, enabled);
      set({
        nodes: next.nodes,
        links: next.links,
        employees: next.employees,
        tickets: next.tickets,
        assets: next.assets,
        health: next.health,
        budget: next.budget,
      });
      return { ok: true, message: 'Estado del servicio actualizado.' };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  },
}));
