import { create } from 'zustand';
import {
  createSeedSimulation,
  executeTerminalCommand,
  type Employee,
  type NetworkHealthSnapshot,
  type NetworkLink,
  type NetworkLogEntry,
  type NetworkNode,
  type NetworkSimulation,
  type PacketResult,
  type PingSessionPlan,
  type Ticket,
  type TicketValidationResult,
} from '../core';
import { MANUAL_MODULES } from '../data/manual';

export type SingletonWindowId = 'browser' | 'topology' | 'directory';
export type TerminalWindowId = `terminal:${string}`;
export type WindowId = SingletonWindowId | TerminalWindowId;

export type BrowserTab = 'tickets' | 'store' | 'services';

export type ThemeId = 'studio' | 'paper';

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

interface ActivePingRunner {
  timerId: ReturnType<typeof setTimeout> | null;
  targetRaw: string;
  resolvedIp: string;
  startedAt: number;
  transmitted: number;
  received: number;
  rtts: number[];
}

const activePingRunners = new Map<string, ActivePingRunner>();
const packetCleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

interface GameState {
  /** Pure simulation engine instance (never mutated directly from UI components). */
  simulation: NetworkSimulation;

  /** Reactive snapshots from the core engine. */
  nodes: NetworkNode[];
  links: NetworkLink[];
  employees: Employee[];
  tickets: Ticket[];
  health: NetworkHealthSnapshot;
  logs: NetworkLogEntry[];
  activePackets: AnimatedPacket[];
  runningPingNodes: string[];

  /** Top bar PoC telemetry. */
  budget: number;
  day: number;
  clockLabel: string;

  /** Desktop tiling window manager state (Hyprland-style). */
  openWindows: WindowId[];
  minimizedWindows: WindowId[];
  monocleWindow: WindowId | null;
  focusedWindow: WindowId | null;

  /** Desktop theme & 2-panel manual drawer (always overlays above tiled windows). */
  theme: ThemeId;
  manualDrawerOpen: boolean;
  manualModuleId: string;
  manualTopicId: string;
  readManualTopics: string[];

  /** App-specific state. */
  browserTab: BrowserTab;
  activeTerminalNodeId: string | null;
  terminalSessions: Record<string, TerminalLine[]>;
  terminalHistory: Record<string, string[]>;
  terminalCwd: Record<string, string>;
  terminalEditor: Record<
    string,
    { path: string; content: string; isNewFile: boolean } | null
  >;

  /** Theme & Drawer actions. */
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  openManualDrawer: (target?: { moduleId?: string; topicId?: string }) => void;
  closeManualDrawer: () => void;
  toggleManualDrawer: () => void;
  selectManualTopic: (moduleId: string, topicId: string) => void;
  toggleManualTopicRead: (topicId: string) => void;

  /** Window actions. */
  openWindow: (id: WindowId) => void;
  closeWindow: (id: WindowId) => void;
  minimizeWindow: (id: WindowId) => void;
  toggleMonocleWindow: (id: WindowId) => void;
  moveWindow: (id: WindowId, direction: -1 | 1) => void;
  focusWindow: (id: WindowId) => void;

  /** App actions. */
  setBrowserTab: (tab: BrowserTab) => void;
  openTerminalForNode: (nodeId: string) => void;
  runTerminalCommand: (nodeId: string, commandString: string) => void;
  cancelTerminalPing: (nodeId: string) => void;
  cycleLinkCongestion: (linkId: string) => void;
  saveTerminalEditorFile: (nodeId: string, content: string) => { ok: boolean; linesWritten: number };
  closeTerminalEditor: (nodeId: string) => void;
  validateTicket: (ticketId: string) => TicketValidationResult;
  resetScenario: () => void;
}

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

function clearAllActiveTimers(): void {
  for (const runner of activePingRunners.values()) {
    if (runner.timerId !== null) clearTimeout(runner.timerId);
  }
  activePingRunners.clear();
  for (const timer of packetCleanupTimers.values()) {
    clearTimeout(timer);
  }
  packetCleanupTimers.clear();
}

