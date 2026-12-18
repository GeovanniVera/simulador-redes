import { useState } from 'react';
import { useGameStore } from '../../store';
import { ServerAssemblyCanvas } from '../components/ServerAssemblyCanvas';
import { SimulatedMonitor } from '../components/SimulatedMonitor';
import { RackVisualizer } from '../components/RackVisualizer';

const RACK_UNITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export type ITRoomZone = 'servers' | 'employees' | 'workbench';

export function ITRoomApp() {
  const nodes = useGameStore((s) => s.nodes);
  const links = useGameStore((s) => s.links);
  const assets = useGameStore((s) => s.assets);
  const workbenchBuilds = useGameStore((s) => s.workbenchBuilds);
  const racks = useGameStore((s) => s.racks);
  const osIsos = useGameStore((s) => s.osIsos);
  const openTerminalForNode = useGameStore((s) => s.openTerminalForNode);
  const connectCableAsset = useGameStore((s) => s.connectCableAsset);
  const disconnectLink = useGameStore((s) => s.disconnectLink);
  const startWorkbenchBuild = useGameStore((s) => s.startWorkbenchBuild);
  const installComponentOnWorkbench = useGameStore((s) => s.installComponentOnWorkbench);
  const removeComponentFromWorkbench = useGameStore((s) => s.removeComponentFromWorkbench);
  const deployWorkbenchToNetwork = useGameStore((s) => s.deployWorkbenchToNetwork);
  const addRackFromAsset = useGameStore((s) => s.addRackFromAsset);
  const removeRack = useGameStore((s) => s.removeRack);
  const powerOnNodeBios = useGameStore((s) => s.powerOnNodeBios);
  const powerOffNode = useGameStore((s) => s.powerOffNode);
  const unmountRackNode = useGameStore((s) => s.unmountRackNode);
  const mountIsoOnNode = useGameStore((s) => s.mountIsoOnNode);
  const installOsOnNode = useGameStore((s) => s.installOsOnNode);
  const toggleService = useGameStore((s) => s.toggleService);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const openWindow = useGameStore((s) => s.openWindow);

  // 3rd Desktop Zones: Sala de Servidores (Grid -> Rack Interior) | Sala de Empleados | Sala de Trabajo
  const [zone, setZone] = useState<ITRoomZone>('servers');
  const [serverViewMode, setServerViewMode] = useState<'grid' | 'rack'>('grid');
  const [selectedRackId, setSelectedRackId] = useState<string>('rack-01');
  const [targetRackU, setTargetRackU] = useState<number>(4);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('srv-01');
  const [selectedWorkbenchId, setSelectedWorkbenchId] = useState<string>('');
  const [monitorNodeId, setMonitorNodeId] = useState<string | null>(null);
  const [rackView, setRackView] = useState<'front' | 'rear'>('front');
  const [highlightedCableId, setHighlightedCableId] = useState<string | null>(null);
  const [vgaConnectedNodeId, setVgaConnectedNodeId] = useState<string | null>(null);
  const [pduConnectedIds, setPduConnectedIds] = useState<Record<string, string>>({
    'srv-01': 'AC-1',
    'sw-core': 'AC-2',
    'router-01': 'AC-3',
  });
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const activeRack = racks.find((r) => r.id === selectedRackId) ?? racks[0];
  const rackNodes = nodes.filter((n) => typeof n.rackU === 'number');
  const currentRackNodes = rackNodes.filter(
    (n) => (n.rackId ?? 'rack-01') === (activeRack?.id ?? 'rack-01'),
  );
  const stationNodes = nodes.filter((n) => n.type === 'PC');
  const selectedNode =
    (zone === 'servers'
      ? currentRackNodes.find((n) => n.id === selectedNodeId) ?? currentRackNodes[0]
      : stationNodes.find((n) => n.id === selectedNodeId) ?? stationNodes[0]) ??
    nodes[0];

  const inStockAssets = assets.filter((a) => a.status === 'IN_STOCK');
  const rackAssetsInStock = inStockAssets.filter((a) => a.category === 'RACK');
  const chassisAssets = inStockAssets.filter((a) => a.category === 'CHASSIS');
  const modularComponentAssets = inStockAssets.filter(
    (a) =>
      a.category === 'MOTHERBOARD' ||
      a.category === 'PSU' ||
      a.category === 'CPU' ||
      a.category === 'RAM' ||
      a.category === 'STORAGE' ||
      a.category === 'NIC',
  );
  const cableAssets = inStockAssets.filter((a) => a.category === 'CABLE');

  const nodeLinks = selectedNode
    ? links.filter((l) => l.from === selectedNode.id || l.to === selectedNode.id)
    : [];

  const renderZoneNavbar = () => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          className={`btn ${zone === 'servers' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setZone('servers')}
        >
          Sala de Servidores ({racks.length} Racks)
        </button>
        <button
          type="button"
          className={`btn ${zone === 'employees' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setZone('employees')}
        >
          Sala de Empleados ({stationNodes.length} PCs)
        </button>
        <button
          type="button"
          className={`btn ${zone === 'workbench' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setZone('workbench')}
        >
          Sala de Trabajo ({workbenchBuilds.length})
        </button>
      </div>

      <div style={{ display: 'flex', gap: '6px' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setBrowserTab('store');
            openWindow('browser');
          }}
        >
          Ir a Tienda
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setBrowserTab('inventory');
            openWindow('browser');
          }}
        >
          Almacén ({inStockAssets.length})
        </button>
      </div>
    </div>
  );

  // =========================================================================
  // ZONA 3: SALA DE TRABAJO (ENSAMBLAJE)
  // =========================================================================
  if (zone === 'workbench') {
    const activeWb =
      workbenchBuilds.find((w) => w.id === selectedWorkbenchId) ?? workbenchBuilds[0];
    const freeRackUnits = RACK_UNITS.filter(
      (u) => !currentRackNodes.some((n) => n.rackU === u),
    );

    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '10px', padding: '12px' }}>
        {renderZoneNavbar()}

        {notice && (
          <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`} style={{ padding: '6px 10px', alignSelf: 'flex-start' }}>
            {notice.text}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: '12px', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* Izquierda: Selección de Chasis/Equipos en Mesa y Piezas */}
          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '4px' }}>
            <strong style={{ fontSize: '12px' }}>1. Iniciar desde Gabinete en Almacén</strong>
            {chassisAssets.length === 0 ? (
              <div className="muted-text" style={{ fontSize: '12px' }}>
                Sin gabinetes en almacén. Compra uno en la Tienda (Rack 2U o Torre ATX).
              </div>
            ) : (
              chassisAssets.map((c) => (
                <div
                  key={c.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(148,163,184,0.22)',
                    background: 'rgba(15,23,42,0.45)',
                    fontSize: '12px',
                  }}
                >
                  <div>
                    <div className="mono" style={{ fontWeight: 600 }}>{c.name}</div>
                    <div className="muted-text" style={{ fontSize: '11px' }}>
                      {c.catalog_id.includes('rack') ? 'Servidor Rack' : 'PC Escritorio'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={async () => {
                      const res = await startWorkbenchBuild(c.id);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                  >
                    + Armar
                  </button>
                </div>
              ))
            )}

            {workbenchBuilds.length > 0 && (
              <>
                <strong style={{ fontSize: '12px', marginTop: '4px' }}>Equipos en Mesa ({workbenchBuilds.length})</strong>
                {workbenchBuilds.map((wb) => {
                  const active = activeWb?.id === wb.id;
                  return (
                    <button
                      key={wb.id}
                      type="button"
                      onClick={() => setSelectedWorkbenchId(wb.id)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid',
                        borderColor: active ? '#3b82f6' : 'rgba(148,163,184,0.22)',
                        background: active ? 'rgba(59,130,246,0.14)' : 'rgba(15,23,42,0.45)',
                        color: 'inherit',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <span className="mono" style={{ fontSize: '12px', fontWeight: 600 }}>{wb.name}</span>
                      <span className="muted-text mono" style={{ fontSize: '11px' }}>${wb.total_cost}</span>
                    </button>
                  );
                })}
              </>
            )}

            {activeWb && (
              <>
                <strong style={{ fontSize: '12px', marginTop: '4px' }}>Piezas Instaladas (Quitar)</strong>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    padding: '8px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, rgba(148,163,184,0.28))',
                    background: 'var(--panel-raised, rgba(148,163,184,0.08))',
                  }}
                >
                  {[
                    activeWb.build.motherboard && { key: 'motherboard', label: 'PCB', name: activeWb.build.motherboard.name },
                    activeWb.build.psu && { key: 'psu', label: 'PSU', name: activeWb.build.psu.name },
                    activeWb.build.cpu && { key: 'cpu', label: 'CPU', name: activeWb.build.cpu.name },
                    ...activeWb.build.ram_slots.map((r, i) =>
                      r ? { key: `ram:${i}`, label: `DIMM_${i}`, name: r.name } : null,
                    ),
                    ...activeWb.build.storage_slots.map((s) =>
                      s.drive ? { key: `storage:${s.slot_name}`, label: s.slot_name, name: s.drive.component.name } : null,
                    ),
                    ...activeWb.build.pcie_nics.map((n, i) =>
                      n ? { key: `nic:${i}`, label: `PCIe_${i}`, name: n.name } : null,
                    ),
                  ]
                    .filter((x): x is { key: string; label: string; name: string } => Boolean(x))
                    .map((item) => (
                      <div
                        key={item.key}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '11px',
                          gap: '6px',
                          padding: '4px 6px',
                          borderRadius: '6px',
                          border: '1px solid var(--border, rgba(148,163,184,0.2))',
                          background: 'var(--panel, transparent)',
                        }}
                      >
                        <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong>{item.label}:</strong> {item.name}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: '10px', padding: '2px 8px', flexShrink: 0 }}
                          onClick={async () => {
                            const res = await removeComponentFromWorkbench(activeWb.id, item.key);
                            setNotice({ ok: res.ok, text: res.message });
                          }}
                        >
                          Quitar
                        </button>
                      </div>
                    ))}
                  {!activeWb.build.motherboard && !activeWb.build.psu && (
                    <span className="muted-text" style={{ fontSize: '11px' }}>
                      Solo gabinete instalado. Agrega PCB y PSU abajo.
                    </span>
                  )}
                </div>

                <strong style={{ fontSize: '12px', marginTop: '4px' }}>Almacén Disponible (Instalar)</strong>
                {modularComponentAssets.length === 0 ? (
                  <div className="muted-text" style={{ fontSize: '11px' }}>
                    No hay piezas sueltas en almacén. Cómpralas en la Tienda.
                  </div>
                ) : (
                  modularComponentAssets.map((asset) => (
                    <div
                      key={asset.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '11px',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--border, rgba(148,163,184,0.24))',
                        background: 'var(--panel-raised, rgba(148,163,184,0.08))',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="mono" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          [{asset.category}] {asset.name}
                        </div>
                        <div className="muted-text mono" style={{ fontSize: '10px' }}>
                          {asset.specs_summary}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ fontSize: '10px', padding: '3px 10px', flexShrink: 0 }}
                        onClick={async () => {
                          const res = await installComponentOnWorkbench(asset.id, activeWb.id);
                          setNotice({ ok: res.ok, text: res.message });
                        }}
                      >
                        Instalar
                      </button>
                    </div>
                  ))
                )}
              </>
            )}
          </div>

          {/* Derecha: SVG en Capas + Checklist + Insertar en Rack */}
          {activeWb ? (
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <ServerAssemblyCanvas
                title={activeWb.name}
                targetType={activeWb.target_type}
                build={activeWb.build}
                onGuideClick={async (cat) => {
                  const match = modularComponentAssets.find((a) => a.category === cat);
                  if (!match) {
                    setNotice({ ok: false, text: `No tienes ${cat} en almacén. Cómpralo en la Tienda.` });
                    return;
                  }
                  const res = await installComponentOnWorkbench(match.id, activeWb.id);
                  setNotice({ ok: res.ok, text: res.message });
                }}
              />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border, rgba(148,163,184,0.28))',
                  background: 'var(--panel-raised, rgba(148,163,184,0.08))',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'PCB', ok: Boolean(activeWb.build.motherboard) },
                    { label: 'PSU', ok: Boolean(activeWb.build.psu) },
                    { label: 'CPU', ok: Boolean(activeWb.build.cpu) },
                    { label: 'RAM', ok: activeWb.build.ram_slots.some(Boolean) },
                    { label: 'Disco', ok: activeWb.build.storage_slots.some((s) => s.drive) },
                  ].map((s) => (
                    <span
                      key={s.label}
                      className={`badge ${s.ok ? 'badge--ok' : 'badge--muted'} mono`}
                      style={{ fontSize: '11px' }}
                    >
                      {s.ok ? '✓' : '✗'} {s.label}
                    </span>
                  ))}
                </div>

                {activeWb.target_type === 'SERVER' ? (
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <select
                      value={activeRack?.id ?? 'rack-01'}
                      onChange={(e) => setSelectedRackId(e.target.value)}
                      style={{ fontSize: '12px', padding: '4px 8px' }}
                    >
                      {racks.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={freeRackUnits.includes(targetRackU) ? targetRackU : (freeRackUnits[0] ?? 1)}
                      onChange={(e) => setTargetRackU(Number(e.target.value))}
                      style={{ fontSize: '12px', padding: '4px 8px' }}
                    >
                      {freeRackUnits.map((u) => (
                        <option key={u} value={u}>
                          Bahía U{u}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: '12px' }}
                      onClick={async () => {
                        const u = freeRackUnits.includes(targetRackU)
                          ? targetRackU
                          : (freeRackUnits[0] ?? 1);
                        const res = await deployWorkbenchToNetwork(
                          activeWb.id,
                          activeRack?.id ?? 'rack-01',
                          u,
                        );
                        setNotice({ ok: res.ok, text: res.message });
                        if (res.ok) {
                          setServerViewMode('rack');
                          setZone('servers');
                        }
                      }}
                    >
                      Insertar en Rack
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ fontSize: '12px' }}
                    onClick={async () => {
                      const res = await deployWorkbenchToNetwork(activeWb.id, null, null);
                      setNotice({ ok: res.ok, text: res.message });
                      if (res.ok) {
                        setZone('employees');
                      }
                    }}
                  >
                    Ubicar en Sala de Empleados
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="muted-text" style={{ padding: '20px', fontSize: '12px' }}>
              Selecciona o inicia un gabinete a la izquierda para abrir el lienzo de ensamblaje.
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // ZONA 1 & 2: SALA DE SERVIDORES (RACK) | SALA DE EMPLEADOS (PCs)
  // =========================================================================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '10px', padding: '12px' }}>
      {renderZoneNavbar()}

      {notice && (
        <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`} style={{ padding: '6px 10px', alignSelf: 'flex-start' }}>
          {notice.text}
        </div>
      )}

      {zone === 'servers' && serverViewMode === 'grid' ? (
        /* NIVEL 1: GRID DE RACKS */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <strong style={{ fontSize: '14px' }}>Racks instalados ({racks.length})</strong>
              <div className="muted-text" style={{ fontSize: '11px' }}>
                Haz clic en un Rack para entrar. Solo puedes retirar un Rack si no tiene equipos dentro.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '12px' }}
              onClick={async () => {
                const rackAsset = rackAssetsInStock[0];
                if (!rackAsset) {
                  setNotice({
                    ok: false,
                    text: 'No tienes Racks 12U en almacén. Compra uno en la Tienda.',
                  });
                  return;
                }
                const res = await addRackFromAsset(rackAsset.id);
                setNotice({ ok: res.ok, text: res.message });
              }}
            >
              + Agregar Rack ({rackAssetsInStock.length} en almacén)
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: '12px',
            }}
          >
            {racks.map((rack) => {
              const nodesInRack = rackNodes.filter((n) => (n.rackId ?? 'rack-01') === rack.id);
              const hasErrors = nodesInRack.some((n) => n.status === 'ERROR');
              return (
                <div
                  key={rack.id}
                  style={{
                    border: '1px solid var(--border, rgba(148,163,184,0.28))',
                    borderRadius: '10px',
                    padding: '14px',
                    background: 'var(--panel-raised, rgba(15,23,42,0.35))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div className="mono" style={{ fontSize: '13px', fontWeight: 700 }}>{rack.name}</div>
                      <div className="mono muted-text" style={{ fontSize: '11px' }}>
                        Ocupación: {nodesInRack.length}/{rack.units}U
                      </div>
                    </div>
                    <span className={`badge ${hasErrors ? 'badge--error' : nodesInRack.length > 0 ? 'badge--ok' : 'badge--muted'}`}>
                      {hasErrors ? 'ALERTA' : nodesInRack.length > 0 ? 'ACTIVO' : 'VACÍO'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minHeight: '64px' }}>
                    {nodesInRack.length === 0 ? (
                      <span className="muted-text" style={{ fontSize: '11px' }}>
                        (Sin equipos montados)
                      </span>
                    ) : (
                      nodesInRack.map((n) => (
                        <div
                          key={n.id}
                          className="mono"
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '11px',
                            padding: '3px 6px',
                            borderRadius: '4px',
                            background: 'var(--panel, rgba(15,23,42,0.4))',
                          }}
                        >
                          <span>U{n.rackU}: {n.id.toUpperCase()}</span>
                          <span style={{ color: n.status === 'ONLINE' ? '#4ade80' : n.status === 'ERROR' ? '#fb7185' : '#94a3b8' }}>
                            {n.status}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: 'auto' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1, fontSize: '12px' }}
                      onClick={() => {
                        setSelectedRackId(rack.id);
                        setServerViewMode('rack');
                      }}
                    >
                      Entrar al Rack →
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '11px' }}
                      title={
                        nodesInRack.length > 0
                          ? 'Desmonta todos los equipos antes de retirar este Rack'
                          : 'Retirar Rack y devolver al Almacén'
                      }
                      onClick={async () => {
                        const res = await removeRack(rack.id);
                        setNotice({ ok: res.ok, text: res.message });
                      }}
                    >
                      Retirar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
      <div
        style={
          zone === 'servers'
            ? { display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: '4px' }
            : { display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: '12px', flex: 1, minHeight: 0, overflow: 'hidden' }
        }
      >
        {/* Sala de Servidores (Nivel 2: Rack 12U 100% ancho) o Sala de Empleados (PCs) */}
        <div
          style={
            zone === 'servers'
              ? { display: 'flex', flexDirection: 'column', gap: '8px' }
              : { overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', paddingRight: '4px' }
          }
        >
          {zone === 'servers' ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '11px', padding: '4px 10px' }}
                  onClick={() => setServerViewMode('grid')}
                >
                  ← Volver a Racks
                </button>
                <strong className="mono" style={{ fontSize: '13px' }}>
                  {activeRack?.name ?? 'Rack Principal 12U'}
                </strong>
              </div>
              <RackVisualizer
                currentRackId={activeRack?.id ?? 'rack-01'}
                allRacks={racks}
                allNodes={nodes}
                rackNodes={currentRackNodes}
                links={links}
                selectedNodeId={selectedNode?.id ?? ''}
                onSelectNode={(id) => setSelectedNodeId(id)}
                onSelectEmptySlot={(u) => {
                  setTargetRackU(u);
                  setZone('workbench');
                }}
              onTogglePower={async (node, hasPdu) => {
                const isOn = node.status !== 'OFFLINE' || Boolean(node.bios?.power_on);
                if (isOn) {
                  const res = await powerOffNode(node.id);
                  setNotice({ ok: res.ok, text: res.message });
                } else {
                  if (!hasPdu) {
                    setNotice({
                      ok: false,
                      text: `${node.id.toUpperCase()} sin alimentación AC. Ve a Vista Trasera y conecta su PSU a la PDU.`,
                    });
                    return;
                  }
                  if (node.hardwareBuild) {
                    const res = await powerOnNodeBios(node.id);
                    setNotice({ ok: res.ok, text: res.message });
                  } else {
                    setNotice({ ok: true, text: `${node.id.toUpperCase()} encendido.` });
                  }
                }
              }}
              onConnectNetNodes={async (fromId, toId) => {
                const cable = cableAssets[0];
                if (!cable) {
                  setNotice({ ok: false, text: 'Sin cables en almacén. Compra cables Cat6 en la Tienda.' });
                  return;
                }
                const res = await connectCableAsset(cable.id, fromId, toId);
                setNotice({ ok: res.ok, text: res.message });
              }}
              onDisconnectNetLink={async (linkId) => {
                const res = await disconnectLink(linkId);
                setNotice({ ok: res.ok, text: res.message });
              }}
              vgaConnectedNodeId={vgaConnectedNodeId}
              onVgaChange={setVgaConnectedNodeId}
              pduConnectedIds={pduConnectedIds}
              onPduChange={setPduConnectedIds}
              rackView={rackView}
              onRackViewChange={setRackView}
              selectedCableId={highlightedCableId}
              onSelectCableId={setHighlightedCableId}
            />
            </>
          ) : (
            stationNodes.map((pc) => {
              const isSelected = selectedNode?.id === pc.id;
              return (
                <button
                  key={pc.id}
                  type="button"
                  onClick={() => setSelectedNodeId(pc.id)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: isSelected ? '#3b82f6' : 'rgba(148,163,184,0.22)',
                    background: isSelected ? 'rgba(59,130,246,0.14)' : 'rgba(15,23,42,0.45)',
                    color: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600 }}>{pc.name}</div>
                    <div className="mono muted-text" style={{ fontSize: '11px' }}>
                      {pc.ip ?? 'Sin IP'} · {pc.hardware?.ram_mb ?? 2048} MB RAM
                    </div>
                  </div>
                  <span className={`badge ${pc.status === 'ONLINE' ? 'badge--ok' : pc.status === 'ERROR' ? 'badge--error' : 'badge--muted'}`}>
                    {pc.status}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Debajo del Rack (o Derecha en Sala de Empleados): Controles + Botón Monitor + Lista de cables */}
        {selectedNode && (
          <div
            style={{
              overflowY: zone === 'servers' ? 'visible' : 'auto',
              border: '1px solid var(--border, rgba(148,163,184,0.22))',
              borderRadius: '10px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              background: 'var(--panel, transparent)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px' }}>{selectedNode.name}</h3>
                <div className="mono muted-text" style={{ fontSize: '11px', marginTop: '2px' }}>
                  {selectedNode.ip ?? 'Sin IP'} · {selectedNode.status}
                  {vgaConnectedNodeId === selectedNode.id ? ' · VGA Conectado' : ' · Sin VGA'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: '11px', padding: '4px 10px' }}
                  onClick={() => setMonitorNodeId(selectedNode.id)}
                >
                  Abrir Monitor VGA/HDMI
                </button>
                {zone !== 'servers' && selectedNode.hardwareBuild && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={async () => {
                      const res = await powerOnNodeBios(selectedNode.id);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                  >
                    Encender
                  </button>
                )}
                {zone !== 'servers' && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={async () => {
                      const res = await powerOffNode(selectedNode.id);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                  >
                    Apagar
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '11px', padding: '4px 10px' }}
                  onClick={async () => {
                    const res = await unmountRackNode(selectedNode.id);
                    setNotice({ ok: res.ok, text: res.message });
                  }}
                >
                  {selectedNode.hardwareBuild ? 'Mandar a mesa de trabajo' : 'Devolver al Almacén'}
                </button>
              </div>
            </div>

            {/* Lista de cables por color + botón Desconectar */}
            {(() => {
              const pduOutlet = pduConnectedIds[selectedNode.id];
              const hasVga = vgaConnectedNodeId === selectedNode.id;
              const totalCount = nodeLinks.length + (pduOutlet ? 1 : 0) + (hasVga ? 1 : 0);

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '12px' }}>Conexiones traseras</strong>
                      {highlightedCableId && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: '10px', padding: '1px 6px' }}
                          onClick={() => setHighlightedCableId(null)}
                        >
                          Mostrar todos
                        </button>
                      )}
                    </div>
                    <span className="mono muted-text" style={{ fontSize: '11px' }}>
                      {totalCount} enlace{totalCount === 1 ? '' : 's'}
                    </span>
                  </div>

                  {totalCount === 0 && (
                    <div
                      className="muted-text"
                      style={{
                        fontSize: '11px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: '1px dashed var(--border, rgba(148,163,184,0.28))',
                      }}
                    >
                      Sin cables conectados. Usa <strong>Vista Trasera</strong> en el Rack para cablear.
                    </div>
                  )}

                  {pduOutlet && (() => {
                    const cableKey = `pdu-${selectedNode.id}`;
                    const isSel = highlightedCableId === cableKey;
                    return (
                    <div
                      className="mono"
                      onClick={() => {
                        setHighlightedCableId(isSel ? null : cableKey);
                        if (!isSel) setRackView('rear');
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '11px',
                        padding: '5px 8px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        border: isSel ? '1.5px solid #f59e0b' : '1px solid rgba(245, 158, 11, 0.45)',
                        background: isSel ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.08)',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#f59e0b', flexShrink: 0 }} />
                        <span>
                          <strong>PDU AC:</strong> {selectedNode.id} ↔ {pduOutlet}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: '10px', padding: '2px 8px', flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = { ...pduConnectedIds };
                          delete next[selectedNode.id];
                          setPduConnectedIds(next);
                          if (isSel) setHighlightedCableId(null);
                          setNotice({ ok: true, text: `Corriente AC desconectada de ${selectedNode.id.toUpperCase()}.` });
                        }}
                      >
                        Desconectar
                      </button>
                    </div>
                    );
                  })()}

                  {hasVga && (() => {
                    const cableKey = `vga-${selectedNode.id}`;
                    const isSel = highlightedCableId === cableKey;
                    return (
                    <div
                      className="mono"
                      onClick={() => {
                        setHighlightedCableId(isSel ? null : cableKey);
                        if (!isSel) setRackView('rear');
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '11px',
                        padding: '5px 8px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        border: isSel ? '1.5px solid #a855f7' : '1px solid rgba(168, 85, 247, 0.45)',
                        background: isSel ? 'rgba(168, 85, 247, 0.22)' : 'rgba(168, 85, 247, 0.08)',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#a855f7', flexShrink: 0 }} />
                        <span>
                          <strong>VGA/HDMI:</strong> {selectedNode.id}:VGA ↔ KVM
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: '10px', padding: '2px 8px', flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setVgaConnectedNodeId(null);
                          if (isSel) setHighlightedCableId(null);
                          setNotice({ ok: true, text: `Cable VGA/HDMI desconectado de ${selectedNode.id.toUpperCase()}.` });
                        }}
                      >
                        Desconectar
                      </button>
                    </div>
                    );
                  })()}

                  {nodeLinks.map((l) => {
                    const cableKey = `net-${l.id}`;
                    const isSel = highlightedCableId === cableKey;
                    return (
                    <div
                      key={l.id}
                      className="mono"
                      onClick={() => {
                        setHighlightedCableId(isSel ? null : cableKey);
                        if (!isSel) setRackView('rear');
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '11px',
                        padding: '5px 8px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        border: isSel ? '1.5px solid #38bdf8' : '1px solid rgba(56, 189, 248, 0.45)',
                        background: isSel ? 'rgba(56, 189, 248, 0.22)' : 'rgba(56, 189, 248, 0.08)',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#38bdf8', flexShrink: 0 }} />
                        <span>
                          <strong>Cat6:</strong> {l.from} ↔ {l.to} ({l.bandwidthMbps} Mbps)
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: '10px', padding: '2px 8px', flexShrink: 0 }}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const res = await disconnectLink(l.id);
                          if (isSel) setHighlightedCableId(null);
                          setNotice({ ok: res.ok, text: res.message });
                        }}
                      >
                        Desconectar
                      </button>
                    </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* Servicios */}
            {selectedNode.services.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <strong style={{ fontSize: '12px' }}>Servicios en ejecución</strong>
                {selectedNode.services.map((svc) => (
                  <div
                    key={svc.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '12px',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      background: 'rgba(15,23,42,0.28)',
                    }}
                  >
                    <span className="mono">{svc.name} :{svc.port}</span>
                    <button
                      type="button"
                      className={`btn ${svc.enabled ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ fontSize: '11px', padding: '2px 8px' }}
                      onClick={async () => {
                        const res = await toggleService(selectedNode.id, svc.id, !svc.enabled);
                        if (!res.ok) setNotice({ ok: res.ok, text: res.message });
                      }}
                    >
                      {svc.enabled ? 'Activo' : 'Detenido'}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '12px' }}
                onClick={() => openTerminalForNode(selectedNode.id)}
              >
                Abrir Terminal Ubuntu
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {monitorNodeId && nodes.find((n) => n.id === monitorNodeId) && (
        <SimulatedMonitor
          node={nodes.find((n) => n.id === monitorNodeId)!}
          osIsos={osIsos}
          onPowerOn={powerOnNodeBios}
          onMountIso={mountIsoOnNode}
          onInstallOs={installOsOnNode}
          onOpenTerminal={openTerminalForNode}
          onClose={() => setMonitorNodeId(null)}
        />
      )}
    </div>
  );
}
