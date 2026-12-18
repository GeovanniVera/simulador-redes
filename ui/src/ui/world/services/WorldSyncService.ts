import type { NetworkNode, ServerRack } from '../../../types/domain';
import {
  COMPANY_FLOORS,
  getWallJackObjectId,
  type FloorId,
  type RackSlotDef,
  type WorkstationSlotDef,
} from '../companyMap';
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

/** Global assignment priority across floors: P1 -> P2 -> B1. */
const ASSIGNMENT_FLOOR_ORDER: readonly FloorId[] = ['main-company', 'floor-2', 'basement'];

/** Returns upgrade metadata for an object prefab and current tier, or null if maxed/non-upgradable. */
export function getNextUpgradeSpec(
  prefabId: string,
  currentTier: WorldObjectTier,
): UpgradeSpec | null {
  return UPGRADE_TABLE[prefabId]?.[currentTier] ?? null;
}

function buildDynamicRackConfig(rack: ServerRack, slot: RackSlotDef): WorldObjectConfig {
  return {
    id: `dyn-rack-${rack.id}`,
    prefabId: 'rack',
    spriteSrc: '/maps/objects/rack.png',
    x: slot.x,
    y: slot.y,
    widthTiles: 1,
    heightTiles: 2,
    tier: 1,
    upgradable: true,
    displayLabel: slot.label.toUpperCase(),
    interactable: {
      kind: 'rack',
      label: `[E] Abrir ${rack.name} (${slot.label})`,
      targetId: rack.id,
    },
  };
}

function buildDynamicClientConfig(
  node: NetworkNode,
  slot: WorkstationSlotDef,
): WorldObjectConfig {
  return {
    id: `dyn-pc-${node.id}`,
    prefabId: 'pc-desk',
    spriteSrc: '/maps/objects/pc-desk.png',
    x: slot.pcPos.x,
    y: slot.pcPos.y,
    widthTiles: 1,
    heightTiles: 1,
    tier: 1,
    upgradable: true,
    displayLabel: `${slot.portLabel}\n${node.id.toUpperCase()}`,
    portLabel: slot.portLabel,
    interactable: {
      kind: 'employee-pc',
      label: `[E] ${node.name} (${slot.portLabel})`,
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
      existing.displayLabel = cfg.displayLabel;
      existing.portLabel = cfg.portLabel;
      existing.interactable = cfg.interactable;
    } else {
      map.addObject(cfg);
    }
  }
}

export interface SyncWorldParams {
  floorId: FloorId;
  racks: ServerRack[];
  nodes: NetworkNode[];
}

export interface SyncWorldResult {
  warnings: string[];
}

/** Global deterministic PC-to-workstation-slot assignment shared by World 2D and SysAdmin OS Patch Panel. */
export function computeGlobalWorkstationAssignments(
  nodes: NetworkNode[],
): { assignedBySlotId: Map<string, NetworkNode>; overflowNodes: NetworkNode[]; totalCapacity: number } {
  const allWorkstationSlots: Array<{ floorId: FloorId; slot: WorkstationSlotDef }> = [];
  for (const fId of ASSIGNMENT_FLOOR_ORDER) {
    for (const slot of COMPANY_FLOORS[fId].workstationSlots) {
      allWorkstationSlots.push({ floorId: fId, slot });
    }
  }

  const clientNodes = nodes.filter((n) => n.type === 'PC');
  const assignedBySlotId = new Map<string, NetworkNode>();
  const unassignedNodes: NetworkNode[] = [];
  const overflowNodes: NetworkNode[] = [];

  for (const node of clientNodes) {
    const reserved = allWorkstationSlots.find(
      (e) => e.slot.defaultNodeId === node.id && !assignedBySlotId.has(e.slot.id),
    );
    if (reserved) {
      assignedBySlotId.set(reserved.slot.id, node);
    } else {
      unassignedNodes.push(node);
    }
  }

  for (const node of unassignedNodes) {
    const free = allWorkstationSlots.find((e) => !assignedBySlotId.has(e.slot.id));
    if (!free) {
      overflowNodes.push(node);
      continue;
    }
    assignedBySlotId.set(free.slot.id, node);
  }

  return { assignedBySlotId, overflowNodes, totalCapacity: allWorkstationSlots.length };
}

/**
 * Synchronizes dynamic simulation entities (racks and client PCs) across all floors
 * onto fixed non-overlapping slots, then populates only the active `floorId` map
 * along with its paired wall-jack metadata (`solid: false`).
 */
