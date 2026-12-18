export interface TileMaterialInfo {
  id: number;
  label: string;
  category: 'floor' | 'wall';
  swatch: string;
}

export const FLOOR_MATERIALS: TileMaterialInfo[] = [
  { id: 18, label: 'Piso Sala', category: 'floor', swatch: '#141615' },
  { id: 4, label: 'Piso Pasillo', category: 'floor', swatch: '#191c1f' },
  { id: 0, label: 'Oficina TI', category: 'floor', swatch: '#141615' },
  { id: 3, label: 'Piso Técnico', category: 'floor', swatch: '#141615' },
  { id: 16, label: 'Recepción', category: 'floor', swatch: '#141615' },
  { id: 5, label: 'Oficina Jefe', category: 'floor', swatch: '#141615' },
  { id: 14, label: 'Ventas', category: 'floor', swatch: '#141615' },
];

export const WALL_MATERIALS: TileMaterialInfo[] = [
  { id: 15, label: 'Muro Interior', category: 'wall', swatch: '#1e2328' },
  { id: 1, label: 'Muro Estructural', category: 'wall', swatch: '#1e2328' },
  { id: 2, label: 'Vidrio', category: 'wall', swatch: '#192c36' },
];

/**
 * Draws a clean architectural blueprint / greybox tile with a subtle 1px grid border.
 */
export function drawCleanTile(
  ctx: CanvasRenderingContext2D,
  type: number,
  _aboveType: number,
  c: number,
  r: number,
  s: number,
): void {
  const x = c * s;
  const y = r * s;

  let fill = '#141615';
  let border = 'rgba(255, 255, 255, 0.045)';
  let tag: string | null = null;
  let tagColor = 'rgba(203, 213, 225, 0.65)';

  if (type === 1 || type === 15) {
    // Muros limpios y uniformes (sin etiquetas repetidas)
    fill = '#1e2328';
    border = '#2c333b';
  } else if (type === 2) {
    // División de vidrio
    fill = '#192c36';
    border = 'rgba(56, 189, 248, 0.55)';
  } else if (type === 6) {
    // Puerta de entrada principal
    fill = '#1d4ed8';
    border = '#60a5fa';
    tag = 'ENT';
    tagColor = '#e0f2fe';
  } else if (type === 4) {
    // Pasillo principal
    fill = '#191c1f';
    border = 'rgba(255, 255, 255, 0.055)';
  }

  ctx.fillStyle = fill;
  ctx.fillRect(x, y, s, s);

  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);

  if (tag) {
    ctx.font = '700 8px monospace';
    ctx.fillStyle = tagColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, x + s / 2, y + s / 2);
    ctx.textBaseline = 'alphabetic';
  }
}
