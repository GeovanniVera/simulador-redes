import { useState } from 'react';
import type { NetworkLink, NetworkNode, ServerRack } from '../../types/domain';

export type RearTool = 'select' | 'cat6' | 'vga' | 'pdu' | 'disconnect';

export interface RearCable {
  id: string;
  type: 'cat6' | 'vga' | 'pdu';
  a: { deviceId: string; portId: string };
  b: { deviceId: string; portId: string };
  simLinkId?: string;
}

interface RearPort {
  id: string;
  label: string;
  type: 'pdu' | 'net' | 'video';
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RackVisualizerProps {
  currentRackId: string;
  allRacks: ServerRack[];
  allNodes: NetworkNode[];
  rackNodes: NetworkNode[];
  links: NetworkLink[];
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  onSelectEmptySlot: (rackU: number) => void;
  onTogglePower: (node: NetworkNode, hasPdu: boolean) => void;
  onConnectNetNodes: (fromNodeId: string, toNodeId: string) => Promise<void>;
  onDisconnectNetLink: (linkId: string) => Promise<void>;
  vgaConnectedNodeId: string | null;
  onVgaChange: (nodeId: string | null) => void;
  pduConnectedIds: Record<string, string>; // nodeId -> AC outlet id
  onPduChange: (next: Record<string, string>) => void;
  rackView?: 'front' | 'rear';
  onRackViewChange?: (view: 'front' | 'rear') => void;
  selectedCableId?: string | null;
  onSelectCableId?: (cableId: string | null) => void;
}

const SLOT_H = 40;
const RACK_TOP = 22;
const DEV_X = 62;
const DEV_W_FRONT = 516;
const DEV_W_REAR = 434;

const PDU_OUTLETS: Array<RearPort & { deviceId: string }> = Array.from({ length: 5 }, (_, i) => ({
  deviceId: 'pdu-rack',
  id: `AC-${i + 1}`,
  label: `AC-${i + 1}`,
  type: 'pdu',
  x: 542,
  y: 56 + i * 56,
  w: 44,
  h: 22,
}));

const INTER_RACK_PORTS: Array<RearPort & { deviceId: string }> = [
  { deviceId: 'inter-rack', id: 'LK-1', label: 'LK-1', type: 'net', x: 542, y: 368, w: 44, h: 22 },
  { deviceId: 'inter-rack', id: 'LK-2', label: 'LK-2', type: 'net', x: 542, y: 400, w: 44, h: 22 },
];

const KVM_PORT: RearPort & { deviceId: string } = {
  deviceId: 'kvm-monitor',
  id: 'HDMI-IN',
  label: 'KVM',
  type: 'video',
  x: 542,
  y: 472,
  w: 44,
  h: 24,
};

function getRearPortsForNode(node: NetworkNode): RearPort[] {
  const u = node.rackU ?? 1;
  const yCenter = RACK_TOP + (u - 1) * SLOT_H + 20;
  if (node.type === 'SWITCH') {
    return [
      { id: 'PSU', label: 'PSU', type: 'pdu', x: 100, y: yCenter, w: 40, h: 20 },
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `P${i + 1}`,
        label: `P${i + 1}`,
        type: 'net' as const,
        x: 190 + i * 36,
        y: yCenter,
        w: 26,
        h: 18,
      })),
      { id: 'UPL', label: 'UPL', type: 'net', x: 452, y: yCenter, w: 38, h: 20 },
    ];
  }
  if (node.type === 'ROUTER') {
    return [
      { id: 'PSU', label: 'PSU', type: 'pdu', x: 100, y: yCenter, w: 40, h: 20 },
      { id: 'WAN', label: 'WAN', type: 'net', x: 264, y: yCenter, w: 40, h: 20 },
      { id: 'LAN1', label: 'LAN1', type: 'net', x: 332, y: yCenter, w: 42, h: 20 },
      { id: 'LAN2', label: 'LAN2', type: 'net', x: 400, y: yCenter, w: 42, h: 20 },
    ];
  }
  // SERVER
  return [
    { id: 'PSU1', label: 'PSU1 AC', type: 'pdu', x: 112, y: yCenter, w: 54, h: 22 },
    { id: 'eth0', label: 'eth0', type: 'net', x: 256, y: yCenter, w: 38, h: 20 },
    { id: 'eth1', label: 'eth1', type: 'net', x: 310, y: yCenter, w: 38, h: 20 },
    { id: 'VGA', label: 'VGA/HDMI', type: 'video', x: 404, y: yCenter, w: 66, h: 22 },
  ];
}

