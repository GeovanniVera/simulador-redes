import type { WorldMap } from '../maps/WorldMap';
import type { WorldObjectConfig } from '../objects/WorldObject';

export interface PlaceablePrefab {
  prefabId: string;
  label: string;
  spriteSrc: string;
  widthTiles: number;
  heightTiles: number;
  upgradable?: boolean;
  interactable?: WorldObjectConfig['interactable'];
}

export const PLACEABLE_CATALOG: PlaceablePrefab[] = [
  {
    prefabId: 'wall-jack',
    label: 'Roseta Red RJ45',
    spriteSrc: '/maps/objects/wall-jack.png',
    widthTiles: 1,
    heightTiles: 1,
    interactable: { kind: 'wall-jack', label: '[E] Cuadro de Red RJ45' },
  },
  {
    prefabId: 'plant',
    label: 'Maceta',
    spriteSrc: '/maps/objects/plant.png',
    widthTiles: 1,
    heightTiles: 1,
  },
  {
    prefabId: 'workbench',
    label: 'Mesa de Trabajo',
    spriteSrc: '/maps/objects/workbench.png',
    widthTiles: 3,
    heightTiles: 2,
    interactable: { kind: 'workbench', label: '[E] Mesa de Ensamblado' },
  },
  {
    prefabId: 'warehouse-shelf',
    label: 'Estante Almacén',
    spriteSrc: '/maps/objects/warehouse-shelf.png',
    widthTiles: 2,
    heightTiles: 2,
    interactable: { kind: 'warehouse', label: '[E] Almacén de Piezas' },
  },
  {
    prefabId: 'boss-desk',
    label: 'Escritorio Ejecutivo',
    spriteSrc: '/maps/objects/boss-desk.png',
    widthTiles: 3,
    heightTiles: 2,
  },
];

export function buildCustomObjectConfig(
  prefab: PlaceablePrefab,
  x: number,
  y: number,
): WorldObjectConfig {
  return {
    id: `custom-${prefab.prefabId}-${Date.now()}`,
    prefabId: prefab.prefabId,
    spriteSrc: prefab.spriteSrc,
    x,
    y,
    widthTiles: prefab.widthTiles,
    heightTiles: prefab.heightTiles,
    upgradable: prefab.upgradable ?? false,
    interactable: prefab.interactable,
  };
}

/** Collects tile override pairs for an entire room's walkable interior. */
export function buildRoomFloorOverrides(
  map: WorldMap,
  roomId: string,
  tileId: number,
): Record<string, number> {
  const room = map.rooms.find((r) => r.id === roomId);
  if (!room) return {};
  const updates: Record<string, number> = {};
  for (let y = room.y1; y <= room.y2; y++) {
    for (let x = room.x1; x <= room.x2; x++) {
      const cur = map.getTile(x, y);
      if (!map.solidTiles.has(cur) && cur !== 6) {
        updates[`${x},${y}`] = tileId;
      }
    }
  }
  return updates;
}
