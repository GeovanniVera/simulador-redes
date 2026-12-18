export interface TileMaterialInfo {
  id: number;
  label: string;
  category: 'floor' | 'wall';
  swatch: string;
}

export const FLOOR_MATERIALS: TileMaterialInfo[] = [
  { id: 18, label: 'Concreto (Obra Gris)', category: 'floor', swatch: '#2b2f33' },
  { id: 0, label: 'Loseta Oficina TI', category: 'floor', swatch: '#262d32' },
  { id: 3, label: 'Piso Técnico (Servidores)', category: 'floor', swatch: '#1c2329' },
  { id: 4, label: 'Pasillo Antideslizante', category: 'floor', swatch: '#23282c' },
  { id: 16, label: 'Loseta Recepción', category: 'floor', swatch: '#b9aa92' },
  { id: 5, label: 'Madera Ejecutiva', category: 'floor', swatch: '#6d4c34' },
  { id: 14, label: 'Alfombra Ventas', category: 'floor', swatch: '#2f5851' },
];

export const WALL_MATERIALS: TileMaterialInfo[] = [
  { id: 15, label: 'Muro Interior', category: 'wall', swatch: '#a3adb2' },
  { id: 1, label: 'Muro Estructural', category: 'wall', swatch: '#20262a' },
  { id: 2, label: 'División de Vidrio', category: 'wall', swatch: '#38bdf8' },
];

function isWallTile(t: number): boolean {
  return t === 1 || t === 2 || t === 15;
}

/** Draws a single seamless procedural tile (no JPG seams) with wall baseboards and floor shadows. */
export function drawCleanTile(
  ctx: CanvasRenderingContext2D,
  type: number,
  aboveType: number,
  c: number,
  r: number,
  s: number,
): void {
  const x = c * s;
  const y = r * s;
  const alt = (c + r) % 2 === 0;

  if (type === 18) {
    // Obra gris: clean neutral concrete
    ctx.fillStyle = alt ? '#2c3034' : '#2a2e32';
    ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
  } else if (type === 0) {
    // Oficina TI: clean slate tile
    ctx.fillStyle = alt ? '#252c31' : '#23292e';
    ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
  } else if (type === 3) {
    // Sala de Servidores / Mantenimiento: raised technical floor
    ctx.fillStyle = '#1b2227';
    ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = '#273138';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
    ctx.fillStyle = '#12171b';
    ctx.fillRect(x + 10, y + 10, s - 20, s - 20);
    ctx.fillStyle = '#202930';
    for (let gy = y + 13; gy < y + s - 12; gy += 5) {
      ctx.fillRect(x + 13, gy, s - 26, 2);
    }
  } else if (type === 4) {
    // Pasillo
    ctx.fillStyle = alt ? '#22272b' : '#202529';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    ctx.fillRect(x, y + s / 2, s, 1);
  } else if (type === 5) {
    // Madera ejecutiva (planks)
    ctx.fillStyle = '#6c4b33';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = '#5e402b';
    ctx.fillRect(x, y + 10, s, 2);
    ctx.fillRect(x, y + 22, s, 2);
    ctx.fillRect(x, y + 34, s, 2);
    ctx.fillStyle = '#79563c';
    ctx.fillRect(x + ((c * 13 + r * 7) % (s - 10)), y + 3, 8, 5);
  } else if (type === 14) {
    // Alfombra Ventas
    ctx.fillStyle = alt ? '#2f5851' : '#2c534c';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    ctx.fillRect(x + 4, y + 4, 2, 2);
    ctx.fillRect(x + 22, y + 26, 2, 2);
  } else if (type === 16) {
    // Loseta Recepción
    ctx.fillStyle = alt ? '#b8a890' : '#ae9e86';
    ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(72, 60, 44, 0.28)';
    ctx.strokeRect(x + 2, y + 2, s - 4, s - 4);
  } else if (type === 6) {
    // Puerta de entrada
    ctx.fillStyle = '#2d3438';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x + 4, y + s - 7, s - 8, 4);
  } else if (type === 1) {
    // Muro estructural
    ctx.fillStyle = '#1b2024';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = '#293036';
    ctx.fillRect(x, y + 2, s, 12);
    ctx.fillStyle = '#13171a';
    ctx.fillRect(x, y + s - 5, s, 5);
  } else if (type === 15) {
    // Muro interior claro con zócalo
    ctx.fillStyle = '#9aa5aa';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = '#b4bfc4';
    ctx.fillRect(x, y, s, 10);
    ctx.fillStyle = '#475259';
    ctx.fillRect(x, y + s - 7, s, 7);
  } else if (type === 2) {
    // División de vidrio
    ctx.fillStyle = '#23292e';
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(x + 4, y + 6, s - 8, s - 12);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 4, y + 6, s - 8, s - 12);
  }

  // Contact shadow cast by walls onto walkable floor below
  if (!isWallTile(type) && isWallTile(aboveType)) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(x, y, s, 7);
  }
}
