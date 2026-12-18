import { WorldMap, type RoomZoneDef } from './maps/WorldMap';
import type { NpcConfig } from './entities/Character';
import type { WorldObjectConfig } from './objects/WorldObject';
import { ProceduralNpcSprite, SpriteSheetStrategy } from './sprites/SpriteRenderer';
import type { Direction } from './sprites/SpriteRenderer';

export type { WorldInteractable } from './maps/WorldMap';
export type { NpcConfig } from './entities/Character';

export type FloorId = 'basement' | 'main-company' | 'floor-2';

export interface RackSlotDef {
  id: string;
  label: string;
  x: number;
  y: number;
}

export interface WorkstationSlotDef {
  id: string;
  portLabel: string;
  roomId: string;
  departmentLabel: string;
  pcPos: { x: number; y: number };
  wallJackPos: { x: number; y: number };
  defaultNodeId?: string;
  /** When set, the PC mounts directly into an existing static desk object (no separate 1x1 dyn-pc). */
  hostObjectId?: string;
  hostLabel?: string;
  /** Structured cabling hierarchy: Rack -> Patch Panel -> Local Access Switch & Port + VLAN */
  rackLabel: string;
  patchPanelPort: string;
  switchNodeId: string;
  switchLabel: string;
  switchPort: string;
  vlanId: number;
  vlanName: string;
}

export interface FloorDefinition {
  id: FloorId;
  shortCode: string;
  label: string;
  fullName: string;
  tiles: number[][];
  rooms: RoomZoneDef[];
  objects: WorldObjectConfig[];
  rackSlots: readonly RackSlotDef[];
  workstationSlots: readonly WorkstationSlotDef[];
  npcs: NpcConfig[];
  stairsPos: { x: number; y: number };
  stairsArrivalPos: { x: number; y: number; dir: Direction };
  spawnPos: { x: number; y: number; dir: Direction };
  introSteps: Array<{ x: number; y: number; dir: Direction }>;
}

export function getWallJackObjectId(slotId: string): string {
  return `jack-${slotId}`;
}

const TILE_SIZE = 44;
const npcFallback = new ProceduralNpcSprite();

const TILE_SPRITES: Record<number, string> = {
  0: '/maps/tileset/floor-ti.png',
  1: '/maps/tileset/wall-top.png',
  2: '/maps/tileset/wall-glass.png',
  3: '/maps/tileset/floor-server.png',
  4: '/maps/tileset/floor-hallway.png',
  5: '/maps/tileset/floor-boss.png',
  6: '/maps/tileset/door-entrance.png',
  14: '/maps/tileset/floor-sales.png',
  15: '/maps/tileset/wall-hall.png',
  16: '/maps/tileset/floor-reception.png',
  17: '/maps/tileset/floor-warehouse.png',
};

/**
 * Shared 28x18 architectural shell for all 3 floors:
 * - Outer walls on x=0, x=27, y=0, y=17 (tile 1)
 * - 3-tile-high central hallway on y=7..9, x=1..26 (tile 4, no double wall 15)
 * - 2-tile doorway openings at x=4..5, x=12..13, x=22..23 on y=6 and y=10
 */
