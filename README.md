# NetPulse · SysAdmin OS

Simulador de redes y administración de sistemas Linux diseñado para estudiar teoría de redes, practicar diagnóstico en terminal Ubuntu y tomar decisiones de ingeniería costo-beneficio sobre hardware (CPU, RAM, NICs y ancho de banda).

## Estructura del proyecto

```text
simulador-redes/
├── ui/         # Frontend (React + TypeScript + Vite + Zustand)
├── core/       # Backend (Rust workspace + Tauri + SQLite)
│   ├── crates/
│   │   ├── sim-core/       # Motor puro de red, hardware, VFS y CLI Ubuntu
│   │   ├── sim-missions/   # Cargador de misiones, catálogo TOML y manual Markdown
│   │   └── sim-storage/    # Persistencia local SQLite (usuarios, progreso, saves)
│   └── src-tauri/          # Host Tauri e interfaz IPC hacia ui/
└── content/    # Contenido declarativo (manual en Markdown, misiones y catálogo)
```

## Cómo levantar la aplicación

### Modo desarrollo (App de escritorio completa: Rust + React)
Desde la carpeta `core/`:

```bash
cd core
../ui/node_modules/.bin/tauri dev
```

Esto inicia Vite en `ui/` (`http://localhost:5173`), compila el backend en Rust y abre la ventana de Tauri.

### Compilar binario de producción
Desde la carpeta `core/`:

```bash
cd core
../ui/node_modules/.bin/tauri build
```

### Solo vista React (sin backend Rust)
Útil para maquetar interfaz y estilos rápidamente desde la raíz del proyecto:

```bash
npm --prefix ui run dev
```

## Verificación y tests

```bash
# Tests del backend Rust (sim-core, sim-missions, sim-storage)
cargo test --manifest-path core/Cargo.toml --workspace

# Typecheck y build del frontend
npm --prefix ui run build
```
