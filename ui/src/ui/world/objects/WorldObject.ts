export type InteractableKind =
  | 'sysadmin-os'
  | 'rack'
  | 'workbench'
  | 'warehouse'
  | 'employee-pc'
  | 'wall-jack'
  | 'stairs';

export type WorldObjectTier = 1 | 2 | 3;

export interface WorldObjectInteraction {
  kind: InteractableKind;
  label: string;
  targetId?: string;
}

export interface WorldObjectConfig {
  id: string;
  prefabId: string;
  spriteSrc: string;
  x: number;
  y: number;
  widthTiles?: number;
  heightTiles?: number;
  solid?: boolean;
  tier?: WorldObjectTier;
  upgradable?: boolean;
  displayLabel?: string;
  portLabel?: string;
  interactable?: WorldObjectInteraction;
}

/**
 * Self-contained modular map object (furniture, rack, workstation, wall jack, etc.).
 * Owns its footprint collision, sprite source, tier level, and interaction metadata.
 */
export class WorldObject {
  readonly id: string;
  readonly prefabId: string;
  readonly spriteSrc: string;
  x: number;
  y: number;
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly solid: boolean;
  tier: WorldObjectTier;
  readonly upgradable: boolean;
  displayLabel?: string;
  portLabel?: string;
  interactable?: WorldObjectInteraction;

  constructor(cfg: WorldObjectConfig) {
    this.id = cfg.id;
    this.prefabId = cfg.prefabId;
    this.spriteSrc = cfg.spriteSrc;
    this.x = cfg.x;
    this.y = cfg.y;
    this.widthTiles = cfg.widthTiles ?? 1;
    this.heightTiles = cfg.heightTiles ?? 1;
    this.solid = cfg.solid ?? true;
    this.tier = cfg.tier ?? 1;
    this.upgradable = cfg.upgradable ?? false;
    this.displayLabel = cfg.displayLabel;
    this.portLabel = cfg.portLabel;
    this.interactable = cfg.interactable;
  }

  occupies(tx: number, ty: number): boolean {
    return (
      tx >= this.x &&
      tx < this.x + this.widthTiles &&
      ty >= this.y &&
      ty < this.y + this.heightTiles
    );
  }
}

/** Loads and caches modular tile and object prefab images for canvas rendering. */
export class WorldAssetCache {
  private readonly images = new Map<string, HTMLImageElement>();

  getLoaded(src: string): HTMLImageElement | null {
    let img = this.images.get(src);
    if (!img) {
      img = new Image();
      img.src = src;
      this.images.set(src, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
}
