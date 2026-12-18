import { COMPANY_FLOORS, type FloorId } from '../companyMap';
import type { PlayerCharacter } from '../entities/Character';
import type { WorldMap } from '../maps/WorldMap';
import type { WorldObject } from '../objects/WorldObject';
import { drawCleanTile } from './TilePainter';

export interface RenderFrameParams {
  canvas: HTMLCanvasElement;
  map: WorldMap;
  player: PlayerCharacter;
  camScale: number;
  timeMs: number;
  talkingNpcId: string | null;
  showPrompt: boolean;
  connectedNodeIds?: ReadonlySet<string>;
}

interface BlueprintPalette {
  fill: string;
  stroke: string;
  text: string;
}

const OBJECT_STYLES: Record<string, BlueprintPalette> = {
  'pc-admin': { fill: '#1b2e47', stroke: '#60a5fa', text: '#dbeafe' },
  rack: { fill: '#122b3a', stroke: '#38bdf8', text: '#e0f2fe' },
  'pc-desk': { fill: '#13312a', stroke: '#2dd4bf', text: '#ccfbf1' },
  workbench: { fill: '#362613', stroke: '#f59e0b', text: '#fef3c7' },
  'warehouse-shelf': { fill: '#2c2117', stroke: '#d97706', text: '#fde68a' },
  'boss-desk': { fill: '#321a20', stroke: '#F38BA8', text: '#ffe4e6' },
  'reception-desk': { fill: '#261d34', stroke: '#a78bfa', text: '#ede9fe' },
  stairs: { fill: '#2d151c', stroke: '#FF2A4D', text: '#ffe4e6' },
  demarc: { fill: '#152a38', stroke: '#38bdf8', text: '#e0f2fe' },
  odf: { fill: '#14302d', stroke: '#2dd4bf', text: '#ccfbf1' },
  ups: { fill: '#332512', stroke: '#f59e0b', text: '#fef3c7' },
  generator: { fill: '#361e16', stroke: '#fb923c', text: '#ffedd5' },
  'lab-bench': { fill: '#281d38', stroke: '#c084fc', text: '#f3e8ff' },
  'meeting-table': { fill: '#202731', stroke: '#94a3b8', text: '#f1f5f9' },
  ap: { fill: '#1b2742', stroke: '#818cf8', text: '#e0e7ff' },
};

const DEFAULT_STYLE: BlueprintPalette = {
  fill: '#23272a',
  stroke: '#64748b',
  text: '#e2e8f0',
};

/**
 * Clean architectural blueprint / greybox renderer:
 * 1) Cached flat tilemap with 1px grid borders
 * 2) Subtle room borders & labels (no room fog)
 * 3) Empty slot outlines (fixed RACK_SLOTS & WORKSTATION_SLOTS)
 * 4) Flat labeled objects & wall-jacks (gray=free/down, green=connected)
 * 5) NPCs & Player rendered with their full sprite sheets (Y-sorted)
 * 6) Contextual [E] interaction prompt
 */
export class WorldRenderer {
  private staticCanvas: HTMLCanvasElement | null = null;
  private cachedMapId: string | null = null;
  private cachedTilesVersion = -1;