function computeBezierPath(p1: { x: number; y: number }, p2: { x: number; y: number }): string {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const cx1 = p1.x + (Math.abs(dx) < 40 ? 48 : dx * 0.35);
  const cy1 = p1.y + (Math.abs(dy) < 20 ? 34 : dy * 0.15);
  const cx2 = p2.x - (Math.abs(dx) < 40 ? 48 : dx * 0.25);
  const cy2 = p2.y - (Math.abs(dy) < 20 ? -34 : dy * 0.15);
  return `M ${p1.x} ${p1.y} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${p2.x} ${p2.y}`;
}

export function RackVisualizer({
  currentRackId,
  allRacks,
  allNodes,
  rackNodes,
  links,
  selectedNodeId,
  onSelectNode,
  onSelectEmptySlot,
  onTogglePower,
  onConnectNetNodes,
  onDisconnectNetLink,
  vgaConnectedNodeId,
  onVgaChange,
  pduConnectedIds,
  onPduChange,
  rackView: controlledRackView,
  onRackViewChange,
  selectedCableId: controlledSelectedCableId,
  onSelectCableId,
}: RackVisualizerProps) {
  const [internalRackView, setInternalRackView] = useState<'front' | 'rear'>('front');
  const [activeTool, setActiveTool] = useState<RearTool>('select');
  const [pendingStart, setPendingStart] = useState<{
    deviceId: string;
    portId: string;
    type: 'pdu' | 'net' | 'video';
  } | null>(null);
  const [previewPos, setPreviewPos] = useState<{ x: number; y: number } | null>(null);
  const [internalSelectedCableId, setInternalSelectedCableId] = useState<string | null>(null);
  const [pendingInterRack, setPendingInterRack] = useState<{ localNodeId: string } | null>(null);
  const [interTargetRackId, setInterTargetRackId] = useState<string>('');
  const [interTargetNodeId, setInterTargetNodeId] = useState<string>('');

  const rackView = controlledRackView ?? internalRackView;
  const setRackView = (v: 'front' | 'rear') => {
    onRackViewChange?.(v);
    if (controlledRackView === undefined) setInternalRackView(v);
  };
  const selectedCableId =
    controlledSelectedCableId !== undefined ? controlledSelectedCableId : internalSelectedCableId;
  const setSelectedCableId = (id: string | null) => {
    onSelectCableId?.(id);
    if (controlledSelectedCableId === undefined) setInternalSelectedCableId(id);
  };
  const [hintText, setHintText] = useState<string>(
    'FRENTE · Botones de encendido físicos (Verde = ON, Gris = OFF)',
  );

  // Build unified rear cables list from simulation links + PDU + VGA
  const rackNodeMap = new Map(rackNodes.map((n) => [n.id, n]));
  const cables: RearCable[] = [];

  // PDU cables
  Object.entries(pduConnectedIds).forEach(([nodeId, outletId]) => {
    const node = rackNodeMap.get(nodeId);
    if (!node) return;
    const pduPortId = node.type === 'SERVER' ? 'PSU1' : 'PSU';
    cables.push({
      id: `pdu-${nodeId}`,
      type: 'pdu',
      a: { deviceId: nodeId, portId: pduPortId },
      b: { deviceId: 'pdu-rack', portId: outletId },
    });
  });

  // VGA cable
  if (vgaConnectedNodeId && rackNodeMap.has(vgaConnectedNodeId)) {
    cables.push({
      id: `vga-${vgaConnectedNodeId}`,
      type: 'vga',
      a: { deviceId: vgaConnectedNodeId, portId: 'VGA' },
      b: { deviceId: 'kvm-monitor', portId: 'HDMI-IN' },
    });
  }

  // Cat6 network cables (intra-rack and inter-rack via LK-1 / LK-2)
  const usedPortsByNode = new Map<string, number>();
  let interRackIdx = 0;
  links.forEach((l) => {
    const aInThis = rackNodeMap.has(l.from);
    const bInThis = rackNodeMap.has(l.to);
    if (!aInThis && !bInThis) return;

    const pickNetPort = (n: NetworkNode) => {
      const netPorts = getRearPortsForNode(n).filter((p) => p.type === 'net');
      const idx = usedPortsByNode.get(n.id) ?? 0;
      usedPortsByNode.set(n.id, idx + 1);
      return netPorts[idx % netPorts.length]?.id ?? 'eth0';
    };

    if (aInThis && bInThis) {
      const aNode = rackNodeMap.get(l.from)!;
      const bNode = rackNodeMap.get(l.to)!;
      cables.push({
        id: `net-${l.id}`,
        type: 'cat6',
        a: { deviceId: aNode.id, portId: pickNetPort(aNode) },
        b: { deviceId: bNode.id, portId: pickNetPort(bNode) },
        simLinkId: l.id,
      });
    } else {
      const localNode = aInThis ? rackNodeMap.get(l.from)! : rackNodeMap.get(l.to)!;
      const lkPort = INTER_RACK_PORTS[interRackIdx % INTER_RACK_PORTS.length]!.id;
      interRackIdx += 1;
      cables.push({
        id: `net-${l.id}`,
        type: 'cat6',
        a: { deviceId: localNode.id, portId: pickNetPort(localNode) },
        b: { deviceId: 'inter-rack', portId: lkPort },
        simLinkId: l.id,
      });
    }
  });

  const getPortCoords = (ref: { deviceId: string; portId: string }) => {
    if (ref.deviceId === 'kvm-monitor') return { x: KVM_PORT.x, y: KVM_PORT.y };
    if (ref.deviceId === 'inter-rack') {
      const lk = INTER_RACK_PORTS.find((p) => p.id === ref.portId);
      return lk ? { x: lk.x, y: lk.y } : { x: 542, y: 368 };
    }
    if (ref.deviceId === 'pdu-rack') {
      const out = PDU_OUTLETS.find((o) => o.id === ref.portId);
      return out ? { x: out.x, y: out.y } : { x: 542, y: 100 };
    }
    const dev = rackNodeMap.get(ref.deviceId);
    if (!dev) return { x: 0, y: 0 };
    const p = getRearPortsForNode(dev).find((pt) => pt.id === ref.portId);
    return p ? { x: p.x, y: p.y } : { x: 0, y: 0 };
  };

  const isPortConnected = (deviceId: string, portId: string) =>
    cables.some(
      (c) =>
        (c.a.deviceId === deviceId && c.a.portId === portId) ||
        (c.b.deviceId === deviceId && c.b.portId === portId),
    );

  const removeCable = async (cable: RearCable) => {
    if (cable.type === 'pdu') {
      const next = { ...pduConnectedIds };
      delete next[cable.a.deviceId];
      onPduChange(next);
      setHintText(`Corriente AC desconectada de ${cable.a.deviceId.toUpperCase()}.`);
    } else if (cable.type === 'vga') {
      onVgaChange(null);
      setHintText('Cable VGA/HDMI desconectado del monitor KVM.');
    } else if (cable.simLinkId) {
      await onDisconnectNetLink(cable.simLinkId);
      setHintText(`Cable Cat6 desconectado (${cable.a.deviceId} ↔ ${cable.b.deviceId}).`);
    }
    if (selectedCableId === cable.id) setSelectedCableId(null);
  };

  const handlePortClick = async (deviceId: string, port: RearPort) => {
    if (activeTool === 'select') {
      if (rackNodeMap.has(deviceId)) onSelectNode(deviceId);
      return;
    }

    if (activeTool === 'disconnect') {
      const found = cables.find(
        (c) =>
          (c.a.deviceId === deviceId && c.a.portId === port.id) ||
          (c.b.deviceId === deviceId && c.b.portId === port.id),
      );
      if (found) await removeCable(found);
      return;
    }

    const expectedType = activeTool === 'cat6' ? 'net' : activeTool === 'pdu' ? 'pdu' : 'video';
    if (port.type !== expectedType) {
      setHintText(`Puerto ${deviceId}:${port.id} incompatible con herramienta ${activeTool.toUpperCase()}.`);
      return;
    }
    if (isPortConnected(deviceId, port.id)) {
      setHintText(`${deviceId}:${port.id} ya tiene un cable conectado.`);
      return;
    }

    if (!pendingStart) {
      setPendingStart({ deviceId, portId: port.id, type: port.type });
      setHintText(`Punta A: ${deviceId}:${port.id} — haz clic en el puerto destino.`);
      return;
    }

    if (pendingStart.deviceId === deviceId && pendingStart.portId === port.id) {
      setPendingStart(null);
      setPreviewPos(null);
      return;
    }

    if (pendingStart.type === 'pdu') {
      const devId = pendingStart.deviceId === 'pdu-rack' ? deviceId : pendingStart.deviceId;
      const acId = pendingStart.deviceId === 'pdu-rack' ? pendingStart.portId : port.id;
      if (devId === 'pdu-rack' || acId === 'PSU' || acId === 'PSU1') {
        setHintText('Conecta la fuente PSU del equipo a una toma AC-1..AC-6 de la PDU.');
        return;
      }
      onPduChange({ ...pduConnectedIds, [devId]: acId });
      setHintText(`Corriente conectada: ${devId.toUpperCase()} → ${acId}`);
    } else if (pendingStart.type === 'video') {
      const devId = pendingStart.deviceId === 'kvm-monitor' ? deviceId : pendingStart.deviceId;
      if (devId === 'kvm-monitor') return;
      onVgaChange(devId);
      setHintText(`Monitor KVM conectado a ${devId.toUpperCase()}:VGA`);
    } else {
      if (pendingStart.deviceId === deviceId) {
        setHintText('No puedes conectar un equipo consigo mismo.');
        return;
      }
      if (pendingStart.deviceId === 'inter-rack' || deviceId === 'inter-rack') {
        const localNodeId =
          pendingStart.deviceId === 'inter-rack' ? deviceId : pendingStart.deviceId;
        if (localNodeId === 'inter-rack') {
          setHintText('Conecta un puerto de red del equipo hacia INTER-RACK.');
          return;
        }
        const otherRacks = allRacks.filter((r) => r.id !== currentRackId);
        if (otherRacks.length === 0) {
          setHintText('Necesitas al menos otro Rack en la sala para tender un cable Inter-Rack.');
          setPendingStart(null);
          setPreviewPos(null);
          return;
        }
        const firstRackId = otherRacks[0]!.id;
        const firstRemoteNode = allNodes.find((n) => n.rackId === firstRackId)?.id ?? '';
        setInterTargetRackId(firstRackId);
        setInterTargetNodeId(firstRemoteNode);
        setPendingInterRack({ localNodeId });
        setPendingStart(null);
        setPreviewPos(null);
        return;
      }
      await onConnectNetNodes(pendingStart.deviceId, deviceId);
      setHintText(`Cat6 conectado: ${pendingStart.deviceId} ↔ ${deviceId}`);
    }

    setPendingStart(null);
    setPreviewPos(null);
  };

  const isFront = rackView === 'front';
  const devW = isFront ? DEV_W_FRONT : DEV_W_REAR;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Front / Rear Toggle Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div className="theme-switch" role="tablist" aria-label="Cara del rack">
          <button
            type="button"
            role="tab"
            aria-selected={isFront}
            className={`theme-switch__btn ${isFront ? 'is-active' : ''}`}
            onClick={() => {
              setRackView('front');
              setPendingStart(null);
              setPreviewPos(null);
              setHintText('FRENTE · Botones de encendido físicos (Verde = ON, Gris = OFF)');
            }}
          >
            Vista Frontal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isFront}
            className={`theme-switch__btn ${!isFront ? 'is-active' : ''}`}
            onClick={() => {
              setRackView('rear');
              setPendingStart(null);
              setPreviewPos(null);
              setHintText('TRASERA · Regleta PDU (AC-1..6), puertos de red y video VGA/HDMI');
            }}
          >
            Vista Trasera
          </button>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          style={{ fontSize: '11px', padding: '4px 10px' }}
          onClick={() => {
            const next = isFront ? 'rear' : 'front';
            setRackView(next);
            setPendingStart(null);
            setPreviewPos(null);
          }}
        >
          ↻ Girar Rack
        </button>
      </div>

      {/* Subtitle + Cable Legend */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '11px' }}>
        <span className="mono muted-text">{hintText}</span>
        {!isFront && (
          <div className="mono muted-text" style={{ display: 'flex', gap: '10px' }}>
            <span style={{ color: '#38bdf8' }}>● Cat6</span>
            <span style={{ color: '#a855f7' }}>● VGA/HDMI</span>
            <span style={{ color: '#f59e0b' }}>● PDU AC</span>
          </div>
        )}
      </div>

      {/* 12U Rack SVG */}
      <div style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid #2a2f2c', background: '#0d0f0e' }}>
        <svg
          viewBox="0 0 640 536"
          style={{ width: '100%', height: 'auto', maxHeight: '560px', display: 'block', userSelect: 'none' }}
          onMouseMove={(e) => {
            if (!pendingStart || isFront) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width) * 640;
            const y = ((e.clientY - rect.top) / rect.height) * 536;
            setPreviewPos({ x, y });
          }}
        >
          <defs>
            <linearGradient id="rack-rail-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#202422" />
              <stop offset="50%" stopColor="#2d3330" />
              <stop offset="100%" stopColor="#1b1e1d" />
            </linearGradient>
            <linearGradient id="rack-face-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#262b29" />
              <stop offset="100%" stopColor="#181b1a" />
            </linearGradient>
            <linearGradient id="rack-rear-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1c201e" />
              <stop offset="100%" stopColor="#121514" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width="640" height="536" fill="#11161d" />
          <rect x="24" y="12" width="592" height="512" rx="8" fill="#181e27" stroke="#475569" strokeWidth="2" />
          <rect x="30" y="18" width="26" height="500" fill="url(#rack-rail-grad)" stroke="#475569" strokeWidth="1" />
          <rect x="584" y="18" width="26" height="500" fill="url(#rack-rail-grad)" stroke="#475569" strokeWidth="1" />

          {/* U1..U12 rails & empty slots */}
          {Array.from({ length: 12 }, (_, idx) => {
            const u = idx + 1;
            const y = RACK_TOP + idx * SLOT_H;
            const occupied = rackNodes.some((n) => n.rackU === u);
            return (
              <g key={u}>
                <text
                  x="43"
                  y={y + 24}
                  textAnchor="middle"
                  fontFamily="monospace"
                  fontSize="10.5"
                  fontWeight="700"
                  fill="#cbd5e1"
                >
                  U{u}
                </text>
                {!occupied && (
                  <g
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelectEmptySlot(u)}
                  >
                    <rect
                      x={DEV_X}
                      y={y + 3}
                      width={devW}
                      height={SLOT_H - 6}
                      rx="4"
                      fill="#141a22"
                      stroke="#3b4758"
                      strokeWidth="1.2"
                      strokeDasharray="5 3"
                    />
                    <text
                      x={DEV_X + devW / 2}
                      y={y + 23}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="10.5"
                      fontWeight="500"
                      fill="#94a3b8"
                    >
                      + Slot vacío (Montar / Ensamblar en U{u})
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {isFront ? (
            /* VISTA FRONTAL */
            rackNodes.map((node) => {
              const u = node.rackU ?? 1;
              const y = RACK_TOP + (u - 1) * SLOT_H + 3;
              const h = SLOT_H - 6;
              const isSelected = node.id === selectedNodeId;
              const isOn = node.status !== 'OFFLINE' || Boolean(node.bios?.power_on);
              const hasPdu = Boolean(pduConnectedIds[node.id]);

              return (
                <g
                  key={node.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectNode(node.id)}
                >
                  <rect
                    x={DEV_X}
                    y={y}
                    width={DEV_W_FRONT}
                    height={h}
                    rx="5"
                    fill="url(#rack-face-grad)"
                    stroke={isSelected ? '#38bdf8' : '#3a423e'}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                  <text
                    x={DEV_X + 20}
                    y={y + 21}
                    fontFamily="monospace"
                    fontSize="11.5"
                    fontWeight="700"
                    fill="#f8fafc"
                  >
                    {node.id.toUpperCase()}
                  </text>
                  <text
                    x={DEV_X + 108}
                    y={y + 21}
                    fontFamily="monospace"
                    fontSize="10"
                    fill="#cbd5e1"
                  >
                    {node.name.slice(0, 36)}
                  </text>

                  {/* Status LEDs */}
                  {[0, 1, 2, 3].map((l) => (
                    <circle
                      key={l}
                      cx={DEV_X + 380 + l * 14}
                      cy={y + 17}
                      r="2.4"
                      fill={isOn ? (l === 0 ? '#22c55e' : '#38bdf8') : '#334155'}
                    />
                  ))}

                  {/* Physical Power Button */}
                  <g
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectNode(node.id);
                      onTogglePower(node, hasPdu);
                    }}
                  >
                    <circle
                      cx={542}
                      cy={y + 17}
                      r="11"
                      fill="#0f1211"
                      stroke={isOn ? '#22c55e' : '#64748b'}
                      strokeWidth="2"
                    />
                    <circle
                      cx={542}
                      cy={y + 17}
                      r="5.5"
                      fill={isOn ? '#22c55e' : '#64748b'}
                    />
                  </g>
                </g>
              );
            })
          ) : (
            /* VISTA TRASERA */
            <>
              {/* Vertical PDU Strip */}
              <rect
                x="506"
                y={RACK_TOP + 4}
                width="72"
                height="492"
                rx="5"
                fill="#191b18"
                stroke="#524322"
                strokeWidth="1.5"
              />
              <text
                x="542"
                y="38"
                textAnchor="middle"
                fontFamily="monospace"
                fontSize="8.5"
                fontWeight="600"
                fill="#f59e0b"
              >
                PDU AC
              </text>

              {PDU_OUTLETS.map((outlet) => {
                const connected = isPortConnected('pdu-rack', outlet.id);
                const isStart =
                  pendingStart?.deviceId === 'pdu-rack' && pendingStart.portId === outlet.id;
                const isCompat = activeTool === 'pdu' && !connected;
                return (
                  <g
                    key={outlet.id}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePortClick('pdu-rack', outlet);
                    }}
                  >
                    <rect
                      x={outlet.x - outlet.w / 2}
                      y={outlet.y - outlet.h / 2}
                      width={outlet.w}
                      height={outlet.h}
                      rx="3"
                      fill={connected ? '#1a2420' : '#0b0d0c'}
                      stroke={isStart ? '#fbbf24' : connected || isCompat ? '#f59e0b' : '#4a534f'}
                      strokeWidth={isStart ? 2.2 : isCompat ? 1.8 : 1.1}
                    />
                    <text
                      x={outlet.x}
                      y={outlet.y + 3}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="7.5"
                      fill={connected ? '#f1f5f9' : '#9aa59f'}
                    >
                      {outlet.label}
                    </text>
                  </g>
                );
              })}

              {/* INTER-RACK Patch Block */}
              <text
                x="542"
                y="346"
                textAnchor="middle"
                fontFamily="monospace"
                fontSize="7.5"
                fontWeight="700"
                fill="#38bdf8"
              >
                INTER-RACK
              </text>
              {INTER_RACK_PORTS.map((lk) => {
                const connected = isPortConnected('inter-rack', lk.id);
                const isStart =
                  pendingStart?.deviceId === 'inter-rack' && pendingStart.portId === lk.id;
                const isCompat = activeTool === 'cat6' && !connected;
                return (
                  <g
                    key={lk.id}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePortClick('inter-rack', lk);
                    }}
                  >
                    <rect
                      x={lk.x - lk.w / 2}
                      y={lk.y - lk.h / 2}
                      width={lk.w}
                      height={lk.h}
                      rx="3"
                      fill={connected ? '#102438' : '#0b0d0c'}
                      stroke={isStart ? '#fbbf24' : connected || isCompat ? '#38bdf8' : '#4a534f'}
                      strokeWidth={isStart ? 2.2 : isCompat ? 1.8 : 1.1}
                    />
                    <text
                      x={lk.x}
                      y={lk.y + 3}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="7.5"
                      fontWeight="600"
                      fill={connected ? '#e0f2fe' : '#94a3b8'}
                    >
                      {lk.label}
                    </text>
                  </g>
                );
              })}

              {/* KVM Port */}
              {(() => {
                const connected = isPortConnected('kvm-monitor', KVM_PORT.id);
                const isStart =
                  pendingStart?.deviceId === 'kvm-monitor' && pendingStart.portId === KVM_PORT.id;
                const isCompat = activeTool === 'vga' && !connected;
                return (
                  <g
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePortClick('kvm-monitor', KVM_PORT);
                    }}
                  >
                    <rect
                      x={KVM_PORT.x - KVM_PORT.w / 2}
                      y={KVM_PORT.y - KVM_PORT.h / 2}
                      width={KVM_PORT.w}
                      height={KVM_PORT.h}
                      rx="3"
                      fill={connected ? '#1a2420' : '#0b0d0c'}
                      stroke={isStart ? '#fbbf24' : connected || isCompat ? '#a855f7' : '#4a534f'}
                      strokeWidth={isStart ? 2.2 : isCompat ? 1.8 : 1.1}
                    />
                    <text
                      x={KVM_PORT.x}
                      y={KVM_PORT.y + 3}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="7.5"
                      fill={connected ? '#f1f5f9' : '#9aa59f'}
                    >
                      {KVM_PORT.label}
                    </text>
                  </g>
                );
              })()}

              {/* Rear plates for mounted devices */}
              {rackNodes.map((node) => {
                const u = node.rackU ?? 1;
                const y = RACK_TOP + (u - 1) * SLOT_H + 3;
                const h = SLOT_H - 6;
                const isSelected = node.id === selectedNodeId;
                const ports = getRearPortsForNode(node);

                return (
                  <g
                    key={node.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelectNode(node.id)}
                  >
                    <rect
                      x={DEV_X}
                      y={y}
                      width={DEV_W_REAR}
                      height={h}
                      rx="4"
                      fill="url(#rack-rear-grad)"
                      stroke={isSelected ? '#38bdf8' : '#323835'}
                      strokeWidth={isSelected ? 2 : 1.2}
                    />
                    <text
                      x={DEV_X + 10}
                      y={y + 13}
                      fontFamily="monospace"
                      fontSize="7.5"
                      fill="#7c8781"
                    >
                      {node.id.toUpperCase()}
                    </text>
                    {ports.map((port) => {
                      const connected = isPortConnected(node.id, port.id);
                      const isStart =
                        pendingStart?.deviceId === node.id && pendingStart.portId === port.id;
                      const expected =
                        activeTool === 'cat6'
                          ? 'net'
                          : activeTool === 'pdu'
                            ? 'pdu'
                            : activeTool === 'vga'
                              ? 'video'
                              : null;
                      const isCompat = expected === port.type && !connected;
                      const strokeDef =
                        port.type === 'pdu' ? '#f59e0b' : port.type === 'video' ? '#a855f7' : '#38bdf8';

                      return (
                        <g
                          key={port.id}
                          style={{ cursor: 'pointer' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handlePortClick(node.id, port);
                          }}
                        >
                          <rect
                            x={port.x - port.w / 2}
                            y={port.y - port.h / 2}
                            width={port.w}
                            height={port.h}
                            rx="3"
                            fill={connected ? '#1a2420' : '#0b0d0c'}
                            stroke={
                              isStart
                                ? '#fbbf24'
                                : connected || isCompat
                                  ? strokeDef
                                  : '#4a534f'
                            }
                            strokeWidth={isStart ? 2.2 : isCompat ? 1.8 : 1.1}
                          />
                          <text
                            x={port.x}
                            y={port.y + 3}
                            textAnchor="middle"
                            fontFamily="monospace"
                            fontSize={port.w < 28 ? '7.2' : '8'}
                            fontWeight="600"
                            fill={connected ? '#ffffff' : '#e2e8f0'}
                          >
                            {port.label}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Bezier Cables (selected cable rendered on top with glow) */}
              {[...cables]
                .sort((a, b) => (a.id === selectedCableId ? 1 : b.id === selectedCableId ? -1 : 0))
                .map((cable) => {
                const p1 = getPortCoords(cable.a);
                const p2 = getPortCoords(cable.b);
                const d = computeBezierPath(p1, p2);
                const color =
                  cable.type === 'pdu' ? '#f59e0b' : cable.type === 'vga' ? '#a855f7' : '#38bdf8';
                const hasSelection = selectedCableId !== null;
                const isSel = selectedCableId === cable.id;
                const isDimmed = hasSelection && !isSel;
                const strokeColor = isDimmed ? '#475569' : color;

                return (
                  <g
                    key={cable.id}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (activeTool === 'disconnect') {
                        void removeCable(cable);
                      } else {
                        setSelectedCableId(isSel ? null : cable.id);
                      }
                    }}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isSel ? 6 : 3.2}
                      strokeLinecap="round"
                      opacity={isDimmed ? 0.22 : isSel ? 1 : 0.92}
                      style={
                        isSel
                          ? { filter: `drop-shadow(0 0 6px ${color}) drop-shadow(0 0 12px ${color})` }
                          : undefined
                      }
                    />
                    {isSel && (
                      <>
                        <circle cx={p1.x} cy={p1.y} r="7.5" fill="none" stroke={color} strokeWidth="2" opacity="0.95" />
                        <circle cx={p2.x} cy={p2.y} r="7.5" fill="none" stroke={color} strokeWidth="2" opacity="0.95" />
                      </>
                    )}
                    <circle cx={p1.x} cy={p1.y} r={isSel ? 4.5 : 3.6} fill={strokeColor} opacity={isDimmed ? 0.25 : 1} />
                    <circle cx={p2.x} cy={p2.y} r={isSel ? 4.5 : 3.6} fill={strokeColor} opacity={isDimmed ? 0.25 : 1} />
                  </g>
                );
              })}

              {pendingStart && previewPos && (
                <path
                  d={computeBezierPath(getPortCoords(pendingStart), previewPos)}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  pointerEvents="none"
                />
              )}
            </>
          )}
        </svg>
      </div>

      {/* Inter-Rack Quick Target Selector */}
      {pendingInterRack && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 10px',
            borderRadius: '8px',
            border: '1px solid #38bdf8',
            background: 'rgba(56, 189, 248, 0.12)',
            fontSize: '11px',
          }}
        >
          <strong className="mono">
            Troncal desde {pendingInterRack.localNodeId.toUpperCase()} hacia:
          </strong>
          <select
            value={interTargetRackId}
            onChange={(e) => {
              const rId = e.target.value;
              setInterTargetRackId(rId);
              const firstNode = allNodes.find((n) => n.rackId === rId)?.id ?? '';
              setInterTargetNodeId(firstNode);
            }}
            style={{ fontSize: '11px', padding: '3px 6px' }}
          >
            {allRacks
              .filter((r) => r.id !== currentRackId)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
          <select
            value={interTargetNodeId}
            onChange={(e) => setInterTargetNodeId(e.target.value)}
            style={{ fontSize: '11px', padding: '3px 6px' }}
          >
            {allNodes
              .filter((n) => n.rackId === interTargetRackId)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            style={{ fontSize: '11px', padding: '3px 10px' }}
            disabled={!interTargetNodeId}
            onClick={async () => {
              if (!interTargetNodeId) return;
              await onConnectNetNodes(pendingInterRack.localNodeId, interTargetNodeId);
              setHintText(
                `Troncal Inter-Rack conectado: ${pendingInterRack.localNodeId} ↔ ${interTargetNodeId}`,
              );
              setPendingInterRack(null);
            }}
          >
            Conectar Troncal
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ fontSize: '11px', padding: '3px 8px' }}
            onClick={() => setPendingInterRack(null)}
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Rear Cabling Toolbar */}
      {!isFront && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          {(
            [
              ['select', 'Seleccionar'],
              ['cat6', 'Cable Cat6 (Red)'],
              ['vga', 'Cable VGA/HDMI'],
              ['pdu', 'Corriente (PDU)'],
              ['disconnect', 'Desconectar'],
            ] as Array<[RearTool, string]>
          ).map(([toolId, label]) => (
            <button
              key={toolId}
              type="button"
              className={`btn ${activeTool === toolId ? 'btn-primary' : 'btn-secondary'}`}
              style={{ fontSize: '11px', padding: '4px 10px' }}
              onClick={() => {
                setActiveTool(toolId);
                setPendingStart(null);
                setPreviewPos(null);
              }}
            >
              {label}
            </button>
          ))}
          {pendingStart && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '11px', padding: '4px 8px' }}
              onClick={() => {
                setPendingStart(null);
                setPreviewPos(null);
              }}
            >
              Cancelar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
