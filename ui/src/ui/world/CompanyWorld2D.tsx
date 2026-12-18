import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../store';
import { ServerAssemblyCanvas } from '../components/ServerAssemblyCanvas';
import { RackVisualizer } from '../components/RackVisualizer';
import { SimulatedMonitor } from '../components/SimulatedMonitor';
import { createMainCompanyMap } from './companyMap';
import { PlayerCharacter, type NpcCharacter } from './entities/Character';
import { WorldRenderer } from './render/WorldRenderer';
import { FLOOR_MATERIALS, WALL_MATERIALS } from './render/TilePainter';
import {
  PLACEABLE_CATALOG,
  buildCustomObjectConfig,
  buildRoomFloorOverrides,
} from './services/MapEditorService';
import { getNextUpgradeSpec, syncWorldObjects } from './services/WorldSyncService';
import type { Direction } from './sprites/SpriteRenderer';

type BuildTool = 'move' | 'floor' | 'wall' | 'place';

export function CompanyWorld2D() {
  const nodes = useGameStore((s) => s.nodes);
  const links = useGameStore((s) => s.links);
  const racks = useGameStore((s) => s.racks);
  const assets = useGameStore((s) => s.assets);
  const workbenchBuilds = useGameStore((s) => s.workbenchBuilds);
  const osIsos = useGameStore((s) => s.osIsos);
  const worldIntroDone = useGameStore((s) => s.worldIntroDone);
  const worldPlayerPos = useGameStore((s) => s.worldPlayerPos);
  const worldObjectPositions = useGameStore((s) => s.worldObjectPositions);
  const worldObjectTiers = useGameStore((s) => s.worldObjectTiers);
  const worldTileOverrides = useGameStore((s) => s.worldTileOverrides);
  const worldCustomObjects = useGameStore((s) => s.worldCustomObjects);
  const carryingWorkbenchId = useGameStore((s) => s.carryingWorkbenchId);

  const setAppMode = useGameStore((s) => s.setAppMode);
  const enterEmployeePc = useGameStore((s) => s.enterEmployeePc);
  const openTerminalForNode = useGameStore((s) => s.openTerminalForNode);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const openWindow = useGameStore((s) => s.openWindow);
  const setWorldIntroDone = useGameStore((s) => s.setWorldIntroDone);
  const setWorldPlayerPos = useGameStore((s) => s.setWorldPlayerPos);
  const setWorldObjectPosition = useGameStore((s) => s.setWorldObjectPosition);
  const upgradeWorldObject = useGameStore((s) => s.upgradeWorldObject);
  const setWorldTiles = useGameStore((s) => s.setWorldTiles);
  const addWorldCustomObject = useGameStore((s) => s.addWorldCustomObject);
  const removeWorldCustomObject = useGameStore((s) => s.removeWorldCustomObject);
  const setCarryingWorkbenchId = useGameStore((s) => s.setCarryingWorkbenchId);
  const startWorkbenchBuild = useGameStore((s) => s.startWorkbenchBuild);
  const installComponentOnWorkbench = useGameStore((s) => s.installComponentOnWorkbench);
  const removeComponentFromWorkbench = useGameStore((s) => s.removeComponentFromWorkbench);
  const deployWorkbenchToNetwork = useGameStore((s) => s.deployWorkbenchToNetwork);
  const addRackFromAsset = useGameStore((s) => s.addRackFromAsset);
  const removeRack = useGameStore((s) => s.removeRack);
  const connectCableAsset = useGameStore((s) => s.connectCableAsset);
  const disconnectLink = useGameStore((s) => s.disconnectLink);
  const powerOnNodeBios = useGameStore((s) => s.powerOnNodeBios);
  const powerOffNode = useGameStore((s) => s.powerOffNode);
  const mountIsoOnNode = useGameStore((s) => s.mountIsoOnNode);
  const installOsOnNode = useGameStore((s) => s.installOsOnNode);

  // OOP World Instances (Map + Renderer + Player)
  const worldMap = useMemo(() => createMainCompanyMap(), []);
  const rendererRef = useRef<WorldRenderer>(new WorldRenderer());
  const playerRef = useRef<PlayerCharacter>(
    new PlayerCharacter(
      worldIntroDone ? worldPlayerPos.x : worldMap.spawnPos.x,
      worldIntroDone ? worldPlayerPos.y : worldMap.spawnPos.y,
      worldMap.tileSize,
      worldIntroDone ? worldPlayerPos.dir : worldMap.spawnPos.dir,
    ),
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 960, h: 600 });
  const [focusMode, setFocusMode] = useState<'scene' | 'overview'>('scene');
  const [layoutMode, setLayoutMode] = useState<boolean>(false);
  const [buildTool, setBuildTool] = useState<BuildTool>('move');
  const [selectedFloorId, setSelectedFloorId] = useState<number>(3);
  const [selectedWallId, setSelectedWallId] = useState<number>(15);
  const [selectedPrefabId, setSelectedPrefabId] = useState<string>('wall-jack');
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [layoutNotice, setLayoutNotice] = useState<string | null>(null);
  const draggingObjectIdRef = useRef<string | null>(null);
  const paintingTilesRef = useRef<boolean>(false);

  const keysHeldRef = useRef<Set<Direction>>(new Set());
  const moveCooldownRef = useRef<number>(0);
  const introTimerRef = useRef<number>(0);
  const introStepIdxRef = useRef<number>(0);

  const [hudRoom, setHudRoom] = useState<string>(
    () => worldMap.getRoomAt(playerRef.current.x, playerRef.current.y)?.name ?? 'Oficina de TI',
  );
  const [hudCoords, setHudCoords] = useState<{ x: number; y: number }>({
    x: playerRef.current.x,
    y: playerRef.current.y,
  });

  // RPG Dialogue & Hardware Modals
  const [activeDialogue, setActiveDialogue] = useState<{ npc: NpcCharacter; idx: number } | null>(null);
  const [activeModal, setActiveModal] = useState<
    | { kind: 'workbench' }
    | { kind: 'racks'; rackId: string; view: 'grid' | 'interior' }
    | { kind: 'wall-jack'; nodeId: string; label: string }
    | null
  >(null);
  const [selectedWbId, setSelectedWbId] = useState<string>('');
  const [selectedRackNodeId, setSelectedRackNodeId] = useState<string>('srv-01');
  const [monitorNodeId, setMonitorNodeId] = useState<string | null>(null);
  const [vgaConnectedNodeId, setVgaConnectedNodeId] = useState<string | null>(null);
  const [pduConnectedIds, setPduConnectedIds] = useState<Record<string, string>>({
    'srv-01': 'AC-1',
    'sw-core': 'AC-2',
    'router-01': 'AC-3',
  });
  const [deployU, setDeployU] = useState<number>(4);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const carryingWb = workbenchBuilds.find((w) => w.id === carryingWorkbenchId) ?? null;
  const activeWb = workbenchBuilds.find((w) => w.id === selectedWbId) ?? workbenchBuilds[0];
  playerRef.current.carryingLabel = carryingWb?.name ?? null;

  const inStockAssets = assets.filter((a) => a.status === 'IN_STOCK');
  const rackAssetsInStock = inStockAssets.filter((a) => a.category === 'RACK');
  const chassisAssets = inStockAssets.filter((a) => a.category === 'CHASSIS');
  const modularComponentAssets = inStockAssets.filter(
    (a) =>
      a.category === 'MOTHERBOARD' ||
      a.category === 'PSU' ||
      a.category === 'CPU' ||
      a.category === 'RAM' ||
      a.category === 'STORAGE' ||
      a.category === 'NIC',
  );
  const cableAssets = inStockAssets.filter((a) => a.category === 'CABLE');

  // Keep latest reactive flags in a ref so the RAF loop and keyboard effect never re-mount
  const stateRef = useRef({
    worldIntroDone,
    focusMode,
    layoutMode,
    selectedObjectId,
    activeDialogue,
    activeModal,
    monitorNodeId,
    racks,
  });
  stateRef.current = {
    worldIntroDone,
    focusMode,
    layoutMode,
    selectedObjectId,
    activeDialogue,
    activeModal,
    monitorNodeId,
    racks,
  };

  const getCamScale = (canvas: HTMLCanvasElement, mode: 'scene' | 'overview'): number =>
    mode === 'scene'
      ? Math.max(1.8, Math.min(2.6, canvas.width / 700))
      : Math.min(
          canvas.width / (worldMap.cols * worldMap.tileSize),
          canvas.height / (worldMap.rows * worldMap.tileSize),
        );

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Synchronize dynamic infrastructure (racks, client PCs), custom tiles/objects, and persisted layout
  useEffect(() => {
    syncWorldObjects(worldMap, {
      racks,
      nodes,
      savedPositions: worldObjectPositions,
      savedTiers: worldObjectTiers,
      tileOverrides: worldTileOverrides,
      customObjects: worldCustomObjects,
    });
  }, [
    worldMap,
    racks,
    nodes,
    worldObjectPositions,
    worldObjectTiers,
    worldTileOverrides,
    worldCustomObjects,
  ]);

  const moveSelectedObject = (objectId: string, tx: number, ty: number): boolean => {
    const p = playerRef.current;
    const moved = worldMap.moveObject(objectId, tx, ty, { x: p.x, y: p.y });
    if (moved) {
      setWorldObjectPosition(objectId, tx, ty);
      setLayoutNotice(`${objectId} → (${tx}, ${ty})`);
    } else {
      setLayoutNotice(`No cabe en (${tx}, ${ty}) — muro u objeto bloqueando`);
    }
    return moved;
  };

  const applyEditorTileAt = (tx: number, ty: number) => {
    if (tx <= 0 || tx >= worldMap.cols - 1 || ty <= 0 || ty >= worldMap.rows - 1) {
      setLayoutNotice('No se puede editar el muro exterior');
      return;
    }
    if (buildTool === 'floor') {
      if (worldMap.setTile(tx, ty, selectedFloorId)) {
        setWorldTiles({ [`${tx},${ty}`]: selectedFloorId });
        setLayoutNotice(`Piso aplicado en (${tx}, ${ty})`);
      }
    } else if (buildTool === 'wall') {
      const p = playerRef.current;
      if (p.x === tx && p.y === ty) return;
      if (worldMap.setTile(tx, ty, selectedWallId)) {
        setWorldTiles({ [`${tx},${ty}`]: selectedWallId });
        setLayoutNotice(`Pared/Paso aplicado en (${tx}, ${ty})`);
      }
    }
  };

  const getTileFromPointer = (clientX: number, clientY: number): { tx: number; ty: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * canvas.width;
    const py = ((clientY - rect.top) / rect.height) * canvas.height;
    const camScale = getCamScale(canvas, focusMode);
    const { camX, camY } = WorldRenderer.computeCamera(
      canvas,
      worldMap,
      playerRef.current,
      camScale,
    );
    return {
      tx: Math.floor((px / camScale + camX) / worldMap.tileSize),
      ty: Math.floor((py / camScale + camY) / worldMap.tileSize),
    };
  };

  const attemptMove = (dir: Direction) => {
    const st = stateRef.current;
    if (st.activeDialogue || st.activeModal || st.monitorNodeId || !st.worldIntroDone) return;
    const p = playerRef.current;
    if (p.tryMove(dir, (nx, ny) => worldMap.isBlocked(nx, ny))) {
      setWorldPlayerPos({ x: p.x, y: p.y, dir: p.dir });
      setHudRoom(worldMap.getRoomAt(p.x, p.y)?.name ?? 'Oficina de TI');
      setHudCoords({ x: p.x, y: p.y });
    }
  };

  const triggerInteract = () => {
    const st = stateRef.current;
    const p = playerRef.current;

    if (!st.worldIntroDone) {
      p.teleport(10, 4, 'up', worldMap.tileSize);
      setWorldPlayerPos({ x: 10, y: 4, dir: 'up' });
      setHudRoom(worldMap.getRoomAt(10, 4)?.name ?? 'Oficina de TI');
      setHudCoords({ x: 10, y: 4 });
      setWorldIntroDone(true);
      return;
    }

    if (st.activeDialogue) {
      const nextIdx = st.activeDialogue.npc.advanceDialogue();
      setActiveDialogue({ npc: st.activeDialogue.npc, idx: nextIdx });
      return;
    }

    if (st.activeModal) return;

    const hit = worldMap.getTargetInFront(p.x, p.y, p.dir);
    if (!hit) return;

    if (hit.kind === 'npc') {
      setActiveDialogue({ npc: hit.target, idx: hit.target.dialogueIndex });
      return;
    }

    const obj = hit.target;
    setNotice(null);
    setWorldPlayerPos({ x: p.x, y: p.y, dir: p.dir });

    if (obj.kind === 'sysadmin-os') {
      setAppMode('os');
    } else if (obj.kind === 'warehouse') {
      setBrowserTab('inventory');
      openWindow('browser');
      setAppMode('os');
    } else if (obj.kind === 'workbench') {
      setActiveModal({ kind: 'workbench' });
    } else if (obj.kind === 'rack') {
      setActiveModal({ kind: 'racks', rackId: st.racks[0]?.id ?? 'rack-01', view: 'grid' });
    } else if (obj.kind === 'wall-jack' && obj.targetId) {
      setActiveModal({ kind: 'wall-jack', nodeId: obj.targetId, label: obj.label });
    } else if (obj.kind === 'employee-pc' && obj.targetId) {
      enterEmployeePc(obj.targetId);
    }
  };

  // Single-mount keyboard listener
  useEffect(() => {
    const keyToDir: Record<string, Direction> = {
      ArrowUp: 'up', w: 'up', W: 'up',
      ArrowDown: 'down', s: 'down', S: 'down',
      ArrowLeft: 'left', a: 'left', A: 'left',
      ArrowRight: 'right', d: 'right', D: 'right',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const st = stateRef.current;
      if (e.key === 'Escape') {
        if (st.monitorNodeId) {
          setMonitorNodeId(null);
          return;
        }
        if (st.layoutMode) {
          setLayoutMode(false);
          setSelectedObjectId(null);
          return;
        }
        setActiveDialogue(null);
        setActiveModal(null);
        return;
      }
      if (e.key === 'e' || e.key === 'E' || e.key === 'Enter' || e.key === ' ') {
        if (st.activeModal || st.monitorNodeId || st.layoutMode) return;
        e.preventDefault();
        triggerInteract();
        return;
      }
      const dir = keyToDir[e.key];
      if (dir) {
        if (st.activeModal || st.monitorNodeId || st.activeDialogue) return;
        e.preventDefault();
        if (st.layoutMode) {
          if (st.selectedObjectId) {
            const obj = worldMap.objects.find((o) => o.id === st.selectedObjectId);
            if (obj) {
              const delta: Record<Direction, { dx: number; dy: number }> = {
                up: { dx: 0, dy: -1 },
                down: { dx: 0, dy: 1 },
                left: { dx: -1, dy: 0 },
                right: { dx: 1, dy: 0 },
              };
              const nx = obj.x + delta[dir].dx;
              const ny = obj.y + delta[dir].dy;
              moveSelectedObject(obj.id, nx, ny);
            }
          }
          return;
        }
        if (!keysHeldRef.current.has(dir)) {
          attemptMove(dir);
          moveCooldownRef.current = 140;
        }
        keysHeldRef.current.add(dir);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = keyToDir[e.key];
      if (dir) keysHeldRef.current.delete(dir);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Single-mount 60fps RAF loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (time: number) => {
      const dt = time - lastTime;
      lastTime = time;

      const st = stateRef.current;
      const p = playerRef.current;

      if (!st.worldIntroDone) {
        p.idleTimeMs = 0;
        p.isTalking = false;
        introTimerRef.current += dt;
        if (introTimerRef.current >= 190) {
          introTimerRef.current = 0;
          const step = worldMap.introSteps[introStepIdxRef.current];
          if (step) {
            p.x = step.x;
            p.y = step.y;
            p.dir = step.dir;
            p.walkPhase += 1;
            introStepIdxRef.current += 1;
            setHudRoom(worldMap.getRoomAt(p.x, p.y)?.name ?? 'Oficina de TI');
            setHudCoords({ x: p.x, y: p.y });
          } else {
            setWorldPlayerPos({ x: p.x, y: p.y, dir: p.dir });
            setWorldIntroDone(true);
          }
        }
      } else if (st.activeDialogue) {
        p.isTalking = true;
        p.idleTimeMs = 0;
      } else if (!st.activeModal && !st.monitorNodeId && keysHeldRef.current.size > 0) {
        p.isTalking = false;
        p.idleTimeMs = 0;
        moveCooldownRef.current -= dt;
        if (moveCooldownRef.current <= 0) {
          const dir = Array.from(keysHeldRef.current).pop();
          if (dir) attemptMove(dir);
          moveCooldownRef.current = 140;
        }
      } else {
        p.isTalking = false;
        p.idleTimeMs += dt;
      }

      p.updateInterpolation(worldMap.tileSize);

      const canvas = canvasRef.current;
      if (canvas) {
        const camScale = getCamScale(canvas, st.focusMode);

        rendererRef.current.render({
          canvas,
          map: worldMap,
          player: p,
          camScale,
          timeMs: time,
          talkingNpcId: st.activeDialogue?.npc.id ?? null,
          showPrompt: st.worldIntroDone && !st.activeDialogue && !st.activeModal,
          layoutEditor: {
            enabled: st.layoutMode,
            selectedObjectId: st.selectedObjectId,
          },
        });
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [worldMap]);

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        background: '#141615',
        color: '#e6ebe8',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Fullscreen Top HUD */}
      <header
        style={{
          padding: '10px 16px',
          background: '#181c1a',
          borderBottom: '1px solid #2e3532',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700 }}>NetPulse · Empresa 2D</span>
          <span
            className="mono"
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              borderRadius: '6px',
              background: 'rgba(56,189,248,0.15)',
              color: '#38bdf8',
              border: '1px solid rgba(56,189,248,0.3)',
            }}
          >
            {hudRoom}
          </span>
          {carryingWb && (
            <span className="badge badge--ok mono" style={{ fontSize: '11px' }}>
              Llevando: {carryingWb.name}
            </span>
          )}
        </div>

        <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11px', color: '#93a099' }}>
          <span>WASD Mover</span>
          <span>[E] Interactuar</span>
          <span>[Esc] Cerrar</span>
          <span>x:{hudCoords.x} y:{hudCoords.y}</span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{
              fontSize: '10px',
              padding: '2px 8px',
              borderColor: layoutMode ? '#38bdf8' : undefined,
              color: layoutMode ? '#38bdf8' : undefined,
            }}
            onClick={(e) => {
              e.currentTarget.blur();
              const next = !layoutMode;
              draggingObjectIdRef.current = null;
              setLayoutMode(next);
              setSelectedObjectId(null);
              setLayoutNotice(next ? 'Arrastra un mueble o haz clic para seleccionarlo' : null);
              if (next) setFocusMode('overview');
            }}
          >
            {layoutMode ? 'Editando Edificio' : 'Construir / Acomodar'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ fontSize: '10px', padding: '2px 8px' }}
            onClick={() => setFocusMode((m) => (m === 'scene' ? 'overview' : 'scene'))}
          >
            {focusMode === 'scene' ? 'Vista: Foco Escena' : 'Vista: Mapa Completo'}
          </button>
          {!worldIntroDone && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: '10px', padding: '2px 8px' }}
              onClick={triggerInteract}
            >
              Saltar intro
            </button>
          )}
        </div>
      </header>

      {/* Fullscreen Canvas Viewport + RPG Dialogue Overlay */}
      <div
        ref={viewportRef}
        style={{ position: 'relative', flex: 1, minHeight: 0, background: '#0d100f', overflow: 'hidden' }}
      >
        <canvas
          ref={canvasRef}
          width={viewportSize.w}
          height={viewportSize.h}
          onMouseDown={(e) => {
            if (!layoutMode) return;
            const pos = getTileFromPointer(e.clientX, e.clientY);
            if (!pos) return;
            if (buildTool === 'floor' || buildTool === 'wall') {
              paintingTilesRef.current = true;
              applyEditorTileAt(pos.tx, pos.ty);
              return;
            }
            if (buildTool === 'place') {
              const prefab = PLACEABLE_CATALOG.find((p) => p.prefabId === selectedPrefabId);
              if (!prefab) return;
              const cfg = buildCustomObjectConfig(prefab, pos.tx, pos.ty);
              const testObj = worldMap.addObject(cfg);
              const p = playerRef.current;
              if (!worldMap.canPlaceObject(testObj, pos.tx, pos.ty, { x: p.x, y: p.y })) {
                worldMap.removeObject(testObj.id);
                setLayoutNotice(`No cabe ${prefab.label} en (${pos.tx}, ${pos.ty})`);
                return;
              }
              addWorldCustomObject(cfg);
              setSelectedObjectId(cfg.id);
              setLayoutNotice(`${prefab.label} colocado en (${pos.tx}, ${pos.ty})`);
              return;
            }
            const hitObj = worldMap.getObjectAt(pos.tx, pos.ty);
            if (hitObj) {
              draggingObjectIdRef.current = hitObj.id;
              setSelectedObjectId(hitObj.id);
              setLayoutNotice(`Moviendo: ${hitObj.id} (${hitObj.x}, ${hitObj.y})`);
            } else if (selectedObjectId) {
              moveSelectedObject(selectedObjectId, pos.tx, pos.ty);
            }
          }}
          onMouseMove={(e) => {
            if (!layoutMode) return;
            const pos = getTileFromPointer(e.clientX, e.clientY);
            if (!pos) return;
            if (paintingTilesRef.current && (buildTool === 'floor' || buildTool === 'wall')) {
              applyEditorTileAt(pos.tx, pos.ty);
              return;
            }
            if (!draggingObjectIdRef.current) return;
            const p = playerRef.current;
            const id = draggingObjectIdRef.current;
            if (worldMap.moveObject(id, pos.tx, pos.ty, { x: p.x, y: p.y })) {
              setWorldObjectPosition(id, pos.tx, pos.ty);
              setLayoutNotice(`${id} → (${pos.tx}, ${pos.ty})`);
            }
          }}
          onMouseUp={() => {
            draggingObjectIdRef.current = null;
            paintingTilesRef.current = false;
          }}
          onMouseLeave={() => {
            draggingObjectIdRef.current = null;
            paintingTilesRef.current = false;
          }}
          onClick={(e) => {
            if (layoutMode) return;
            if (activeDialogue || activeModal) return;
            const pos = getTileFromPointer(e.clientX, e.clientY);
            if (!pos) return;
            const hit = worldMap.getTargetInFront(
              playerRef.current.x,
              playerRef.current.y,
              playerRef.current.dir,
            );
            if (!hit) return;
            if (hit.kind === 'npc' && hit.target.x === pos.tx && hit.target.y === pos.ty) {
              triggerInteract();
            } else if (hit.kind === 'object') {
              const obj = worldMap.getObjectAt(pos.tx, pos.ty);
              if (obj?.id === hit.target.id || (hit.target.x === pos.tx && hit.target.y === pos.ty)) {
                triggerInteract();
              }
            }
          }}
          style={{ width: '100%', height: '100%', display: 'block', cursor: layoutMode ? 'grab' : 'pointer', imageRendering: 'crisp-edges' }}
        />

        {layoutMode && (() => {
          const selObj = selectedObjectId
            ? worldMap.objects.find((o) => o.id === selectedObjectId) ?? null
            : null;
          const upgradeSpec = selObj ? getNextUpgradeSpec(selObj.prefabId, selObj.tier) : null;
          return (
            <div
              className="mono"
              style={{
                position: 'absolute',
                left: '16px',
                bottom: '16px',
                zIndex: 25,
                background: 'rgba(20, 22, 21, 0.94)',
                border: '1px solid #38bdf8',
                borderRadius: '10px',
                padding: '8px 12px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '10px',
                fontSize: '11px',
                color: '#e6ebe8',
              }}
            >
              <span style={{ color: '#38bdf8', fontWeight: 700 }}>CONSTRUCCIÓN</span>
              {(
                [
                  { id: 'move', label: 'Mover Muebles' },
                  { id: 'floor', label: 'Pisos / Loseta' },
                  { id: 'wall', label: 'Paredes / Puertas' },
                  { id: 'place', label: 'Agregar Objeto' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="btn btn-secondary"
                  style={{
                    fontSize: '10px',
                    padding: '3px 8px',
                    borderColor: buildTool === t.id ? '#38bdf8' : undefined,
                    color: buildTool === t.id ? '#38bdf8' : undefined,
                  }}
                  onClick={() => setBuildTool(t.id)}
                >
                  {t.label}
                </button>
              ))}

              {buildTool === 'floor' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {FLOOR_MATERIALS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="btn btn-secondary"
                      style={{
                        fontSize: '10px',
                        padding: '2px 7px',
                        borderColor: selectedFloorId === m.id ? '#22c55e' : undefined,
                      }}
                      onClick={() => setSelectedFloorId(m.id)}
                    >
                      <span
                        style={{
                          display: 'inline-block',
                          width: '8px',
                          height: '8px',
                          borderRadius: '2px',
                          background: m.swatch,
                          marginRight: '4px',
                        }}
                      />
                      {m.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ fontSize: '10px', padding: '2px 8px' }}
                    onClick={() => {
                      const room = worldMap.getRoomAt(playerRef.current.x, playerRef.current.y);
                      if (!room) return;
                      const updates = buildRoomFloorOverrides(worldMap, room.id, selectedFloorId);
                      setWorldTiles(updates);
                      setLayoutNotice(`Loseta aplicada a toda la sala: ${room.name}`);
                    }}
                  >
                    Aplicar a sala actual
                  </button>
                </div>
              )}

              {buildTool === 'wall' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {WALL_MATERIALS.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className="btn btn-secondary"
                      style={{
                        fontSize: '10px',
                        padding: '2px 7px',
                        borderColor: selectedWallId === w.id ? '#22c55e' : undefined,
                      }}
                      onClick={() => setSelectedWallId(w.id)}
                    >
                      {w.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{
                      fontSize: '10px',
                      padding: '2px 7px',
                      borderColor: selectedWallId === 18 ? '#22c55e' : undefined,
                    }}
                    onClick={() => setSelectedWallId(18)}
                  >
                    Abrir Puerta / Quitar Muro
                  </button>
                </div>
              )}

              {buildTool === 'place' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {PLACEABLE_CATALOG.map((p) => (
                    <button
                      key={p.prefabId}
                      type="button"
                      className="btn btn-secondary"
                      style={{
                        fontSize: '10px',
                        padding: '2px 7px',
                        borderColor: selectedPrefabId === p.prefabId ? '#22c55e' : undefined,
                      }}
                      onClick={() => setSelectedPrefabId(p.prefabId)}
                    >
                      + {p.label}
                    </button>
                  ))}
                </div>
              )}

              {buildTool === 'move' && selObj && upgradeSpec && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: '10px', padding: '3px 8px' }}
                  onClick={() => {
                    const res = upgradeWorldObject(selObj.id, 0);
                    setLayoutNotice(res.message);
                  }}
                >
                  Mejorar a {upgradeSpec.title}
                </button>
              )}
              {buildTool === 'move' && selObj && selObj.id.startsWith('custom-') && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '10px', padding: '3px 8px', color: '#f87171' }}
                  onClick={() => {
                    removeWorldCustomObject(selObj.id);
                    setSelectedObjectId(null);
                    setLayoutNotice(`${selObj.id} eliminado`);
                  }}
                >
                  Quitar objeto
                </button>
              )}
              <span style={{ color: '#93a099' }}>{layoutNotice ?? 'Edita pisos, paredes o muebles'}</span>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '10px', padding: '3px 8px' }}
                onClick={() => {
                  const payload = worldMap.objects.map((o) => ({
                    id: o.id,
                    prefabId: o.prefabId,
                    x: o.x,
                    y: o.y,
                    tier: o.tier,
                  }));
                  void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
                  setLayoutNotice('Layout JSON copiado al portapapeles');
                }}
              >
                Copiar Layout JSON
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '10px', padding: '3px 8px' }}
                onClick={() => {
                  setLayoutMode(false);
                  setSelectedObjectId(null);
                }}
              >
                [Esc] Terminar
              </button>
            </div>
          );
        })()}

        {/* Classic RPG / Pokémon Dialogue Overlay (Large & High-Contrast) */}
        {activeDialogue && (
          <div
            style={{
              position: 'absolute',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(860px, 94vw)',
              bottom: '20px',
              borderRadius: '14px',
              background: 'linear-gradient(180deg, #1b2220 0%, #121615 100%)',
              border: '2px solid #38bdf8',
              boxShadow: '0 22px 50px rgba(0,0,0,0.78)',
              padding: '18px 22px',
              zIndex: 20,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    background: activeDialogue.npc.color,
                    color: '#0e100f',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '18px',
                  }}
                >
                  {activeDialogue.npc.initial}
                </span>
                <strong style={{ fontSize: '17px', color: '#ffffff' }}>{activeDialogue.npc.name}</strong>
                <span
                  className="mono"
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '5px',
                    color: activeDialogue.npc.color,
                    background: activeDialogue.npc.badgeBg,
                    border: `1px solid ${activeDialogue.npc.badgeBorder}`,
                  }}
                >
                  {activeDialogue.npc.role}
                </span>
              </div>
              <span className="mono" style={{ fontSize: '12px', color: '#cbd5e1' }}>
                {activeDialogue.idx + 1}/{activeDialogue.npc.dialogues.length}
              </span>
            </div>

            <p style={{ margin: '0 0 14px 52px', fontSize: '17px', lineHeight: 1.6, color: '#f8fafc', fontWeight: 500 }}>
              &quot;{activeDialogue.npc.currentDialogue()}&quot;
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid #2e3532', paddingTop: '10px' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ fontSize: '13px', padding: '6px 14px' }}
                onClick={triggerInteract}
              >
                [E] Siguiente ▸
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '13px', padding: '6px 14px' }}
                onClick={() => setActiveDialogue(null)}
              >
                [Esc] Cerrar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Mesa de Ensamblado */}
      {activeModal?.kind === 'workbench' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2,6,23,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 70,
            padding: '20px',
          }}
        >
          <div
            style={{
              width: 'min(980px, 95vw)',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#111621',
              border: '1px solid #334155',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px' }}>Mantenimiento · Mesa de Ensamblado</strong>
              <button type="button" className="btn btn-secondary" onClick={() => setActiveModal(null)}>
                Cerrar (Esc)
              </button>
            </div>
            {notice && (
              <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`}>{notice.text}</div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong style={{ fontSize: '12px' }}>Gabinetes en Almacén</strong>
                {chassisAssets.map((c) => (
                  <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', padding: '6px', borderRadius: '6px', background: '#1e293b' }}>
                    <span className="mono">{c.name}</span>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: '10px', padding: '2px 8px' }}
                      onClick={async () => {
                        const res = await startWorkbenchBuild(c.id);
                        setNotice({ ok: res.ok, text: res.message });
                      }}
                    >
                      + Armar
                    </button>
                  </div>
                ))}
                {workbenchBuilds.length > 0 && (
                  <>
                    <strong style={{ fontSize: '12px' }}>Equipos en Mesa</strong>
                    {workbenchBuilds.map((wb) => (
                      <button
                        key={wb.id}
                        type="button"
                        className={`btn ${activeWb?.id === wb.id ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ justifyContent: 'space-between', fontSize: '11px' }}
                        onClick={() => setSelectedWbId(wb.id)}
                      >
                        <span>{wb.name}</span>
                        <span>${wb.total_cost}</span>
                      </button>
                    ))}
                  </>
                )}
                {activeWb && modularComponentAssets.length > 0 && (
                  <>
                    <strong style={{ fontSize: '12px' }}>Instalar Piezas</strong>
                    {modularComponentAssets.map((a) => (
                      <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', padding: '4px 6px', borderRadius: '6px', background: '#1e293b' }}>
                        <span className="mono">[{a.category}] {a.name}</span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: '10px', padding: '2px 8px' }}
                          onClick={async () => {
                            const res = await installComponentOnWorkbench(a.id, activeWb.id);
                            setNotice({ ok: res.ok, text: res.message });
                          }}
                        >
                          Instalar
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </div>
              {activeWb && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <ServerAssemblyCanvas
                    title={activeWb.name}
                    targetType={activeWb.target_type}
                    build={activeWb.build}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {activeWb.build.motherboard && (
                        <button type="button" className="btn btn-secondary" style={{ fontSize: '10px' }} onClick={() => void removeComponentFromWorkbench(activeWb.id, 'motherboard')}>Quitar PCB</button>
                      )}
                      {activeWb.build.cpu && (
                        <button type="button" className="btn btn-secondary" style={{ fontSize: '10px' }} onClick={() => void removeComponentFromWorkbench(activeWb.id, 'cpu')}>Quitar CPU</button>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setCarryingWorkbenchId(activeWb.id);
                        setActiveModal(null);
                      }}
                    >
                      Llevar en manos hacia Rack
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Sala de Servidores / Racks */}
      {activeModal?.kind === 'racks' && (() => {
        const rackId = activeModal.rackId;
        const rack = racks.find((r) => r.id === rackId) ?? racks[0];
        const rackNodes = nodes.filter(
          (n) => (n.rackId ?? 'rack-01') === (rack?.id ?? 'rack-01') && typeof n.rackU === 'number',
        );
        const freeUs = Array.from({ length: 12 }, (_, i) => i + 1).filter(
          (u) => !rackNodes.some((n) => n.rackU === u),
        );
        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(2,6,23,0.82)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 70,
              padding: '20px',
            }}
          >
            <div
              style={{
                width: 'min(960px, 95vw)',
                maxHeight: '90vh',
                overflowY: 'auto',
                background: '#111621',
                border: '1px solid #334155',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {activeModal.view === 'interior' && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '11px', padding: '3px 8px' }}
                      onClick={() => setActiveModal({ kind: 'racks', rackId, view: 'grid' })}
                    >
                      ← Racks
                    </button>
                  )}
                  <strong className="mono">
                    {activeModal.view === 'grid' ? `Sala de Servidores · Racks (${racks.length})` : rack?.name}
                  </strong>
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => setActiveModal(null)}>
                  Cerrar (Esc)
                </button>
              </div>
              {notice && (
                <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`}>{notice.text}</div>
              )}

              {activeModal.view === 'grid' ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: '11px' }}
                      onClick={async () => {
                        const rAsset = rackAssetsInStock[0];
                        if (!rAsset) {
                          setNotice({ ok: false, text: 'No hay Racks en almacén.' });
                          return;
                        }
                        const res = await addRackFromAsset(rAsset.id);
                        setNotice({ ok: res.ok, text: res.message });
                      }}
                    >
                      + Agregar Rack ({rackAssetsInStock.length} disp)
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                    {racks.map((r) => {
                      const inRack = nodes.filter((n) => (n.rackId ?? 'rack-01') === r.id && typeof n.rackU === 'number');
                      return (
                        <div key={r.id} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #334155', background: '#1a1f29', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <strong className="mono" style={{ fontSize: '12px' }}>{r.name}</strong>
                            <span className="mono muted-text" style={{ fontSize: '11px' }}>{inRack.length}/12U</span>
                          </div>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ flex: 1, fontSize: '11px' }}
                              onClick={() => setActiveModal({ kind: 'racks', rackId: r.id, view: 'interior' })}
                            >
                              Entrar →
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ fontSize: '11px' }}
                              onClick={async () => {
                                const res = await removeRack(r.id);
                                setNotice({ ok: res.ok, text: res.message });
                              }}
                            >
                              Retirar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  {carryingWb && carryingWb.target_type === 'SERVER' && freeUs.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'flex-end' }}>
                      <select
                        value={freeUs.includes(deployU) ? deployU : freeUs[0]}
                        onChange={(e) => setDeployU(Number(e.target.value))}
                        style={{ fontSize: '11px', padding: '4px 6px' }}
                      >
                        {freeUs.map((u) => (
                          <option key={u} value={u}>U{u}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ fontSize: '11px' }}
                        onClick={async () => {
                          const targetU = freeUs.includes(deployU) ? deployU : freeUs[0]!;
                          const res = await deployWorkbenchToNetwork(carryingWb.id, rack?.id ?? 'rack-01', targetU);
                          setNotice({ ok: res.ok, text: res.message });
                        }}
                      >
                        Montar {carryingWb.name} aquí
                      </button>
                    </div>
                  )}
                  <RackVisualizer
                    currentRackId={rack?.id ?? 'rack-01'}
                    allRacks={racks}
                    allNodes={nodes}
                    rackNodes={rackNodes}
                    links={links}
                    selectedNodeId={selectedRackNodeId}
                    onSelectNode={(id) => setSelectedRackNodeId(id)}
                    onSelectEmptySlot={(u) => {
                      setDeployU(u);
                      setActiveModal({ kind: 'workbench' });
                    }}
                    onTogglePower={async (node, hasPdu) => {
                      const isOn = node.status !== 'OFFLINE' || Boolean(node.bios?.power_on);
                      if (isOn) {
                        const res = await powerOffNode(node.id);
                        setNotice({ ok: res.ok, text: res.message });
                      } else if (!hasPdu) {
                        setNotice({ ok: false, text: `${node.id} sin AC. Conecta PSU a PDU en Vista Trasera.` });
                      } else if (node.hardwareBuild) {
                        const res = await powerOnNodeBios(node.id);
                        setNotice({ ok: res.ok, text: res.message });
                      }
                    }}
                    onConnectNetNodes={async (fromId, toId) => {
                      const cable = cableAssets[0];
                      if (!cable) {
                        setNotice({ ok: false, text: 'Sin cables en almacén.' });
                        return;
                      }
                      const res = await connectCableAsset(cable.id, fromId, toId);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                    onDisconnectNetLink={async (linkId) => {
                      const res = await disconnectLink(linkId);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                    vgaConnectedNodeId={vgaConnectedNodeId}
                    onVgaChange={setVgaConnectedNodeId}
                    pduConnectedIds={pduConnectedIds}
                    onPduChange={setPduConnectedIds}
                  />
                  {rackNodes.find((n) => n.id === selectedRackNodeId) && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ fontSize: '11px' }}
                        onClick={() => setMonitorNodeId(selectedRackNodeId)}
                      >
                        Abrir Monitor VGA/HDMI ({selectedRackNodeId})
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal: Cuadro de Red (Toma RJ45 de Pared) */}
      {activeModal?.kind === 'wall-jack' && (() => {
        const pc = nodes.find((n) => n.id === activeModal.nodeId);
        const sw = nodes.find((n) => n.type === 'SWITCH');
        const existingLink = links.find(
          (l) => l.from === activeModal.nodeId || l.to === activeModal.nodeId,
        );
        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(2,6,23,0.82)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 70,
              padding: '20px',
            }}
          >
            <div
              style={{
                width: 'min(480px, 92vw)',
                background: '#111621',
                border: '1px solid #334155',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong className="mono">{activeModal.label.replace('[E] ', '')}</strong>
                <button type="button" className="btn btn-secondary" onClick={() => setActiveModal(null)}>
                  Cerrar (Esc)
                </button>
              </div>
              {notice && (
                <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`}>{notice.text}</div>
              )}
              <div className="mono muted-text" style={{ fontSize: '12px' }}>
                Equipo de la sala: <strong style={{ color: '#f8fafc' }}>{pc?.name ?? activeModal.nodeId}</strong>
                <br />
                Patch hacia Switch de Sala de Servidores:{' '}
                <strong style={{ color: '#38bdf8' }}>{sw?.name ?? 'Switch'}</strong>
              </div>
              {existingLink ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px', borderRadius: '8px', border: '1px solid rgba(34,197,94,0.4)', background: 'rgba(34,197,94,0.1)' }}>
                  <span className="mono" style={{ fontSize: '12px', color: '#4ade80' }}>
                    CONECTADO ({existingLink.bandwidthMbps} Mbps)
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '11px' }}
                    onClick={async () => {
                      const res = await disconnectLink(existingLink.id);
                      setNotice({ ok: res.ok, text: res.message });
                    }}
                  >
                    Desconectar Cable
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const cable = cableAssets[0];
                    if (!cable) {
                      setNotice({ ok: false, text: 'Sin cables en almacén. Compra uno en la Tienda.' });
                      return;
                    }
                    if (!sw) {
                      setNotice({ ok: false, text: 'No hay ningún Switch en la Sala de Servidores.' });
                      return;
                    }
                    const res = await connectCableAsset(cable.id, activeModal.nodeId, sw.id);
                    setNotice({ ok: res.ok, text: res.message });
                  }}
                >
                  Conectar PC al Cuadro de Red (Cat6)
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {monitorNodeId && nodes.find((n) => n.id === monitorNodeId) && (
        <SimulatedMonitor
          node={nodes.find((n) => n.id === monitorNodeId)!}
          osIsos={osIsos}
          onPowerOn={powerOnNodeBios}
          onMountIso={mountIsoOnNode}
          onInstallOs={installOsOnNode}
          onOpenTerminal={(id) => {
            setMonitorNodeId(null);
            setActiveModal(null);
            setAppMode('os');
            openTerminalForNode(id);
          }}
          onClose={() => setMonitorNodeId(null)}
        />
      )}
    </div>
  );
}
