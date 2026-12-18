import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  isTauriRuntime,
  tauriApi,
  type SaveSlotSummaryDto,
  type UserProfileDto,
} from '../api/tauriBridge';
import { useGameStore } from '../store';
import './MainMenuScreen.css';

type ScreenView = 'menu' | 'load-profiles' | 'load-saves';

interface MenuNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  accent: boolean;
}

interface ProfileMeta {
  slotCount: number;
  lastUpdatedAt: string | null;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

function slugifyUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'ingeniero_01';
}

/* Crisp inline icons matching Lucide aesthetic */
function IconTerminal() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  );
}

function IconPlay() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="6 3 20 12 6 21 6 3" />
    </svg>
  );
}

function IconFolderOpen() {
  return (
    <svg className="mm-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

function IconLogOut() {
  return (
    <svg className="mm-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function IconChevronRight({ size = 16, className = 'mm-chevron' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function IconArrowLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </svg>
  );
}

function IconUser() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function IconUserPlus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="22" y1="11" x2="16" y2="11" />
    </svg>
  );
}

function IconPower() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2v10" />
      <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
    </svg>
  );
}

function IconX() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function IconInfo() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FF2A4D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  );
}

export function MainMenuScreen() {
  const storeUsers = useGameStore((s) => s.users);
  const authError = useGameStore((s) => s.authError);
  const authLoading = useGameStore((s) => s.authLoading);
  const backendConnected = useGameStore((s) => s.backendConnected);

  const register = useGameStore((s) => s.register);
  const listSaveSlots = useGameStore((s) => s.listSaveSlots);
  const loadSaveSlot = useGameStore((s) => s.loadSaveSlot);
  const deleteSaveSlot = useGameStore((s) => s.deleteSaveSlot);
  const exitApp = useGameStore((s) => s.exitApp);
  const clearAuthError = useGameStore((s) => s.clearAuthError);

  const inTauri = isTauriRuntime();

  const [view, setView] = useState<ScreenView>('menu');
  const [clock, setClock] = useState<string>(() => new Date().toTimeString().split(' ')[0] ?? '00:00:00');
  const [profiles, setProfiles] = useState<UserProfileDto[] | null>(null);
  const [profileMeta, setProfileMeta] = useState<Record<string, ProfileMeta>>({});
  const [selectedUser, setSelectedUser] = useState<UserProfileDto | null>(null);
  const [slots, setSlots] = useState<SaveSlotSummaryDto[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [confirmDeleteSlotId, setConfirmDeleteSlotId] = useState<string | null>(null);

  const [showNewModal, setShowNewModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [newPlayerName, setNewPlayerName] = useState('Ingeniero_01');
  const [toastText, setToastText] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleProfiles = profiles ?? storeUsers;

  const showToast = (msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastText(null), 3000);
  };

  // Live top-bar clock
  useEffect(() => {
    const id = setInterval(() => {
      setClock(new Date().toTimeString().split(' ')[0] ?? '00:00:00');
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Cleanup toast timer
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts: [ESC] closes modals / navigates back / opens exit confirm on menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showNewModal) {
        clearAuthError();
        setShowNewModal(false);
      } else if (showExitModal) {
        setShowExitModal(false);
      } else if (view === 'load-saves') {
        setSelectedUser(null);
        setConfirmDeleteSlotId(null);
        setView('load-profiles');
      } else if (view === 'load-profiles') {
        setView('menu');
      } else {
        setShowExitModal(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNewModal, showExitModal, view, clearAuthError]);

  // Animated background network graph canvas (exact match to prototype)
  useEffect(() => {
    if (view !== 'menu') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let nodes: MenuNode[] = [];
    let rafId = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      const count = Math.min(Math.floor((canvas.width * canvas.height) / 28000), 42);
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        accent: Math.random() > 0.78,
      }));
    };

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle 48px tech grid
      ctx.strokeStyle = 'rgba(255,255,255,0.025)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 48) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0; y <= h; y += 48) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Network nodes & edges
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!;
        a.x += a.vx;
        a.y += a.vy;
        if (a.x < 0 || a.x > w) a.vx *= -1;
        if (a.y < 0 || a.y > h) a.vy *= -1;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 140) {
            const alpha = (1 - d / 140) * 0.14;
            ctx.strokeStyle =
              a.accent || b.accent
                ? `rgba(255,42,77,${alpha})`
                : `rgba(243,139,168,${alpha * 0.6})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = a.accent ? 'rgba(255,42,77,0.55)' : 'rgba(180,190,185,0.3)';
        ctx.beginPath();
        ctx.arc(a.x, a.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    resize();
    rafId = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [view]);

  const openLoadProfiles = async () => {
    clearAuthError();
    setSelectedUser(null);
    setSlots([]);
    setConfirmDeleteSlotId(null);
    setView('load-profiles');

    if (!inTauri) return;
    try {
      const freshUsers = await tauriApi.listUsers();
      setProfiles(freshUsers);
      const entries = await Promise.all(
        freshUsers.map(async (u) => {
          const userSlots = await listSaveSlots(u.id);
          return [
            u.id,
            {
              slotCount: userSlots.length,
              lastUpdatedAt: userSlots[0]?.updated_at ?? null,
            },
          ] as const;
        }),
      );
      setProfileMeta(Object.fromEntries(entries));
    } catch (err) {
      showToast(`Error cargando perfiles: ${String(err)}`);
    }
  };

  const openUserSaves = async (user: UserProfileDto) => {
    clearAuthError();
    setSelectedUser(user);
    setConfirmDeleteSlotId(null);
    setView('load-saves');
    setLoadingSlots(true);
    const list = await listSaveSlots(user.id);
    setSlots(list);
    setProfileMeta((prev) => ({
      ...prev,
      [user.id]: {
        slotCount: list.length,
        lastUpdatedAt: list[0]?.updated_at ?? null,
      },
    }));
    setLoadingSlots(false);
  };

  const handleLoadSlot = async (slot: SaveSlotSummaryDto) => {
    clearAuthError();
    const ok = await loadSaveSlot(slot.user_id, slot.mission_id, slot.slot_name);
    if (!ok) {
      showToast('No se pudo cargar el savepoint seleccionado.');
    }
  };

  const handleDeleteSlot = async (slot: SaveSlotSummaryDto) => {
    const res = await deleteSaveSlot(slot.id);
    setConfirmDeleteSlotId(null);
    showToast(res.message);
    if (res.ok && selectedUser) {
      const updated = await listSaveSlots(selectedUser.id);
      setSlots(updated);
      setProfileMeta((prev) => ({
        ...prev,
        [selectedUser.id]: {
          slotCount: updated.length,
          lastUpdatedAt: updated[0]?.updated_at ?? null,
        },
      }));
    }
  };

  const handleNewGameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthError();
    const displayName = newPlayerName.trim() || 'Ingeniero_01';
    const username = slugifyUsername(displayName);
    const ok = await register(username, displayName, 'vertice-local');
    if (ok) {
      setShowNewModal(false);
    }
  };

  const handleConfirmExit = async () => {
    setShowExitModal(false);
    const res = await exitApp();
    if (!res.ok && res.message) {
      showToast(res.message);
    }
  };

  const disabledWait = inTauri && !backendConnected;

  return (
    <div className="mm-root">
      {/* ========================================================= */}
      {/* SCREEN 1: MAIN MENU (MENÚ PRINCIPAL)                      */}
      {/* ========================================================= */}
      {view === 'menu' && (
        <section className="mm-screen">
          <canvas ref={canvasRef} className="mm-canvas" />
          <div className="mm-scanlines" />

          {/* Top Bar */}
          <header className="mm-topbar mm-mono">
            <div className="mm-topbar-left">
              <span className="mm-dot" />
              <span className="mm-topbar-sys">SYS_ADMIN::OS</span>
              <span className="mm-topbar-sep">|</span>
              <span>Vértice Sistemas · Red Corporativa</span>
            </div>
            <span className="mm-clock">{clock}</span>
          </header>

          {/* Center Hero */}
          <main className="mm-hero">
            <div className="mm-pill mm-mono">
              <IconTerminal />
              <span>Entorno Corporativo · 2D</span>
            </div>

            <h1 className="mm-title mm-mono">
              Network <span className="mm-title-accent">Simulator</span>
            </h1>
            <p className="mm-subtitle mm-mono">Simulador de Redes</p>
            <p className="mm-tagline">
              Conviértete en un ingeniero en sistemas dentro de una empresa de tecnología.
            </p>

            <div className="mm-divider" />

            <div className="mm-actions">
              <button
                type="button"
                disabled={disabledWait}
                className="mm-btn mm-btn-primary mm-mono"
                onClick={() => {
                  clearAuthError();
                  setShowNewModal(true);
                }}
              >
                <span className="mm-btn-label">
                  <IconPlay />
                  Nueva Partida
                </span>
                <IconChevronRight />
              </button>

              <button
                type="button"
                disabled={disabledWait}
                className="mm-btn mm-btn-secondary mm-mono"
                onClick={() => void openLoadProfiles()}
              >
                <span className="mm-btn-label">
                  <IconFolderOpen />
                  Cargar Partida
                </span>
                <IconChevronRight />
              </button>

              <button
                type="button"
                className="mm-btn mm-btn-ghost mm-mono"
                onClick={() => setShowExitModal(true)}
              >
                <span className="mm-btn-label">
                  <IconLogOut />
                  Salir
                </span>
                <span className="mm-esc-hint">[ESC]</span>
              </button>
            </div>
          </main>

          <footer className="mm-footer mm-mono">
            {disabledWait
              ? 'Conectando con el núcleo Rust/SQLite...'
              : `Vértice Sistemas · ${inTauri ? 'Persistencia local (SQLite)' : 'Vista previa en navegador'}`}
          </footer>
        </section>
      )}

      {/* ========================================================= */}
      {/* SCREEN 2: LOAD GAME (CARGAR PARTIDA - 2 LEVELS)           */}
      {/* ========================================================= */}
      {view !== 'menu' && (
        <section className="mm-load-screen">
          <header className="mm-load-header">
            <div style={{ minWidth: 0 }}>
              <div className="mm-load-title-row">
                <span className="mm-dot" style={{ boxShadow: 'none' }} />
                <h2 className="mm-load-title mm-mono">Cargar Partida</h2>
              </div>
              <nav className="mm-breadcrumb mm-mono">
                <button
                  type="button"
                  className="mm-bc-btn"
                  onClick={() => setView('menu')}
                >
                  Menú
                </button>
                <IconChevronRight size={12} className="" />
                <button
                  type="button"
                  className={`mm-bc-btn ${view === 'load-profiles' ? 'mm-bc-active' : ''}`}
                  onClick={() => {
                    setSelectedUser(null);
                    setConfirmDeleteSlotId(null);
                    setView('load-profiles');
                  }}
                >
                  Perfiles
                </button>
                {view === 'load-saves' && selectedUser && (
                  <>
                    <IconChevronRight size={12} className="" />
                    <span className="mm-bc-active">{selectedUser.display_name}</span>
                  </>
                )}
              </nav>
            </div>

            <button
              type="button"
              className="mm-back-btn mm-mono"
              onClick={() => {
                if (view === 'load-saves') {
                  setSelectedUser(null);
                  setConfirmDeleteSlotId(null);
                  setView('load-profiles');
                } else {
                  setView('menu');
                }
              }}
            >
              <IconArrowLeft />
              Volver
            </button>
          </header>

          <main className="mm-load-main">
            {/* Level 1: Profiles */}
            {view === 'load-profiles' && (
              <div>
                <div className="mm-section-head">
                  <div>
                    <p className="mm-level-tag mm-mono">Nivel 1 · Perfiles</p>
                    <h3 className="mm-section-title">Selecciona un usuario</h3>
                  </div>
                  <span className="mm-section-count mm-mono">
                    {visibleProfiles.length} perfil(es)
                  </span>
                </div>

                {visibleProfiles.length === 0 ? (
                  <div className="mm-empty-box mm-mono">
                    No hay partidas guardadas. Crea una desde &quot;Nueva Partida&quot;.
                  </div>
                ) : (
                  <div className="mm-profile-list">
                    {visibleProfiles.map((p) => {
                      const meta = profileMeta[p.id];
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className="mm-profile-card"
                          onClick={() => void openUserSaves(p)}
                        >
                          <div className="mm-profile-left">
                            <div className="mm-profile-avatar">
                              <IconUser />
                            </div>
                            <div>
                              <div className="mm-profile-name mm-mono">{p.display_name}</div>
                              <div className="mm-profile-meta mm-mono">
                                <span style={{ color: '#F38BA8' }}>@{p.username}</span>
                                {meta && <span>{meta.slotCount} savepoint(s)</span>}
                                <span>
                                  Última: {formatDate(meta?.lastUpdatedAt ?? p.created_at)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <IconChevronRight size={20} className="" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Level 2: Savepoints Table */}
            {view === 'load-saves' && selectedUser && (
              <div>
                <div className="mm-section-head">
                  <div>
                    <p className="mm-level-tag mm-mono">Nivel 2 · Savepoints</p>
                    <h3 className="mm-section-title mm-mono">{selectedUser.display_name}</h3>
                  </div>
                  <span className="mm-section-count mm-mono">
                    {slots.length} registro(s)
                  </span>
                </div>

                {loadingSlots ? (
                  <div className="mm-empty-box mm-mono">Cargando savepoints...</div>
                ) : slots.length === 0 ? (
                  <div className="mm-empty-box mm-mono">
                    Este perfil no tiene savepoints registrados.
                  </div>
                ) : (
                  <div className="mm-table-wrap">
                    <table className="mm-table mm-mono">
                      <thead>
                        <tr>
                          <th>Fecha</th>
                          <th>Usuario</th>
                          <th>Slot</th>
                          <th>Misión</th>
                          <th style={{ textAlign: 'right' }}>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slots.map((sp) => {
                          const isConfirming = confirmDeleteSlotId === sp.id;
                          return (
                            <tr key={sp.id}>
                              <td style={{ color: '#ffffff', whiteSpace: 'nowrap' }}>
                                {formatDate(sp.updated_at)}
                              </td>
                              <td style={{ color: '#d4d4d4' }}>
                                {selectedUser.display_name}{' '}
                                <span style={{ color: '#737373' }}>@{selectedUser.username}</span>
                              </td>
                              <td style={{ color: '#F38BA8' }}>{sp.slot_name}</td>
                              <td style={{ color: '#a3a3a3' }}>{sp.mission_id}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                                  <button
                                    type="button"
                                    disabled={authLoading}
                                    className="mm-sp-load mm-mono"
                                    onClick={() => void handleLoadSlot(sp)}
                                  >
                                    Cargar
                                  </button>
                                  {isConfirming ? (
                                    <>
                                      <button
                                        type="button"
                                        className="mm-sp-del-confirm mm-mono"
                                        onClick={() => void handleDeleteSlot(sp)}
                                      >
                                        Confirmar
                                      </button>
                                      <button
                                        type="button"
                                        className="mm-sp-del mm-mono"
                                        onClick={() => setConfirmDeleteSlotId(null)}
                                      >
                                        Cancelar
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="mm-sp-del mm-mono"
                                      onClick={() => setConfirmDeleteSlotId(sp.id)}
                                    >
                                      Eliminar
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </main>
        </section>
      )}

      {/* ========================================================= */}
      {/* MODAL: NEW GAME USERNAME                                  */}
      {/* ========================================================= */}
      {showNewModal && (
        <div
          className="mm-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              clearAuthError();
              setShowNewModal(false);
            }
          }}
        >
          <div className="mm-modal">
            <div className="mm-modal-head mm-mono">
              <span className="mm-modal-head-title">
                <IconUserPlus />
                Nueva Partida
              </span>
              <button
                type="button"
                className="mm-modal-close"
                onClick={() => {
                  clearAuthError();
                  setShowNewModal(false);
                }}
              >
                <IconX />
              </button>
            </div>

            <form onSubmit={handleNewGameSubmit}>
              <div className="mm-modal-body">
                <label htmlFor="mm-input-username" className="mm-input-label mm-mono">
                  Nombre de usuario
                </label>
                <input
                  id="mm-input-username"
                  type="text"
                  maxLength={24}
                  autoFocus
                  required
                  placeholder="Ej. Ing. Vera"
                  value={newPlayerName}
                  onChange={(e) => setNewPlayerName(e.target.value)}
                  className="mm-input mm-mono"
                />
                <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#737373', lineHeight: 1.45 }}>
                  Empezarás tu turno como ingeniero en sistemas dentro de Vértice Sistemas.
                </p>
                {authError && (
                  <p
                    className="mm-mono"
                    style={{
                      margin: '10px 0 0',
                      padding: '8px 10px',
                      borderRadius: '5px',
                      background: 'rgba(255, 42, 77, 0.14)',
                      border: '1px solid rgba(255, 42, 77, 0.45)',
                      color: '#F38BA8',
                      fontSize: '11.5px',
                    }}
                  >
                    {authError.includes('UNIQUE')
                      ? 'Ese nombre de usuario ya existe. Elige otro o cárgalo en Cargar Partida.'
                      : authError}
                  </p>
                )}
              </div>

              <div className="mm-modal-foot">
                <button
                  type="button"
                  className="mm-modal-cancel mm-mono"
                  onClick={() => {
                    clearAuthError();
                    setShowNewModal(false);
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="mm-modal-confirm mm-mono"
                >
                  {authLoading ? 'Iniciando...' : 'Comenzar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: EXIT CONFIRMATION                                  */}
      {/* ========================================================= */}
      {showExitModal && (
        <div
          className="mm-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowExitModal(false);
          }}
        >
          <div className="mm-modal">
            <div className="mm-modal-head mm-mono">
              <span className="mm-modal-head-title">
                <IconPower />
                Salir del juego
              </span>
            </div>
            <div className="mm-modal-body" style={{ fontSize: '14px', color: '#d4d4d4', lineHeight: 1.5 }}>
              ¿Estás seguro de que deseas cerrar la sesión de{' '}
              <span className="mm-mono" style={{ color: '#ffffff' }}>
                Network Simulator
              </span>
              ?
            </div>
            <div className="mm-modal-foot">
              <button
                type="button"
                className="mm-modal-cancel mm-mono"
                onClick={() => setShowExitModal(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="mm-modal-confirm mm-mono"
                onClick={() => void handleConfirmExit()}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Toast */}
      {toastText && (
        <div className="mm-toast mm-mono">
          <IconInfo />
          <span>{toastText}</span>
        </div>
      )}
    </div>
  );
}