export function syncWorldObjects(map: WorldMap, params: SyncWorldParams): SyncWorldResult {
  const warnings: string[] = [];
  const activeFloor = COMPANY_FLOORS[params.floorId];

  // 1. Global rack assignment across all floors (rack-01 -> P1 A1, rack-c1 -> P2 C1, rest fill open slots)
  const allRackSlots: Array<{ floorId: FloorId; slot: RackSlotDef }> = [];
  for (const fId of ASSIGNMENT_FLOOR_ORDER) {
    for (const slot of COMPANY_FLOORS[fId].rackSlots) {
      allRackSlots.push({ floorId: fId, slot });
    }
  }

  const usedRackSlotIds = new Set<string>();
  const rackConfigsForActiveFloor: WorldObjectConfig[] = [];
  const unreservedRacks: ServerRack[] = [];

  for (const rack of params.racks) {
    const preferredSlotId =
      rack.id === 'rack-01'
        ? 'rack-slot-01'
        : rack.id === 'rack-c1'
          ? 'rack-slot-c1'
          : null;
    const match = preferredSlotId
      ? allRackSlots.find((e) => e.slot.id === preferredSlotId && !usedRackSlotIds.has(e.slot.id))
      : undefined;
    if (match) {
      usedRackSlotIds.add(match.slot.id);
      if (match.floorId === params.floorId) {
        rackConfigsForActiveFloor.push(buildDynamicRackConfig(rack, match.slot));
      }
    } else {
      unreservedRacks.push(rack);
    }
  }

  for (const rack of unreservedRacks) {
    const entry = allRackSlots.find((e) => !usedRackSlotIds.has(e.slot.id));
    if (!entry) {
      const msg = `Sin slot de rack disponible para ${rack.name} (${rack.id}). Capacidad total: ${allRackSlots.length} racks.`;
      warnings.push(msg);
      console.warn(`[WorldSync] ${msg}`);
      continue;
    }
    usedRackSlotIds.add(entry.slot.id);
    if (entry.floorId === params.floorId) {
      rackConfigsForActiveFloor.push(buildDynamicRackConfig(rack, entry.slot));
    }
  }
  upsertDynamicObjects(map, rackConfigsForActiveFloor, 'dyn-rack-');

  // 2. Global deterministic PC assignment across all floors (defaultNodeId first, then free slots)
  const { assignedBySlotId, overflowNodes, totalCapacity } = computeGlobalWorkstationAssignments(
    params.nodes,
  );
  for (const node of overflowNodes) {
    const msg = `Sin estación física disponible para ${node.name} (${node.id}). Capacidad total: ${totalCapacity} estaciones.`;
    warnings.push(msg);
    console.warn(`[WorldSync] ${msg}`);
  }

  // 3. Apply only active floor's workstation objects, integrated desks, and wall-jacks
  const clientConfigsForActiveFloor: WorldObjectConfig[] = [];
  for (const slot of activeFloor.workstationSlots) {
    const node = assignedBySlotId.get(slot.id);

    if (slot.hostObjectId) {
      const hostObj = map.objects.find((o) => o.id === slot.hostObjectId);
      if (hostObj) {
        const baseLabel = slot.hostLabel ?? hostObj.id.toUpperCase();
        hostObj.portLabel = slot.portLabel;
        if (node) {
          hostObj.displayLabel = `${baseLabel} · ${node.id.toUpperCase()}\n${slot.portLabel}`;
          hostObj.interactable = {
            kind: 'employee-pc',
            label: `[E] ${node.name} (${slot.portLabel})`,
            targetId: node.id,
          };
        } else {
          hostObj.displayLabel = `${baseLabel} · SLOT LIBRE\n${slot.portLabel}`;
          hostObj.interactable = undefined;
        }
      }
    } else if (node) {
      clientConfigsForActiveFloor.push(buildDynamicClientConfig(node, slot));
    }

    const jackObj = map.objects.find((o) => o.id === getWallJackObjectId(slot.id));
    if (jackObj) {
      jackObj.interactable = node
        ? {
            kind: 'wall-jack',
            label: `[E] Roseta ${slot.portLabel} · ${node.name}`,
            targetId: node.id,
          }
        : {
            kind: 'wall-jack',
            label: `[E] Roseta ${slot.portLabel} (${slot.departmentLabel} · Libre)`,
            targetId: undefined,
          };
    }
  }
  upsertDynamicObjects(map, clientConfigsForActiveFloor, 'dyn-pc-');

  return { warnings };
}