function buildPingSummaryLines(runner: ActivePingRunner): TerminalLine[] {
  const elapsedMs = Math.max(1, Date.now() - runner.startedAt);
  const lossPct =
    runner.transmitted === 0
      ? 0
      : Math.round(((runner.transmitted - runner.received) / runner.transmitted) * 100);

  const summary: TerminalLine[] = [
    {
      id: nextLineId(),
      kind: 'system',
      text: `--- ${runner.targetRaw} ping statistics ---`,
    },
    {
      id: nextLineId(),
      kind: lossPct === 0 ? 'success' : lossPct === 100 ? 'error' : 'warn',
      text: `${runner.transmitted} packets transmitted, ${runner.received} received, ${lossPct}% packet loss, time ${elapsedMs}ms`,
    },
  ];

  if (runner.rtts.length > 0) {
    const min = Math.min(...runner.rtts);
    const max = Math.max(...runner.rtts);
    const avg = runner.rtts.reduce((sum, val) => sum + val, 0) / runner.rtts.length;
    summary.push({
      id: nextLineId(),
      kind: 'output',
      text: `rtt min/avg/max = ${min.toFixed(1)}/${avg.toFixed(1)}/${max.toFixed(1)} ms`,
    });
  }

  return summary;
}

function createWelcomeSession(node: NetworkNode | undefined): TerminalLine[] {
  const host = node?.hostname ?? 'node';
  const ip = node?.ip ?? 'sin-ip';
  return [
    {
      id: nextLineId(),
      kind: 'system',
      text: `Ubuntu 24.04 LTS — sesión SSH dedicada root@${host} (${ip})`,
    },
    {
      id: nextLineId(),
      kind: 'system',
      text: 'Escribe "help" para ver los comandos (ls, cd, cat, nano, ip a, ip route, netplan apply, ping).',
    },
  ];
}

function classifyOutputLine(text: string): TerminalLine['kind'] {
  if (text.startsWith('[OK]') || text.includes('status=OK') || text.includes('64 bytes from')) return 'success';
  if (text.startsWith('[ERR]')) return 'error';
  if (text.startsWith('[WARN]') || text.includes('Request timeout')) return 'warn';
  if (text.startsWith('[DNS]') || text.startsWith('[hosts]') || text.startsWith(';;')) return 'system';
  return 'output';
}

function loadReadManualTopics(): string[] {
  try {
    const raw = window.localStorage.getItem('sysadmin-os-read-topics');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string');
      }
    }
  } catch {
    // Ignore storage errors
  }
  return ['topic-hr-letter'];
}

function saveReadManualTopics(topics: string[]): void {
  try {
    window.localStorage.setItem('sysadmin-os-read-topics', JSON.stringify(topics));
  } catch {
    // Ignore storage errors
  }
}

