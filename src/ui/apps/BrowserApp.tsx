import { useState } from 'react';
import { useGameStore, type BrowserTab } from '../../store';

const TAB_URLS: Record<BrowserTab, string> = {
  tickets: 'https://tickets.empresa.local/cola',
  store: 'https://tienda.empresa.local/hardware',
  services: 'https://servicios.empresa.local/estado',
};

const BOOKMARKS: { id: BrowserTab; label: string }[] = [
  { id: 'tickets', label: 'Tickets' },
  { id: 'store', label: 'Tienda' },
  { id: 'services', label: 'Servicios' },
];

export function BrowserApp() {
  const browserTab = useGameStore((s) => s.browserTab);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const openManualDrawer = useGameStore((s) => s.openManualDrawer);
  const manualDrawerOpen = useGameStore((s) => s.manualDrawerOpen);
  const tickets = useGameStore((s) => s.tickets);
  const nodes = useGameStore((s) => s.nodes);
  const validateTicket = useGameStore((s) => s.validateTicket);

  const [history, setHistory] = useState<BrowserTab[]>(['tickets']);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [selectedTicketId, setSelectedTicketId] = useState<string>(tickets[0]?.id ?? '#TK-101');

  const navigate = (tab: BrowserTab) => {
    setBrowserTab(tab);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      if (sliced[sliced.length - 1] === tab) return sliced;
      const next = [...sliced, tab];
      setHistoryIndex(next.length - 1);
      return next;
    });
  };

  const goBack = () => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setBrowserTab(history[nextIdx]!);
  };

  const goForward = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    setBrowserTab(history[nextIdx]!);
  };

  const selectedTicket =
    tickets.find((ticket) => ticket.id === selectedTicketId) ?? tickets[0] ?? null;

  const openTicketCount = tickets.filter((ticket) => ticket.status !== 'RESOLVED').length;
  const srv01 = nodes.find((node) => node.id === 'srv-01');

  return (
    <div className="browser-app">
      {/* Navigation Bar */}
      <div className="browser-toolbar">
        <div className="browser-nav-btns">
          <button
            type="button"
            className="browser-nav-btn mono"
            onClick={goBack}
            disabled={historyIndex <= 0}
            title="Atrás"
          >
            &lt;
          </button>
          <button
            type="button"
            className="browser-nav-btn mono"
            onClick={goForward}
            disabled={historyIndex >= history.length - 1}
            title="Adelante"
          >
            &gt;
          </button>
          <button
            type="button"
            className="browser-nav-btn mono"
            onClick={() => {
              if (browserTab === 'tickets' && selectedTicket) {
                validateTicket(selectedTicket.id);
              }
            }}
            title="Recargar"
          >
            R
          </button>
        </div>

        <div className="browser-url mono" aria-label="Dirección actual">
          {TAB_URLS[browserTab]}
        </div>
      </div>

      {/* Fixed Bookmarks Bar */}
      <nav className="browser-bookmarks" aria-label="Marcadores fijos">
        <span className="browser-bookmarks__label">Marcadores:</span>
        {BOOKMARKS.map((bookmark) => (
          <button
            key={bookmark.id}
            type="button"
            className={`browser-bookmark ${browserTab === bookmark.id ? 'is-active' : ''}`}
            onClick={() => navigate(bookmark.id)}
          >
            {bookmark.label}
            {bookmark.id === 'tickets' && openTicketCount > 0 && (
              <span className="browser-bookmark__count">{openTicketCount}</span>
            )}
          </button>
        ))}

        <button
          type="button"
          className={`browser-bookmark browser-bookmark--drawer ${
            manualDrawerOpen ? 'is-active' : ''
          }`}
          onClick={() => openManualDrawer()}
          title="Abrir Manual de Operaciones en paneles laterales"
        >
          Manual ▸
        </button>
      </nav>

      {/* Page Content */}
      <div className="browser-content">
        {browserTab === 'tickets' && (
          <div className="tickets-view">
            <div className="tickets-head">
              <div>
                <h3>Sistema de Tickets</h3>
                <p className="muted-text">
                  Valida cada requerimiento en vivo contra el motor de simulación de red.
                </p>
              </div>
              <span className="badge badge--accent mono">Abiertos ({openTicketCount})</span>
            </div>

            <table className="os-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Origen / Cliente</th>
                  <th>Asunto</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr
                    key={ticket.id}
                    className={selectedTicket?.id === ticket.id ? 'is-selected' : ''}
                    onClick={() => setSelectedTicketId(ticket.id)}
                  >
                    <td className="mono">{ticket.id}</td>
                    <td>{ticket.origin}</td>
                    <td>{ticket.title}</td>
                    <td>
                      <span
                        className={`badge ${
                          ticket.status === 'RESOLVED' ? 'badge--ok' : 'badge--warn'
                        }`}
                      >
                        {ticket.status === 'RESOLVED' ? 'Resuelto' : 'En curso'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {selectedTicket && (
              <div className="ticket-detail">
                <div className="ticket-detail__head">
                  <h4 className="mono">Detalle {selectedTicket.id}</h4>
                  {selectedTicket.manualRef && (
                    <button
                      type="button"
                      className="badge badge--muted mono"
                      onClick={() => {
                        const firstRef = selectedTicket.manualRefs?.[0];
                        openManualDrawer(
                          firstRef
                            ? { moduleId: firstRef.moduleId, topicId: firstRef.topicId }
                            : { moduleId: 'mod-procedures', topicId: 'topic-proc-001' },
                        );
                      }}
                      title={`Abrir ${selectedTicket.manualRef} en el Manual`}
                    >
                      Ref: {selectedTicket.manualRef}
                    </button>
                  )}
                </div>
                <p className="ticket-detail__summary">{selectedTicket.summary}</p>

                <div className="ticket-detail__reqs">
                  <strong>Requerimientos:</strong>
                  <ul>
                    {selectedTicket.requirements.map((req, idx) => (
                      <li key={idx}>{req}</li>
                    ))}
                  </ul>
                </div>

                {selectedTicket.manualRefs && selectedTicket.manualRefs.length > 0 && (
                  <div className="ticket-readings">
                    <span className="ticket-readings__label">Lecturas recomendadas:</span>
                    <div className="ticket-readings__list">
                      {selectedTicket.manualRefs.map((ref) => (
                        <button
                          key={ref.topicId}
                          type="button"
                          className="ticket-reading-chip"
                          onClick={() =>
                            openManualDrawer({
                              moduleId: ref.moduleId,
                              topicId: ref.topicId,
                            })
                          }
                        >
                          <span className="mono">{ref.code}</span>
                          <span>{ref.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedTicket.lastValidation && (
                  <div
                    className={`ticket-validation ${
                      selectedTicket.lastValidation.passed
                        ? 'ticket-validation--ok'
                        : 'ticket-validation--error'
                    }`}
                    role="status"
                  >
                    <p>{selectedTicket.lastValidation.message}</p>
                    {selectedTicket.lastValidation.packetResult?.path.length ? (
                      <p className="mono ticket-validation__path">
                        Ruta: {selectedTicket.lastValidation.packetResult.path.join(' → ')}
                      </p>
                    ) : null}
                  </div>
                )}

                <div className="ticket-detail__actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => validateTicket(selectedTicket.id)}
                  >
                    Validar y Cerrar Ticket
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      const firstRef = selectedTicket.manualRefs?.[0];
                      openManualDrawer(
                        firstRef
                          ? { moduleId: firstRef.moduleId, topicId: firstRef.topicId }
                          : { moduleId: 'mod-procedures', topicId: 'topic-proc-001' },
                      );
                    }}
                  >
                    Ver guía en Manual
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {browserTab === 'store' && (
          <div className="placeholder-view">
            <span className="badge badge--muted">VISTA PREVIA · PoC</span>
            <h3>Tienda de Hardware Corporativo</h3>
            <p className="muted-text">
              En la siguiente iteración podrás comprar equipos, cables y licencias usando el
              presupuesto de infraestructura ($12,450).
            </p>
            <div className="mock-cards">
              <div className="mock-card">
                <strong>Switch 8 puertos GbE</strong>
                <span className="mono">$450</span>
                <span className="muted-text">Expansión de red LAN</span>
              </div>
              <div className="mock-card">
                <strong>Servidor Básico (2 vCPU / 4 GB)</strong>
                <span className="mono">$1,200</span>
                <span className="muted-text">Hospedaje de servicios internos</span>
              </div>
              <div className="mock-card">
                <strong>Pack Cable Cat6 (x4)</strong>
                <span className="mono">$60</span>
                <span className="muted-text">Enlaces de hasta 1000 Mbps</span>
              </div>
            </div>
          </div>
        )}

        {browserTab === 'services' && (
          <div className="placeholder-view">
            <span className="badge badge--muted">VISTA PREVIA · PoC</span>
            <h3>Panel de Servicios y Proveedores</h3>
            <p className="muted-text">
              Estado informativo de los servicios contratados e infraestructura interna actual.
            </p>
            <div className="mock-cards">
              <div className="mock-card">
                <strong>ISP: TelInfra (WAN)</strong>
                <span className="badge badge--ok">100 Mbps · Activo</span>
                <span className="mono muted-text">200.45.10.1</span>
              </div>
              <div className="mock-card">
                <strong>Portal Interno (srv-01)</strong>
                <span
                  className={`badge ${
                    srv01?.services.some((s) => s.port === 443 && s.enabled)
                      ? 'badge--ok'
                      : 'badge--error'
                  }`}
                >
                  HTTP:443 {srv01?.services.some((s) => s.port === 443 && s.enabled) ? 'ON' : 'OFF'}
                </span>
                <span className="mono muted-text">{srv01?.ip ?? '192.168.10.50'}</span>
              </div>
              <div className="mock-card">
                <strong>Firewall &amp; DNS Corporativo</strong>
                <span className="badge badge--muted">Gestión CLI en v0.2</span>
                <span className="mono muted-text">Puerto 5432 bloqueado</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
