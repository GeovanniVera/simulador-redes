import { NpcCharacter, type NpcConfig } from '../entities/Character';
import {
  WorldObject,
  type InteractableKind,
  type WorldObjectConfig,
} from '../objects/WorldObject';
import type { Direction } from '../sprites/SpriteRenderer';

export interface RoomZoneDef {
  id: string;
  name: string;
  labelX: number;
  labelY: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface WorldInteractable {
  id: string;
  kind: InteractableKind;
  x: number;
  y: number;
  label: string;
  targetId?: string;
}

export interface WorldPortal {
  id: string;
  x: number;
  y: number;
  targetMapId: string;
  targetX: number;
  targetY: number;
  targetDir: Direction;
  label: string;
}

export interface WorldMapConfig {
  id: string;
  name: string;
  tileSize: number;
  backgroundImageSrc?: string;
  tileSprites?: Record<number, string>;
  tiles: number[][];
  solidTiles: Set<number>;
  rooms: RoomZoneDef[];
  objects?: WorldObjectConfig[];
  interactables?: WorldInteractable[];
  portals?: WorldPortal[];
  npcs: NpcConfig[];
  introSteps: Array<{ x: number; y: number; dir: Direction }>;
  spawnPos: { x: number; y: number; dir: Direction };
}

export type InteractionTarget =
  | { kind: 'npc'; target: NpcCharacter }
  | { kind: 'object'; target: WorldInteractable };

/** Encapsulates a 2D map, room queries, dynamic objects, portals, and collisions. */
export class WorldMap {
  readonly id: string;
  readonly name: string;
  readonly tileSize: number;
  readonly backgroundImageSrc?: string;
  readonly tileSprites: Record<number, string>;
  readonly cols: number;
  readonly rows: number;
  readonly tiles: number[][];
  tilesVersion = 0;
  readonly solidTiles: Set<number>;
  readonly rooms: RoomZoneDef[];
  readonly objects: WorldObject[];
  readonly interactables: WorldInteractable[];
  readonly portals: WorldPortal[];
  readonly npcs: NpcCharacter[];
  readonly introSteps: Array<{ x: number; y: number; dir: Direction }>;
  readonly spawnPos: { x: number; y: number; dir: Direction };

  constructor(cfg: WorldMapConfig) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.tileSize = cfg.tileSize;
    this.backgroundImageSrc = cfg.backgroundImageSrc;
    this.tileSprites = cfg.tileSprites ?? {};
    this.tiles = cfg.tiles;
    this.rows = cfg.tiles.length;
    this.cols = cfg.tiles[0]?.length ?? 0;
    this.solidTiles = cfg.solidTiles;
    this.rooms = cfg.rooms;
    this.objects = (cfg.objects ?? []).map((o) => new WorldObject(o));
    this.interactables = cfg.interactables ?? [];
    this.portals = cfg.portals ?? [];
    this.npcs = cfg.npcs.map((n) => new NpcCharacter(n, cfg.tileSize));
    this.introSteps = cfg.introSteps;
    this.spawnPos = cfg.spawnPos;
  }

  getTile(tx: number, ty: number): number {
    return this.tiles[ty]?.[tx] ?? 1;
  }

  setTile(tx: number, ty: number, tileId: number): boolean {
    if (ty < 0 || ty >= this.rows || tx < 0 || tx >= this.cols) return false;
    if (this.tiles[ty][tx] === tileId) return false;
    this.tiles[ty][tx] = tileId;
    this.tilesVersion += 1;
    return true;
  }

  getRoomAt(tx: number, ty: number): RoomZoneDef | null {
    return (
      this.rooms.find((r) => tx >= r.x1 && tx <= r.x2 && ty >= r.y1 && ty <= r.y2) ?? null
    );
  }

  getNpcAt(tx: number, ty: number): NpcCharacter | null {
    return this.npcs.find((n) => n.x === tx && n.y === ty) ?? null;
  }

  getObjectAt(tx: number, ty: number): WorldObject | null {
    return this.objects.find((o) => o.occupies(tx, ty)) ?? null;
  }

  getPortalAt(tx: number, ty: number): WorldPortal | null {
    return this.portals.find((p) => p.x === tx && p.y === ty) ?? null;
  }

  addObject(cfg: WorldObjectConfig): WorldObject {
    const obj = new WorldObject(cfg);
    this.objects.push(obj);
    return obj;
  }

  removeObject(id: string): boolean {
    const idx = this.objects.findIndex((o) => o.id === id);
    if (idx === -1) return false;
    this.objects.splice(idx, 1);
    return true;
  }