  private ensureStaticLayer(map: WorldMap): HTMLCanvasElement {
    if (
      this.staticCanvas &&
      this.cachedMapId === map.id &&
      this.cachedTilesVersion === map.tilesVersion
    ) {
      return this.staticCanvas;
    }

    const off = document.createElement('canvas');
    off.width = map.cols * map.tileSize;
    off.height = map.rows * map.tileSize;
    const ctx = off.getContext('2d');
    if (!ctx) return off;

    const s = map.tileSize;
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        const type = map.getTile(c, r);
        const aboveType = r > 0 ? map.getTile(c, r - 1) : 1;
        drawCleanTile(ctx, type, aboveType, c, r, s);
      }
    }

    this.staticCanvas = off;
    this.cachedMapId = map.id;
    this.cachedTilesVersion = map.tilesVersion;
    return off;
  }

  static computeCamera(
    canvas: HTMLCanvasElement,
    map: WorldMap,
    player: PlayerCharacter,
    camScale: number,
  ): { camX: number; camY: number; viewW: number; viewH: number; worldW: number; worldH: number } {
    const s = map.tileSize;
    const viewW = canvas.width / camScale;
    const viewH = canvas.height / camScale;
    const worldW = map.cols * s;
    const worldH = map.rows * s;
    const camX =
      worldW <= viewW
        ? -(viewW - worldW) / 2
        : Math.max(0, Math.min(worldW - viewW, player.renderX + s / 2 - viewW / 2));
    const camY =
      worldH <= viewH
        ? -(viewH - worldH) / 2
        : Math.max(0, Math.min(worldH - viewH, player.renderY + s / 2 - viewH / 2));
    return { camX, camY, viewW, viewH, worldW, worldH };
  }

  private drawFlatObject(ctx: CanvasRenderingContext2D, obj: WorldObject, s: number): void {
    const ox = obj.x * s;
    const oy = obj.y * s;
    const ow = obj.widthTiles * s;
    const oh = obj.heightTiles * s;
    const style = OBJECT_STYLES[obj.prefabId] ?? DEFAULT_STYLE;

    ctx.beginPath();
    ctx.roundRect(ox + 2.5, oy + 2.5, ow - 5, oh - 5, 4);
    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (obj.prefabId === 'stairs') {
      // Elevator cabin block (1x3): vertical door seam, up/down arrows, centered ELEV label
      ctx.strokeStyle = 'rgba(243, 139, 168, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox + ow / 2, oy + 8);
      ctx.lineTo(ox + ow / 2, oy + oh - 8);
      ctx.stroke();

      ctx.font = '700 8px monospace';
      ctx.fillStyle = '#FF2A4D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('▲', ox + ow / 2, oy + 16);
      ctx.fillText('▼', ox + ow / 2, oy + oh - 16);

      ctx.fillStyle = style.fill;
      ctx.fillRect(ox + 5, oy + oh / 2 - 9, ow - 10, 18);
      ctx.font = '700 9px monospace';
      ctx.fillStyle = style.text;
      ctx.fillText('ELEV', ox + ow / 2, oy + oh / 2, ow - 8);
      ctx.textBaseline = 'alphabetic';
      return;
    }

    const rawLabel = obj.displayLabel ?? obj.id.toUpperCase();
    const lines = rawLabel.split('\n');
    const isSingleTile = obj.widthTiles === 1 && obj.heightTiles === 1;
    ctx.font = isSingleTile ? '700 7px monospace' : '700 8.5px monospace';
    ctx.fillStyle = style.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lineHeight = isSingleTile ? 9 : 11;
    const startY = oy + oh / 2 - ((lines.length - 1) * lineHeight) / 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i]!, ox + ow / 2, startY + i * lineHeight, ow - 6);
    }
    ctx.textBaseline = 'alphabetic';
  }

  private drawWallJack(
    ctx: CanvasRenderingContext2D,
    obj: WorldObject,
    s: number,
    connectedNodeIds?: ReadonlySet<string>,
  ): void {
    const ox = obj.x * s;
    const oy = obj.y * s;
    const targetId = obj.interactable?.targetId;
    const isConnected = Boolean(targetId && connectedNodeIds?.has(targetId));

    const boxSize = 16;
    const bx = ox + (s - boxSize) / 2;
    const by = oy + 6;

    // Small rounded square RJ45 jack on the wall tile (green = connected, gray = free/disconnected)
    ctx.beginPath();
    ctx.roundRect(bx + 0.5, by + 0.5, boxSize - 1, boxSize - 1, 3);
    ctx.fillStyle = isConnected ? '#14532d' : '#1b2024';
    ctx.fill();
    ctx.strokeStyle = isConnected ? '#22c55e' : '#64748b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Status LED dot inside jack
    ctx.beginPath();
    ctx.roundRect(bx + 5, by + 5, 6, 6, 1.5);
    ctx.fillStyle = isConnected ? '#4ade80' : '#94a3b8';
    ctx.fill();

    // Port label (e.g., P1-VEN-01)
    const portLabel = obj.portLabel ?? obj.displayLabel ?? 'RJ45';
    ctx.font = '700 7px monospace';
    ctx.fillStyle = isConnected ? '#86efac' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(portLabel, ox + s / 2, oy + s - 4, s - 2);
  }

  private drawEmptySlotOutlines(ctx: CanvasRenderingContext2D, map: WorldMap, s: number): void {
    const floorDef = COMPANY_FLOORS[map.id as FloorId];
    if (!floorDef) return;

    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.font = '600 7.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Unoccupied RACK_SLOTS (1x2) for the active floor
    for (const slot of floorDef.rackSlots) {
      const occupied = map.objects.some(
        (o) => o.prefabId === 'rack' && o.x === slot.x && o.y === slot.y,
      );
      if (occupied) continue;
      const ox = slot.x * s;
      const oy = slot.y * s;
      const ow = s;
      const oh = 2 * s;
      ctx.beginPath();
      ctx.roundRect(ox + 3.5, oy + 3.5, ow - 7, oh - 7, 4);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.04)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillText(slot.label.toUpperCase(), ox + ow / 2, oy + oh / 2 - 5, ow - 6);
      ctx.fillText('LIBRE', ox + ow / 2, oy + oh / 2 + 6, ow - 6);
    }

    // Unoccupied standalone WORKSTATION_SLOTS (1x1; integrated desks render status on their own block)
    for (const slot of floorDef.workstationSlots) {
      if (slot.hostObjectId) continue;
      const occupied = map.objects.some(
        (o) => o.prefabId === 'pc-desk' && o.x === slot.pcPos.x && o.y === slot.pcPos.y,
      );
      if (occupied) continue;
      const ox = slot.pcPos.x * s;
      const oy = slot.pcPos.y * s;
      const ow = s;
      const oh = s;
      ctx.beginPath();
      ctx.roundRect(ox + 3.5, oy + 3.5, ow - 7, oh - 7, 4);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.04)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.stroke();
      ctx.font = '600 6.5px monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText(slot.portLabel, ox + ow / 2, oy + oh / 2 - 4, ow - 6);
      ctx.fillText('LIBRE', ox + ow / 2, oy + oh / 2 + 5, ow - 6);
    }

    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  render({
    canvas,
    map,
    player,
    camScale,
    timeMs,
    talkingNpcId,
    showPrompt,
    connectedNodeIds,
  }: RenderFrameParams): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = map.tileSize;
    const { camX, camY, viewW, viewH } = WorldRenderer.computeCamera(
      canvas,
      map,
      player,
      camScale,
    );

    ctx.fillStyle = '#0f1110';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(camScale, camScale);
    ctx.translate(-camX, -camY);

    // 1. Flat blueprint tilemap layer (cached)
    const staticLayer = this.ensureStaticLayer(map);
    ctx.drawImage(staticLayer, 0, 0);

    // 2. Centered watermark room labels (low opacity so they never collide with wall-jacks)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const rm of map.rooms) {
      const cx = ((rm.x1 + rm.x2 + 1) / 2) * s;
      const cy = ((rm.y1 + rm.y2 + 1) / 2) * s;
      const maxW = Math.max(1, rm.x2 - rm.x1 - 1) * s;
      ctx.font = rm.id === 'pasillo' ? '700 11px monospace' : '700 13px monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillText(rm.name.toUpperCase(), cx, cy, maxW);
    }
    ctx.restore();

    // 3. Unoccupied fixed slot blueprint outlines
    this.drawEmptySlotOutlines(ctx, map, s);

    // 4. Flat blueprint objects & RJ45 wall-jacks (viewport-culled)
    const startCol = Math.max(0, Math.floor(camX / s) - 1);
    const endCol = Math.min(map.cols - 1, Math.ceil((camX + viewW) / s) + 1);
    const startRow = Math.max(0, Math.floor(camY / s) - 1);
    const endRow = Math.min(map.rows - 1, Math.ceil((camY + viewH) / s) + 1);

    const visibleObjects = map.objects.filter(
      (obj) =>
        obj.x + obj.widthTiles >= startCol &&
        obj.x <= endCol &&
        obj.y + obj.heightTiles >= startRow &&
        obj.y <= endRow,
    );

    // Draw furniture/equipment first, then wall-jacks on top of walls
    for (const obj of visibleObjects) {
      if (obj.prefabId !== 'wall-jack') {
        this.drawFlatObject(ctx, obj, s);
      }
    }
    for (const obj of visibleObjects) {
      if (obj.prefabId === 'wall-jack') {
        this.drawWallJack(ctx, obj, s, connectedNodeIds);
      }
    }

    // 5. NPCs & Player rendered with their original sprites (Y-sorted for depth)
    for (const npc of map.npcs) {
      npc.isTalking = talkingNpcId === npc.id;
    }
    const actors: Array<{ y: number; draw: () => void }> = [
      ...map.npcs.map((npc) => ({
        y: npc.renderY,
        draw: () => npc.render(ctx, s, timeMs),
      })),
      {
        y: player.renderY,
        draw: () => player.render(ctx, s, timeMs),
      },
    ];
    actors.sort((a, b) => a.y - b.y);
    for (const actor of actors) {
      actor.draw();
    }

    // 7. Interaction prompt
    if (showPrompt) {
      const hit = map.getTargetInFront(player.x, player.y, player.dir);
      if (hit) {
        const text =
          hit.kind === 'npc'
            ? `[E] Hablar con ${hit.target.name}`
            : hit.target.kind === 'employee-pc'
              ? `${hit.target.label} · [R] Roseta`
              : hit.target.label;
        const cx = hit.target.x * s + s / 2;
        const y = hit.target.y * s - 8;
        ctx.font = '600 10.5px monospace';
        const tw = ctx.measureText(text).width;
        const bw = tw + 14;
        ctx.fillStyle = 'rgba(20, 22, 21, 0.94)';
        ctx.strokeStyle = '#FF2A4D';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(cx - bw / 2, y - 20, bw, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e6ebe8';
        ctx.textAlign = 'center';
        ctx.fillText(text, cx, y - 6);
      }
    }

    ctx.restore();
  }
}
