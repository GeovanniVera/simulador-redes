import { WorldMap, type RoomZoneDef } from './maps/WorldMap';
import type { NpcConfig } from './entities/Character';
import type { WorldObjectConfig } from './objects/WorldObject';
import { ProceduralNpcSprite, SpriteSheetStrategy } from './sprites/SpriteRenderer';

export type { WorldInteractable } from './maps/WorldMap';
export type { NpcConfig } from './entities/Character';

const TILE_SIZE = 44;
const npcFallback = new ProceduralNpcSprite();

/**
 * Modular Tile IDs (Architecture Layer only — furniture & equipment live in WorldObject[]):
 *  0  = Oficina TI floor
 *  1  = Outer / structural wall (solid)
 *  2  = Glass divider wall (solid)
 *  3  = Technical raised floor (Sala de Servidores / Mantenimiento)
 *  4  = Hallway / Reception floor
 *  5  = Executive wood floor (Oficina del Jefe)
 *  6  = Entrance doors
 *  14 = Sales carpet floor (Ventas)
 *  15 = Hallway interior wall (solid)
 */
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

const MAIN_COMPANY_TILES: number[][] = [
  //0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27
  [ 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1 ], // 0
  [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 1
  [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 2
  [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 3
  [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 4
  [ 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 5
  [ 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1 ], // 6
  [ 1,15,15,15, 4, 4,15,15, 1,15,15,15, 4, 4,15,15,15, 1,15,15,15,15, 4, 4,15,15,15, 1 ], // 7
  [ 1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1 ], // 8
  [ 1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1 ], // 9
  [ 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1, 1, 1, 1, 1,18,18, 1, 1, 1, 1 ], // 10
  [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 11
  [ 1,18,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18,18,18, 1 ], // 12
  [ 1,18,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18, 2,18,18,18,18,18,18,18,18,18, 1 ], // 13
  [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 14
  [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 15
  [ 1,18,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18, 1,18,18,18,18,18,18,18,18,18, 1 ], // 16
  [ 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 6, 6, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1 ], // 17
];

const ROOMS: RoomZoneDef[] = [
  { id: 'sala-servidores', name: 'Sala de Servidores', labelX: 4.5, labelY: 0.7, x1: 0, y1: 0, x2: 8, y2: 6 },
  { id: 'oficina-ti', name: 'Oficina de TI', labelX: 13.0, labelY: 0.7, x1: 9, y1: 0, x2: 17, y2: 6 },
  { id: 'mantenimiento', name: 'Mantenimiento / Almacén', labelX: 22.5, labelY: 0.7, x1: 18, y1: 0, x2: 27, y2: 6 },
  { id: 'pasillo', name: 'Pasillo Principal', labelX: 13.5, labelY: 8.2, x1: 0, y1: 7, x2: 27, y2: 9 },
  { id: 'jefe', name: 'Oficina del Jefe', labelX: 5.0, labelY: 11.4, x1: 0, y1: 10, x2: 9, y2: 17 },
  { id: 'recepcion', name: 'Recepción', labelX: 13.5, labelY: 11.4, x1: 10, y1: 10, x2: 17, y2: 17 },
  { id: 'ventas', name: 'Ventas · Empleados', labelX: 22.5, labelY: 11.4, x1: 18, y1: 10, x2: 27, y2: 17 },
];

/** Modular WorldObjects — static furniture & props (racks and client PCs are synced dynamically from the store). */
const OBJECTS: WorldObjectConfig[] = [
  // Oficina de TI: Estación SysAdmin OS
  {
    id: 'sysadmin-os',
    prefabId: 'pc-admin',
    spriteSrc: '/maps/objects/pc-admin.png',
    x: 9,
    y: 2,
    widthTiles: 3,
    heightTiles: 2,
    upgradable: true,
    interactable: { kind: 'sysadmin-os', label: '[E] Sentarse en PC Admin (SysAdmin OS)' },
  },

  // Mantenimiento / Almacén
  {
    id: 'warehouse-1',
    prefabId: 'warehouse-shelf',
    spriteSrc: '/maps/objects/warehouse-shelf.png',
    x: 18,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    interactable: { kind: 'warehouse', label: '[E] Almacén de Piezas' },
  },
  {
    id: 'warehouse-2',
    prefabId: 'warehouse-shelf',
    spriteSrc: '/maps/objects/warehouse-shelf.png',
    x: 20,
    y: 1,
    widthTiles: 2,
    heightTiles: 2,
    interactable: { kind: 'warehouse', label: '[E] Almacén de Piezas' },
  },
  {
    id: 'workbench-1',
    prefabId: 'workbench',
    spriteSrc: '/maps/objects/workbench.png',
    x: 22,
    y: 2,
    widthTiles: 3,
    heightTiles: 2,
    interactable: { kind: 'workbench', label: '[E] Mesa de Ensamblado' },
  },

  // Oficina del Jefe
  {
    id: 'boss-desk',
    prefabId: 'boss-desk',
    spriteSrc: '/maps/objects/boss-desk.png',
    x: 3,
    y: 13,
    widthTiles: 3,
    heightTiles: 2,
  },

  // Recepción
  {
    id: 'reception-desk',
    prefabId: 'reception-desk',
    spriteSrc: '/maps/objects/reception-desk.png',
    x: 14,
    y: 13,
    widthTiles: 3,
    heightTiles: 2,
  },

  // Cuadros de Red RJ45 en pared
  {
    id: 'jack-jefe',
    prefabId: 'wall-jack',
    spriteSrc: '/maps/objects/wall-jack.png',
    x: 6,
    y: 10,
    widthTiles: 1,
    heightTiles: 1,
    interactable: { kind: 'wall-jack', label: '[E] Cuadro de Red (Oficina Jefe)', targetId: 'pc-04' },
  },
  {
    id: 'jack-ventas',
    prefabId: 'wall-jack',
    spriteSrc: '/maps/objects/wall-jack.png',
    x: 20,
    y: 10,
    widthTiles: 1,
    heightTiles: 1,
    interactable: { kind: 'wall-jack', label: '[E] Cuadro de Red (Ventas)', targetId: 'pc-05' },
  },

  // Decoración reutilizable
  { id: 'plant-jefe-1', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 1, y: 15 },
  { id: 'plant-rec-1', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 10, y: 11 },
  { id: 'plant-rec-2', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 16, y: 16 },
  { id: 'plant-ventas-1', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 18, y: 11 },
  { id: 'plant-ti-1', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 9, y: 1 },
  { id: 'plant-ti-2', prefabId: 'plant', spriteSrc: '/maps/objects/plant.png', x: 16, y: 1 },
];

const NPCS: NpcConfig[] = [
  {
    id: 'guardia',
    name: 'Don Ramón',
    role: 'Guardia',
    initial: 'G',
    x: 11,
    y: 14,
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
    id: 'ventas',
    name: 'Mateo',
    role: 'Ventas',
    initial: 'V',
    x: 21,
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
    id: 'rh',
    name: 'Valeria',
    role: 'RH',
    initial: 'R',
    x: 15,
    y: 15,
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
  {
    id: 'jefe',
    name: 'Ing. Mendoza',
    role: 'Jefe',
    initial: 'J',
    x: 6,
    y: 13,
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

export function createMainCompanyMap(): WorldMap {
  return new WorldMap({
    id: 'main-company',
    name: 'Vértice Sistemas · Planta Principal',
    tileSize: TILE_SIZE,
    tileSprites: TILE_SPRITES,
    tiles: MAIN_COMPANY_TILES,
    solidTiles: new Set([1, 2, 15]),
    rooms: ROOMS,
    objects: OBJECTS,
    npcs: NPCS,
    spawnPos: { x: 13, y: 17, dir: 'up' },
    introSteps: [
      { x: 13, y: 16, dir: 'up' },
      { x: 13, y: 15, dir: 'up' },
      { x: 13, y: 14, dir: 'up' },
      { x: 13, y: 13, dir: 'up' },
      { x: 13, y: 12, dir: 'up' },
      { x: 13, y: 11, dir: 'up' },
      { x: 13, y: 10, dir: 'up' },
      { x: 13, y: 9, dir: 'up' },
      { x: 13, y: 8, dir: 'up' },
      { x: 12, y: 8, dir: 'left' },
      { x: 12, y: 7, dir: 'up' },
      { x: 12, y: 6, dir: 'up' },
      { x: 12, y: 5, dir: 'up' },
      { x: 12, y: 4, dir: 'up' },
      { x: 11, y: 4, dir: 'left' },
      { x: 10, y: 4, dir: 'up' },
    ],
  });
}
