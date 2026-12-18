import { useEffect, useMemo, useRef, useState } from 'react';
import type { NetworkLink, NetworkNode, NodeType } from '../../types/domain';
import { useGameStore, type AnimatedPacket } from '../../store';
import {
  COMPANY_FLOORS,
  FLOOR_ORDER,
  formatPatchPanelRoute,
  type FloorId,
  type WorkstationSlotDef,
} from '../world/companyMap';
import { computeGlobalWorkstationAssignments } from '../world/services/WorldSyncService';

export interface TopologyAppProps {
  layer: 'topology' | 'traffic' | 'patchpanel';
}

type FloorFilter = 'all' | FloorId;

const FLOOR_FILTER_OPTIONS: ReadonlyArray<{ id: FloorFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'basement', label: 'B1' },
  { id: 'main-company', label: 'P1' },
  { id: 'floor-2', label: 'P2' },
];

const FLOOR_BADGE: Record<FloorId, string> = {
  basement: 'B1',
  'main-company': 'P1',
  'floor-2': 'P2',
};

interface TrunkDisplayDef {
  linkId: string;
  routeLabel: string;
  detail: string;
}

const INTER_FLOOR_TRUNKS: readonly TrunkDisplayDef[] = [
  {
    linkId: 'link-isp-router',
    routeLabel: 'B1 ↔ P1',
    detail: 'ODF TelInfra → Router / FW (WAN)',
  },
  {
    linkId: 'link-core-acc01',
    routeLabel: 'P1 ↔ P1/B1',
    detail: 'SW-CORE-01 → SW-ACC-01 (MDF)',
  },
  {
    linkId: 'link-core-acc02',
    routeLabel: 'P1 ↔ P2',
    detail: 'SW-CORE-01 → SW-ACC-02 (Fibra 10G)',
  },
];

const TRUNK_LINK_IDS = new Set(INTER_FLOOR_TRUNKS.map((t) => t.linkId));

const WAREHOUSE_ITEMS = [
  { name: 'Switch 8p', qty: 'x1' },
  { name: 'Srv Básico', qty: 'x1' },
  { name: 'Cable Cat6', qty: 'x4' },
];

const NODE_ROLE_COLOR: Record<NodeType, string> = {
  ISP: 'var(--node-isp)',
  ROUTER: 'var(--node-router)',
  SWITCH: 'var(--node-switch)',
  SERVER: 'var(--node-server)',
  PC: 'var(--node-pc)',
};

function formatBandwidthShort(mbps: number): string {
  if (mbps >= 1000) {
    const gbps = mbps / 1000;
    return `${Number.isInteger(gbps) ? gbps : gbps.toFixed(1)}G`;
  }
  return `${mbps}M`;
}

function resolveNodeFloor(node: NetworkNode, pcFloorById: Map<string, FloorId>): FloorId {
  if (node.id === 'isp-telinfra' || node.type === 'ISP') return 'basement';
  if (node.id === 'sw-acc-02' || node.rackId === 'rack-c1') return 'floor-2';
  if (node.type === 'PC') {
    return pcFloorById.get(node.id) ?? 'main-company';
  }
  return 'main-company';
}

function isLinkOperational(
  link: NetworkLink | undefined,
  linkStates: Record<string, 'OK' | 'SATURATED' | 'ERROR' | 'DISCONNECTED'>,
): boolean {
  if (!link || !link.connected) return false;
  const st = linkStates[link.id];
  return st !== 'DISCONNECTED' && st !== 'ERROR';
}

function renderNodeIcon(type: NodeType, color: string) {
  switch (type) {
    case 'ISP':
      return (
        <g
          transform="translate(-76, -10)"
          fill="none"
          stroke={color}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5.5 16h10a4 4 0 0 0 .8-7.9A5.2 5.2 0 0 0 6.3 6.6 3.8 3.8 0 0 0 5.5 16z" />
        </g>
      );
    case 'ROUTER':
      return (
        <g
          transform="translate(-78, -11)"
          fill="none"
          stroke={color}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8.5" />
          <path d="M7.5 11h7" />
          <path d="M12.5 8.5L15 11l-2.5 2.5" />
          <path d="M11 7.5v7" />
        </g>
      );
    case 'SWITCH':
      return (
        <g transform="translate(-74, -6)" fill="none" stroke={color} strokeWidth="1.4">
          <rect x="0" y="0" width="24" height="12" rx="2" />
          <circle cx="5" cy="6" r="1.3" fill={color} stroke="none" />
          <circle cx="9.5" cy="6" r="1.3" fill={color} stroke="none" />
          <circle cx="14.5" cy="6" r="1.3" fill={color} stroke="none" />
          <circle cx="19" cy="6" r="1.3" fill={color} stroke="none" />
        </g>
      );
    case 'SERVER':
      return (
        <g
          transform="translate(-82, -16)"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2" y="2" width="18" height="7" rx="1.5" />
          <rect x="2" y="12" width="18" height="7" rx="1.5" />
          <rect x="2" y="22" width="18" height="7" rx="1.5" />
          <circle cx="6" cy="5.5" r="1" fill={color} stroke="none" />
          <circle cx="6" cy="15.5" r="1" fill={color} stroke="none" />
          <circle cx="6" cy="25.5" r="1" fill={color} stroke="none" />
        </g>
      );
    case 'PC':
      return (
        <g
          transform="translate(-78, -12)"
          fill="none"
          stroke={color}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2" y="3" width="18" height="12" rx="1.8" />
          <path d="M8 19h6" />
          <path d="M11 15v4" />
        </g>
      );
  }
}

