export type Direction = 'up' | 'down' | 'left' | 'right';

export interface SpriteDrawContext {
  ctx: CanvasRenderingContext2D;
  renderX: number;
  renderY: number;
  tileSize: number;
  dir: Direction;
  walkPhase: number;
  timeMs: number;
  idleTimeMs?: number;
  carryingLabel?: string | null;
  roleLabel?: string;
  accentColor?: string;
  isTalking?: boolean;
}

/** Strategy Pattern: decouples character logic from how a sprite is drawn (procedural vs PNG sheet). */
export interface CharacterSpriteStrategy {
  draw(params: SpriteDrawContext): void;
}

function drawCarryingItem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: Direction,
  bob: number,
): void {
  const ox = dir === 'left' ? -18 : dir === 'right' ? 6 : -10;
  const oy = dir === 'up' ? -14 : 2;
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 1.5;
  ctx.fillRect(cx + ox, cy + oy + bob, 20, 12);
  ctx.strokeRect(cx + ox, cy + oy + bob, 20, 12);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(cx + ox + 3, cy + oy + 4 + bob, 3, 3);
}

function drawNpcRoleBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  roleLabel: string,
  accentColor: string,
): void {
  ctx.font = 'bold 9px monospace';
  const label = roleLabel.toUpperCase();
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(15, 18, 17, 0.85)';
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2 - 4, y - 9, tw + 8, 12, 4);
  ctx.fill();
  ctx.fillStyle = accentColor;
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, y);
}

