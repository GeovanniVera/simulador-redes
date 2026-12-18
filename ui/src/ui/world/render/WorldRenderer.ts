import type { PlayerCharacter } from '../entities/Character';
import type { WorldMap } from '../maps/WorldMap';
import { WorldAssetCache } from '../objects/WorldObject';
import { drawCleanTile } from './TilePainter';

export interface RenderFrameParams {
  canvas: HTMLCanvasElement;
  map: WorldMap;
  player: PlayerCharacter;
  camScale: number;
  timeMs: number;
  talkingNpcId: string | null;
  showPrompt: boolean;
  layoutEditor?: {
    enabled: boolean;
    selectedObjectId: string | null;
  };
}

/**
 * Single Responsibility: handles 2D camera, layered rendering
 * (1: seamless modular tilemap, 2: WorldObjects + shadows, 3: NPCs/Player/Fog/Prompts),
 * offscreen static caching, and viewport culling.
 */
export class WorldRenderer {
  private staticCanvas: HTMLCanvasElement | null = null;
  private cachedMapId: string | null = null;
  private cachedTilesVersion = -1;
  private readonly assetCache = new WorldAssetCache();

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

  render({ canvas, map, player, camScale, timeMs, talkingNpcId, showPrompt, layoutEditor }: RenderFrameParams): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = map.tileSize;
    const { camX, camY, viewW, viewH, worldW, worldH } = WorldRenderer.computeCamera(
      canvas,
      map,
      player,
      camScale,
    );

    ctx.fillStyle = '#0d100f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(camScale, camScale);
    ctx.translate(-camX, -camY);

    // 1. Layer 1: Seamless modular tilemap cache
    const staticLayer = this.ensureStaticLayer(map);
    ctx.drawImage(staticLayer, 0, 0);

    // 2. Layer 2: Modular WorldObjects (viewport-culled, sorted by bottom Y, with soft shadow)
    const startCol = Math.max(0, Math.floor(camX / s) - 1);
    const endCol = Math.min(map.cols - 1, Math.ceil((camX + viewW) / s) + 1);
    const startRow = Math.max(0, Math.floor(camY / s) - 1);
    const endRow = Math.min(map.rows - 1, Math.ceil((camY + viewH) / s) + 1);

    const visibleObjects = map.objects
      .filter(
        (obj) =>
          obj.x + obj.widthTiles >= startCol &&
          obj.x <= endCol &&
          obj.y + obj.heightTiles >= startRow &&
          obj.y <= endRow,
      )
      .sort((a, b) => a.y + a.heightTiles - (b.y + b.heightTiles));

    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    for (const obj of visibleObjects) {
      const ox = obj.x * s;
      const oy = obj.y * s;
      const ow = obj.widthTiles * s;
      const oh = obj.heightTiles * s;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(ox + 4, oy + oh - 6, ow - 8, 8);

      const spriteImg = this.assetCache.getLoaded(obj.spriteSrc);
      if (spriteImg) {
        ctx.drawImage(spriteImg, ox, oy, ow, oh);
      } else {
        ctx.fillStyle = '#252b29';
        ctx.fillRect(ox + 3, oy + 3, ow - 6, oh - 6);
        ctx.strokeStyle = obj.interactable ? '#38bdf8' : '#4b5563';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox + 3, oy + 3, ow - 6, oh - 6);
      }
      if (obj.tier > 1) {
        const tierLabel = obj.tier === 3 ? '★ PRO' : 'NV.2';
        ctx.font = 'bold 8.5px monospace';
        const tw = ctx.measureText(tierLabel).width;
        ctx.fillStyle = obj.tier === 3 ? 'rgba(245, 158, 11, 0.92)' : 'rgba(56, 189, 248, 0.9)';
        ctx.beginPath();
        ctx.roundRect(ox + ow - tw - 8, oy + 2, tw + 6, 12, 3);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.fillText(tierLabel, ox + ow - tw - 5, oy + 11);
      }
    }
    ctx.imageSmoothingEnabled = prevSmooth;

    // 3. Room fog on inactive rooms (disabled while editing layout)
    const activeRoom = map.getRoomAt(player.x, player.y)?.id ?? 'oficina-ti';
    if (!layoutEditor?.enabled) {
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          const type = map.getTile(c, r);
          if (type !== 1 && type !== 2 && type !== 15) {
            const tileRoom = map.getRoomAt(c, r)?.id;
            if (tileRoom !== activeRoom) {
              ctx.fillStyle = 'rgba(10, 12, 11, 0.5)';
              ctx.fillRect(c * s, r * s, s, s);
            }
          }
        }
      }
    }

    // 4. Room labels
    ctx.font = '600 9.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(230, 235, 232, 0.45)';
    for (const rm of map.rooms) {
      ctx.fillText(rm.name.toUpperCase(), rm.labelX * s, rm.labelY * s);
    }

    // 5. NPCs
    for (const npc of map.npcs) {
      npc.isTalking = talkingNpcId === npc.id;
      const sameRoom = map.getRoomAt(npc.x, npc.y)?.id === activeRoom;
      ctx.save();
      if (!sameRoom && !layoutEditor?.enabled) ctx.globalAlpha = 0.22;
      npc.render(ctx, s, timeMs);
      ctx.restore();
    }

    // 6. Player
    player.render(ctx, s, timeMs);

    // 7. Construction / Layout editor grid & object selection overlay
    if (layoutEditor?.enabled) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.lineWidth = 1;
      for (let c = 0; c <= map.cols; c++) {
        ctx.beginPath();
        ctx.moveTo(c * s, 0);
        ctx.lineTo(c * s, worldH);
        ctx.stroke();
      }
      for (let r = 0; r <= map.rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * s);
        ctx.lineTo(worldW, r * s);
        ctx.stroke();
      }
      for (const obj of visibleObjects) {
        const isSel = obj.id === layoutEditor.selectedObjectId;
        ctx.save();
        ctx.strokeStyle = isSel ? '#38bdf8' : 'rgba(226, 232, 240, 0.35)';
        ctx.lineWidth = isSel ? 2.5 : 1;
        if (isSel) ctx.setLineDash([5, 3]);
        ctx.strokeRect(obj.x * s + 1, obj.y * s + 1, obj.widthTiles * s - 2, obj.heightTiles * s - 2);
        ctx.restore();
      }
    }

    // 8. Interaction prompt
    if (showPrompt && !layoutEditor?.enabled) {
      const hit = map.getTargetInFront(player.x, player.y, player.dir);
      if (hit) {
        const text =
          hit.kind === 'npc' ? `[E] Hablar con ${hit.target.name}` : hit.target.label;
        const cx = hit.target.x * s + s / 2;
        const y = hit.target.y * s - 8;
        ctx.font = '600 11px monospace';
        const tw = ctx.measureText(text).width;
        const bw = tw + 14;
        ctx.fillStyle = 'rgba(20, 22, 21, 0.94)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(cx - bw / 2, y - 20, bw, 20, 6);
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
