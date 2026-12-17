import { useEffect, useState, type ReactNode } from 'react';
import {
  getTerminalNodeId,
  isTerminalWindowId,
  useGameStore,
  type SingletonWindowId,
  type WindowId,
} from '../store';
import { BrowserApp } from './apps/BrowserApp';
import { DirectoryApp } from './apps/DirectoryApp';
import { TerminalApp } from './apps/TerminalApp';
import { TopologyApp } from './apps/TopologyApp';
import { ManualDrawer } from './components/ManualDrawer';
import { Window } from './components/Window';

interface DockItem {
  id: SingletonWindowId;
  label: string;
  title: string;
  icon: ReactNode;
}

function NetworkIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="5" rx="1" />
      <rect x="3" y="16" width="6" height="5" rx="1" />
      <rect x="15" y="16" width="6" height="5" rx="1" />
      <path d="M12 8v4" />
      <path d="M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

function BrowserIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8" />
      <path d="M3.6 15h16.8" />
      <path d="M12 3a14.5 14.5 0 0 0 0 18" />
      <path d="M12 3a14.5 14.5 0 0 1 0 18" />
    </svg>
  );
}

function DirectoryIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 9h10" />
      <path d="M7 13h6" />
      <path d="M7 17h4" />
      <circle cx="16.5" cy="15" r="1.5" />
    </svg>
  );
}

function ManualIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
      <path d="M4 5.5V21" />
      <path d="M8.5 7.5H16" />
      <path d="M8.5 11.5H14.5" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 1 1 18 0z" />
      <path d="M8.5 11.5h7" />
      <path d="M8.5 14.5h4.5" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

const DOCK_ITEMS: DockItem[] = [
  { id: 'topology', label: 'Red', title: 'Mapa de Red', icon: <NetworkIcon /> },
  { id: 'browser', label: 'Browser', title: 'Navegador y Tickets', icon: <BrowserIcon /> },
  { id: 'directory', label: 'Activos', title: 'Directorio de Activos e IP', icon: <DirectoryIcon /> },
];

