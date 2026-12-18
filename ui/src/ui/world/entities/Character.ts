import {
  ProceduralNpcSprite,
  SpriteSheetStrategy,
  type CharacterSpriteStrategy,
  type Direction,
} from '../sprites/SpriteRenderer';

export interface CharacterConfig {
  id: string;
  name: string;
  x: number;
  y: number;
  tileSize: number;
  dir?: Direction;
  sprite: CharacterSpriteStrategy;
}

/** Base Character entity (Single Responsibility: position, interpolation, and delegated sprite rendering). */
export abstract class Character {
  readonly id: string;
  readonly name: string;
  x: number;
  y: number;
  renderX: number;
  renderY: number;
  dir: Direction;
  walkPhase = 0;
  protected sprite: CharacterSpriteStrategy;

  constructor(cfg: CharacterConfig) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.x = cfg.x;
    this.y = cfg.y;
    this.renderX = cfg.x * cfg.tileSize;
    this.renderY = cfg.y * cfg.tileSize;
    this.dir = cfg.dir ?? 'down';
    this.sprite = cfg.sprite;
  }

  setSprite(sprite: CharacterSpriteStrategy): void {
    this.sprite = sprite;
  }

  updateInterpolation(tileSize: number): void {
    this.renderX += (this.x * tileSize - this.renderX) * 0.28;
    this.renderY += (this.y * tileSize - this.renderY) * 0.28;
  }

  abstract render(ctx: CanvasRenderingContext2D, tileSize: number, timeMs: number): void;
}

export class PlayerCharacter extends Character {
  carryingLabel: string | null = null;
  idleTimeMs = 0;
  isTalking = false;

  constructor(x: number, y: number, tileSize: number, dir: Direction = 'up') {
    super({
      id: 'player',
      name: 'El Inge',
      x,
      y,
      tileSize,
      dir,
      sprite: new SpriteSheetStrategy('/sprites/inge-sheet.png', 64, 96),
    });
  }

  teleport(x: number, y: number, dir: Direction, tileSize: number): void {
    this.x = x;
    this.y = y;
    this.dir = dir;
    this.idleTimeMs = 0;
    this.renderX = x * tileSize;
    this.renderY = y * tileSize;
  }

  tryMove(dir: Direction, isBlocked: (nx: number, ny: number) => boolean): boolean {
    this.dir = dir;
    this.idleTimeMs = 0;
    const delta: Record<Direction, { dx: number; dy: number }> = {
      up: { dx: 0, dy: -1 },
      down: { dx: 0, dy: 1 },
      left: { dx: -1, dy: 0 },
      right: { dx: 1, dy: 0 },
    };
    const nx = this.x + delta[dir].dx;
    const ny = this.y + delta[dir].dy;
    if (isBlocked(nx, ny)) return false;
    this.x = nx;
    this.y = ny;
    this.walkPhase += 1;
    return true;
  }

  render(ctx: CanvasRenderingContext2D, tileSize: number, timeMs: number): void {
    this.sprite.draw({
      ctx,
      renderX: this.renderX,
      renderY: this.renderY,
      tileSize,
      dir: this.dir,
      walkPhase: this.walkPhase,
      timeMs,
      idleTimeMs: this.idleTimeMs,
      isTalking: this.isTalking,
      carryingLabel: this.carryingLabel,
    });
  }
}

export interface NpcConfig {
  id: string;
  name: string;
  role: string;
  initial: string;
  x: number;
  y: number;
  color: string;
  badgeBg: string;
  badgeBorder: string;
  dialogues: string[];
  sprite?: CharacterSpriteStrategy;
}

export class NpcCharacter extends Character {
  readonly role: string;
  readonly initial: string;
  readonly color: string;
  readonly badgeBg: string;
  readonly badgeBorder: string;
  readonly dialogues: string[];
  dialogueIndex = 0;
  isTalking = false;

  constructor(cfg: NpcConfig, tileSize: number) {
    super({
      id: cfg.id,
      name: cfg.name,
      x: cfg.x,
      y: cfg.y,
      tileSize,
      dir: 'down',
      sprite: cfg.sprite ?? new ProceduralNpcSprite(),
    });
    this.role = cfg.role;
    this.initial = cfg.initial;
    this.color = cfg.color;
    this.badgeBg = cfg.badgeBg;
    this.badgeBorder = cfg.badgeBorder;
    this.dialogues = cfg.dialogues;
  }

  currentDialogue(): string {
    return this.dialogues[this.dialogueIndex % this.dialogues.length] ?? '';
  }

  advanceDialogue(): number {
    this.dialogueIndex = (this.dialogueIndex + 1) % this.dialogues.length;
    return this.dialogueIndex;
  }

  render(ctx: CanvasRenderingContext2D, tileSize: number, timeMs: number): void {
    this.sprite.draw({
      ctx,
      renderX: this.renderX,
      renderY: this.renderY,
      tileSize,
      dir: this.dir,
      walkPhase: this.walkPhase,
      timeMs,
      roleLabel: this.role,
      accentColor: this.color,
      isTalking: this.isTalking,
    });
  }
}
