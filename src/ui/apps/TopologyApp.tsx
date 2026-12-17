import { useEffect, useState } from 'react';
import type { NetworkNode, NodeType } from '../../core';
import { useGameStore, type AnimatedPacket } from '../../store';

export interface TopologyAppProps {
  layer: 'topology' | 'traffic';
}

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

  // Build ordered segment list (forward, plus reverse when roundTrip is true)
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

  // Dropped packets stop partway (~72% along path) and fade out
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

  const [frameNow, setFrameNow] = useState(() => Date.now());

  // Animate at 60fps only while at least one packet is actively traveling on the canvas
  useEffect(() => {
    if (activePackets.length === 0) return;
    let rafId = 0;
    const step = () => {
      setFrameNow(Date.now());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activePackets.length]);

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const latestLog = logs[logs.length - 1];
  const recentLogs = logs.slice(-2).reverse();

  return (
    <div className="topology-app">
      <div className="topology-body">
        {/* Left Warehouse & Legend Sidebar */}
        <aside className="topology-warehouse" aria-label="Almacén y leyenda de equipos">
          <div className="topology-warehouse__title">EQUIPOS</div>
          <div className="topology-legend" style={{ marginTop: 0 }}>
            <div className="topology-legend__row">
              <span className="dot dot--isp" /> ISP (WAN)
            </div>
            <div className="topology-legend__row">
              <span className="dot dot--router" /> Router (L3)
            </div>
            <div className="topology-legend__row">
              <span className="dot dot--switch" /> Switch (L2)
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
              <span className="dot dot--ok" /> OK / ICMP
            </div>
            <div className="topology-legend__row">
              <span className="dot dot--warn" /> Saturado
            </div>
            <div className="topology-legend__row">
              <span className="dot dot--err" /> Fallo / Pérdida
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
                <span className="mono">srv-01</span> o <span className="mono">router-01</span> para
                abrir su SSH.
              </>
            )}
          </p>
        </aside>

        {/* Main SVG Network Canvas */}
        <div className="topology-canvas-wrap">
          <svg
            className="topology-svg"
            viewBox="0 0 620 460"
            role="img"
            aria-label="Diagrama de topología de red corporativa"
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

            <rect width="620" height="460" fill="url(#topo-grid)" />

            {/* Links */}
            {links.map((link) => {
              const fromNode = nodeById.get(link.from);
              const toNode = nodeById.get(link.to);
              if (!fromNode || !toNode) return null;

              const state = health.linkStates[link.id] ?? (link.connected ? 'OK' : 'DISCONNECTED');
              const utilPct = Math.round(((link.trafficMbps ?? 0) / Math.max(1, link.bandwidthMbps)) * 100);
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

              return (
                <g
                  key={link.id}
                  className={isTrafficInteractive ? 'svg-link--clickable' : undefined}
                  onClick={() => {
                    if (isTrafficInteractive) cycleLinkCongestion(link.id);
                  }}
                >
                  {isTrafficInteractive && (
                    <title>
                      {link.name}: {utilPct}% carga ({link.trafficMbps ?? 0}/{link.bandwidthMbps}{' '}
                      Mbps) — clic para alternar saturación
                    </title>
                  )}

                  {/* Wide invisible hit target in traffic mode */}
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
                    strokeWidth={state === 'ERROR' || state === 'SATURATED' ? 3.2 : 2.3}
                    strokeDasharray={state === 'DISCONNECTED' ? '6 5' : undefined}
                    strokeLinecap="round"
                  />

                  {(layer === 'traffic' ||
                    link.id === 'link-isp-router' ||
                    state === 'ERROR' ||
                    state === 'SATURATED') && (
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
                          state === 'ERROR'
                            ? 'var(--danger-text)'
                            : state === 'SATURATED'
                              ? 'var(--warn-text)'
                              : 'var(--text-soft)'
                        }
                      >
                        {state === 'ERROR'
                          ? 'ERR RUTA'
                          : layer === 'traffic'
                            ? `${utilPct}% · ${link.bandwidthMbps}M`
                            : state === 'SATURATED'
                              ? `SAT ${utilPct}%`
                              : `${link.bandwidthMbps} Mbps`}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {nodes.map((node) => {
              const roleColor = NODE_ROLE_COLOR[node.type];
              const isError = node.status === 'ERROR';
              const clickable = node.type !== 'SWITCH' && node.type !== 'ISP';
              const http443 = node.services.find((svc) => svc.port === 443);
              const dns53 = node.services.find((svc) => svc.port === 53);
              const { w, h, rx } = getNodeDimensions(node);
              const left = -w / 2;
              const top = -h / 2;
              const textX = node.type === 'SWITCH' ? -42 : -48;

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  className={`svg-node ${clickable ? 'svg-node--clickable' : ''}`}
                  onClick={() => {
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

                  <circle
                    cx={w / 2 - 14}
                    cy={top + 14}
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
                        stroke={http443?.enabled ? 'var(--ok-border)' : 'var(--danger-border)'}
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
                            fill={dns53.enabled ? 'var(--accent-soft)' : 'var(--danger-soft)'}
                            stroke={dns53.enabled ? 'var(--accent-border)' : 'var(--danger-border)'}
                            strokeWidth={1}
                          />
                          <text
                            x={88}
                            y={12.5}
                            textAnchor="start"
                            className="svg-node-badge"
                            fill={dns53.enabled ? 'var(--accent-text)' : 'var(--danger-text)'}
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
                  <text
                    x={10}
                    y={3.5}
                    className="svg-packet-tag"
                    fill={color}
                  >
                    {tag}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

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
