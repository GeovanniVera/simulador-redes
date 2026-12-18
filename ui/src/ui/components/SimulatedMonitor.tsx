import { useState } from 'react';
import type { NetworkNode, OsIsoImage } from '../../types/domain';

interface SimulatedMonitorProps {
  node: NetworkNode;
  osIsos: OsIsoImage[];
  onPowerOn: (nodeId: string) => Promise<{ ok: boolean; message: string }>;
  onMountIso: (nodeId: string, isoId: string) => Promise<{ ok: boolean; message: string }>;
  onInstallOs: (nodeId: string, slotName: string) => Promise<{ ok: boolean; message: string }>;
  onOpenTerminal: (nodeId: string) => void;
  onClose: () => void;
}

export function SimulatedMonitor({
  node,
  osIsos,
  onPowerOn,
  onMountIso,
  onInstallOs,
  onOpenTerminal,
  onClose,
}: SimulatedMonitorProps) {
  const [selectedIsoId, setSelectedIsoId] = useState<string>(
    osIsos[0]?.id ?? 'iso-ubuntu-server-lite',
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const bios = node.bios;
  const build = node.hardwareBuild;

  const isPowerCut =
    bios &&
    !bios.power_on &&
    bios.post_errors.some((e) => e.code === 'NO_PSU' || e.code === 'INSUFFICIENT_POWER');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 90,
        padding: '20px',
      }}
    >
      <div
        style={{
          width: 'min(760px, 96vw)',
          borderRadius: '14px',
          border: '2px solid #334155',
          background: '#0f172a',
          boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Monitor Bezel Top */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '10px 14px',
            background: '#1e293b',
            borderBottom: '1px solid #334155',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: bios?.power_on
                  ? bios.post_passed
                    ? '#22c55e'
                    : '#f59e0b'
                  : '#ef4444',
                display: 'inline-block',
              }}
            />
            <strong className="mono" style={{ fontSize: '12px', color: '#e2e8f0' }}>
              MONITOR VGA/HDMI · {node.name}
            </strong>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '11px', padding: '4px 10px' }}
              onClick={async () => {
                const res = await onPowerOn(node.id);
                setStatusMsg(res.message);
              }}
            >
              Encender / Reiniciar POST
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '11px', padding: '4px 10px' }}
              onClick={onClose}
            >
              Cerrar
            </button>
          </div>
        </div>

        {/* Simulated CRT / LCD Screen */}
        <div
          className="mono"
          style={{
            minHeight: '360px',
            padding: '18px',
            fontSize: '12px',
            lineHeight: 1.55,
            background:
              bios?.post_passed && !bios?.booted_os
                ? '#0b2545' // Classic UEFI/BIOS blue
                : '#020617', // Black POST / Linux boot screen
            color: bios?.post_passed && !bios?.booted_os ? '#e0f2fe' : '#e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          {!bios || (!bios.power_on && bios.post_errors.length === 0) ? (
            <div style={{ margin: 'auto', textAlign: 'center', color: '#64748b' }}>
              <div style={{ fontSize: '16px', marginBottom: '6px' }}>NO SIGNAL</div>
              <div>Presiona &quot;Encender / Reiniciar POST&quot; para iniciar el equipo.</div>
            </div>
          ) : isPowerCut ? (
            <div style={{ margin: 'auto', textAlign: 'center', color: '#f87171' }}>
              <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '8px' }}>
                POWER CUT · SIN SEÑAL DE VIDEO
              </div>
              {bios.post_errors.map((err, idx) => (
                <div key={idx}>
                  {err.code === 'NO_PSU'
                    ? 'Fallo eléctrico: No hay fuente de poder (PSU) instalada.'
                    : `Sobrecarga eléctrica: el equipo requiere ${err.required_w}W y la PSU solo entrega ${err.available_w}W.`}
                </div>
              ))}
            </div>
          ) : !bios.post_passed ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ color: '#94a3b8' }}>
                NetPulse American Megatrends POST v1.0 · {node.hostname}
              </div>
              <div style={{ color: '#f87171', fontWeight: 700 }}>
                POST HALTED — HARDWARE CHECK FAILED
              </div>
              {bios.post_errors.map((err, idx) => (
                <div key={idx} style={{ color: '#fca5a5' }}>
                  •{' '}
                  {err.code === 'NO_MOTHERBOARD'
                    ? 'ERROR [0x00]: No motherboard (PCB) detected.'
                    : err.code === 'NO_CPU'
                      ? 'ERROR [0x01]: CPU not detected in socket.'
                      : err.code === 'NO_RAM'
                        ? 'BEEP 1-3-2 · ERROR [0x02]: No memory modules detected in DIMM slots.'
                        : err.code === 'CPU_ECC_MISMATCH'
                          ? 'ERROR [0x03]: Installed CPU does not support DDR4 ECC memory.'
                          : err.code}
                </div>
              ))}
              <div style={{ marginTop: '12px', color: '#94a3b8' }}>
                Corrige las piezas faltantes o incompatibles en el Taller y vuelve a encender.
              </div>
            </div>
          ) : !bios.booted_os ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  borderBottom: '1px solid rgba(186, 230, 253, 0.35)',
                  paddingBottom: '6px',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>NetPulse UEFI BIOS Setup Utility</span>
                <span>POST: OK</span>
              </div>

              {build && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '11px' }}>
                  <div>PCB: {build.motherboard?.name ?? 'N/A'}</div>
                  <div>CPU: {build.cpu?.name ?? 'N/A'}</div>
                  <div>PSU: {build.psu?.name ?? 'N/A'}</div>
                  <div>
                    RAM: {build.ram_slots.filter(Boolean).length}/{build.ram_slots.length} DIMMs
                  </div>
                </div>
              )}

              <div
                style={{
                  padding: '8px',
                  background: 'rgba(2, 6, 23, 0.45)',
                  border: '1px solid rgba(251, 191, 36, 0.5)',
                  color: '#fde68a',
                }}
              >
                Reboot and Select proper Boot device or Insert Boot Media in selected Boot device.
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span>ISO:</span>
                <select
                  value={selectedIsoId}
                  onChange={(e) => setSelectedIsoId(e.target.value)}
                  style={{ flex: 1, fontSize: '11px', padding: '4px 6px' }}
                >
                  {osIsos.map((iso) => (
                    <option key={iso.id} value={iso.id}>
                      {iso.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '11px', padding: '4px 10px' }}
                  onClick={async () => {
                    const res = await onMountIso(node.id, selectedIsoId);
                    setStatusMsg(res.message);
                  }}
                >
                  Montar ISO
                </button>
              </div>

              {build && build.storage_slots.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ color: '#bae6fd' }}>Discos detectados:</div>
                  {build.storage_slots.map((slot) => (
                    <div
                      key={slot.slot_name}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '4px 8px',
                        background: 'rgba(2, 6, 23, 0.35)',
                      }}
                    >
                      <span>
                        {slot.slot_name}:{' '}
                        {slot.drive
                          ? `${slot.drive.component.name} (${slot.drive.capacity_gb} GB)`
                          : 'Empty'}
                      </span>
                      {slot.drive && bios.mounted_iso && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ fontSize: '11px', padding: '2px 8px' }}
                          onClick={async () => {
                            const res = await onInstallOs(node.id, slot.slot_name);
                            setStatusMsg(res.message);
                          }}
                        >
                          Instalar {bios.mounted_iso.edition} aquí
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ color: '#4ade80' }}>[  OK  ] BIOS POST passed · Booting from storage</div>
              <div style={{ color: '#4ade80' }}>[  OK  ] Mounted root filesystem {bios.booted_os.mount_root}</div>
              <div style={{ color: '#4ade80' }}>[  OK  ] Started NetPulse Network Manager</div>
              <div style={{ marginTop: '8px', color: '#e2e8f0' }}>
                {bios.booted_os.edition} {bios.booted_os.version} ({bios.booted_os.hostname})
              </div>
              <div style={{ marginTop: '10px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: '12px' }}
                  onClick={() => {
                    onClose();
                    onOpenTerminal(node.id);
                  }}
                >
                  Abrir Terminal Ubuntu
                </button>
              </div>
            </div>
          )}

          {statusMsg && (
            <div style={{ fontSize: '11px', color: '#93c5fd', borderTop: '1px solid #1e293b', paddingTop: '6px' }}>
              &gt; {statusMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
