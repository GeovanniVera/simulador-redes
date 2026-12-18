import { useState, type FormEvent } from 'react';
import { useGameStore } from '../store';

export function LoginScreen() {
  const users = useGameStore((s) => s.users);
  const authError = useGameStore((s) => s.authError);
  const authLoading = useGameStore((s) => s.authLoading);
  const backendConnected = useGameStore((s) => s.backendConnected);
  const login = useGameStore((s) => s.login);
  const register = useGameStore((s) => s.register);
  const clearAuthError = useGameStore((s) => s.clearAuthError);

  const [mode, setMode] = useState<'login' | 'register'>(users.length === 0 ? 'register' : 'login');
  const [username, setUsername] = useState(users[0]?.username ?? '');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'login') {
      await login(username, password);
    } else {
      await register(username, displayName, password);
    }
  };

  const switchMode = (next: 'login' | 'register') => {
    clearAuthError();
    setMode(next);
    setPassword('');
    if (next === 'login' && !username && users[0]) {
      setUsername(users[0].username);
    }
    if (next === 'register') {
      setUsername('');
      setDisplayName('');
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at top, #182235 0%, #0b101b 65%)',
        color: '#e5ecf6',
        padding: '24px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          background: 'rgba(17, 24, 39, 0.92)',
          border: '1px solid rgba(148, 163, 184, 0.22)',
          borderRadius: '14px',
          padding: '28px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
        }}
      >
        <div style={{ marginBottom: '20px', textAlign: 'center' }}>
          <div
            className="mono"
            style={{
              fontSize: '11px',
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: '#60a5fa',
              marginBottom: '6px',
            }}
          >
            SysAdmin OS · NetPulse
          </div>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>
            {mode === 'login' ? 'Iniciar sesión en estación' : 'Crear usuario y partida'}
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#94a3b8' }}>
            {mode === 'login'
              ? 'Selecciona tu perfil e ingresa tu código/contraseña.'
              : 'Cada usuario tiene su propia red, historial y progreso.'}
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            marginBottom: '18px',
          }}
        >
          <button
            type="button"
            onClick={() => switchMode('login')}
            disabled={users.length === 0}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: mode === 'login' ? '#3b82f6' : 'rgba(148,163,184,0.2)',
              background: mode === 'login' ? 'rgba(59,130,246,0.18)' : 'transparent',
              color: users.length === 0 ? '#64748b' : '#e5ecf6',
              cursor: users.length === 0 ? 'not-allowed' : 'pointer',
              fontSize: '13px',
              fontWeight: 500,
            }}
          >
            Ingresar ({users.length})
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: mode === 'register' ? '#3b82f6' : 'rgba(148,163,184,0.2)',
              background: mode === 'register' ? 'rgba(59,130,246,0.18)' : 'transparent',
              color: '#e5ecf6',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 500,
            }}
          >
            Nuevo usuario
          </button>
        </div>

        {mode === 'login' && users.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
            {users.map((u) => {
              const selected = u.username === username.trim().toLowerCase();
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setUsername(u.username);
                    clearAuthError();
                  }}
                  style={{
                    flex: '1 1 45%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: selected ? '#3b82f6' : 'rgba(148,163,184,0.2)',
                    background: selected ? 'rgba(59,130,246,0.14)' : 'rgba(15,23,42,0.7)',
                    color: '#e5ecf6',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>{u.display_name}</div>
                  <div className="mono" style={{ fontSize: '11px', color: '#94a3b8' }}>
                    @{u.username}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {mode === 'register' && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px' }}>
              <span style={{ color: '#cbd5e1' }}>Nombre completo</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. Ana García"
                style={{
                  padding: '9px 11px',
                  borderRadius: '8px',
                  border: '1px solid rgba(148,163,184,0.28)',
                  background: '#0f172a',
                  color: '#f8fafc',
                  fontSize: '13px',
                }}
              />
            </label>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px' }}>
            <span style={{ color: '#cbd5e1' }}>Usuario</span>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="sysadmin"
              className="mono"
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                border: '1px solid rgba(148,163,184,0.28)',
                background: '#0f172a',
                color: '#f8fafc',
                fontSize: '13px',
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px' }}>
            <span style={{ color: '#cbd5e1' }}>Contraseña / Código (mín. 3 caracteres)</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                border: '1px solid rgba(148,163,184,0.28)',
                background: '#0f172a',
                color: '#f8fafc',
                fontSize: '13px',
              }}
            />
          </label>

          {authError && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                color: '#fca5a5',
                fontSize: '12px',
              }}
            >
              {authError}
            </div>
          )}

          {!backendConnected && (
            <div style={{ fontSize: '12px', color: '#fbbf24' }}>
              Conectando con el núcleo Rust/SQLite...
            </div>
          )}

          <button
            type="submit"
            disabled={authLoading || !backendConnected}
            style={{
              marginTop: '4px',
              padding: '10px 14px',
              borderRadius: '8px',
              border: 'none',
              background: '#2563eb',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 600,
              cursor: authLoading || !backendConnected ? 'not-allowed' : 'pointer',
              opacity: authLoading || !backendConnected ? 0.65 : 1,
            }}
          >
            {authLoading
              ? 'Verificando...'
              : mode === 'login'
                ? 'Entrar al sistema'
                : 'Crear usuario e iniciar'}
          </button>
        </form>
      </div>
    </div>
  );
}