export class ProceduralPlayerSprite implements CharacterSpriteStrategy {
  draw({ ctx, renderX, renderY, tileSize, dir, walkPhase, carryingLabel }: SpriteDrawContext): void {
    const cx = renderX + tileSize / 2;
    const cy = renderY + tileSize / 2;
    const bob = Math.abs(Math.sin(walkPhase * Math.PI)) * -2;

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 13, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(cx - 11, cy - 2 + bob, 22, 15, 6);
    ctx.fill();
    ctx.strokeStyle = '#0e100f';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f5cfa0';
    ctx.beginPath();
    ctx.arc(cx, cy - 9 + bob, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.arc(cx, cy - 12 + bob, 8.5, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    if (dir === 'down') {
      ctx.fillRect(cx - 4, cy - 9 + bob, 2.2, 2.8);
      ctx.fillRect(cx + 2, cy - 9 + bob, 2.2, 2.8);
    } else if (dir === 'left') {
      ctx.fillRect(cx - 6, cy - 9 + bob, 2.2, 2.8);
    } else if (dir === 'right') {
      ctx.fillRect(cx + 4, cy - 9 + bob, 2.2, 2.8);
    }

    if (carryingLabel) {
      drawCarryingItem(ctx, cx, cy, dir, bob);
    }
  }
}

export class ProceduralNpcSprite implements CharacterSpriteStrategy {
  draw({
    ctx,
    renderX,
    renderY,
    tileSize,
    timeMs,
    roleLabel = 'NPC',
    accentColor = '#38bdf8',
    isTalking = false,
  }: SpriteDrawContext): void {
    const cx = renderX + tileSize / 2;
    const cy = renderY + tileSize / 2;
    const bob = Math.sin(timeMs * 0.004 + renderX) * 1.2;

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 13, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(cx - 10, cy - 2 + bob, 20, 14, 5);
    ctx.fill();

    ctx.fillStyle = '#f1c27d';
    ctx.beginPath();
    ctx.arc(cx, cy - 8 + bob, 8.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#141615';
    ctx.fillRect(cx - 4, cy - 9 + bob, 2, 2.5);
    ctx.fillRect(cx + 2, cy - 9 + bob, 2, 2.5);

    drawNpcRoleBadge(ctx, cx, cy - 20 + bob, roleLabel, accentColor);

    if (isTalking) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.roundRect(cx - 12, cy - 46 + bob, 24, 14, 5);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('...', cx, cy - 36 + bob);
    }
  }
}

/** Ready-made adapter for future PNG spritesheets (4 rows x N cols). */
export class SpriteSheetStrategy implements CharacterSpriteStrategy {
  private readonly image: HTMLImageElement;
  private readonly frameWidth: number;
  private readonly frameHeight: number;
  private readonly fallback: CharacterSpriteStrategy;

  constructor(
    src: string,
    frameWidth: number,
    frameHeight: number,
    fallback: CharacterSpriteStrategy = new ProceduralPlayerSprite(),
  ) {
    this.image = new Image();
    this.image.src = src;
    this.frameWidth = frameWidth;
    this.frameHeight = frameHeight;
    this.fallback = fallback;
  }

  draw(params: SpriteDrawContext): void {
    if (!this.image.complete || this.image.naturalWidth === 0) {
      this.fallback.draw(params);
      return;
    }
    const rowByDir: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
    let row = rowByDir[params.dir];
    let col = Math.floor(params.walkPhase) % 4;

    const hasEmoteRow = this.image.naturalHeight >= this.frameHeight * 5;
    if (hasEmoteRow) {
      if (params.isTalking) {
        row = 4;
        col = 0; // HABLANDO
      } else if (params.roleLabel) {
        // NPCs occasionally show idle expressions desynchronized by their X position
        const npcPhase = (params.timeMs + params.renderX * 17) % 9000;
        if (npcPhase < 2200) {
          const slot = Math.floor((params.timeMs + params.renderX * 17) / 9000);
          const npcEmotes = [1, 0, 2, 3];
          row = 4;
          col = npcEmotes[slot % npcEmotes.length];
        }
      } else if ((params.idleTimeMs ?? 0) >= 2500) {
        const elapsed = (params.idleTimeMs ?? 0) - 2500;
        const cycleMs = 3600;
        const slot = Math.floor(elapsed / cycleMs);
        const withinSlot = elapsed % cycleMs;
        // Show an expression for 2.2s, then return to normal stance for 1.4s
        if (withinSlot < 2200) {
          const emoteOrder = [1, 2, 3, 0, 4]; // PENSANDO (?), SORPRENDIDO (!!), VICTORIA, HABLANDO, DERROTA
          row = 4;
          col = emoteOrder[slot % emoteOrder.length];
        }
      }
    }

    const cx = params.renderX + params.tileSize / 2;
    const cy = params.renderY + params.tileSize / 2;

    // Ground shadow
    params.ctx.fillStyle = 'rgba(0,0,0,0.42)';
    params.ctx.beginPath();
    params.ctx.ellipse(cx, params.renderY + params.tileSize - 6, 13, 5, 0, 0, Math.PI * 2);
    params.ctx.fill();

    // Preserve aspect ratio anchored to the bottom of the tile (RPG overworld style)
    const drawH = Math.round(params.tileSize * 1.32);
    const drawW = Math.round(drawH * (this.frameWidth / this.frameHeight));
    const dx = Math.round(params.renderX + (params.tileSize - drawW) / 2);
    const dy = Math.round(params.renderY + params.tileSize - drawH - 2);

    const prevSmoothing = params.ctx.imageSmoothingEnabled;
    params.ctx.imageSmoothingEnabled = false;
    params.ctx.drawImage(
      this.image,
      col * this.frameWidth,
      row * this.frameHeight,
      this.frameWidth,
      this.frameHeight,
      dx,
      dy,
      drawW,
      drawH,
    );
    params.ctx.imageSmoothingEnabled = prevSmoothing;

    if (params.roleLabel) {
      drawNpcRoleBadge(params.ctx, cx, dy - 4, params.roleLabel, params.accentColor ?? '#38bdf8');
    }

    if (params.carryingLabel) {
      drawCarryingItem(params.ctx, cx, cy, params.dir, 0);
    }
  }
}
