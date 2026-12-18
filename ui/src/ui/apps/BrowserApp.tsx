import { useEffect, useState, type FormEvent } from 'react';
import { useGameStore, type BrowserTab } from '../../store';
import type { AssetCategory } from '../../types/domain';
import { DirectoryApp } from './DirectoryApp';

const TAB_URLS: Record<BrowserTab, string> = {
  home: 'about:newtab',
  tickets: 'https://tickets.empresa.local/cola',
  inventory: 'https://almacen.empresa.local/activos',
  directory: 'https://directorio.empresa.local/activos',
  services: 'https://servicios.empresa.local/estado',
  store: 'https://tienda.proveedor.com/hardware',
};

const BOOKMARKS: { id: BrowserTab; label: string }[] = [
  { id: 'tickets', label: 'Tickets' },
  { id: 'inventory', label: 'Almacén' },
  { id: 'directory', label: 'Directorio' },
  { id: 'services', label: 'Servicios' },
  { id: 'store', label: 'Tienda' },
];

const SHORTCUTS: { id: BrowserTab; label: string; domain: string; abbr: string; color: string }[] = [
  { id: 'tickets', label: 'Tickets', domain: 'tickets.empresa.local', abbr: 'TK', color: '#2563eb' },
  { id: 'inventory', label: 'Almacén IT', domain: 'almacen.empresa.local', abbr: 'AL', color: '#059669' },
  { id: 'directory', label: 'Directorio', domain: 'directorio.empresa.local', abbr: 'DR', color: '#7c3aed' },
  { id: 'services', label: 'Servicios', domain: 'servicios.empresa.local', abbr: 'SV', color: '#d97706' },
  { id: 'store', label: 'TechSupply', domain: 'tienda.proveedor.com', abbr: 'TS', color: '#dc2626' },
];

function resolveUrlToTab(rawInput: string): { tab: BrowserTab | null; normalizedUrl: string; badDomain: string } {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed === 'about:newtab' || trimmed === 'about:home') {
    return { tab: 'home', normalizedUrl: 'about:newtab', badDomain: '' };
  }
  const clean = trimmed.replace(/^https?:\/\//i, '').toLowerCase();
  const host = clean.split('/')[0] ?? clean;

  if (host === 'tickets.empresa.local' || host === 'tickets') {
    return { tab: 'tickets', normalizedUrl: TAB_URLS.tickets, badDomain: '' };
  }
  if (host === 'almacen.empresa.local' || host === 'almacen') {
    return { tab: 'inventory', normalizedUrl: TAB_URLS.inventory, badDomain: '' };
  }
  if (host === 'directorio.empresa.local' || host === 'directorio') {
    return { tab: 'directory', normalizedUrl: TAB_URLS.directory, badDomain: '' };
  }
  if (host === 'servicios.empresa.local' || host === 'servicios') {
    return { tab: 'services', normalizedUrl: TAB_URLS.services, badDomain: '' };
  }
  if (host === 'tienda.proveedor.com' || host === 'tienda') {
    return { tab: 'store', normalizedUrl: TAB_URLS.store, badDomain: '' };
  }
  return { tab: null, normalizedUrl: trimmed.startsWith('http') ? trimmed : `https://${clean}`, badDomain: host };
}

type StoreFilter =
  | 'ALL'
  | 'CHASSIS'
  | 'MOTHERBOARD'
  | 'CPU'
  | 'RAM'
  | 'STORAGE'
  | 'PSU'
  | 'NIC'
  | 'EQUIPOS'
  | 'CABLE';

const STORE_FILTERS: { id: StoreFilter; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'CHASSIS', label: 'Gabinetes' },
  { id: 'MOTHERBOARD', label: 'Placas Base' },
  { id: 'CPU', label: 'CPUs' },
  { id: 'RAM', label: 'RAM' },
  { id: 'STORAGE', label: 'Discos' },
  { id: 'PSU', label: 'Fuentes PSU' },
  { id: 'NIC', label: 'NICs' },
  { id: 'EQUIPOS', label: 'Routers / Switches' },
  { id: 'CABLE', label: 'Cables' },
];

