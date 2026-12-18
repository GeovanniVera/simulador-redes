import { useState } from 'react';
import { useGameStore } from '../store';
import { TerminalApp } from './apps/TerminalApp';

const SALES_ROWS = [
  { folio: 'V-1041', client: 'Grupo Norte SA', item: 'Licencia ERP Anual', amount: '$4,200' },
  { folio: 'V-1042', client: 'Logística Sur', item: 'Soporte Cloud 12M', amount: '$1,850' },
  { folio: 'V-1043', client: 'Comercializadora MX', item: 'Paquete POS x5', amount: '$3,100' },
  { folio: 'V-1044', client: 'Distribuidora Vega', item: 'Renovación SaaS', amount: '$980' },
];

export function EmployeeDesktop() {
  const activeEmployeeNodeId = useGameStore((s) => s.activeEmployeeNodeId);
  const nodes = useGameStore((s) => s.nodes);
  const employees = useGameStore((s) => s.employees);
  const activePackets = useGameStore((s) => s.activePackets);
  const theme = useGameStore((s) => s.theme);
  const setAppMode = useGameStore((s) => s.setAppMode);

  const [terminalOpen, setTerminalOpen] = useState(false);

  const node = nodes.find((n) => n.id === activeEmployeeNodeId);
  const employee = employees.find((e) => e.nodeId === activeEmployeeNodeId);

  if (!node) {
    return (
      <div className="os-desktop" data-theme={theme} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <button type="button" className="btn btn-primary" onClick={() => setAppMode('world')}>
          ← Volver al Mundo 2D
        </button>
      </div>
    );
  }

  const latestPacket = [...activePackets]
    .reverse()
    .find((p) => p.path[0] === node.id);

  return (
    <div className="os-desktop" data-theme={theme} style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      {/* Focused Employee PC Topbar */}
      <header className="os-topbar">
        <div className="os-topbar__left">
          <button
            type="button"
            className="btn btn-secondary"
            style={{ fontSize: '11px', padding: '3px 10px' }}
            onClick={() => setAppMode('world')}
          >
            ← Levantarse (Mundo 2D)
          </button>
          <span className="os-brand">
            Win OS · {employee ? `${employee.department} (${employee.name})` : node.name}
          </span>
          <span className="mono muted-text" style={{ fontSize: '11px' }}>
            {node.hostname} · {node.ip ?? 'Sin IP'}
          </span>
        </div>

        <div className="os-topbar__right" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className={`badge ${node.status === 'ONLINE' ? 'badge--ok' : 'badge--error'}`}>
            {node.status}
          </span>
          <button
            type="button"
            className={`btn ${terminalOpen ? 'btn-primary' : 'btn-secondary'}`}
            style={{ fontSize: '11px', padding: '4px 10px' }}
            onClick={() => setTerminalOpen((v) => !v)}
          >
            {terminalOpen ? 'Ocultar Terminal' : '>_ Abrir Terminal'}
          </button>
        </div>
      </header>

      {/* Main Content: Only Sales Excel + Local Terminal + Ping Route Animation */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          padding: '14px',
          display: 'grid',
          gridTemplateColumns: terminalOpen ? '1.1fr 1fr' : '1fr',
          gap: '14px',
        }}
      >
        {/* Left: Sales Spreadsheet App + Terminal Shortcut Icon */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            borderRadius: '10px',
            border: '1px solid var(--border, rgba(148,163,184,0.28))',
            background: 'var(--panel, #141615)',
            padding: '14px',
            overflow: 'auto',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '14px' }}>
                Documento Excel · Ventas_Q4.xlsx
              </h3>
              <span className="muted-text" style={{ fontSize: '11px' }}>
                Win OS · Estación de {employee?.department ?? 'Ventas'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '11px', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: '6px' }}
              onClick={() => setTerminalOpen(true)}
            >
              <span className="mono" style={{ fontWeight: 700 }}>&gt;_</span>
              <span>Terminal</span>
            </button>
          </div>

          <div
            className={`badge ${node.status === 'ONLINE' ? 'badge--ok' : 'badge--error'}`}
            style={{ alignSelf: 'flex-start', padding: '5px 10px', fontSize: '11px' }}
          >
            {node.status === 'ONLINE'
              ? 'Conectado a la red corporativa · Sincronización activa'
              : 'Sin conexión a la red corporativa (revisa cableado o Netplan en Terminal)'}
          </div>

          {/* Excel-like Table */}
          <div style={{ border: '1px solid var(--border, rgba(148,163,184,0.28))', borderRadius: '6px', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ background: 'var(--panel-raised, rgba(148,163,184,0.12))', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>Folio</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>Cliente</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>Concepto</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>Monto</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>Estado</th>
                </tr>
              </thead>
              <tbody className="mono" style={{ fontSize: '11.5px' }}>
                {SALES_ROWS.map((row) => (
                  <tr key={row.folio} style={{ borderBottom: '1px solid var(--border, rgba(148,163,184,0.15))' }}>
                    <td style={{ padding: '8px 10px' }}>{row.folio}</td>
                    <td style={{ padding: '8px 10px' }}>{row.client}</td>
                    <td style={{ padding: '8px 10px' }}>{row.item}</td>
                    <td style={{ padding: '8px 10px' }}>{row.amount}</td>
                    <td style={{ padding: '8px 10px', color: node.status === 'ONLINE' ? 'var(--ok, #22c55e)' : 'var(--danger, #ef4444)' }}>
                      {node.status === 'ONLINE' ? 'Sincronizado' : 'Pendiente (Sin red)'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Local Ping Route Animation (Sala -> Cable -> Switch -> Server) */}
          {latestPacket && (
            <div
              style={{
                marginTop: 'auto',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid var(--border, rgba(148,163,184,0.28))',
                background: 'var(--panel-raised, rgba(15,23,42,0.35))',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div className="mono" style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                <span>TRAZADO DE PING DESDE {employee?.department?.toUpperCase() ?? 'SALA'}</span>
                <span style={{ color: latestPacket.roundTrip ? '#4ade80' : '#fb7185' }}>
                  {latestPacket.roundTrip ? 'RESPUESTA OK' : 'SIN RESPUESTA'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {latestPacket.path.map((hopId, idx) => {
                  const hopNode = nodes.find((n) => n.id === hopId);
                  return (
                    <div key={`${hopId}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div
                        className="mono"
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: `1.5px solid ${latestPacket.roundTrip ? '#22c55e' : '#ef4444'}`,
                          background: 'var(--panel, #0f172a)',
                          fontSize: '11px',
                          fontWeight: 600,
                        }}
                      >
                        {hopNode ? hopNode.hostname : hopId}
                      </div>
                      {idx < latestPacket.path.length - 1 && (
                        <span
                          className="mono"
                          style={{
                            color: latestPacket.roundTrip ? '#38bdf8' : '#ef4444',
                            fontWeight: 700,
                          }}
                        >
                          ──●──▶
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Local Terminal (only shown when opened) */}
        {terminalOpen && (
          <div
            style={{
              borderRadius: '10px',
              border: '1px solid var(--border, rgba(148,163,184,0.28))',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
            }}
          >
            <TerminalApp nodeId={node.id} focused={true} />
          </div>
        )}
      </div>
    </div>
  );
}