function getNodeDimensions(node: NetworkNode): { w: number; h: number; rx: number } {
  switch (node.type) {
    case 'ISP':
      return { w: 192, h: 56, rx: 24 };
    case 'ROUTER':
      return { w: 196, h: 64, rx: 6 };
    case 'SWITCH':
      return { w: 186, h: 48, rx: 4 };
    case 'SERVER':
      return { w: 204, h: 78, rx: 6 };
    case 'PC':
      return { w: 196, h: 68, rx: 6 };
  }
}

/** Computes interpolated (x, y) point and opacity for an animated packet along its node path. */
function evaluatePacketPosition(
  packet: AnimatedPacket,
  nodeById: Map<string, NetworkNode>,
  now: number,
): { x: number; y: number; opacity: number; returning: boolean } | null {
  const rawProgress = (now - packet.createdAt) / packet.durationMs;
  if (rawProgress < 0 || rawProgress > 1) return null;

  const points = packet.path
    .map((id) => nodeById.get(id))
    .filter((n): n is NetworkNode => Boolean(n))
    .map((n) => ({ x: n.x, y: n.y }));

  if (points.length < 2) return null;

  const route = packet.roundTrip
    ? [...points, ...points.slice(0, -1).reverse()]
    : points;

  const segments: { ax: number; ay: number; bx: number; by: number; len: number }[] = [];
  let totalLen = 0;
  for (let i = 0; i < route.length - 1; i += 1) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, len });
    totalLen += len;
  }

  if (totalLen === 0) return null;

  const effectiveProgress = packet.roundTrip ? rawProgress : Math.min(0.74, rawProgress * 1.15);
  let targetDist = effectiveProgress * totalLen;

  for (const seg of segments) {
    if (targetDist <= seg.len || seg === segments[segments.length - 1]) {
      const t = seg.len === 0 ? 0 : Math.min(1, targetDist / seg.len);
      const opacity = rawProgress > 0.86 ? Math.max(0, (1 - rawProgress) / 0.14) : 1;
      return {
        x: seg.ax + (seg.bx - seg.ax) * t,
        y: seg.ay + (seg.by - seg.ay) * t,
        opacity,
        returning: packet.roundTrip && rawProgress >= 0.5,
      };
    }
    targetDist -= seg.len;
  }

  return null;
}