function matchesStoreFilter(kind: AssetCategory, filter: StoreFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'EQUIPOS') return kind === 'RACK' || kind === 'SERVER' || kind === 'SWITCH' || kind === 'ROUTER' || kind === 'PC';
  return kind === filter;
}

export function BrowserApp() {
  const browserTab = useGameStore((s) => s.browserTab);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const openManualDrawer = useGameStore((s) => s.openManualDrawer);
  const tickets = useGameStore((s) => s.tickets);
  const nodes = useGameStore((s) => s.nodes);
  const catalog = useGameStore((s) => s.catalog);
  const assets = useGameStore((s) => s.assets);
  const validateTicket = useGameStore((s) => s.validateTicket);
  const buyCatalogItem = useGameStore((s) => s.buyCatalogItem);
  const installAsset = useGameStore((s) => s.installAsset);
  const uninstallAsset = useGameStore((s) => s.uninstallAsset);
  const mountRackAsset = useGameStore((s) => s.mountRackAsset);
  const openWindow = useGameStore((s) => s.openWindow);
  const setTopologyLayer = useGameStore((s) => s.setTopologyLayer);

  const [history, setHistory] = useState<BrowserTab[]>(['home']);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [selectedTicketId, setSelectedTicketId] = useState<string>(tickets[0]?.id ?? 'TKT-001');
  const [addressInput, setAddressInput] = useState<string>(TAB_URLS[browserTab]);
  const [startSearch, setStartSearch] = useState('');
  const [errorPage, setErrorPage] = useState<{ url: string; domain: string } | null>(null);

  useEffect(() => {
    if (!errorPage) {
      setAddressInput(TAB_URLS[browserTab]);
    }
  }, [browserTab, errorPage]);

  const [storeFilter, setStoreFilter] = useState<StoreFilter>('ALL');
  const [storeQuery, setStoreQuery] = useState('');
  const [storeNotice, setStoreNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [invTab, setInvTab] = useState<'stock' | 'trace'>('trace');
  const [invStatusFilter, setInvStatusFilter] = useState<'ALL' | 'IN_STOCK' | 'INSTALLED'>('ALL');
  const [invQuery, setInvQuery] = useState('');
  const [installTargetMap, setInstallTargetMap] = useState<Record<string, string>>({});

  const navigate = (tab: BrowserTab) => {
    setErrorPage(null);
    setBrowserTab(tab);
    setAddressInput(TAB_URLS[tab]);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      if (sliced[sliced.length - 1] === tab) return sliced;
      const next = [...sliced, tab];
      setHistoryIndex(next.length - 1);
      return next;
    });
  };

  const navigateByUrl = (rawUrl: string) => {
    const resolved = resolveUrlToTab(rawUrl);
    if (resolved.tab) {
      navigate(resolved.tab);
    } else {
      setAddressInput(resolved.normalizedUrl);
      setErrorPage({ url: resolved.normalizedUrl, domain: resolved.badDomain });
    }
  };

  const handleAddressSubmit = (e: FormEvent) => {
    e.preventDefault();
    navigateByUrl(addressInput);
  };

  const goBack = () => {
    if (errorPage) {
      setErrorPage(null);
      setAddressInput(TAB_URLS[browserTab]);
      return;
    }
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setBrowserTab(history[nextIdx]!);
  };

  const goForward = () => {
    if (historyIndex >= history.length - 1) return;
    setErrorPage(null);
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
            onClick={() => navigate('home')}
            title="Inicio / Nueva pestaña"
          >
            ⌂
          </button>
          <button
            type="button"
            className="browser-nav-btn mono"
            onClick={() => {
              if (errorPage) {
                navigateByUrl(errorPage.url);
              } else if (browserTab === 'tickets' && selectedTicket) {
                validateTicket(selectedTicket.id);
              }
            }}
            title="Recargar"
          >
            ↻
          </button>
        </div>

        <form onSubmit={handleAddressSubmit} style={{ flex: 1, display: 'flex' }}>
          <input
            type="text"
            className="browser-url mono"
            aria-label="Barra de direcciones"
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder="Escribe una URL (ej. tickets.empresa.local)..."
            style={{ width: '100%', border: 'none', outline: 'none' }}
          />
        </form>
      </div>

      {/* Fixed Bookmarks Bar */}
      <nav className="browser-bookmarks" aria-label="Marcadores fijos">
        <span className="browser-bookmarks__label">Marcadores:</span>
        {BOOKMARKS.map((bookmark) => (
          <button
            key={bookmark.id}
            type="button"
            className={`browser-bookmark ${!errorPage && browserTab === bookmark.id ? 'is-active' : ''}`}
            onClick={() => navigate(bookmark.id)}
          >
            {bookmark.label}
            {bookmark.id === 'tickets' && openTicketCount > 0 && (
              <span className="browser-bookmark__count">{openTicketCount}</span>
            )}
          </button>
        ))}
      </nav>

      {/* Page Content */}
      <div className="browser-content">
        {errorPage ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '32px',
            }}
          >
            <div style={{ maxWidth: '460px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="mono" style={{ fontSize: '28px', color: '#94a3b8' }}>
                :(
              </div>
              <h2 style={{ margin: 0, fontSize: '19px' }}>No se puede acceder a este sitio web</h2>
              <p className="muted-text" style={{ margin: 0, fontSize: '13px', lineHeight: 1.5 }}>
                No se ha podido encontrar la dirección IP del servidor de{' '}
                <strong className="mono">{errorPage.domain}</strong>.
              </p>
              <div className="mono muted-text" style={{ fontSize: '11px' }}>
                DNS_PROBE_FINISHED_NXDOMAIN · 404
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('home')}
                >
                  Volver a Inicio
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => navigateByUrl(errorPage.url)}
                >
                  Volver a cargar
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {browserTab === 'home' && (
              <div
                style={{
                  minHeight: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '32px 20px',
                  gap: '28px',
                }}
              >
                {/* Shortcut Tiles (Brave-style) */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: '14px',
                    maxWidth: '580px',
                  }}
                >
                  {SHORTCUTS.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => navigate(sc.id)}
                      title={sc.domain}
                      style={{
                        width: '86px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 6px',
                        borderRadius: '10px',
                        border: '1px solid transparent',
                        background: 'transparent',
                        color: 'inherit',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        className="mono"
                        style={{
                          width: '46px',
                          height: '46px',
                          borderRadius: '12px',
                          background: sc.color,
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '15px',
                          boxShadow: '0 6px 16px rgba(0,0,0,0.28)',
                        }}
                      >
                        {sc.abbr}
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 500 }}>{sc.label}</span>
                    </button>
                  ))}
                </div>

                {/* Centered Search / URL Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    navigateByUrl(startSearch);
                    setStartSearch('');
                  }}
                  style={{ width: '100%', maxWidth: '460px' }}
                >
                  <input
                    type="text"
                    value={startSearch}
                    onChange={(e) => setStartSearch(e.target.value)}
                    placeholder="Escribe una dirección (ej. tickets.empresa.local)..."
                    style={{
                      width: '100%',
                      padding: '11px 16px',
                      borderRadius: '999px',
                      border: '1px solid rgba(148, 163, 184, 0.28)',
                      background: 'rgba(15, 23, 42, 0.65)',
                      color: '#f8fafc',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                </form>
              </div>
            )}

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
          <div className="placeholder-view" style={{ gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0 }}>TechSupply · Proveedor de Hardware</h3>
                <span className="muted-text" style={{ fontSize: '12px' }}>
                  Catálogo externo de componentes y equipos de infraestructura.
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              {STORE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`btn ${storeFilter === f.id ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '4px 10px', fontSize: '12px' }}
                  onClick={() => setStoreFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
              <input
                type="text"
                value={storeQuery}
                onChange={(e) => setStoreQuery(e.target.value)}
                placeholder="Buscar componente..."
                style={{
                  marginLeft: 'auto',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border, rgba(148,163,184,0.28))',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '12px',
                  minWidth: '180px',
                }}
              />
            </div>

            {storeNotice && (
              <div
                className={`badge ${storeNotice.ok ? 'badge--ok' : 'badge--error'}`}
                style={{ padding: '6px 10px', alignSelf: 'flex-start' }}
              >
                {storeNotice.text}
              </div>
            )}

            <div className="mock-cards">
              {catalog
                .filter((item) => matchesStoreFilter(item.kind, storeFilter))
                .filter((item) => {
                  const q = storeQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.name.toLowerCase().includes(q) ||
                    item.description.toLowerCase().includes(q) ||
                    item.kind.toLowerCase().includes(q)
                  );
                })
                .map((item) => {
                  return (
                    <div key={item.id} className="mock-card" style={{ gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="badge badge--muted mono">{item.kind}</span>
                        <span className="mono" style={{ fontSize: '12px', fontWeight: 700 }}>${item.cost}</span>
                      </div>
                      <strong style={{ fontSize: '13px' }}>{item.name}</strong>
                      <span className="muted-text" style={{ fontSize: '12px' }}>
                        {item.description}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ marginTop: 'auto', fontSize: '12px' }}
                        onClick={async () => {
                          const res = await buyCatalogItem(item.id);
                          setStoreNotice({ ok: res.ok, text: res.message });
                        }}
                      >
                        Agregar al Almacén
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {browserTab === 'inventory' && (
          <div className="placeholder-view" style={{ gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0 }}>Almacén y Control de Piezas (ITAM)</h3>
                <span className="muted-text" style={{ fontSize: '12px' }}>
                  Trazabilidad completa: qué componente existe, su serie y en qué equipo está asignado.
                </span>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className={`btn ${invTab === 'stock' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setInvTab('stock')}
                >
                  En Almacén ({assets.filter((a) => a.status === 'IN_STOCK').length})
                </button>
                <button
                  type="button"
                  className={`btn ${invTab === 'trace' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setInvTab('trace')}
                >
                  Trazabilidad ({assets.length})
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setTopologyLayer('physical');
                    openWindow('topology');
                  }}
                >
                  Ir a Sala de Racks
                </button>
              </div>
            </div>

            {storeNotice && (
              <div
                className={`badge ${storeNotice.ok ? 'badge--ok' : 'badge--error'}`}
                style={{ padding: '6px 10px', alignSelf: 'flex-start' }}
              >
                {storeNotice.text}
              </div>
            )}

            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              {invTab === 'trace' &&
                (['ALL', 'IN_STOCK', 'INSTALLED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`btn ${invStatusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                    onClick={() => setInvStatusFilter(st)}
                  >
                    {st === 'ALL' ? 'Todas' : st === 'IN_STOCK' ? 'En Almacén' : 'Instaladas'}
                  </button>
                ))}
              <input
                type="text"
                value={invQuery}
                onChange={(e) => setInvQuery(e.target.value)}
                placeholder="Filtrar por serie, marca, servidor..."
                style={{
                  marginLeft: 'auto',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border, rgba(148,163,184,0.28))',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '12px',
                  minWidth: '210px',
                }}
              />
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="ticket-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Serie</th>
                    <th>Componente</th>
                    <th>Cat.</th>
                    <th>Especificación</th>
                    <th>Estado</th>
                    <th>Asignado a</th>
                    <th>Fecha</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {assets
                    .filter((a) => (invTab === 'stock' ? a.status === 'IN_STOCK' : true))
                    .filter((a) =>
                      invTab === 'trace' && invStatusFilter !== 'ALL'
                        ? a.status === invStatusFilter
                        : true,
                    )
                    .filter((a) => {
                      const q = invQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        a.id.toLowerCase().includes(q) ||
                        a.name.toLowerCase().includes(q) ||
                        (a.assigned_node_name ?? '').toLowerCase().includes(q) ||
                        (a.assigned_node_id ?? '').toLowerCase().includes(q)
                      );
                    })
                    .map((asset) => {
                      const compatibleNodes = nodes.filter((n) => n.type !== 'ISP');
                      const selectedTarget =
                        installTargetMap[asset.id] ?? compatibleNodes[0]?.id ?? '';
                      const usedU = new Set(
                        nodes.map((n) => n.rackU).filter((u): u is number => typeof u === 'number'),
                      );
                      const nextFreeU =
                        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find((u) => !usedU.has(u)) ?? 12;

                      return (
                        <tr key={asset.id}>
                          <td className="mono">{asset.id}</td>
                          <td>{asset.name}</td>
                          <td className="mono">{asset.category}</td>
                          <td className="mono">{asset.specs_summary}</td>
                          <td>
                            <span
                              className={`badge ${
                                asset.status === 'INSTALLED' ? 'badge--ok' : 'badge--muted'
                              }`}
                            >
                              {asset.status === 'INSTALLED' ? 'Instalada' : 'En Almacén'}
                            </span>
                          </td>
                          <td>{asset.assigned_node_name ?? '—'}</td>
                          <td className="mono">{asset.installed_at ?? asset.purchased_at}</td>
                          <td>
                            {asset.status === 'IN_STOCK' &&
                              (asset.category === 'RAM' ||
                                asset.category === 'CPU' ||
                                asset.category === 'NIC') && (
                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                  <select
                                    value={selectedTarget}
                                    onChange={(e) =>
                                      setInstallTargetMap((m) => ({
                                        ...m,
                                        [asset.id]: e.target.value,
                                      }))
                                    }
                                    style={{ fontSize: '11px', padding: '2px 4px' }}
                                  >
                                    {compatibleNodes.map((n) => (
                                      <option key={n.id} value={n.id}>
                                        {n.hostname}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ padding: '3px 8px', fontSize: '11px' }}
                                    onClick={async () => {
                                      const res = await installAsset(asset.id, selectedTarget);
                                      setStoreNotice({ ok: res.ok, text: res.message });
                                    }}
                                  >
                                    Instalar
                                  </button>
                                </div>
                              )}
                            {asset.status === 'IN_STOCK' &&
                              (asset.category === 'SERVER' ||
                                asset.category === 'SWITCH' ||
                                asset.category === 'ROUTER') && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ padding: '3px 8px', fontSize: '11px' }}
                                  onClick={async () => {
                                    const res = await mountRackAsset(asset.id, nextFreeU);
                                    setStoreNotice({ ok: res.ok, text: res.message });
                                  }}
                                >
                                  Montar en U{nextFreeU}
                                </button>
                              )}
                            {asset.status === 'IN_STOCK' && asset.category === 'CABLE' && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '3px 8px', fontSize: '11px' }}
                                onClick={() => {
                                  setTopologyLayer('physical');
                                  openWindow('topology');
                                }}
                              >
                                Cablear en IT
                              </button>
                            )}
                            {asset.status === 'INSTALLED' &&
                              (asset.category === 'RAM' || asset.category === 'NIC') && (
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ padding: '3px 8px', fontSize: '11px' }}
                                  onClick={async () => {
                                    const res = await uninstallAsset(asset.id);
                                    setStoreNotice({ ok: res.ok, text: res.message });
                                  }}
                                >
                                  Retirar
                                </button>
                              )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {browserTab === 'directory' && <DirectoryApp />}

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
          </>
        )}
      </div>
    </div>
  );
}