function createBaseFloorTiles(withEntranceDoor = false): number[][] {
  const tiles = [
    //0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27
    [ 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1 ], // 0
    [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 1
    [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 2
    [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 3
    [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 4
    [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 5
    [ 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1 ], // 6
    [ 1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1 ], // 7
    [ 1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1 ], // 8
    [ 1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1 ], // 9
    [ 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1 ], // 10
    [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 11
    [ 1,18,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18,18,18, 1 ], // 12
    [ 1,18,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18,18,18, 1 ], // 13
    [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 14
    [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 15
    [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 16
    [ 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1 ], // 17
  ];
  if (withEntranceDoor) {
    tiles[17][13] = 6;
    tiles[17][14] = 6;
  }
  return tiles;
}

function buildWallJackObjects(slots: readonly WorkstationSlotDef[]): WorldObjectConfig[] {
  return slots.map<WorldObjectConfig>((slot) => ({
    id: getWallJackObjectId(slot.id),
    prefabId: 'wall-jack',
    spriteSrc: '/maps/objects/wall-jack.png',
    x: slot.wallJackPos.x,
    y: slot.wallJackPos.y,
    widthTiles: 1,
    heightTiles: 1,
    solid: false,
    displayLabel: slot.portLabel,
    portLabel: slot.portLabel,
    interactable: {
      kind: 'wall-jack',
      label: `[E] Roseta ${slot.portLabel} (${slot.departmentLabel})`,
      targetId: slot.defaultNodeId,
    },
  }));
}

function buildStairsObject(floorId: FloorId): WorldObjectConfig {
  return {
    id: `elevator-${floorId}`,
    prefabId: 'stairs',
    spriteSrc: '',
    x: 26,
    y: 7,
    widthTiles: 1,
    heightTiles: 3,
    solid: true,
    displayLabel: 'ELEV',
    interactable: {
      kind: 'stairs',
      label: '[E] Elevador (Cambiar Piso)',
    },
  };
}

// ============================================================================
// FLOOR B1: SÓTANO (basement)
// ============================================================================

const BASEMENT_WORKSTATION_SLOTS: readonly WorkstationSlotDef[] = [
  {
    id: 'slot-lab-01',
    portLabel: 'B1-LAB-01',
    roomId: 'lab-forense',
    departmentLabel: 'Lab / Forense',
    pcPos: { x: 24, y: 2 },
    wallJackPos: { x: 24, y: 1 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'B1-01',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 21',
    vlanId: 99,
    vlanName: 'VLAN 99 · Lab',
  },
  {
    id: 'slot-lab-02',
    portLabel: 'B1-LAB-02',
    roomId: 'lab-forense',
    departmentLabel: 'Lab / Forense',
    pcPos: { x: 25, y: 2 },
    wallJackPos: { x: 25, y: 1 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'B1-02',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 22',
    vlanId: 99,
    vlanName: 'VLAN 99 · Lab',
  },
];

const BASEMENT_ROOMS: RoomZoneDef[] = [
  { id: 'acometida-isp', name: 'Acometida ISP', labelX: 4.5, labelY: 3.5, x1: 0, y1: 0, x2: 8, y2: 6 },
  { id: 'energia', name: 'Energía', labelX: 13.5, labelY: 3.5, x1: 9, y1: 0, x2: 17, y2: 6 },
  { id: 'lab-forense', name: 'Lab / Forense', labelX: 22.5, labelY: 3.5, x1: 18, y1: 0, x2: 27, y2: 6 },
  { id: 'pasillo-b1', name: 'Pasillo Principal', labelX: 14.0, labelY: 8.5, x1: 0, y1: 7, x2: 27, y2: 9 },
  { id: 'bodega-central', name: 'Bodega Central', labelX: 5.0, labelY: 14.0, x1: 0, y1: 10, x2: 9, y2: 17 },
  { id: 'hall-escaleras-b1', name: 'Hall Central', labelX: 14.0, labelY: 14.0, x1: 10, y1: 10, x2: 17, y2: 17 },
  { id: 'estacionamiento', name: 'Estacionamiento / Reserva', labelX: 22.5, labelY: 14.0, x1: 18, y1: 10, x2: 27, y2: 17 },
];

const BASEMENT_OBJECTS: WorldObjectConfig[] = [
  // Acometida ISP
  {
    id: 'demarc-telinfra',
    prefabId: 'demarc',
    spriteSrc: '',
    x: 1,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'DEMARC\nTELINFRA',
  },
  {
    id: 'odf-fibra',
    prefabId: 'odf',
    spriteSrc: '',
    x: 5,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'ODF\nFIBRA',
  },
  // Energía
  {
    id: 'ups-bank',
    prefabId: 'ups',
    spriteSrc: '',
    x: 10,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'BANCO\nUPS',
  },
  {
    id: 'generator-1',
    prefabId: 'generator',
    spriteSrc: '',
    x: 14,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'GENERADOR\n#1',
  },
  // Lab / Forense
  {
    id: 'lab-bench',
    prefabId: 'lab-bench',
    spriteSrc: '',
    x: 19,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'LAB\nBENCH',
  },
  // Bodega Central (Almacén + Mesa de Ensamblado)
  {
    id: 'warehouse-1',
    prefabId: 'warehouse-shelf',
    spriteSrc: '/maps/objects/warehouse-shelf.png',
    x: 1,
    y: 11,
    widthTiles: 2,
    heightTiles: 2,
    displayLabel: 'ALMACÉN\nW1',
    interactable: { kind: 'warehouse', label: '[E] Almacén de Piezas' },
  },
  {
    id: 'workbench-1',
    prefabId: 'workbench',
    spriteSrc: '/maps/objects/workbench.png',
    x: 6,
    y: 11,
    widthTiles: 3,
    heightTiles: 2,
    displayLabel: 'MESA ENSAMBLE\nWB',
    interactable: { kind: 'workbench', label: '[E] Mesa de Ensamblado' },
  },
  // Escaleras / Elevador
  buildStairsObject('basement'),
  // Rosetas B1
  ...buildWallJackObjects(BASEMENT_WORKSTATION_SLOTS),
];

// ============================================================================
// FLOOR P1: PLANTA BAJA (main-company)
// ============================================================================

/** Fixed rack slots in MDF / Sala de Servidores (P1, max 6 racks). */
export const RACK_SLOTS: readonly RackSlotDef[] = [
  { id: 'rack-slot-01', label: 'Rack A1', x: 1, y: 1 },
  { id: 'rack-slot-02', label: 'Rack A2', x: 2, y: 1 },
  { id: 'rack-slot-03', label: 'Rack A3', x: 3, y: 1 },
  { id: 'rack-slot-04', label: 'Rack A4', x: 4, y: 1 },
  { id: 'rack-slot-05', label: 'Rack A5', x: 5, y: 1 },
  { id: 'rack-slot-06', label: 'Rack A6', x: 6, y: 1 },
];

/** Fixed workstation slots on P1 (main-company), patched to Rack A1 -> Patch Panel P1 -> SW-ACC-01. */
export const WORKSTATION_SLOTS: readonly WorkstationSlotDef[] = [
  {
    id: 'slot-ti-01',
    portLabel: 'P1-TI-01',
    roomId: 'oficina-ti',
    departmentLabel: 'Oficina de TI',
    pcPos: { x: 15, y: 1 },
    wallJackPos: { x: 15, y: 0 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-01',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 01',
    vlanId: 10,
    vlanName: 'VLAN 10 · TI',
  },
  {
    id: 'slot-ti-02',
    portLabel: 'P1-TI-02',
    roomId: 'oficina-ti',
    departmentLabel: 'Oficina de TI',
    pcPos: { x: 16, y: 1 },
    wallJackPos: { x: 16, y: 0 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-02',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 02',
    vlanId: 10,
    vlanName: 'VLAN 10 · TI',
  },
  {
    id: 'slot-jun-01',
    portLabel: 'P1-JUN-01',
    roomId: 'sala-juntas',
    departmentLabel: 'Sala de Juntas',
    pcPos: { x: 23, y: 1 },
    wallJackPos: { x: 23, y: 0 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-03',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 03',
    vlanId: 15,
    vlanName: 'VLAN 15 · Juntas',
  },
  {
    id: 'slot-jun-02',
    portLabel: 'P1-JUN-02',
    roomId: 'sala-juntas',
    departmentLabel: 'Sala de Juntas',
    pcPos: { x: 24, y: 1 },
    wallJackPos: { x: 24, y: 0 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-04',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 04',
    vlanId: 15,
    vlanName: 'VLAN 15 · Juntas',
  },
  {
    id: 'slot-jefe-01',
    portLabel: 'P1-JEF-01',
    roomId: 'jefe',
    departmentLabel: 'Oficina del Jefe',
    pcPos: { x: 3, y: 15 },
    wallJackPos: { x: 4, y: 17 },
    defaultNodeId: 'pc-04',
    hostObjectId: 'boss-desk',
    hostLabel: 'ESCRIT. JEFE',
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-05',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 05',
    vlanId: 10,
    vlanName: 'VLAN 10 · Dirección',
  },
  {
    id: 'slot-rec-01',
    portLabel: 'P1-REC-01',
    roomId: 'recepcion',
    departmentLabel: 'Recepción',
    pcPos: { x: 13, y: 13 },
    wallJackPos: { x: 14, y: 10 },
    hostObjectId: 'reception-desk',
    hostLabel: 'RECEPCIÓN',
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-06',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 06',
    vlanId: 20,
    vlanName: 'VLAN 20 · Recepción',
  },
  {
    id: 'slot-ven-01',
    portLabel: 'P1-VEN-01',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 19, y: 11 },
    wallJackPos: { x: 19, y: 10 },
    defaultNodeId: 'pc-05',
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-07',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 07',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-02',
    portLabel: 'P1-VEN-02',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 20, y: 11 },
    wallJackPos: { x: 20, y: 10 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-08',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 08',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-03',
    portLabel: 'P1-VEN-03',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 24, y: 11 },
    wallJackPos: { x: 24, y: 10 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-09',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 09',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-04',
    portLabel: 'P1-VEN-04',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 25, y: 11 },
    wallJackPos: { x: 25, y: 10 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-10',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 10',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-05',
    portLabel: 'P1-VEN-05',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 19, y: 16 },
    wallJackPos: { x: 19, y: 17 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-11',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 11',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-06',
    portLabel: 'P1-VEN-06',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 20, y: 16 },
    wallJackPos: { x: 20, y: 17 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-12',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 12',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-07',
    portLabel: 'P1-VEN-07',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 24, y: 16 },
    wallJackPos: { x: 24, y: 17 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-13',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 13',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
  {
    id: 'slot-ven-08',
    portLabel: 'P1-VEN-08',
    roomId: 'ventas',
    departmentLabel: 'Ventas',
    pcPos: { x: 25, y: 16 },
    wallJackPos: { x: 25, y: 17 },
    rackLabel: 'Rack A1',
    patchPanelPort: 'P1-14',
    switchNodeId: 'sw-acc-01',
    switchLabel: 'SW-ACC-01',
    switchPort: 'Puerto 14',
    vlanId: 30,
    vlanName: 'VLAN 30 · Ventas',
  },
];

const MAIN_COMPANY_ROOMS: RoomZoneDef[] = [
  { id: 'sala-servidores', name: 'MDF · Sala de Servidores', labelX: 4.5, labelY: 3.5, x1: 0, y1: 0, x2: 8, y2: 6 },
  { id: 'oficina-ti', name: 'Oficina de TI', labelX: 13.5, labelY: 3.5, x1: 9, y1: 0, x2: 17, y2: 6 },
  { id: 'sala-juntas', name: 'Sala de Juntas', labelX: 22.5, labelY: 3.5, x1: 18, y1: 0, x2: 27, y2: 6 },
  { id: 'pasillo', name: 'Pasillo Principal', labelX: 14.0, labelY: 8.5, x1: 0, y1: 7, x2: 27, y2: 9 },
  { id: 'jefe', name: 'Oficina del Jefe', labelX: 5.0, labelY: 14.0, x1: 0, y1: 10, x2: 9, y2: 17 },
  { id: 'recepcion', name: 'Recepción', labelX: 14.0, labelY: 14.0, x1: 10, y1: 10, x2: 17, y2: 17 },
  { id: 'ventas', name: 'Ventas · Empleados', labelX: 22.5, labelY: 14.0, x1: 18, y1: 10, x2: 27, y2: 17 },
];

const MAIN_COMPANY_OBJECTS: WorldObjectConfig[] = [
  // Oficina de TI: Estación SysAdmin OS
  {
    id: 'sysadmin-os',
    prefabId: 'pc-admin',
    spriteSrc: '/maps/objects/pc-admin.png',
    x: 9,
    y: 1,
    widthTiles: 3,
    heightTiles: 2,
    upgradable: true,
    displayLabel: 'SYSADMIN OS',
    interactable: { kind: 'sysadmin-os', label: '[E] Sentarse en PC Admin (SysAdmin OS)' },
  },
  // Sala de Juntas
  {
    id: 'meeting-table',
    prefabId: 'meeting-table',
    spriteSrc: '',
    x: 20,
    y: 1,
    widthTiles: 3,
    heightTiles: 2,
    displayLabel: 'MESA JUNTAS',
  },
  {
    id: 'ap-juntas',
    prefabId: 'ap',
    spriteSrc: '',
    x: 25,
    y: 1,
    widthTiles: 1,
    heightTiles: 1,
    displayLabel: 'AP\nJUNTAS',
  },
  // Oficina del Jefe (fusionado con slot-jefe-01 / P1-JEF-01)
  {
    id: 'boss-desk',
    prefabId: 'boss-desk',
    spriteSrc: '/maps/objects/boss-desk.png',
    x: 3,
    y: 15,
    widthTiles: 3,
    heightTiles: 2,
    displayLabel: 'ESCRIT. JEFE · SLOT LIBRE\nP1-JEF-01',
    portLabel: 'P1-JEF-01',
  },
  // Recepción (fusionado con slot-rec-01 / P1-REC-01)
  {
    id: 'reception-desk',
    prefabId: 'reception-desk',
    spriteSrc: '/maps/objects/reception-desk.png',
    x: 13,
    y: 13,
    widthTiles: 3,
    heightTiles: 2,
    displayLabel: 'RECEPCIÓN · SLOT LIBRE\nP1-REC-01',
    portLabel: 'P1-REC-01',
  },
  // Escaleras / Elevador
  buildStairsObject('main-company'),
  // Rosetas P1
  ...buildWallJackObjects(WORKSTATION_SLOTS),
];

const MAIN_COMPANY_NPCS: NpcConfig[] = [
  {
    id: 'guardia',
    name: 'Don Ramón',
    role: 'Guardia',
    initial: 'G',
    x: 11,
    y: 16,
    color: '#f59e0b',
    badgeBg: 'rgba(245,158,11,0.16)',
    badgeBorder: 'rgba(245,158,11,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/guardia-sheet.png', 64, 96, npcFallback),
    dialogues: [
      "Sin gafete no entras ni al baño. Y no, que 'yo arreglé el Wi-Fi ayer' no cuenta como identificación.",
      'Capa 1 de seguridad, ingeniero: una puerta cerrada y un guardia con café cargado.',
      'Un tipo con sudadera preguntó si la sala de racks tenía aire acondicionado gratis. Le dije que se fuera.',
    ],
  },
  {
    id: 'recepcionista',
    name: 'Elena',
    role: 'Recepción',
    initial: 'E',
    x: 16,
    y: 14,
    color: '#2dd4bf',
    badgeBg: 'rgba(45,212,191,0.16)',
    badgeBorder: 'rgba(45,212,191,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/rh-sheet.png', 64, 96, npcFallback),
    dialogues: [
      '¡Bienvenido a Vértice Sistemas! Si buscas a Valeria de RH, ya subió a su oficina en el Piso 2.',
      'Acaban de llamar de Ventas diciendo que no abre el portal interno. Te dejé el ticket registrado.',
      'El mensajero dejó unas cajas de hardware en la Bodega Central del Sótano B1.',
    ],
  },
  {
    id: 'ventas',
    name: 'Mateo',
    role: 'Ventas',
    initial: 'V',
    x: 22,
    y: 13,
    color: '#38bdf8',
    badgeBg: 'rgba(56,189,248,0.16)',
    badgeBorder: 'rgba(56,189,248,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/ventas-sheet.png', 64, 96, npcFallback),
    dialogues: [
      "Oye, ya le vendí al cliente un servidor con 'nube cuántica' para hoy a las 5. ¿Sí lo levantas rápido, verdad?",
      "El cliente dice que no necesita IP, que solo quiere que el sistema 'vuele'. Te lo encargo.",
      '¿Qué es un puerto 443? Si es un puerto marítimo seguro me sirve para el brochure.',
    ],
  },
  {
    id: 'it',
    name: 'Carlos',
    role: 'Compañero IT',
    initial: 'I',
    x: 13,
    y: 4,
    color: '#38bdf8',
    badgeBg: 'rgba(56,189,248,0.16)',
    badgeBorder: 'rgba(56,189,248,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/sistemas-sheet.png', 64, 96, npcFallback),
    dialogues: [
      '¿Ya probaste ping? ¿Ya revisaste el cable? Entonces sí, es un problema de DNS. Siempre es DNS.',
      "Si alguien te dice 'no le moví nada', prepárate para encontrar dos cables de red conectados al revés.",
      'Consejo del día: nunca reinicies el router core un viernes a las 4:55 PM.',
    ],
  },
  {
    id: 'jefe',
    name: 'Ing. Mendoza',
    role: 'Jefe',
    initial: 'J',
    x: 6,
    y: 15,
    color: '#FF2A4D',
    badgeBg: 'rgba(255,42,77,0.16)',
    badgeBorder: 'rgba(255,42,77,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/jefe-sheet.png', 64, 96, npcFallback),
    dialogues: [
      'Necesito que el rack tenga más luces verdes parpadeando; la verde se ve mucho más segura.',
      'Estuve leyendo una revista... ¿y si le ponemos Inteligencia Artificial al switch de la U3?',
      'Mientras no se caiga mi Excel ni el café de la oficina, tienes mi aprobación para comprar cables.',
    ],
  },
];

// ============================================================================
// FLOOR P2: PISO 2 (floor-2)
// ============================================================================

const FLOOR2_RACK_SLOTS: readonly RackSlotDef[] = [
  { id: 'rack-slot-c1', label: 'Rack C1', x: 1, y: 1 },
  { id: 'rack-slot-c2', label: 'Rack C2', x: 2, y: 1 },
];

const FLOOR2_WORKSTATION_SLOTS: readonly WorkstationSlotDef[] = [
  // Impresión / Archivo -> Rack C1 · Patch Panel P2-01 -> SW-ACC-02 · Puerto 01
  {
    id: 'slot-imp-01',
    portLabel: 'P2-IMP-01',
    roomId: 'impresion-archivo',
    departmentLabel: 'Impresión / Archivo',
    pcPos: { x: 15, y: 1 },
    wallJackPos: { x: 15, y: 0 },
    rackLabel: 'Rack C1',
    patchPanelPort: 'P2-01',
    switchNodeId: 'sw-acc-02',
    switchLabel: 'SW-ACC-02',
    switchPort: 'Puerto 01',
    vlanId: 40,
    vlanName: 'VLAN 40 · Impresión',
  },
  // Desarrollo / QA (8 puestos simétricos 4 norte + 4 sur) -> P2-02..09
  { id: 'slot-dev-01', portLabel: 'P2-DEV-01', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 19, y: 1 }, wallJackPos: { x: 19, y: 0 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-02', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 02', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-02', portLabel: 'P2-DEV-02', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 20, y: 1 }, wallJackPos: { x: 20, y: 0 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-03', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 03', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-03', portLabel: 'P2-DEV-03', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 24, y: 1 }, wallJackPos: { x: 24, y: 0 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-04', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 04', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-04', portLabel: 'P2-DEV-04', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 25, y: 1 }, wallJackPos: { x: 25, y: 0 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-05', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 05', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-05', portLabel: 'P2-DEV-05', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 19, y: 5 }, wallJackPos: { x: 19, y: 6 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-06', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 06', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-06', portLabel: 'P2-DEV-06', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 20, y: 5 }, wallJackPos: { x: 20, y: 6 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-07', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 07', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-07', portLabel: 'P2-DEV-07', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 24, y: 5 }, wallJackPos: { x: 24, y: 6 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-08', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 08', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  { id: 'slot-dev-08', portLabel: 'P2-DEV-08', roomId: 'desarrollo-qa', departmentLabel: 'Desarrollo / QA', pcPos: { x: 25, y: 5 }, wallJackPos: { x: 25, y: 6 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-09', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 09', vlanId: 50, vlanName: 'VLAN 50 · Dev/QA' },
  // Recursos Humanos (4 puestos pegados al muro norte y=10) -> P2-10..13
  { id: 'slot-rh-01', portLabel: 'P2-RH-01', roomId: 'recursos-humanos', departmentLabel: 'Recursos Humanos', pcPos: { x: 1, y: 11 }, wallJackPos: { x: 1, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-10', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 10', vlanId: 60, vlanName: 'VLAN 60 · RH' },
  { id: 'slot-rh-02', portLabel: 'P2-RH-02', roomId: 'recursos-humanos', departmentLabel: 'Recursos Humanos', pcPos: { x: 2, y: 11 }, wallJackPos: { x: 2, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-11', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 11', vlanId: 60, vlanName: 'VLAN 60 · RH' },
  { id: 'slot-rh-03', portLabel: 'P2-RH-03', roomId: 'recursos-humanos', departmentLabel: 'Recursos Humanos', pcPos: { x: 6, y: 11 }, wallJackPos: { x: 6, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-12', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 12', vlanId: 60, vlanName: 'VLAN 60 · RH' },
  { id: 'slot-rh-04', portLabel: 'P2-RH-04', roomId: 'recursos-humanos', departmentLabel: 'Recursos Humanos', pcPos: { x: 7, y: 11 }, wallJackPos: { x: 7, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-13', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 13', vlanId: 60, vlanName: 'VLAN 60 · RH' },
  // Contabilidad / Finanzas (8 puestos simétricos 4 norte + 4 sur) -> P2-14..21
  { id: 'slot-fin-01', portLabel: 'P2-FIN-01', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 19, y: 11 }, wallJackPos: { x: 19, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-14', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 14', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-02', portLabel: 'P2-FIN-02', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 20, y: 11 }, wallJackPos: { x: 20, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-15', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 15', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-03', portLabel: 'P2-FIN-03', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 24, y: 11 }, wallJackPos: { x: 24, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-16', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 16', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-04', portLabel: 'P2-FIN-04', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 25, y: 11 }, wallJackPos: { x: 25, y: 10 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-17', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 17', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-05', portLabel: 'P2-FIN-05', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 19, y: 16 }, wallJackPos: { x: 19, y: 17 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-18', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 18', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-06', portLabel: 'P2-FIN-06', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 20, y: 16 }, wallJackPos: { x: 20, y: 17 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-19', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 19', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-07', portLabel: 'P2-FIN-07', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 24, y: 16 }, wallJackPos: { x: 24, y: 17 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-20', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 20', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
  { id: 'slot-fin-08', portLabel: 'P2-FIN-08', roomId: 'contabilidad-finanzas', departmentLabel: 'Contabilidad / Finanzas', pcPos: { x: 25, y: 16 }, wallJackPos: { x: 25, y: 17 }, rackLabel: 'Rack C1', patchPanelPort: 'P2-21', switchNodeId: 'sw-acc-02', switchLabel: 'SW-ACC-02', switchPort: 'Puerto 21', vlanId: 70, vlanName: 'VLAN 70 · Finanzas' },
];

const FLOOR2_ROOMS: RoomZoneDef[] = [
  { id: 'idf-2', name: 'IDF-2 · Telecom', labelX: 4.5, labelY: 3.5, x1: 0, y1: 0, x2: 8, y2: 6 },
  { id: 'impresion-archivo', name: 'Impresión / Archivo', labelX: 13.5, labelY: 3.5, x1: 9, y1: 0, x2: 17, y2: 6 },
  { id: 'desarrollo-qa', name: 'Desarrollo / QA', labelX: 22.5, labelY: 3.5, x1: 18, y1: 0, x2: 27, y2: 6 },
  { id: 'pasillo-p2', name: 'Pasillo Principal', labelX: 14.0, labelY: 8.5, x1: 0, y1: 7, x2: 27, y2: 9 },
  { id: 'recursos-humanos', name: 'Recursos Humanos', labelX: 5.0, labelY: 14.0, x1: 0, y1: 10, x2: 9, y2: 17 },
  { id: 'hall-escaleras-p2', name: 'Hall Central', labelX: 14.0, labelY: 14.0, x1: 10, y1: 10, x2: 17, y2: 17 },
  { id: 'contabilidad-finanzas', name: 'Contabilidad / Finanzas', labelX: 22.5, labelY: 14.0, x1: 18, y1: 10, x2: 27, y2: 17 },
];

const FLOOR2_OBJECTS: WorldObjectConfig[] = [
  {
    id: 'ap-p2',
    prefabId: 'ap',
    spriteSrc: '',
    x: 5,
    y: 1,
    widthTiles: 1,
    heightTiles: 1,
    displayLabel: 'AP\nP2',
  },
  buildStairsObject('floor-2'),
  ...buildWallJackObjects(FLOOR2_WORKSTATION_SLOTS),
];

const FLOOR2_NPCS: NpcConfig[] = [
  {
    id: 'rh',
    name: 'Valeria',
    role: 'RH',
    initial: 'R',
    x: 3,
    y: 13,
    color: '#a78bfa',
    badgeBg: 'rgba(167,139,250,0.16)',
    badgeBorder: 'rgba(167,139,250,0.45)',
    sprite: new SpriteSheetStrategy('/sprites/rh-sheet.png', 64, 96, npcFallback),
    dialogues: [
      '¡Hola! Solo paso a recordarte que el viernes hay pizza... si logras que el sistema de nómina no se caiga hoy.',
      'Recuerda sonreír y ponerte la camiseta de Vértice Sistemas cuando te llegue un ticket de prioridad crítica.',
      'Te envié la Carta de Bienvenida al Manual. Por favor no uses el server de correo para probar memes.',
    ],
  },
];

// ============================================================================
// FLOOR REGISTRY
// ============================================================================

export const FLOOR_ORDER: readonly FloorId[] = ['basement', 'main-company', 'floor-2'];

export const COMPANY_FLOORS: Record<FloorId, FloorDefinition> = {
  basement: {
    id: 'basement',
    shortCode: 'B1',
    label: 'B1 · Sótano',
    fullName: 'Vértice Sistemas · Sótano (B1)',
    tiles: createBaseFloorTiles(false),
    rooms: BASEMENT_ROOMS,
    objects: BASEMENT_OBJECTS,
    rackSlots: [],
    workstationSlots: BASEMENT_WORKSTATION_SLOTS,
    npcs: [],
    stairsPos: { x: 26, y: 7 },
    stairsArrivalPos: { x: 25, y: 8, dir: 'left' },
    spawnPos: { x: 25, y: 8, dir: 'left' },
    introSteps: [],
  },
  'main-company': {
    id: 'main-company',
    shortCode: 'PB',
    label: 'PB · Planta Baja',
    fullName: 'Vértice Sistemas · Planta Baja (PB)',
    tiles: createBaseFloorTiles(true),
    rooms: MAIN_COMPANY_ROOMS,
    objects: MAIN_COMPANY_OBJECTS,
    rackSlots: RACK_SLOTS,
    workstationSlots: WORKSTATION_SLOTS,
    npcs: MAIN_COMPANY_NPCS,
    stairsPos: { x: 26, y: 7 },
    stairsArrivalPos: { x: 25, y: 8, dir: 'left' },
    spawnPos: { x: 13, y: 17, dir: 'up' },
    introSteps: [
      { x: 13, y: 16, dir: 'up' },
      { x: 12, y: 16, dir: 'left' },
      { x: 12, y: 15, dir: 'up' },
      { x: 12, y: 14, dir: 'up' },
      { x: 12, y: 13, dir: 'up' },
      { x: 12, y: 12, dir: 'up' },
      { x: 12, y: 11, dir: 'up' },
      { x: 12, y: 10, dir: 'up' },
      { x: 12, y: 9, dir: 'up' },
      { x: 12, y: 8, dir: 'up' },
      { x: 12, y: 7, dir: 'up' },
      { x: 12, y: 6, dir: 'up' },
      { x: 12, y: 5, dir: 'up' },
      { x: 12, y: 4, dir: 'up' },
      { x: 11, y: 4, dir: 'left' },
      { x: 10, y: 4, dir: 'up' },
      { x: 10, y: 3, dir: 'up' },
    ],
  },
  'floor-2': {
    id: 'floor-2',
    shortCode: 'P2',
    label: 'P2 · Piso 2',
    fullName: 'Vértice Sistemas · Piso 2 (P2)',
    tiles: createBaseFloorTiles(false),
    rooms: FLOOR2_ROOMS,
    objects: FLOOR2_OBJECTS,
    rackSlots: FLOOR2_RACK_SLOTS,
    workstationSlots: FLOOR2_WORKSTATION_SLOTS,
    npcs: FLOOR2_NPCS,
    stairsPos: { x: 26, y: 7 },
    stairsArrivalPos: { x: 25, y: 8, dir: 'left' },
    spawnPos: { x: 25, y: 8, dir: 'left' },
    introSteps: [],
  },
};

export function createFloorMap(floorId: FloorId): WorldMap {
  const def = COMPANY_FLOORS[floorId];
  return new WorldMap({
    id: def.id,
    name: def.fullName,
    tileSize: TILE_SIZE,
    tileSprites: TILE_SPRITES,
    tiles: def.tiles.map((row) => [...row]),
    solidTiles: new Set([1, 2, 15]),
    rooms: def.rooms,
    objects: def.objects.map((o) => ({
      ...o,
      interactable: o.interactable ? { ...o.interactable } : undefined,
    })),
    npcs: def.npcs,
    spawnPos: def.spawnPos,
    introSteps: def.introSteps,
  });
}

export function findWorkstationSlotByJackId(
  jackId: string,
): { floorId: FloorId; slot: WorkstationSlotDef } | null {
  for (const floorId of FLOOR_ORDER) {
    const slot = COMPANY_FLOORS[floorId].workstationSlots.find(
      (s) => getWallJackObjectId(s.id) === jackId || s.id === jackId,
    );
    if (slot) return { floorId, slot };
  }
  return null;
}

export function formatPatchPanelRoute(slot: WorkstationSlotDef): string {
  return `${slot.rackLabel} · Patch Panel ${slot.patchPanelPort} → ${slot.switchLabel} · ${slot.switchPort}`;
}

export function createMainCompanyMap(): WorldMap {
  return createFloorMap('main-company');
}