export function Desktop() {
  const budget = useGameStore((s) => s.budget);
  const day = useGameStore((s) => s.day);
  const clockLabel = useGameStore((s) => s.clockLabel);
  const tickets = useGameStore((s) => s.tickets);
  const health = useGameStore((s) => s.health);
  const nodes = useGameStore((s) => s.nodes);
  const theme = useGameStore((s) => s.theme);
  const manualDrawerOpen = useGameStore((s) => s.manualDrawerOpen);
  const openWindows = useGameStore((s) => s.openWindows);
  const minimizedWindows = useGameStore((s) => s.minimizedWindows);
  const monocleWindow = useGameStore((s) => s.monocleWindow);
  const focusedWindow = useGameStore((s) => s.focusedWindow);

  const openWindow = useGameStore((s) => s.openWindow);
  const closeWindow = useGameStore((s) => s.closeWindow);
  const minimizeWindow = useGameStore((s) => s.minimizeWindow);
  const toggleMonocleWindow = useGameStore((s) => s.toggleMonocleWindow);
  const moveWindow = useGameStore((s) => s.moveWindow);
  const focusWindow = useGameStore((s) => s.focusWindow);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const setTheme = useGameStore((s) => s.setTheme);
  const toggleManualDrawer = useGameStore((s) => s.toggleManualDrawer);
  const resetScenario = useGameStore((s) => s.resetScenario);

  const [topologyLayer, setTopologyLayer] = useState<'topology' | 'traffic'>('topology');
  const [showMsgNotice, setShowMsgNotice] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const pendingTickets = tickets.filter((ticket) => ticket.status !== 'RESOLVED').length;

  const visibleWindows = openWindows.filter((id) => !minimizedWindows.includes(id));
  const displayedWindows: WindowId[] =
    monocleWindow && visibleWindows.includes(monocleWindow) ? [monocleWindow] : visibleWindows;

  const formattedBudget = `$${budget.toLocaleString('en-US')}`;
  const formattedDay = `Día ${String(day).padStart(2, '0')}`;

  const getTaskbarLabel = (id: WindowId): string => {
    if (isTerminalWindowId(id)) {
      const nodeId = getTerminalNodeId(id);
      const node = nodes.find((item) => item.id === nodeId);
      return `SSH: ${node?.hostname ?? nodeId}`;
    }
    switch (id) {
      case 'browser':
        return 'Browser';
      case 'topology':
        return 'Mapa de Red';
      case 'directory':
        return 'Directorio';
    }
  };

  const renderTile = (id: WindowId, index: number, total: number) => {
    const commonProps = {
      id,
      focused: focusedWindow === id,
      monocle: monocleWindow === id,
      canMovePrev: index > 0,
      canMoveNext: index < total - 1,
      className: total === 3 && index === 0 ? 'os-window--master' : '',
      onFocus: focusWindow,
      onMove: moveWindow,
      onMinimize: minimizeWindow,
      onToggleMonocle: toggleMonocleWindow,
      onClose: closeWindow,
    };

    if (isTerminalWindowId(id)) {
      const nodeId = getTerminalNodeId(id);
      const node = nodes.find((item) => item.id === nodeId);
      const title = node
        ? `Terminal — root@${node.hostname} (${node.ip ?? 'sin-ip'})`
        : `Terminal — ${nodeId}`;
      return (
        <Window key={id} {...commonProps} title={title}>
          <TerminalApp nodeId={nodeId} focused={focusedWindow === id} />
        </Window>
      );
    }

    switch (id) {
      case 'topology':
        return (
          <Window
            key={id}
            {...commonProps}
            title="Mapa de Red"
            headerExtra={
              <div className="layer-toggle" role="radiogroup" aria-label="Capa del mapa">
                <span className="layer-toggle__label">Capa:</span>
                <button
                  type="button"
                  role="radio"
                  aria-checked={topologyLayer === 'topology'}
                  className={`layer-toggle__btn ${
                    topologyLayer === 'topology' ? 'is-active' : ''
                  }`}
                  onClick={() => setTopologyLayer('topology')}
                >
                  Topología
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={topologyLayer === 'traffic'}
                  className={`layer-toggle__btn ${
                    topologyLayer === 'traffic' ? 'is-active' : ''
                  }`}
                  onClick={() => setTopologyLayer('traffic')}
                >
                  Tráfico
                </button>
              </div>
            }
          >
            <TopologyApp layer={topologyLayer} />
          </Window>
        );
      case 'browser':
        return (
          <Window key={id} {...commonProps} title="Browser — Intranet">
            <BrowserApp />
          </Window>
        );
      case 'directory':
        return (
          <Window key={id} {...commonProps} title="Directorio de Activos e IP">
            <DirectoryApp />
          </Window>
        );
    }
  };

  return (
    <div className="os-desktop" data-theme={theme}>
      {/* Top Status Bar */}
      <header className="os-topbar">
        <div className="os-topbar__left">
          <span className="os-brand">SysAdmin OS</span>
          <span className="os-brand-sub mono" title="Modo mosaico dinámico (estilo Hyprland)">
            Tiling · {displayedWindows.length}
          </span>
        </div>

        <div className="os-topbar__right">
          <div className="theme-switch" role="group" aria-label="Selector de tema">
            <button
              type="button"
              className={`theme-switch__btn ${theme === 'studio' ? 'is-active' : ''}`}
              onClick={() => setTheme('studio')}
              title="Tema oscuro cálido (Estudio)"
            >
              Estudio
            </button>
            <button
              type="button"
              className={`theme-switch__btn ${theme === 'paper' ? 'is-active' : ''}`}
              onClick={() => setTheme('paper')}
              title="Tema claro amigable (Papel)"
            >
              Papel
            </button>
          </div>

          <span className="os-chip os-chip--money mono" title="Presupuesto disponible">
            {formattedBudget}
          </span>
          <span className="os-chip mono" title="Calendario y reloj del sistema">
            {formattedDay} · {clockLabel}
          </span>
          <button
            type="button"
            className={`os-chip os-chip--btn mono ${pendingTickets > 0 ? 'is-warn' : 'is-ok'}`}
            onClick={() => setBrowserTab('tickets')}
            title="Abrir sistema de tickets"
          >
            Tickets: {pendingTickets}
          </button>
          <button
            type="button"
            className={`os-chip os-chip--btn mono ${
              health.alertCount > 0 ? 'is-danger' : 'is-ok'
            }`}
            onClick={() => openWindow('topology')}
            title={
              health.alertCount > 0
                ? `${health.alertCount} alerta(s) de conectividad activa(s)`
                : 'Red LAN operativa sin alertas'
            }
          >
            {health.alertCount > 0 ? `[!] Alertas: ${health.alertCount}` : 'Red OK'}
          </button>
          <button
            type="button"
            className="os-chip os-chip--btn os-chip--icon"
            onClick={resetScenario}
            title="Reiniciar escenario inicial"
            aria-label="Reiniciar escenario inicial"
          >
            <ResetIcon />
          </button>
        </div>
      </header>

      {/* Middle Area: Left Icon Sidebar + Hyprland Tiling Workspace + Overlay Manual Drawer */}
      <div className="os-main">
        <aside className="os-dock" aria-label="Aplicaciones del sistema">
          {DOCK_ITEMS.map((item) => {
            const isOpen = openWindows.includes(item.id);
            const isFocused = focusedWindow === item.id && !minimizedWindows.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className={`os-dock__btn ${isFocused ? 'is-focused' : ''} ${
                  isOpen ? 'is-open' : ''
                }`}
                onClick={() => openWindow(item.id)}
                title={item.title}
                aria-label={item.title}
              >
                <span className="os-dock__icon">{item.icon}</span>
                <span className="os-dock__label">{item.label}</span>
                {isOpen && <span className="os-dock__dot" aria-hidden="true" />}
              </button>
            );
          })}

          <div className="os-dock__divider" />

          <button
            type="button"
            className={`os-dock__btn ${manualDrawerOpen ? 'is-focused is-open' : ''}`}
            onClick={toggleManualDrawer}
            title="Manual de Operaciones (siempre encima del mosaico)"
            aria-label="Abrir o cerrar Manual de Operaciones"
            aria-pressed={manualDrawerOpen}
          >
            <span className="os-dock__icon">
              <ManualIcon />
            </span>
            <span className="os-dock__label">Manual</span>
            {manualDrawerOpen && <span className="os-dock__dot" aria-hidden="true" />}
          </button>

          <div className="os-dock__spacer" />

          <button
            type="button"
            className={`os-dock__btn os-dock__btn--muted ${showMsgNotice ? 'is-focused' : ''}`}
            onClick={() => setShowMsgNotice((prev) => !prev)}
            title="Chat Interno (Próximamente)"
            aria-label="Chat Interno"
          >
            <span className="os-dock__icon">
              <ChatIcon />
            </span>
            <span className="os-dock__label">Chat</span>
          </button>
        </aside>

        <main className="os-workspace">
          {showMsgNotice && (
            <div className="os-toast" role="status">
              <div className="os-toast__head">
                <strong>Chat Interno · Recursos Humanos</strong>
                <button
                  type="button"
                  className="os-win-btn"
                  onClick={() => setShowMsgNotice(false)}
                  aria-label="Cerrar aviso de chat"
                >
                  ×
                </button>
              </div>
              <p>
                «¡Bienvenido! Abre terminales SSH haciendo clic en un equipo en el{' '}
                <strong>Mapa de Red</strong> o en <span className="mono">[&gt;]</span> desde el{' '}
                <strong>Directorio</strong>.»
              </p>
              <span className="os-toast__note">Módulo de chat completo disponible en v0.2</span>
            </div>
          )}

          {displayedWindows.length === 0 ? (
            <div className="os-empty-desktop">
              <div className="os-empty-desktop__box">
                <p className="mono os-empty-desktop__tag">SYSADMIN OS · MOSAICO DINÁMICO</p>
                <h2>Espacio de trabajo vacío</h2>
                <p>
                  Abre <strong>Red</strong>, <strong>Browser</strong> o <strong>Activos</strong>{' '}
                  desde la barra lateral. Las terminales SSH se abren directamente desde cada equipo
                  en el Mapa de Red o en el Directorio.
                </p>
              </div>
            </div>
          ) : (
            <div
              className="tiling-grid"
              data-count={displayedWindows.length}
              aria-label="Ventanas en mosaico"
            >
              {displayedWindows.map((id, idx) =>
                renderTile(id, idx, displayedWindows.length),
              )}
            </div>
          )}

          {/* Manual Drawer: ALWAYS sits above tiled windows, never enters the tiling layout */}
          <ManualDrawer />
        </main>
      </div>

      {/* Bottom Active Windows Taskbar */}
      <footer className="os-taskbar">
        <span className="os-taskbar__label mono">Activas:</span>
        <div className="os-taskbar__list">
          {openWindows.length === 0 ? (
            <span className="os-taskbar__empty">Sin ventanas abiertas</span>
          ) : (
            openWindows.map((id) => {
              const isMinimized = minimizedWindows.includes(id);
              const isFocused = focusedWindow === id && !isMinimized;
              return (
                <button
                  key={id}
                  type="button"
                  className={`os-taskbar__item mono ${isFocused ? 'is-focused' : ''} ${
                    isMinimized ? 'is-minimized' : ''
                  }`}
                  onClick={() => focusWindow(id)}
                >
                  {getTaskbarLabel(id)}
                </button>
              );
            })
          )}
        </div>

        <div className="os-taskbar__right">
          <button
            type="button"
            className={`os-taskbar__item mono ${manualDrawerOpen ? 'is-focused' : ''}`}
            onClick={toggleManualDrawer}
            title="Mostrar u ocultar el Manual (siempre encima)"
          >
            Manual {manualDrawerOpen ? '▸' : '◂'}
          </button>
        </div>
      </footer>
    </div>
  );
}
