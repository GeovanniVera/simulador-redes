import type { NetworkNode, ServerRack } from '../../../types/domain';
import type { WorldMap } from '../maps/WorldMap';
import type { WorldObjectConfig, WorldObjectTier } from '../objects/WorldObject';

export interface UpgradeSpec {
  nextTier: WorldObjectTier;
  cost: number;
  title: string;
}

const UPGRADE_TABLE: Record<string, Partial<Record<WorldObjectTier, UpgradeSpec>>> = {
  'pc-desk': {
    1: { nextTier: 2, cost: 350, title: 'Escritorio + Silla Ergonómica (Nv.2)' },
    2: { nextTier: 3, cost: 750, title: 'Estación Pro + Silla Gamer (Nv.3)' },
  },
  'pc-admin': {
    1: { nextTier: 2, cost: 500, title: 'Estación SysAdmin Dual-Core (Nv.2)' },
    2: { nextTier: 3, cost: 950, title: 'Centro de Control NOC Gamer (Nv.3)' },
  },
  rack: {
    1: { nextTier: 2, cost: 450, title: 'Rack Ventilación Activa + PDU Pro (Nv.2)' },
    2: { nextTier: 3, cost: 900, title: 'Rack Enterprise Redundante (Nv.3)' },
  },
};

const RACK_SLOTS: Array<{ x: number; y: number }> = [
  { x: 1, y: 1 },
  { x: 2, y: 1 },
  { x: 3, y: 1 },
  { x: 4, y: 1 },
  { x: 5, y: 1 },
  { x: 6, y: 1 },
];

const CLIENT_PC_SLOTS: Array<{ x: number; y: number }> = [
  { x: 18, y: 14 },
  { x: 24, y: 14 },
  { x: 21, y: 14 },
  { x: 18, y: 11 },
  { x: 24, y: 11 },
];

/** Returns upgrade metadata for an object prefab and current tier, or null if maxed/non-upgradable. */
export function getNextUpgradeSpec(
  prefabId: string,
  currentTier: WorldObjectTier,
): UpgradeSpec | null {
  return UPGRADE_TABLE[prefabId]?.[currentTier] ?? null;
}

function buildDynamicRackConfig(
  rack: ServerRack,
  index: number,
  savedPos?: { x: number; y: number },
  savedTier?: WorldObjectTier,
): WorldObjectConfig {
  const fallback = RACK_SLOTS[index % RACK_SLOTS.length];
  return {
    id: `dyn-rack-${rack.id}`,
    prefabId: 'rack',
    spriteSrc: '/maps/objects/rack.png',
    x: savedPos?.x ?? fallback.x,
    y: savedPos?.y ?? fallback.y,
    widthTiles: 1,
    heightTiles: 2,
    tier: savedTier ?? 1,
    upgradable: true,
    interactable: {
      kind: 'rack',
      label: `[E] Abrir ${rack.name}`,
      targetId: rack.id,
    },
  };
}

function buildDynamicClientConfig(
  node: NetworkNode,
  index: number,
  savedPos?: { x: number; y: number },
  savedTier?: WorldObjectTier,
): WorldObjectConfig {
  const fallback = CLIENT_PC_SLOTS[index % CLIENT_PC_SLOTS.length];
  return {
    id: `dyn-pc-${node.id}`,
    prefabId: 'pc-desk',
    spriteSrc: '/maps/objects/pc-desk.png',
    x: savedPos?.x ?? fallback.x,
    y: savedPos?.y ?? fallback.y,
    widthTiles: 2,
    heightTiles: 2,
    tier: savedTier ?? 1,
    upgradable: true,
    interactable: {
      kind: 'employee-pc',
      label: `[E] ${node.name} (Win OS)`,
      targetId: node.id,
    },
  };
}

function upsertDynamicObjects(map: WorldMap, configs: WorldObjectConfig[], prefix: string): void {
  const desiredIds = new Set(configs.map((c) => c.id));
  for (let i = map.objects.length - 1; i >= 0; i--) {
    const obj = map.objects[i];
    if (obj.id.startsWith(prefix) && !desiredIds.has(obj.id)) {
      map.objects.splice(i, 1);
    }
  }
  for (const cfg of configs) {
    const existing = map.objects.find((o) => o.id === cfg.id);
    if (existing) {
      existing.x = cfg.x;
      existing.y = cfg.y;
      existing.tier = cfg.tier ?? existing.tier;
      existing.interactable = cfg.interactable;
    } else {
      map.addObject(cfg);
    }
  }
}

export interface SyncWorldParams {
  racks: ServerRack[];
  nodes: NetworkNode[];
  savedPositions: Record<string, { x: number; y: number }>;
  savedTiers: Record<string, WorldObjectTier>;
  tileOverrides: Record<string, number>;
  customObjects: WorldObjectConfig[];
}

/**
 * Synchronizes dynamic simulation entities (racks, client PCs), custom tiles,
 * custom objects, and persisted layout/upgrade state into the active WorldMap.
 */
export function syncWorldObjects(map: WorldMap, params: SyncWorldParams): void {
  for (const [key, tileId] of Object.entries(params.tileOverrides)) {
    const [xs, ys] = key.split(',');
    const tx = Number(xs);
    const ty = Number(ys);
    if (Number.isInteger(tx) && Number.isInteger(ty)) {
      map.setTile(tx, ty, tileId);
    }
  }

  upsertDynamicObjects(map, params.customObjects, 'custom-');
  const rackConfigs = params.racks.map((rack, idx) =>
    buildDynamicRackConfig(
      rack,
      idx,
      params.savedPositions[`dyn-rack-${rack.id}`],
      params.savedTiers[`dyn-rack-${rack.id}`],
    ),
  );
  upsertDynamicObjects(map, rackConfigs, 'dyn-rack-');

  const clientNodes = params.nodes.filter((n) => n.type === 'PC');
  const clientConfigs = clientNodes.map((node, idx) =>
    buildDynamicClientConfig(
      node,
      idx,
      params.savedPositions[`dyn-pc-${node.id}`],
      params.savedTiers[`dyn-pc-${node.id}`],
    ),
  );
  upsertDynamicObjects(map, clientConfigs, 'dyn-pc-');

  for (const obj of map.objects) {
    const savedPos = params.savedPositions[obj.id];
    if (savedPos) {
      obj.x = savedPos.x;
      obj.y = savedPos.y;
    }
    const savedTier = params.savedTiers[obj.id];
    if (savedTier) {
      obj.tier = savedTier;
    }
  }
}
