import { useState } from 'react';
import type { AssetCategory, NodeHardwareBuild, NodeType } from '../../types/domain';

interface ServerAssemblyCanvasProps {
  title: string;
  targetType: NodeType;
  build: NodeHardwareBuild;
  poweredOn?: boolean;
  onGuideClick?: (category: AssetCategory) => void;
}

type LayerKey = 'chassis' | 'pcb' | 'cpu' | 'ram' | 'storage' | 'nic' | 'psu';

export function ServerAssemblyCanvas({
  title,
  targetType,
  build,
  poweredOn = false,
  onGuideClick,
}: ServerAssemblyCanvasProps) {
  const [xrayOpen, setXrayOpen] = useState(false);
  const [hiddenLayers, setHiddenLayers] = useState<Record<LayerKey, boolean>>({
    chassis: false,
    pcb: false,
    cpu: false,
    ram: false,
    storage: false,
    nic: false,
    psu: false,
  });

  const toggleLayer = (key: LayerKey) => {
    setHiddenLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isServer = targetType === 'SERVER';
  const hasPcb = Boolean(build.motherboard);
  const hasCpu = Boolean(build.cpu);
  const hasRam = build.ram_slots.some(Boolean);
  const hasStorage = build.storage_slots.some((s) => Boolean(s.drive));
  const hasPsu = Boolean(build.psu);
  const hasPcieNic = build.pcie_nics.some(Boolean);

  const cpuSpec = build.cpu?.spec as
    | { cores?: number; mhz?: number; tdp_watts?: number; socket?: string }
    | undefined;
  const psuSpec = build.psu?.spec as { watts?: number; form_factor?: string } | undefined;
  const mbSpec = build.motherboard?.spec as { ram_type?: string; socket?: string } | undefined;

  // Next recommended guide step
  const nextGuide: { category: AssetCategory; label: string } | null = !hasPcb
    ? { category: 'MOTHERBOARD', label: 'Clic: Instalar Placa Base (PCB)' }
    : !hasCpu
      ? { category: 'CPU', label: 'Clic: Instalar CPU' }
      : !hasRam
        ? { category: 'RAM', label: 'Clic: Instalar RAM' }
        : !hasStorage
          ? { category: 'STORAGE', label: 'Clic: Instalar Disco / NVMe' }
          : !hasPsu
            ? { category: 'PSU', label: 'Clic: Instalar Fuente (PSU)' }
            : null;

  const installedCount = [hasPcb, hasCpu, hasRam, hasStorage, hasPsu].filter(Boolean).length;

  return (
    <div
      style={{
        borderRadius: '10px',
        border: '1px solid #1e293b',
        background: '#111621',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Canvas Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 12px',
          borderBottom: '1px solid #1e293b',
          background: '#0d111a',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="mono" style={{ fontSize: '11px', color: '#94a3b8' }}>
            {title} · {isServer ? 'RACK 2U' : 'TORRE ATX'}
          </span>
          <span
            className="mono"
            style={{
              fontSize: '10px',
              padding: '2px 6px',
              borderRadius: '4px',
              background: installedCount === 5 ? 'rgba(34,197,94,0.15)' : 'rgba(245,158,11,0.15)',
              color: installedCount === 5 ? '#4ade80' : '#fbbf24',
              border: `1px solid ${installedCount === 5 ? 'rgba(34,197,94,0.35)' : 'rgba(245,158,11,0.35)'}`,
            }}
          >
            {installedCount === 5 ? 'LISTO PARA MONTAR' : `ENSAMBLANDO · ${installedCount}/5`}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          style={{ fontSize: '11px', padding: '3px 8px' }}
          onClick={() => setXrayOpen((v) => !v)}
        >
          {xrayOpen ? 'Ocultar Capas (X-Ray)' : 'Ver Capas (X-Ray)'}
        </button>
      </div>

      {/* Layered SVG Canvas */}
      <div style={{ background: '#0a0e16', padding: '8px', display: 'flex', justifyContent: 'center' }}>
        <svg
          viewBox="0 0 700 420"
          style={{ width: '100%', height: 'auto', maxHeight: '410px', borderRadius: '6px', userSelect: 'none' }}
          role="img"
          aria-label="Diagrama SVG en capas del ensamblaje de hardware"
        >
          <defs>
            <pattern id="asm-tech-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1e293b" strokeWidth="0.6" strokeOpacity="0.45" />
            </pattern>
            <linearGradient id="asm-chassis-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1e2430" />
              <stop offset="50%" stopColor="#151a24" />
              <stop offset="100%" stopColor="#0f131b" />
            </linearGradient>
            <linearGradient id="asm-pcb-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#102521" />
              <stop offset="100%" stopColor="#0b1a17" />
            </linearGradient>
            <linearGradient id="asm-cpu-ihs" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e2e8f0" />
              <stop offset="50%" stopColor="#94a3b8" />
              <stop offset="100%" stopColor="#64748b" />
            </linearGradient>
            <linearGradient id="asm-psu-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#27303f" />
              <stop offset="100%" stopColor="#161c26" />
            </linearGradient>
          </defs>

          <rect width="700" height="420" fill="#0a0e16" />
          <rect width="700" height="420" fill="url(#asm-tech-grid)" />

          {/* CAPA 1: CHASSIS */}
          {!hiddenLayers.chassis && (
            <g id="layer-chassis">
              {isServer && (
                <>
                  <rect x="20" y="34" width="22" height="352" rx="4" fill="#1b2230" stroke="#334155" strokeWidth="1.5" />
                  <rect x="658" y="34" width="22" height="352" rx="4" fill="#1b2230" stroke="#334155" strokeWidth="1.5" />
                  <g fill="#0b0e14" stroke="#475569" strokeWidth="1">
                    <rect x="26" y="54" width="10" height="16" rx="5" />
                    <rect x="26" y="198" width="10" height="24" rx="5" />
                    <rect x="26" y="350" width="10" height="16" rx="5" />
                    <rect x="664" y="54" width="10" height="16" rx="5" />
                    <rect x="664" y="198" width="10" height="24" rx="5" />
                    <rect x="664" y="350" width="10" height="16" rx="5" />
                  </g>
                </>
              )}
              <rect x="42" y="24" width="616" height="372" rx="10" fill="url(#asm-chassis-grad)" stroke="#334155" strokeWidth="2" />
              <rect x="52" y="34" width="596" height="352" rx="6" fill="none" stroke="#1e293b" strokeWidth="1.5" />
              <rect x="60" y="42" width="440" height="24" rx="4" fill="#0d111a" stroke="#283142" strokeWidth="1" />
              <text x="488" y="58" textAnchor="end" fontFamily="monospace" fontSize="9" fill="#64748b">
                {isServer ? 'CHASSIS 2U · RACK' : 'GABINETE TORRE · ATX'}
              </text>
              <circle cx="424" cy="54" r="3.5" fill={poweredOn ? '#22c55e' : '#334155'} />
              <text x="415" y="57" textAnchor="end" fontFamily="monospace" fontSize="7.5" fill="#475569">PWR</text>

              {/* Bahía PCB vacía */}
              <rect x="64" y="76" width="436" height="302" rx="8" fill="#0d121b" stroke="#242e3f" strokeWidth="1.2" strokeDasharray="4 3" />
              {!hasPcb && (
                <text x="282" y="228" textAnchor="middle" fontFamily="monospace" fontSize="11" fill="#475569">
                  BAHÍA PLACA BASE (PCB)
                </text>
              )}

              {/* Bahía PSU */}
              <rect x="512" y="42" width="128" height="336" rx="6" fill="#0d121b" stroke="#242e3f" strokeWidth="1.2" strokeDasharray="4 3" />
              <text x="576" y="64" textAnchor="middle" fontFamily="monospace" fontSize="9" fill="#475569">BAHÍA PSU</text>
            </g>
          )}

          {/* CAPA 2: PCB (Motherboard) */}
          {hasPcb && !hiddenLayers.pcb && (
            <g id="layer-pcb" className="part-installed">
              <rect x="64" y="76" width="436" height="302" rx="8" fill="url(#asm-pcb-grad)" stroke="#1f4d43" strokeWidth="2" />
              {/* Copper traces */}
              <g fill="none" stroke="#1e5c4f" strokeWidth="1.2" strokeOpacity="0.7">
                <path d="M 278 148 L 320 148 L 330 138 L 348 138" />
                <path d="M 278 172 L 328 172 L 338 166 L 348 166" />
                <path d="M 278 196 L 320 196 L 330 206 L 348 206" />
                <path d="M 264 236 L 264 290 L 298 290" />
                <path d="M 476 205 L 456 205 L 456 105 L 220 105 L 220 120" stroke="#2c6f60" strokeDasharray="3 2" />
              </g>
              {/* Socket CPU */}
              <rect x="156" y="122" width="122" height="114" rx="5" fill="#0d131a" stroke="#64748b" strokeWidth="1.5" />
              <rect x="166" y="131" width="102" height="96" rx="3" fill="#17202c" stroke="#475569" strokeWidth="1" strokeDasharray="4 3" />
              <polygon points="170,135 179,135 170,144" fill="#eab308" />
              <text x="217" y="176" textAnchor="middle" fontFamily="monospace" fontSize="9.5" fill="#64748b" fontWeight="600">
                {mbSpec?.socket ?? 'SOCKET'}
              </text>
              {/* 4 DIMM Slots */}
              <text x="394" y="106" textAnchor="middle" fontFamily="monospace" fontSize="8" fill="#64748b">
                DIMM ({mbSpec?.ram_type ?? 'DDR4'})
              </text>
              {[0, 1, 2, 3].map((idx) => (
                <rect
                  key={idx}
                  x={350 + idx * 24}
                  y="114"
                  width="16"
                  height="132"
                  rx="2"
                  fill="#0d131a"
                  stroke={idx % 2 === 1 ? '#38bdf8' : '#475569'}
                  strokeOpacity={idx % 2 === 1 ? 0.55 : 1}
                  strokeWidth="1"
                />
              ))}
              {/* ATX 24-pin */}
              <rect x="470" y="152" width="18" height="104" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
              {/* M.2 NVMe slot */}
              <text x="372" y="274" textAnchor="middle" fontFamily="monospace" fontSize="7.5" fill="#64748b">M.2 NVMe / SATA</text>
              <rect x="298" y="282" width="14" height="32" rx="1.5" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
              <rect x="312" y="284" width="122" height="28" rx="2" fill="#0b1513" stroke="#334155" strokeWidth="1" strokeDasharray="4 3" />
              {/* PCIe Expansion slots */}
              <text x="86" y="274" fontFamily="monospace" fontSize="7.5" fill="#64748b">EXPANSIÓN PCIe</text>
              <rect x="86" y="284" width="180" height="14" rx="2" fill="#0d131a" stroke="#64748b" strokeWidth="1.2" />
              <rect x="86" y="310" width="140" height="12" rx="2" fill="#0d131a" stroke="#475569" strokeWidth="1" />
              <rect x="86" y="334" width="110" height="11" rx="2" fill="#0d131a" stroke="#475569" strokeWidth="1" />
              {/* PCB Model Label */}
              <text x="312" y="362" fontFamily="monospace" fontSize="8" fill="#34d399" fillOpacity="0.8">
                {build.motherboard?.name.slice(0, 34)}
              </text>
            </g>
          )}

          {/* CAPA 3: CPU */}
          {hasCpu && !hiddenLayers.cpu && (
            <g id="layer-cpu" className="part-installed">
              <rect x="167" y="132" width="100" height="94" rx="4" fill="#0f766e" stroke="#14b8a6" strokeWidth="1" />
              <rect x="174" y="138" width="86" height="82" rx="6" fill="url(#asm-cpu-ihs)" stroke="#475569" strokeWidth="1.5" />
              <polygon points="171,136 181,136 171,146" fill="#facc15" />
              <text x="217" y="172" textAnchor="middle" fontFamily="monospace" fontSize="9.5" fontWeight="700" fill="#0f172a">
                {build.cpu?.name.includes('Xeon') ? 'XEON' : build.cpu?.name.includes('EPYC') ? 'EPYC' : 'CORE'}
              </text>
              <text x="217" y="185" textAnchor="middle" fontFamily="monospace" fontSize="7.5" fill="#1e293b">
                {cpuSpec?.cores ?? 4}C · {((cpuSpec?.mhz ?? 3000) / 1000).toFixed(1)}GHz
              </text>
              <text x="217" y="197" textAnchor="middle" fontFamily="monospace" fontSize="6.5" fill="#334155">
                TDP {cpuSpec?.tdp_watts ?? 65}W
              </text>
            </g>
          )}

          {/* CAPA 4: RAM DIMMs */}
          {hasRam && !hiddenLayers.ram && (
            <g id="layer-ram" className="part-installed">
              {build.ram_slots.map((ram, idx) => {
                if (!ram) return null;
                const x = 351 + idx * 24;
                const ramSpec = ram.spec as { capacity_mb?: number; ram_type?: string };
                const gb = Math.round((ramSpec.capacity_mb ?? 2048) / 1024);
                return (
                  <g key={ram.asset_id}>
                    <rect x={x} y="114" width="14" height="132" rx="2" fill="#0f766e" stroke="#2dd4bf" strokeWidth="1.2" />
                    <rect x={x + 3} y="122" width="8" height="116" rx="1" fill="#134e4a" />
                    <text
                      x={x + 7}
                      y="186"
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="6.5"
                      fill="#ccfbf1"
                      transform={`rotate(-90 ${x + 7} 186)`}
                    >
                      {gb}GB {ramSpec.ram_type === 'DDR4_ECC' ? 'ECC' : 'DDR4'}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* CAPA 5: STORAGE (NVMe / SATA) */}
          {hasStorage && !hiddenLayers.storage && (
            <g id="layer-nvme" className="part-installed">
              {build.storage_slots
                .filter((s) => s.drive)
                .slice(0, 2)
                .map((slot, idx) => (
                  <g key={slot.slot_name} transform={`translate(0, ${idx * 32})`}>
                    <rect x="302" y="285" width="128" height="26" rx="2" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.2" />
                    <rect x="312" y="288" width="106" height="20" rx="1.5" fill="#1e293b" />
                    <text x="365" y="301" textAnchor="middle" fontFamily="monospace" fontSize="7.5" fontWeight="600" fill="#e0f2fe">
                      {slot.slot_name} · {slot.drive?.capacity_gb}GB
                    </text>
                  </g>
                ))}
            </g>
          )}

          {/* CAPA 6: PCIe NICs */}
          {hasPcieNic && !hiddenLayers.nic && (
            <g id="layer-nic" className="part-installed">
              {build.pcie_nics.map((nic, idx) => {
                if (!nic) return null;
                const y = 283 + idx * 24;
                const nicSpec = nic.spec as { speed_mbps?: number };
                return (
                  <g key={nic.asset_id}>
                    <rect x="88" y={y} width="168" height="15" rx="2" fill="#1e293b" stroke="#60a5fa" strokeWidth="1.2" />
                    <text x="172" y={y + 10.5} textAnchor="middle" fontFamily="monospace" fontSize="7.5" fill="#bfdbfe">
                      NIC PCIe {nicSpec.speed_mbps ?? 1000} Mbps
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* CAPA 7: PSU */}
          {hasPsu && !hiddenLayers.psu && (
            <g id="layer-psu" className="part-installed">
              <g fill="none" strokeLinecap="round">
                <path d="M 520 198 C 504 198, 502 184, 488 184" stroke="#f59e0b" strokeWidth="3" />
                <path d="M 520 206 C 504 206, 502 204, 488 204" stroke="#334155" strokeWidth="3.5" />
                <path d="M 520 214 C 504 214, 502 224, 488 224" stroke="#ef4444" strokeWidth="2.5" />
                <path d="M 520 120 C 504 120, 495 82, 320 82 L 109 82 L 109 90" stroke="#64748b" strokeWidth="2.8" />
              </g>
              <rect x="520" y="96" width="112" height="270" rx="6" fill="url(#asm-psu-grad)" stroke="#475569" strokeWidth="1.8" />
              <circle cx="576" cy="186" r="36" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
              <circle cx="576" cy="186" r="22" fill="none" stroke="#1e293b" strokeWidth="1.5" />
              <rect x="532" y="246" width="88" height="72" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1" />
              <text x="576" y="268" textAnchor="middle" fontFamily="monospace" fontSize="12" fontWeight="700" fill="#f8fafc">
                {psuSpec?.watts ?? 450}W
              </text>
              <text x="576" y="284" textAnchor="middle" fontFamily="monospace" fontSize="7.5" fill="#eab308">
                {psuSpec?.form_factor === 'RACK_REDUNDANT' ? 'REDUNDANT' : 'ATX 80+'}
              </text>
              <text x="576" y="302" textAnchor="middle" fontFamily="monospace" fontSize="7" fill={poweredOn ? '#22c55e' : '#64748b'}>
                {poweredOn ? 'ONLINE' : 'STANDBY'}
              </text>
              <circle cx="598" cy="340" r="4" fill={poweredOn ? '#22c55e' : '#475569'} />
            </g>
          )}

          {/* CAPA 8: GUÍAS PUNTEADAS INTERACTIVAS */}
          {nextGuide && (
            <g
              id="layer-guide"
              style={{ cursor: onGuideClick ? 'pointer' : 'default' }}
              onClick={() => onGuideClick?.(nextGuide.category)}
            >
              {nextGuide.category === 'MOTHERBOARD' && (
                <>
                  <rect x="64" y="76" width="436" height="302" rx="8" fill="#38bdf8" stroke="#38bdf8" strokeWidth="2.2" strokeDasharray="6 4" className="guide-pulse" />
                  <rect x="172" y="185" width="220" height="24" rx="4" fill="#0ea5e9" />
                  <text x="282" y="201" textAnchor="middle" fontFamily="monospace" fontSize="9.5" fontWeight="700" fill="#0b0e14">
                    {nextGuide.label}
                  </text>
                </>
              )}
              {nextGuide.category === 'CPU' && (
                <>
                  <rect x="156" y="122" width="122" height="114" rx="6" fill="#38bdf8" stroke="#38bdf8" strokeWidth="2.2" strokeDasharray="6 4" className="guide-pulse" />
                  <rect x="152" y="96" width="130" height="20" rx="4" fill="#0ea5e9" />
                  <text x="217" y="109" textAnchor="middle" fontFamily="monospace" fontSize="8.5" fontWeight="700" fill="#0b0e14">
                    {nextGuide.label}
                  </text>
                </>
              )}
              {nextGuide.category === 'RAM' && (
                <>
                  <rect x="346" y="110" width="96" height="140" rx="5" fill="#38bdf8" stroke="#38bdf8" strokeWidth="2.2" strokeDasharray="6 4" className="guide-pulse" />
                  <rect x="336" y="84" width="126" height="20" rx="4" fill="#0ea5e9" />
                  <text x="399" y="97" textAnchor="middle" fontFamily="monospace" fontSize="8.5" fontWeight="700" fill="#0b0e14">
                    {nextGuide.label}
                  </text>
                </>
              )}
              {nextGuide.category === 'STORAGE' && (
                <>
                  <rect x="296" y="280" width="140" height="36" rx="4" fill="#38bdf8" stroke="#38bdf8" strokeWidth="2.2" strokeDasharray="6 4" className="guide-pulse" />
                  <rect x="284" y="254" width="166" height="20" rx="4" fill="#0ea5e9" />
                  <text x="367" y="267" textAnchor="middle" fontFamily="monospace" fontSize="8" fontWeight="700" fill="#0b0e14">
                    {nextGuide.label}
                  </text>
                </>
              )}
              {nextGuide.category === 'PSU' && (
                <>
                  <rect x="516" y="92" width="120" height="278" rx="7" fill="#22c55e" stroke="#22c55e" strokeWidth="2.2" strokeDasharray="6 4" className="guide-pulse" />
                  <rect x="506" y="66" width="140" height="20" rx="4" fill="#22c55e" />
                  <text x="576" y="79" textAnchor="middle" fontFamily="monospace" fontSize="8" fontWeight="700" fill="#0b0e14">
                    {nextGuide.label}
                  </text>
                </>
              )}
            </g>
          )}
        </svg>
      </div>

      {/* X-Ray Layer Inspector Panel */}
      {xrayOpen && (
        <div
          style={{
            padding: '10px 12px',
            borderTop: '1px solid #1e293b',
            background: '#0d111a',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '11px',
          }}
        >
          {(
            [
              ['chassis', 'Chasis'],
              ['pcb', 'PCB'],
              ['cpu', 'CPU'],
              ['ram', 'RAM'],
              ['storage', 'Disco'],
              ['nic', 'NIC PCIe'],
              ['psu', 'PSU'],
            ] as Array<[LayerKey, string]>
          ).map(([key, label]) => (
            <label
              key={key}
              className="mono"
              style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#cbd5e1' }}
            >
              <input
                type="checkbox"
                checked={!hiddenLayers[key]}
                onChange={() => toggleLayer(key)}
              />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