  canPlaceObject(
    obj: WorldObject,
    targetX: number,
    targetY: number,
    playerPos?: { x: number; y: number },
  ): boolean {
    for (let dy = 0; dy < obj.heightTiles; dy++) {
      for (let dx = 0; dx < obj.widthTiles; dx++) {
        const tx = targetX + dx;
        const ty = targetY + dy;
        if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return false;
        if (this.solidTiles.has(this.getTile(tx, ty))) return false;
        if (this.getNpcAt(tx, ty)) return false;
        if (playerPos && playerPos.x === tx && playerPos.y === ty) return false;
        const other = this.objects.find((o) => o.id !== obj.id && o.occupies(tx, ty));
        if (other) return false;
      }
    }
    return true;
  }

  moveObject(
    id: string,
    targetX: number,
    targetY: number,
    playerPos?: { x: number; y: number },
  ): boolean {
    const obj = this.objects.find((o) => o.id === id);
    if (!obj) return false;
    if (!this.canPlaceObject(obj, targetX, targetY, playerPos)) return false;
    obj.x = targetX;
    obj.y = targetY;
    return true;
  }

  isBlocked(tx: number, ty: number): boolean {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return true;
    if (this.solidTiles.has(this.getTile(tx, ty))) return true;
    if (this.getNpcAt(tx, ty)) return true;
    const obj = this.getObjectAt(tx, ty);
    if (obj && obj.solid) return true;
    return false;
  }

  private toInteractableAt(
    obj: WorldObject,
    tx: number,
    ty: number,
    px: number,
    py: number,
  ): WorldInteractable | null {
    if (!obj.interactable) return null;
    if (obj.interactable.kind === 'wall-jack') {
      const playerRoom = this.getRoomAt(px, py)?.id;
      const objRoom = this.getRoomAt(tx, ty)?.id;
      if (playerRoom && objRoom && playerRoom !== objRoom) return null;
    }
    return {
      id: obj.id,
      kind: obj.interactable.kind,
      x: tx,
      y: ty,
      label: obj.interactable.label,
      targetId: obj.interactable.targetId,
    };
  }

  getTargetInFront(px: number, py: number, dir: Direction): InteractionTarget | null {
    const delta: Record<Direction, { dx: number; dy: number }> = {
      up: { dx: 0, dy: -1 },
      down: { dx: 0, dy: 1 },
      left: { dx: -1, dy: 0 },
      right: { dx: 1, dy: 0 },
    };
    const fx = px + delta[dir].dx;
    const fy = py + delta[dir].dy;

    const npcFront = this.getNpcAt(fx, fy);
    if (npcFront) return { kind: 'npc', target: npcFront };

    const worldObjFront = this.getObjectAt(fx, fy);
    if (worldObjFront) {
      const hit = this.toInteractableAt(worldObjFront, fx, fy, px, py);
      if (hit) return { kind: 'object', target: hit };
    }

    const objFront = this.interactables.find((o) => o.x === fx && o.y === fy);
    if (objFront) return { kind: 'object', target: objFront };

    // Reach wall-jacks mounted directly behind an adjacent 1x1 PC or 3x2 desk when facing the wall (up/down)
    if (dir === 'up' || dir === 'down') {
      for (const sideDx of [-1, 1, -2, 2]) {
        if (Math.abs(sideDx) === 2) {
          const midObj = this.getObjectAt(px + Math.sign(sideDx), py);
          if (!midObj) continue;
        }
        const diagObj = this.getObjectAt(px + sideDx, fy);
        if (diagObj?.interactable?.kind === 'wall-jack') {
          const hit = this.toInteractableAt(diagObj, px + sideDx, fy, px, py);
          if (hit) return { kind: 'object', target: hit };
        }
      }
    }

    const adj = [
      { x: px, y: py - 1 },
      { x: px, y: py + 1 },
      { x: px - 1, y: py },
      { x: px + 1, y: py },
      { x: px, y: py },
    ];
    for (const pos of adj) {
      const n = this.getNpcAt(pos.x, pos.y);
      if (n) return { kind: 'npc', target: n };

      const wObj = this.getObjectAt(pos.x, pos.y);
      if (wObj) {
        const hit = this.toInteractableAt(wObj, pos.x, pos.y, px, py);
        if (hit) return { kind: 'object', target: hit };
      }

      const o = this.interactables.find((obj) => obj.x === pos.x && obj.y === pos.y);
      if (o) return { kind: 'object', target: o };
    }
    return null;
  }
}