export function TopologyApp({ layer }: TopologyAppProps) {
  const nodes = useGameStore((s) => s.nodes);
  const links = useGameStore((s) => s.links);
  const health = useGameStore((s) => s.health);
  const logs = useGameStore((s) => s.logs);
  const activePackets = useGameStore((s) => s.activePackets);
  const openTerminalForNode = useGameStore((s) => s.openTerminalForNode);
  const cycleLinkCongestion = useGameStore((s) => s.cycleLinkCongestion);
  const setNodePositionLocal = useGameStore((s) => s.setNodePositionLocal);
  const persistNodePosition = useGameStore((s) => s.persistNodePosition);

  const [selectedFloor, setSelectedFloor] = useState<FloorFilter>('all');
  const [frameNow, setFrameNow] = useState(() => Date.now());
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const panDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const dragRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  // Animate at 60fps only while at least one packet is actively traveling on the canvas
  useEffect(() => {
    if (activePackets.length === 0 || layer === 'patchpanel') return;
    let rafId = 0;
    const step = () => {
      setFrameNow(Date.now());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activePackets.length, layer]);

  // Keyboard shortcuts: Ctrl + / Ctrl - / Ctrl 0 for topology zoom
  useEffect(() => {
    if (layer === 'patchpanel') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))));
      } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layer]);

  const { assignedBySlotId, pcFloorById } = useMemo(() => {
    const { assignedBySlotId: map } = computeGlobalWorkstationAssignments(nodes);
    const floorMap = new Map<string, FloorId>();
    for (const fId of FLOOR_ORDER) {
      for (const slot of COMPANY_FLOORS[fId].workstationSlots) {
        const assigned = map.get(slot.id);
        if (assigned) floorMap.set(assigned.id, fId);
      }
    }
    return { assignedBySlotId: map, pcFloorById: floorMap };
  }, [nodes]);

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const linkById = useMemo(() => new Map(links.map((link) => [link.id, link])), [links]);

  const nodeFloorById = useMemo(() => {
    const map = new Map<string, FloorId>();
    for (const node of nodes) {
      map.set(node.id, resolveNodeFloor(node, pcFloorById));
    }
    return map;
  }, [nodes, pcFloorById]);

  // Inter-floor trunks status
  const trunkStatuses = useMemo(
    () =>
      INTER_FLOOR_TRUNKS.map((def) => {
        const link = linkById.get(def.linkId);
        const up = isLinkOperational(link, health.linkStates);
        return {
          ...def,
          link,
          up,
        };
      }),
    [linkById, health.linkStates],
  );

  // Filter nodes & links when a specific floor is selected in Topología/Tráfico
  const { visibleNodes, visibleLinks, primaryNodeIds } = useMemo(() => {
    if (selectedFloor === 'all') {
      return {
        visibleNodes: nodes,
        visibleLinks: links,
        primaryNodeIds: new Set(nodes.map((n) => n.id)),
      };
    }

    const primary = new Set<string>();
    for (const node of nodes) {
      if (nodeFloorById.get(node.id) === selectedFloor) {
        primary.add(node.id);
      }
    }

    // Keep cross-floor trunk peers visible (dimmed) so inter-floor trunks stay connected
    const included = new Set<string>(primary);
    const filteredLinks = links.filter((link) => {
      const aIn = primary.has(link.from);
      const bIn = primary.has(link.to);
      if (aIn && bIn) return true;
      if ((aIn || bIn) && TRUNK_LINK_IDS.has(link.id)) {
        included.add(link.from);
        included.add(link.to);
        return true;
      }
      return false;
    });

    return {
      visibleNodes: nodes.filter((n) => included.has(n.id)),
      visibleLinks: filteredLinks,
      primaryNodeIds: primary,
    };
  }, [nodes, links, selectedFloor, nodeFloorById]);

  // Patch Panel rows for the selected floor(s)
  const patchPanelRows = useMemo(() => {
    const floorsToShow: readonly FloorId[] =
      selectedFloor === 'all' ? FLOOR_ORDER : [selectedFloor];

    const switchHasUplinkToCore = (switchId: string): boolean => {
      if (switchId === 'sw-core') return true;
      const uplink = links.find(
        (l) =>
          (l.from === switchId && l.to === 'sw-core') ||
          (l.to === switchId && l.from === 'sw-core'),
      );
      return isLinkOperational(uplink, health.linkStates);
    };

    const rows: Array<{
      floorId: FloorId;
      slot: WorkstationSlotDef;
      pcNode: NetworkNode | null;
      route: string;
      isUp: boolean;
      statusReason: string;
    }> = [];

    for (const floorId of floorsToShow) {
      for (const slot of COMPANY_FLOORS[floorId].workstationSlots) {
        const pcNode = assignedBySlotId.get(slot.id) ?? null;
        const pcLink = pcNode
          ? links.find((l) => l.from === pcNode.id || l.to === pcNode.id)
          : undefined;
        const pcLinkUp = isLinkOperational(pcLink, health.linkStates);
        const switchUp = switchHasUplinkToCore(slot.switchNodeId);
        const isUp = Boolean(pcNode && pcLinkUp && switchUp);

        let statusReason = 'Sin equipo';
        if (pcNode) {
          if (!pcLink || !pcLink.connected) statusReason = 'Sin patch';
          else if (!pcLinkUp) statusReason = 'Enlace caído';
          else if (!switchUp) statusReason = 'Trunk DOWN';
          else statusReason = 'Enlace activo';
        }

        rows.push({
          floorId,
          slot,
          pcNode,
          route: formatPatchPanelRoute(slot),
          isUp,
          statusReason,
        });
      }
    }

    return rows;
  }, [selectedFloor, assignedBySlotId, links, health.linkStates]);

  const upCount = patchPanelRows.filter((r) => r.isUp).length;
  const occupiedCount = patchPanelRows.filter((r) => r.pcNode !== null).length;

  const latestLog = logs[logs.length - 1];
  const recentLogs = logs.slice(-2).reverse();

  return (
    <div className="topology-app">
      {/* Top Floor Filter & Inter-Floor Trunks Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '6px 10px',
          borderBottom: '1px solid var(--border, rgba(148,163,184,0.22))',
          background: 'var(--panel-alt, rgba(15, 18, 22, 0.72))',
          fontSize: '11px',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
          role="radiogroup"
          aria-label="Filtro por piso"
        >
          <span
            className="muted-text"
            style={{ fontWeight: 700, letterSpacing: '0.04em', marginRight: '4px' }}
          >
            PISO:
          </span>
          {FLOOR_FILTER_OPTIONS.map((opt) => {
            const active = selectedFloor === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`layer-toggle__btn ${active ? 'is-active' : ''}`}
                style={{ padding: '2px 9px', fontSize: '11px', fontWeight: 700 }}
                onClick={() => setSelectedFloor(opt.id)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Inter-floor Trunks UP/DOWN status strip */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
          }}
          aria-label="Estado de enlaces troncales entre pisos"
        >
          <span className="muted-text" style={{ fontWeight: 700, letterSpacing: '0.04em' }}>
            TRONCALES:
          </span>
          {trunkStatuses.map((trunk) => (
            <span
              key={trunk.linkId}
              className="mono"
              title={`${trunk.detail}${trunk.link ? ` · ${trunk.link.bandwidthMbps} Mbps` : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '2px 7px',
                borderRadius: '4px',
                border: `1px solid ${trunk.up ? 'var(--ok-border, rgba(34,197,94,0.45))' : 'var(--danger-border, rgba(239,68,68,0.5))'}`,
                background: trunk.up
                  ? 'var(--ok-soft, rgba(34,197,94,0.12))'
                  : 'var(--danger-soft, rgba(239,68,68,0.12))',
                color: 'var(--text, #e2e8f0)',
                fontSize: '10.5px',
              }}
            >
              <span style={{ opacity: 0.85 }}>{trunk.routeLabel}</span>
              <strong
                style={{
                  color: trunk.up ? 'var(--ok-text, #4ade80)' : 'var(--danger-text, #f87171)',
                }}
              >
                {trunk.up ? 'UP' : 'DOWN'}
              </strong>
            </span>
          ))}
        </div>
      </div>

      {layer === 'patchpanel' ? (
        /* Patch Panel / Wall Jacks Table View */
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            background: 'var(--svg-bg, #111418)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              borderBottom: '1px solid var(--border, rgba(148,163,184,0.18))',
              fontSize: '11.5px',
            }}
          >
            <div>
              <strong>Patch Panel y Rosetas RJ45</strong>{' '}
              <span className="muted-text">
                —{' '}
                {selectedFloor === 'all'
                  ? 'Todos los pisos (B1 · P1 · P2)'
                  : COMPANY_FLOORS[selectedFloor].fullName}
              </span>
            </div>
            <div className="mono" style={{ display: 'flex', gap: '12px', fontSize: '11px' }}>
              <span>
                Total: <strong>{patchPanelRows.length}</strong>
              </span>
              <span>
                Equipos: <strong>{occupiedCount}</strong>
              </span>
              <span style={{ color: 'var(--ok-text, #4ade80)' }}>
                UP: <strong>{upCount}</strong>
              </span>
              <span style={{ color: 'var(--danger-text, #f87171)' }}>
                DOWN: <strong>{patchPanelRows.length - upCount}</strong>
              </span>
            </div>
          </div>

          <div style={{ flex: 1, overflow: 'auto', padding: '8px 12px' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '11.5px',
                textAlign: 'left',
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--border, rgba(148,163,184,0.28))',
                    color: 'var(--text-soft, #94a3b8)',
                    fontSize: '10.5px',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  <th style={{ padding: '7px 8px' }}>Roseta</th>
                  <th style={{ padding: '7px 8px' }}>Departamento</th>
                  <th style={{ padding: '7px 8px' }}>PC / Equipo</th>
                  <th style={{ padding: '7px 8px' }}>Patch Panel / Puerto Switch</th>
                  <th style={{ padding: '7px 8px' }}>VLAN</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Estado (UP/DOWN)</th>
                </tr>
              </thead>
              <tbody>
                {patchPanelRows.map(({ floorId, slot, pcNode, route, isUp, statusReason }) => (
                  <tr
                    key={slot.id}
                    style={{
                      borderBottom: '1px solid var(--border, rgba(148,163,184,0.12))',
                      background: pcNode ? 'rgba(255,255,255,0.02)' : 'transparent',
                    }}
                  >
                    <td className="mono" style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          minWidth: '24px',
                          textAlign: 'center',
                          marginRight: '6px',
                          padding: '1px 4px',
                          borderRadius: '3px',
                          fontSize: '10px',
                          fontWeight: 700,
                          background: 'rgba(148,163,184,0.16)',
                          color: 'var(--text-soft, #cbd5e1)',
                        }}
                      >
                        {FLOOR_BADGE[floorId]}
                      </span>
                      <strong>{slot.portLabel}</strong>
                    </td>
                    <td style={{ padding: '6px 8px', color: 'var(--text-soft, #cbd5e1)' }}>
                      {slot.departmentLabel}
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      {pcNode ? (
                        <button
                          type="button"
                          className="btn btn-secondary mono"
                          style={{
                            padding: '2px 7px',
                            fontSize: '11px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                          title={`Abrir Terminal SSH en ${pcNode.hostname}`}
                          onClick={() => openTerminalForNode(pcNode.id)}
                        >
                          <span>{pcNode.name}</span>
                          <span className="muted-text" style={{ fontSize: '10px' }}>
                            {pcNode.ip ?? 'sin-ip'}
                          </span>
                        </button>
                      ) : (
                        <span className="muted-text mono" style={{ fontSize: '11px' }}>
                          — Libre —
                        </span>
                      )}
                    </td>
                    <td
                      className="mono"
                      style={{
                        padding: '6px 8px',
                        fontSize: '11px',
                        color: 'var(--text, #e2e8f0)',
                      }}
                    >
                      {route}
                    </td>
                    <td className="mono" style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          padding: '2px 6px',
                          borderRadius: '3px',
                          fontSize: '10.5px',
                          background: 'var(--accent-soft, rgba(56,189,248,0.12))',
                          border: '1px solid var(--accent-border, rgba(56,189,248,0.3))',
                          color: 'var(--accent-text, #7dd3fc)',
                        }}
                      >
                        {slot.vlanName}
                      </span>
                    </td>
                    <td style={{ padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span
                        className="mono"
                        title={statusReason}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          border: `1px solid ${isUp ? 'var(--ok-border, rgba(34,197,94,0.45))' : 'var(--danger-border, rgba(239,68,68,0.4))'}`,
                          background: isUp
                            ? 'var(--ok-soft, rgba(34,197,94,0.12))'
                            : 'var(--danger-soft, rgba(239,68,68,0.1))',
                          color: isUp ? 'var(--ok-text, #4ade80)' : 'var(--danger-text, #f87171)',
                        }}
                      >
                        <span>{isUp ? '● UP' : '○ DOWN'}</span>
                        {!isUp && (
                          <span style={{ fontWeight: 400, opacity: 0.8 }}>({statusReason})</span>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="topology-body">
          {/* Left Warehouse & Legend Sidebar */}
          <aside className="topology-warehouse" aria-label="Almacén y leyenda de equipos">
            <div className="topology-warehouse__title">EQUIPOS</div>
            <div className="topology-legend" style={{ marginTop: 0 }}>
              <div className="topology-legend__row">
                <span className="dot dot--isp" /> ISP / ODF (B1)
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--router" /> Router (L3)
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--switch" /> Switch (Core/Acc)
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--server" /> Servidor
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--pc" /> Cliente PC
              </div>
            </div>

            <div className="topology-legend">
              <div className="topology-warehouse__title">ENLACES / PAQUETES</div>
              <div className="topology-legend__row">
                <span className="dot dot--ok" /> OK / UP / ICMP
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--warn" /> Saturado
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--err" /> Fallo / DOWN
              </div>
              <div className="topology-legend__row">
                <span className="dot dot--isp" /> Consulta DNS
              </div>
            </div>

            <div className="topology-legend">
              <div className="topology-warehouse__title">ALMACÉN</div>
              <ul className="topology-warehouse__list">
                {WAREHOUSE_ITEMS.map((item) => (
                  <li key={item.name} className="topology-warehouse__item mono">
                    <span>{item.name}</span>
                    <span className="muted-text">{item.qty}</span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="topology-warehouse__hint">
              {layer === 'traffic' ? (
                <>
                  Haz clic en cualquier cable para simular <strong>saturación</strong> y pérdida de
                  paquetes.
                </>
              ) : (
                <>
                  Clic en <span className="mono">pc-04</span>, <span className="mono">pc-05</span>,{' '}
                  <span className="mono">srv-01</span> o <span className="mono">router-01</span>{' '}
                  para abrir su SSH.
                </>
              )}
            </p>
          </aside>

          {/* Main SVG Network Canvas */}
          <div
            className="topology-canvas-wrap"
            style={{ position: 'relative' }}
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.15 : -0.15;
              setZoom((z) => Math.max(0.5, Math.min(2.2, Number((z + delta).toFixed(2)))));
            }}
          >
            {/* Zoom + / - Controls */}
            <div
              style={{
                position: 'absolute',
                top: '10px',
                right: '10px',
                zIndex: 10,
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px',
                borderRadius: '8px',
                border: '1px solid var(--border, rgba(148,163,184,0.28))',
                background: 'var(--panel, rgba(15,23,42,0.85))',
                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '2px 8px', fontSize: '12px', fontWeight: 700 }}
                title="Alejar (-)"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              >
                −
              </button>
              <button
                type="button"
                className="btn btn-secondary mono"
                style={{ padding: '2px 8px', fontSize: '11px', minWidth: '48px' }}
                title="Restablecer zoom y centrado (Ctrl+0)"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '2px 8px', fontSize: '12px', fontWeight: 700 }}
                title="Acercar (+)"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              >
                +
              </button>
            </div>

            {(() => {
              const vbW = 660 / zoom;
              const vbH = 480 / zoom;
              const vbX = 330 - vbW / 2 + pan.x;
              const vbY = 240 - vbH / 2 + pan.y;
              return (
                <svg
                  ref={svgRef}
                  className="topology-svg"
                  viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
                  style={{ cursor: 'grab' }}
                  role="img"
                  aria-label="Diagrama de topología de red corporativa"
                  onPointerDown={(e) => {
                    panDragRef.current = {
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      startPanX: pan.x,
                      startPanY: pan.y,
                    };
                  }}
                  onPointerMove={(e) => {
                    const svg = svgRef.current;
                    if (!svg) return;
                    const rect = svg.getBoundingClientRect();
                    if (rect.width === 0 || rect.height === 0) return;
                    const scaleX = vbW / rect.width;
                    const scaleY = vbH / rect.height;

                    const panDrag = panDragRef.current;
                    if (panDrag) {
                      const dx = (e.clientX - panDrag.startClientX) * scaleX;
                      const dy = (e.clientY - panDrag.startClientY) * scaleY;
                      setPan({
                        x: Math.max(-400, Math.min(400, Math.round(panDrag.startPanX - dx))),
                        y: Math.max(-350, Math.min(350, Math.round(panDrag.startPanY - dy))),
                      });
                      return;
                    }

                    const drag = dragRef.current;
                    if (!drag) return;
                    const dx = (e.clientX - drag.startClientX) * scaleX;
                    const dy = (e.clientY - drag.startClientY) * scaleY;
                    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
                      drag.moved = true;
                    }
                    const nextX = Math.max(-320, Math.min(940, Math.round(drag.startX + dx)));
                    const nextY = Math.max(-240, Math.min(700, Math.round(drag.startY + dy)));
                    drag.lastX = nextX;
                    drag.lastY = nextY;
                    setNodePositionLocal(drag.nodeId, nextX, nextY);
                  }}
                  onPointerUp={() => {
                    panDragRef.current = null;
                    const drag = dragRef.current;
                    if (!drag) return;
                    dragRef.current = null;
                    if (drag.moved) {
                      suppressClickRef.current = true;
                      void persistNodePosition(drag.nodeId, drag.lastX, drag.lastY);
                    }
                  }}
                  onPointerLeave={() => {
                    panDragRef.current = null;
                    const drag = dragRef.current;
                    if (!drag) return;
                    dragRef.current = null;
                    if (drag.moved) {
                      void persistNodePosition(drag.nodeId, drag.lastX, drag.lastY);
                    }
                  }}
                >
                  <defs>
                    <pattern id="topo-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                      <path
                        d="M 24 0 L 0 0 0 24"
                        fill="none"
                        stroke="var(--svg-grid)"
                        strokeWidth="1"
                      />
                    </pattern>
                  </defs>

                  <rect x="-400" y="-400" width="1420" height="1260" fill="url(#topo-grid)" />

                  {/* Links */}
                  {visibleLinks.map((link) => {
                    const fromNode = nodeById.get(link.from);
                    const toNode = nodeById.get(link.to);
                    if (!fromNode || !toNode) return null;

                    const isTrunk = TRUNK_LINK_IDS.has(link.id);
                    const state =
                      health.linkStates[link.id] ?? (link.connected ? 'OK' : 'DISCONNECTED');
                    const up = isLinkOperational(link, health.linkStates);
                    const utilPct = Math.round(
                      ((link.trafficMbps ?? 0) / Math.max(1, link.bandwidthMbps)) * 100,
                    );
                    const strokeColor =
                      state === 'OK'
                        ? 'var(--ok)'
                        : state === 'SATURATED'
                          ? 'var(--warn)'
                          : state === 'ERROR'
                            ? 'var(--danger)'
                            : 'var(--faint)';
                    const midX = (fromNode.x + toNode.x) / 2;
                    const midY = (fromNode.y + toNode.y) / 2;
                    const isTrafficInteractive = layer === 'traffic' && link.connected;

                    const showPill =
                      layer === 'traffic' ||
                      isTrunk ||
                      state === 'ERROR' ||
                      state === 'SATURATED';

                    const pillText =
                      state === 'ERROR'
                        ? 'ERR RUTA'
                        : layer === 'traffic'
                          ? `${utilPct}% · ${formatBandwidthShort(link.bandwidthMbps)}`
                          : state === 'SATURATED'
                            ? `SAT ${utilPct}%`
                            : isTrunk
                              ? `${up ? 'UP' : 'DOWN'} · ${formatBandwidthShort(link.bandwidthMbps)}`
                              : `${link.bandwidthMbps} Mbps`;

                    return (
                      <g
                        key={link.id}
                        className={isTrafficInteractive ? 'svg-link--clickable' : undefined}
                        onClick={() => {
                          if (isTrafficInteractive) cycleLinkCongestion(link.id);
                        }}
                      >
                        <title>
                          {link.name}: {up ? 'UP' : 'DOWN'} ({link.trafficMbps ?? 0}/
                          {link.bandwidthMbps} Mbps)
                          {isTrafficInteractive ? ' — clic para alternar saturación' : ''}
                        </title>

                        {isTrafficInteractive && (
                          <line
                            x1={fromNode.x}
                            y1={fromNode.y}
                            x2={toNode.x}
                            y2={toNode.y}
                            stroke="transparent"
                            strokeWidth={16}
                          />
                        )}

                        <line
                          x1={fromNode.x}
                          y1={fromNode.y}
                          x2={toNode.x}
                          y2={toNode.y}
                          stroke={strokeColor}
                          strokeWidth={
                            state === 'ERROR' || state === 'SATURATED'
                              ? 3.2
                              : isTrunk
                                ? 2.8
                                : 2.1
                          }
                          strokeDasharray={state === 'DISCONNECTED' ? '6 5' : undefined}
                          strokeLinecap="round"
                        />

                        {showPill && (
                          <g transform={`translate(${midX}, ${midY})`}>
                            <rect
                              x={-48}
                              y={-10}
                              width={96}
                              height={20}
                              rx={4}
                              fill="var(--svg-pill-bg)"
                              stroke={strokeColor}
                              strokeWidth={1}
                            />
                            <text
                              x={0}
                              y={4}
                              textAnchor="middle"
                              className="svg-link-label"
                              fill={
                                state === 'ERROR' || state === 'DISCONNECTED'
                                  ? 'var(--danger-text)'
                                  : state === 'SATURATED'
                                    ? 'var(--warn-text)'
                                    : isTrunk
                                      ? 'var(--ok-text)'
                                      : 'var(--text-soft)'
                              }
                            >
                              {pillText}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Nodes */}
                  {visibleNodes.map((node) => {
                    const roleColor = NODE_ROLE_COLOR[node.type];
                    const isError = node.status === 'ERROR';
                    const clickable = node.type !== 'SWITCH' && node.type !== 'ISP';
                    const http443 = node.services.find((svc) => svc.port === 443);
                    const dns53 = node.services.find((svc) => svc.port === 53);
                    const { w, h, rx } = getNodeDimensions(node);
                    const left = -w / 2;
                    const top = -h / 2;
                    const textX = node.type === 'SWITCH' ? -42 : -48;
                    const nodeFloor = nodeFloorById.get(node.id) ?? 'main-company';
                    const isCrossFloorPeer =
                      selectedFloor !== 'all' && !primaryNodeIds.has(node.id);

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        className={`svg-node ${clickable ? 'svg-node--clickable' : ''}`}
                        style={{ cursor: 'grab', opacity: isCrossFloorPeer ? 0.52 : 1 }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragRef.current = {
                            nodeId: node.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startX: node.x,
                            startY: node.y,
                            lastX: node.x,
                            lastY: node.y,
                            moved: false,
                          };
                        }}
                        onClick={() => {
                          if (suppressClickRef.current) {
                            suppressClickRef.current = false;
                            return;
                          }
                          if (clickable) openTerminalForNode(node.id);
                        }}
                      >
                        {clickable && <title>Abrir Terminal SSH en {node.hostname}</title>}

                        <rect
                          x={left}
                          y={top}
                          width={w}
                          height={h}
                          rx={rx}
                          className="svg-node-box"
                          stroke={isError ? 'var(--danger)' : roleColor}
                          strokeWidth={isError ? 2.4 : 1.5}
                        />

                        {node.type === 'ROUTER' && (
                          <rect
                            x={left + 3}
                            y={top + 3}
                            width={w - 6}
                            height={h - 6}
                            rx={4}
                            fill="none"
                            stroke={roleColor}
                            strokeOpacity={0.35}
                            strokeWidth={1}
                          />
                        )}

                        {node.type !== 'ISP' && (
                          <rect x={left} y={top} width={6} height={h} rx={2} fill={roleColor} />
                        )}

                        {renderNodeIcon(node.type, roleColor)}

                        {/* Floor code pill (B1 / P1 / P2) */}
                        <g transform={`translate(${w / 2 - 44}, ${top + 6})`}>
                          <rect
                            x={0}
                            y={0}
                            width={22}
                            height={14}
                            rx={3}
                            fill="rgba(148,163,184,0.16)"
                            stroke="rgba(148,163,184,0.35)"
                            strokeWidth={0.8}
                          />
                          <text
                            x={11}
                            y={10}
                            textAnchor="middle"
                            fontSize="8.5"
                            fontWeight={700}
                            fill="var(--text-soft)"
                          >
                            {FLOOR_BADGE[nodeFloor]}
                          </text>
                        </g>

                        <circle
                          cx={w / 2 - 12}
                          cy={top + 13}
                          r={4.2}
                          fill={isError ? 'var(--danger)' : 'var(--ok)'}
                        />

                        <text
                          x={textX}
                          y={top + (node.type === 'SWITCH' ? 20 : 21)}
                          textAnchor="start"
                          className="svg-node-title"
                        >
                          {node.name}
                        </text>

                        {node.ip ? (
                          <text x={textX} y={top + 38} textAnchor="start" className="svg-node-ip">
                            {node.ip}
                          </text>
                        ) : node.type === 'SWITCH' ? (
                          <text x={textX} y={top + 36} textAnchor="start" className="svg-node-muted">
                            Capa 2 · {node.hostname}
                          </text>
                        ) : (
                          <text x={textX} y={top + 38} textAnchor="start" className="svg-node-muted">
                            Sin IP asignada
                          </text>
                        )}

                        {node.type === 'ISP' && (
                          <text
                            x={textX}
                            y={top + 50}
                            textAnchor="start"
                            className="svg-node-badge"
                            fill={roleColor}
                          >
                            ISP · WAN 100 Mbps
                          </text>
                        )}

                        {node.type === 'ROUTER' && (
                          <text
                            x={textX}
                            y={top + 54}
                            textAnchor="start"
                            className="svg-node-badge"
                            fill={roleColor}
                          >
                            ROUTER L3 · {node.hostname}
                          </text>
                        )}

                        {node.type === 'PC' && (
                          <text
                            x={textX}
                            y={top + 56}
                            textAnchor="start"
                            className="svg-node-badge"
                            fill={isError ? 'var(--danger-text)' : 'var(--ok-text)'}
                          >
                            {!node.ip
                              ? '[!] SIN NETPLAN'
                              : isError
                                ? '[!] ERROR CONECTIVIDAD'
                                : 'ONLINE · ' + node.hostname}
                          </text>
                        )}

                        {node.type === 'SERVER' && (
                          <g transform={`translate(${textX}, ${top + 48})`}>
                            <rect
                              x={0}
                              y={0}
                              width={76}
                              height={18}
                              rx={3}
                              fill={http443?.enabled ? 'var(--ok-soft)' : 'var(--danger-soft)'}
                              stroke={
                                http443?.enabled ? 'var(--ok-border)' : 'var(--danger-border)'
                              }
                              strokeWidth={1}
                            />
                            <text
                              x={6}
                              y={12.5}
                              textAnchor="start"
                              className="svg-node-badge"
                              fill={http443?.enabled ? 'var(--ok-text)' : 'var(--danger-text)'}
                            >
                              HTTP:443
                            </text>

                            {dns53 && (
                              <>
                                <rect
                                  x={82}
                                  y={0}
                                  width={56}
                                  height={18}
                                  rx={3}
                                  fill={
                                    dns53.enabled ? 'var(--accent-soft)' : 'var(--danger-soft)'
                                  }
                                  stroke={
                                    dns53.enabled ? 'var(--accent-border)' : 'var(--danger-border)'
                                  }
                                  strokeWidth={1}
                                />
                                <text
                                  x={88}
                                  y={12.5}
                                  textAnchor="start"
                                  className="svg-node-badge"
                                  fill={
                                    dns53.enabled ? 'var(--accent-text)' : 'var(--danger-text)'
                                  }
                                >
                                  DNS:53
                                </text>
                              </>
                            )}
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Live Animated Packets Traveling Along Cables */}
                  {activePackets.map((packet) => {
                    const pos = evaluatePacketPosition(packet, nodeById, frameNow);
                    if (!pos) return null;

                    const color =
                      packet.kind === 'DNS'
                        ? 'var(--node-isp)'
                        : packet.status === 'OK'
                          ? 'var(--ok)'
                          : packet.status === 'SATURATED'
                            ? 'var(--warn)'
                            : 'var(--danger)';
                    const tag =
                      packet.kind === 'DNS'
                        ? 'DNS'
                        : packet.status === 'LOSS'
                          ? 'DROP'
                          : packet.status === 'ERROR'
                            ? 'ERR'
                            : pos.returning
                              ? 'ACK'
                              : 'ICMP';

                    return (
                      <g
                        key={packet.id}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        opacity={pos.opacity}
                        pointerEvents="none"
                      >
                        <circle r={11} fill={color} fillOpacity={0.22} />
                        <circle r={6} fill={color} stroke="var(--svg-bg)" strokeWidth={1.6} />
                        <text x={10} y={3.5} className="svg-packet-tag" fill={color}>
                          {tag}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              );
            })()}
          </div>
        </div>
      )}

      {/* Bottom Live Console Log */}
      <footer className="topology-console mono" aria-live="polite">
        <span className="topology-console__prefix">Consola:</span>
        <div className="topology-console__lines">
          {recentLogs.length === 0 ? (
            <span className="muted-text">Sin eventos registrados.</span>
          ) : (
            recentLogs.map((entry, idx) => (
              <span
                key={entry.id}
                className={`topology-console__entry ${
                  entry.level === 'ERR'
                    ? 'is-err'
                    : entry.level === 'WARN'
                      ? 'is-warn'
                      : 'is-ok'
                } ${idx > 0 ? 'is-secondary' : ''}`}
                title={latestLog?.message}
              >
                [{entry.level}] {entry.message}
              </span>
            ))
          )}
        </div>
      </footer>
    </div>
  );
}