function loadSavedTheme(): ThemeId {
  try {
    const saved = window.localStorage.getItem('sysadmin-os-theme');
    if (saved === 'studio' || saved === 'paper') return saved;
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return 'studio';
}

function buildInitialState() {
  const simulation = createSeedSimulation();
  const health = simulation.evaluateNetworkHealth();
  const nodes = simulation.getNodes();
  const links = simulation.getLinks();
  const employees = simulation.getEmployees();
  const tickets = simulation.getTickets();

  const initialLog: NetworkLogEntry = {
    id: nextLogId(),
    timestamp: health.primaryCheck.timestamp,
    level: health.primaryCheck.ok ? 'OK' : 'ERR',
    sourceId: 'pc-04',
    targetId: 'srv-01',
    message: health.primaryCheck.ok
      ? `pc-04 -> srv-01 (${health.primaryCheck.latencyMs}ms) [HTTP:443 OK]`
      : `pc-04 -> srv-01: ${health.primaryCheck.errorCode ?? 'ERROR'}`,
  };

  return {
    simulation,
    nodes,
    links,
    employees,
    tickets,
    health,
    logs: [initialLog],
    activePackets: [] as AnimatedPacket[],
    runningPingNodes: [] as string[],
    budget: 12450,
    day: 1,
    clockLabel: '09:15',
    openWindows: ['topology', 'browser'] as WindowId[],
    minimizedWindows: [] as WindowId[],
    monocleWindow: null as WindowId | null,
    focusedWindow: 'topology' as WindowId,
    theme: loadSavedTheme(),
    manualDrawerOpen: true,
    manualModuleId: 'mod-onboarding',
    manualTopicId: 'topic-hr-letter',
    readManualTopics: loadReadManualTopics(),
    browserTab: 'tickets' as BrowserTab,
    activeTerminalNodeId: null as string | null,
    terminalSessions: {} as Record<string, TerminalLine[]>,
    terminalHistory: {} as Record<string, string[]>,
    terminalCwd: {} as Record<string, string>,
    terminalEditor: {} as Record<
      string,
      { path: string; content: string; isNewFile: boolean } | null
    >,
  };
}

export const useGameStore = create<GameState>((set, get) => ({
  ...buildInitialState(),

  openWindow: (id) =>
    set((state) => {
      const openWindows: WindowId[] = state.openWindows.includes(id)
        ? state.openWindows
        : [...state.openWindows, id];
      const minimizedWindows = state.minimizedWindows.filter((w) => w !== id);
      const monocleWindow = state.monocleWindow === id ? id : null;
      const activeTerminalNodeId = isTerminalWindowId(id)
        ? getTerminalNodeId(id)
        : state.activeTerminalNodeId;
      return {
        openWindows,
        minimizedWindows,
        monocleWindow,
        focusedWindow: id,
        activeTerminalNodeId,
      };
    }),

  closeWindow: (id) => {
    if (isTerminalWindowId(id)) {
      const nodeId = getTerminalNodeId(id);
      const runner = activePingRunners.get(nodeId);
      if (runner) {
        if (runner.timerId !== null) clearTimeout(runner.timerId);
        activePingRunners.delete(nodeId);
      }
    }
    set((state) => {
      const openWindows = state.openWindows.filter((w) => w !== id);
      const minimizedWindows = state.minimizedWindows.filter((w) => w !== id);
      const monocleWindow = state.monocleWindow === id ? null : state.monocleWindow;
      const visible = openWindows.filter((w) => !minimizedWindows.includes(w));
      const focusedWindow =
        state.focusedWindow === id ? (visible[visible.length - 1] ?? null) : state.focusedWindow;
      const activeTerminalNodeId =
        isTerminalWindowId(id) && state.activeTerminalNodeId === getTerminalNodeId(id)
          ? (openWindows
              .filter(isTerminalWindowId)
              .map(getTerminalNodeId)
              .slice(-1)[0] ?? null)
          : state.activeTerminalNodeId;
      return {
        openWindows,
        minimizedWindows,
        monocleWindow,
        focusedWindow,
        activeTerminalNodeId,
        runningPingNodes: Array.from(activePingRunners.keys()),
      };
    });
  },

  minimizeWindow: (id) =>
    set((state) => {
      if (!state.openWindows.includes(id)) return state;
      const minimizedWindows = state.minimizedWindows.includes(id)
        ? state.minimizedWindows
        : [...state.minimizedWindows, id];
      const monocleWindow = state.monocleWindow === id ? null : state.monocleWindow;
      const visible = state.openWindows.filter((w) => !minimizedWindows.includes(w));
      return {
        minimizedWindows,
        monocleWindow,
        focusedWindow:
          state.focusedWindow === id ? (visible[visible.length - 1] ?? null) : state.focusedWindow,
      };
    }),

  toggleMonocleWindow: (id) =>
    set((state) => ({
      monocleWindow: state.monocleWindow === id ? null : id,
      minimizedWindows: state.minimizedWindows.filter((w) => w !== id),
      focusedWindow: id,
    })),

  moveWindow: (id, direction) =>
    set((state) => {
      const visible = state.openWindows.filter((w) => !state.minimizedWindows.includes(w));
      const visibleIdx = visible.indexOf(id);
      if (visibleIdx < 0) return state;
      const swapVisibleIdx = visibleIdx + direction;
      if (swapVisibleIdx < 0 || swapVisibleIdx >= visible.length) return state;

      const targetId = visible[swapVisibleIdx]!;
      const nextOpen = [...state.openWindows];
      const idxA = nextOpen.indexOf(id);
      const idxB = nextOpen.indexOf(targetId);
      if (idxA < 0 || idxB < 0) return state;
      nextOpen[idxA] = targetId;
      nextOpen[idxB] = id;
      return { openWindows: nextOpen, focusedWindow: id };
    }),

  focusWindow: (id) =>
    set((state) => {
      if (!state.openWindows.includes(id)) return state;
      const minimizedWindows = state.minimizedWindows.filter((w) => w !== id);
      const monocleWindow = state.monocleWindow === id ? id : null;
      const activeTerminalNodeId = isTerminalWindowId(id)
        ? getTerminalNodeId(id)
        : state.activeTerminalNodeId;
      return {
        minimizedWindows,
        monocleWindow,
        focusedWindow: id,
        activeTerminalNodeId,
      };
    }),

  setTheme: (theme) => {
    try {
      window.localStorage.setItem('sysadmin-os-theme', theme);
    } catch {
      // Ignore storage errors
    }
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeId = get().theme === 'studio' ? 'paper' : 'studio';
    get().setTheme(next);
  },

  openManualDrawer: (target) =>
    set((state) => {
      if (!target || (!target.moduleId && !target.topicId)) {
        return { manualDrawerOpen: true };
      }
      const mod = target.moduleId
        ? MANUAL_MODULES.find((m) => m.id === target.moduleId) ?? MANUAL_MODULES[0]!
        : MANUAL_MODULES.find((m) => m.topics.some((t) => t.id === target.topicId)) ??
          MANUAL_MODULES.find((m) => m.id === state.manualModuleId) ??
          MANUAL_MODULES[0]!;
      const topic = target.topicId
        ? mod.topics.find((t) => t.id === target.topicId) ?? mod.topics[0]!
        : mod.topics[0]!;
      const readManualTopics = state.readManualTopics.includes(topic.id)
        ? state.readManualTopics
        : [...state.readManualTopics, topic.id];
      saveReadManualTopics(readManualTopics);
      return {
        manualDrawerOpen: true,
        manualModuleId: mod.id,
        manualTopicId: topic.id,
        readManualTopics,
      };
    }),

  closeManualDrawer: () => set({ manualDrawerOpen: false }),

  toggleManualDrawer: () =>
    set((state) => ({ manualDrawerOpen: !state.manualDrawerOpen })),

  selectManualTopic: (moduleId, topicId) =>
    set((state) => {
      const readManualTopics = state.readManualTopics.includes(topicId)
        ? state.readManualTopics
        : [...state.readManualTopics, topicId];
      saveReadManualTopics(readManualTopics);
      return {
        manualDrawerOpen: true,
        manualModuleId: moduleId,
        manualTopicId: topicId,
        readManualTopics,
      };
    }),

  toggleManualTopicRead: (topicId) =>
    set((state) => {
      const exists = state.readManualTopics.includes(topicId);
      const readManualTopics = exists
        ? state.readManualTopics.filter((id) => id !== topicId)
        : [...state.readManualTopics, topicId];
      saveReadManualTopics(readManualTopics);
      return { readManualTopics };
    }),

  setBrowserTab: (tab) =>
    set((state) => {
      const openWindows: WindowId[] = state.openWindows.includes('browser')
        ? state.openWindows
        : [...state.openWindows, 'browser'];
      const minimizedWindows = state.minimizedWindows.filter((w) => w !== 'browser');
      const monocleWindow = state.monocleWindow === 'browser' ? 'browser' : null;
      return {
        browserTab: tab,
        openWindows,
        minimizedWindows,
        monocleWindow,
        focusedWindow: 'browser',
      };
    }),

  openTerminalForNode: (nodeId) =>
    set((state) => {
      const node = state.simulation.getNode(nodeId);
      if (!node || node.type === 'SWITCH' || node.type === 'ISP') return state;

      const winId = toTerminalWindowId(nodeId);
      const existingSession = state.terminalSessions[nodeId];
      const terminalSessions = existingSession
        ? state.terminalSessions
        : {
            ...state.terminalSessions,
            [nodeId]: createWelcomeSession(node),
          };
      const terminalHistory = state.terminalHistory[nodeId]
        ? state.terminalHistory
        : {
            ...state.terminalHistory,
            [nodeId]: [],
          };
      const terminalCwd = state.terminalCwd[nodeId]
        ? state.terminalCwd
        : {
            ...state.terminalCwd,
            [nodeId]: '/root',
          };

      const openWindows: WindowId[] = state.openWindows.includes(winId)
        ? state.openWindows
        : [...state.openWindows, winId];
      const minimizedWindows = state.minimizedWindows.filter((w) => w !== winId);
      const monocleWindow = state.monocleWindow === winId ? winId : null;

      return {
        activeTerminalNodeId: nodeId,
        terminalSessions,
        terminalHistory,
        terminalCwd,
        openWindows,
        minimizedWindows,
        monocleWindow,
        focusedWindow: winId,
      };
    }),

  runTerminalCommand: (nodeId, commandString) => {
    const state = get();
    const node = state.simulation.getNode(nodeId);
    const trimmed = commandString.trim();

    if (!trimmed || !node) return;

    const spawnPacket = (
      kind: 'ICMP' | 'DNS',
      packet: PacketResult | undefined,
      overrideDurationMs?: number,
    ) => {
      if (!packet || packet.path.length < 2) return;
      const status: AnimatedPacket['status'] = packet.ok
        ? packet.status === 'SATURATED'
          ? 'SATURATED'
          : 'OK'
        : packet.errorCode === 'PACKET_LOST'
          ? 'LOSS'
          : 'ERROR';
      const durationMs = overrideDurationMs ?? (kind === 'DNS' ? 380 : 520);
      const animated: AnimatedPacket = {
        id: nextPacketId(),
        kind,
        status,
        path: [...packet.path],
        roundTrip: packet.ok,
        createdAt: Date.now(),
        durationMs,
      };

      set((curr) => ({
        activePackets: [...curr.activePackets, animated].slice(-16),
      }));

      const cleanupId = setTimeout(() => {
        packetCleanupTimers.delete(animated.id);
        set((curr) => ({
          activePackets: curr.activePackets.filter((item) => item.id !== animated.id),
        }));
      }, durationMs + 160);
      packetCleanupTimers.set(animated.id, cleanupId);
    };

    // Cancel any existing ping running in this same terminal before starting a new command
    const prevRunner = activePingRunners.get(nodeId);
    if (prevRunner) {
      if (prevRunner.timerId !== null) clearTimeout(prevRunner.timerId);
      activePingRunners.delete(nodeId);
    }

    const currentCwd = state.terminalCwd[nodeId] ?? '/root';
    const result = executeTerminalCommand(trimmed, nodeId, state.simulation, currentCwd);

    const prevLines = state.terminalSessions[nodeId] ?? createWelcomeSession(node);
    const prevHistory = state.terminalHistory[nodeId] ?? [];

    let nextLines: TerminalLine[];
    if (result.clearScreen) {
      nextLines = createWelcomeSession(state.simulation.getNode(nodeId));
    } else {
      const commandLine: TerminalLine = {
        id: nextLineId(),
        kind: 'command',
        text: trimmed,
      };
      const outputLines: TerminalLine[] = result.output.map((text) => ({
        id: nextLineId(),
        kind: classifyOutputLine(text),
        text,
      }));
      nextLines = [...prevLines, commandLine, ...outputLines].slice(-160);
    }

    const nextLogs = result.logEntry
      ? [...state.logs, { ...result.logEntry, id: nextLogId() }].slice(-30)
      : state.logs;

    const health = state.simulation.evaluateNetworkHealth();

    set({
      nodes: state.simulation.getNodes(),
      links: state.simulation.getLinks(),
      tickets: state.simulation.getTickets(),
      health,
      logs: nextLogs,
      runningPingNodes: Array.from(activePingRunners.keys()),
      terminalSessions: {
        ...state.terminalSessions,
        [nodeId]: nextLines,
      },
      terminalHistory: {
        ...state.terminalHistory,
        [nodeId]: [...prevHistory, trimmed].slice(-40),
      },
      terminalCwd: result.nextCwd
        ? { ...state.terminalCwd, [nodeId]: result.nextCwd }
        : state.terminalCwd,
      terminalEditor: result.openEditor
        ? { ...state.terminalEditor, [nodeId]: result.openEditor }
        : state.terminalEditor,
    });

    // Animate DNS query packet if one occurred (e.g., dig or DNS-resolved ping)
    if (result.dnsPacket) {
      spawnPacket('DNS', result.dnsPacket, 380);
    }

    // Stream live ICMP echo sequence if this was a ping command
    if (result.pingPlan) {
      const plan: PingSessionPlan = result.pingPlan;
      const runner: ActivePingRunner = {
        timerId: null,
        targetRaw: plan.targetRaw,
        resolvedIp: plan.resolvedIp,
        startedAt: Date.now(),
        transmitted: 0,
        received: 0,
        rtts: [],
      };
      activePingRunners.set(nodeId, runner);
      set({ runningPingNodes: Array.from(activePingRunners.keys()) });

      const appendLines = (extra: TerminalLine[], logEntry?: Omit<NetworkLogEntry, 'id'>) => {
        set((curr) => {
          const existing = curr.terminalSessions[nodeId] ?? [];
          return {
            terminalSessions: {
              ...curr.terminalSessions,
              [nodeId]: [...existing, ...extra].slice(-160),
            },
            logs: logEntry
              ? [...curr.logs, { ...logEntry, id: nextLogId() }].slice(-30)
              : curr.logs,
          };
        });
      };

      const finishPing = () => {
        if (activePingRunners.get(nodeId) !== runner) return;
        if (runner.timerId !== null) clearTimeout(runner.timerId);
        activePingRunners.delete(nodeId);

        const lossPct =
          runner.transmitted === 0
            ? 0
            : Math.round(((runner.transmitted - runner.received) / runner.transmitted) * 100);
        const avg =
          runner.rtts.length > 0
            ? (runner.rtts.reduce((s, v) => s + v, 0) / runner.rtts.length).toFixed(1)
            : null;
        const hostName = get().simulation.getNode(nodeId)?.hostname ?? nodeId;

        appendLines(buildPingSummaryLines(runner), {
          timestamp: Date.now(),
          level: lossPct === 100 ? 'ERR' : lossPct > 0 ? 'WARN' : 'OK',
          sourceId: nodeId,
          message:
            avg !== null
              ? `${hostName} -> ${plan.targetRaw} (${runner.received}/${runner.transmitted} OK, ${lossPct}% loss, avg ${avg}ms)`
              : `${hostName} -> ${plan.targetRaw} (0/${runner.transmitted}, 100% loss)`,
        });
        set({ runningPingNodes: Array.from(activePingRunners.keys()) });
      };

      const runSeq = (seq: number) => {
        if (activePingRunners.get(nodeId) !== runner) return;

        const sim = get().simulation;
        const currentHost = sim.getNode(nodeId);
        const echo = sim.ping(nodeId, plan.resolvedIp, Date.now(), {
          seq,
          simulateLoss: true,
        });

        runner.transmitted += 1;

        if (echo.ok) {
          runner.received += 1;
          runner.rtts.push(echo.latencyMs);
          spawnPacket('ICMP', echo, 500);
          const satTag = echo.status === 'SATURATED' ? ' (enlace saturado)' : '';
          appendLines([
            {
              id: nextLineId(),
              kind: echo.status === 'SATURATED' ? 'warn' : 'success',
              text: `64 bytes from ${echo.targetIp}: icmp_seq=${seq} ttl=${echo.ttl ?? 64} time=${echo.latencyMs.toFixed(1)} ms${satTag}`,
            },
          ]);
        } else if (echo.errorCode === 'PACKET_LOST') {
          spawnPacket('ICMP', echo, 460);
          appendLines([
            {
              id: nextLineId(),
              kind: 'warn',
              text: `Request timeout for icmp_seq ${seq} — paquete perdido por saturación (${Math.round((echo.maxUtilization ?? 1) * 100)}%)`,
            },
          ]);
        } else {
          spawnPacket('ICMP', echo, 420);
          appendLines([
            {
              id: nextLineId(),
              kind: 'error',
              text: `[ERR] From ${currentHost?.ip ?? nodeId} icmp_seq=${seq} ${echo.errorCode ?? 'ERROR'}: ${echo.reason}`,
            },
          ]);
        }

        if (seq < plan.count) {
          runner.timerId = setTimeout(() => runSeq(seq + 1), 580);
        } else {
          runner.timerId = setTimeout(finishPing, 320);
        }
      };

      const initialDelay = result.dnsPacket ? 420 : 120;
      runner.timerId = setTimeout(() => runSeq(1), initialDelay);
    }
  },

  cancelTerminalPing: (nodeId) => {
    const runner = activePingRunners.get(nodeId);
    if (!runner) return;
    if (runner.timerId !== null) clearTimeout(runner.timerId);
    activePingRunners.delete(nodeId);

    set((curr) => {
      const existing = curr.terminalSessions[nodeId] ?? [];
      const interruptLine: TerminalLine = { id: nextLineId(), kind: 'warn', text: '^C' };
      return {
        runningPingNodes: Array.from(activePingRunners.keys()),
        terminalSessions: {
          ...curr.terminalSessions,
          [nodeId]: [...existing, interruptLine, ...buildPingSummaryLines(runner)].slice(-160),
        },
      };
    });
  },

  cycleLinkCongestion: (linkId) => {
    const state = get();
    const res = state.simulation.cycleLinkCongestion(linkId);
    if (!res) return;
    const link = state.simulation.getLinks().find((l) => l.id === linkId);
    const health = state.simulation.evaluateNetworkHealth();

    const newLog: NetworkLogEntry = {
      id: nextLogId(),
      timestamp: Date.now(),
      level: res.utilization >= 0.8 ? 'WARN' : 'OK',
      message: `Tráfico en ${link?.name ?? linkId}: ${res.label}`,
    };

    set({
      links: state.simulation.getLinks(),
      nodes: state.simulation.getNodes(),
      health,
      logs: [...state.logs, newLog].slice(-30),
    });
  },

  saveTerminalEditorFile: (nodeId, content) => {
    const state = get();
    const editor = state.terminalEditor[nodeId];
    if (!editor) return { ok: false, linesWritten: 0 };

    const ok = state.simulation.writeNodeFile(nodeId, editor.path, content);
    const linesWritten = content.length === 0 ? 0 : content.replace(/\n$/, '').split('\n').length;

    if (ok) {
      set({
        terminalEditor: {
          ...state.terminalEditor,
          [nodeId]: { ...editor, content, isNewFile: false },
        },
      });
    }

    return { ok, linesWritten };
  },

  closeTerminalEditor: (nodeId) =>
    set((state) => {
      const editor = state.terminalEditor[nodeId];
      const prevLines = state.terminalSessions[nodeId] ?? [];
      const closedLine: TerminalLine | null = editor
        ? {
            id: nextLineId(),
            kind: 'system',
            text: `[nano cerrado: ${editor.path}]`,
          }
        : null;

      return {
        terminalEditor: {
          ...state.terminalEditor,
          [nodeId]: null,
        },
        terminalSessions: closedLine
          ? {
              ...state.terminalSessions,
              [nodeId]: [...prevLines, closedLine].slice(-140),
            }
          : state.terminalSessions,
      };
    }),

  validateTicket: (ticketId) => {
    const state = get();
    const result = state.simulation.validateTicket(ticketId);
    const health = state.simulation.evaluateNetworkHealth();

    const newLog: NetworkLogEntry = {
      id: nextLogId(),
      timestamp: result.checkedAt,
      level: result.passed ? 'OK' : 'ERR',
      message: result.passed
        ? `Ticket ${ticketId} validado y cerrado (${result.packetResult?.latencyMs ?? 0}ms)`
        : `Ticket ${ticketId} rechazado: ${result.packetResult?.errorCode ?? 'ERROR'}`,
    };

    set({
      nodes: state.simulation.getNodes(),
      links: state.simulation.getLinks(),
      tickets: state.simulation.getTickets(),
      health,
      logs: [...state.logs, newLog].slice(-30),
    });

    return result;
  },

  resetScenario: () => {
    clearAllActiveTimers();
    set(buildInitialState());
  },
}));
