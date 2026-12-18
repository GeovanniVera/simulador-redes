import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../store';
import { ServerAssemblyCanvas } from '../components/ServerAssemblyCanvas';
import { RackVisualizer } from '../components/RackVisualizer';
import { SimulatedMonitor } from '../components/SimulatedMonitor';
import {
  COMPANY_FLOORS,
  FLOOR_ORDER,
  createFloorMap,
  findWorkstationSlotByJackId,
  formatPatchPanelRoute,
  type FloorId,
} from './companyMap';
import { PlayerCharacter, type NpcCharacter } from './entities/Character';
import { WorldRenderer } from './render/WorldRenderer';
import { syncWorldObjects } from './services/WorldSyncService';
import type { Direction } from './sprites/SpriteRenderer';

export function CompanyWorld2D() {
  const nodes = useGameStore((s) => s.nodes);
  const links = useGameStore((s) => s.links);
  const racks = useGameStore((s) => s.racks);
  const assets = useGameStore((s) => s.assets);
  const workbenchBuilds = useGameStore((s) => s.workbenchBuilds);
  const osIsos = useGameStore((s) => s.osIsos);
  const worldIntroDone = useGameStore((s) => s.worldIntroDone);
  const currentFloor = useGameStore((s) => s.currentFloor);
  const worldPlayerPos = useGameStore((s) => s.worldPlayerPos);
  const carryingWorkbenchId = useGameStore((s) => s.carryingWorkbenchId);

  const setAppMode = useGameStore((s) => s.setAppMode);
  const setCurrentFloor = useGameStore((s) => s.setCurrentFloor);
  const enterEmployeePc = useGameStore((s) => s.enterEmployeePc);
  const openTerminalForNode = useGameStore((s) => s.openTerminalForNode);
  const setBrowserTab = useGameStore((s) => s.setBrowserTab);
  const openWindow = useGameStore((s) => s.openWindow);
  const setWorldIntroDone = useGameStore((s) => s.setWorldIntroDone);
  const setWorldPlayerPos = useGameStore((s) => s.setWorldPlayerPos);
  const setCarryingWorkbenchId = useGameStore((s) => s.setCarryingWorkbenchId);
  const logout = useGameStore((s) => s.logout);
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

  // OOP World Instances (Active Floor Map + Renderer + Player)
  const worldMap = useMemo(() => createFloorMap(currentFloor), [currentFloor]);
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
  const [slotWarnings, setSlotWarnings] = useState<string[]>([]);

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
    | { kind: 'wall-jack'; jackId: string; nodeId: string | null; label: string }
    | { kind: 'stairs' }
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

  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const l of links) {
      if (l.connected) {
        set.add(l.from);
        set.add(l.to);
      }
    }
    return set;
  }, [links]);

  // Keep latest reactive flags & active floor map in a ref so single-mount listeners never read stale state
  const stateRef = useRef({
    worldMap,
    currentFloor,
    worldIntroDone,
    focusMode,
    activeDialogue,
    activeModal,
    monitorNodeId,
    racks,
    connectedNodeIds,
  });
  stateRef.current = {
    worldMap,
    currentFloor,
    worldIntroDone,
    focusMode,
    activeDialogue,
    activeModal,
    monitorNodeId,
    racks,
    connectedNodeIds,
  };

  const changeFloor = (targetFloor: FloorId) => {
    const def = COMPANY_FLOORS[targetFloor];
    const arrival = def.stairsArrivalPos;
    const p = playerRef.current;
    setActiveDialogue(null);
    setActiveModal(null);
    setNotice(null);
    if (!stateRef.current.worldIntroDone) {
      setWorldIntroDone(true);
    }
    p.teleport(arrival.x, arrival.y, arrival.dir, stateRef.current.worldMap.tileSize);
    setWorldPlayerPos({ x: arrival.x, y: arrival.y, dir: arrival.dir });
    setCurrentFloor(targetFloor);
    const arrivalRoom =
      def.rooms.find(
        (r) =>
          arrival.x >= r.x1 &&
          arrival.x <= r.x2 &&
          arrival.y >= r.y1 &&
          arrival.y <= r.y2,
      )?.name ?? def.label;
    setHudRoom(arrivalRoom);
    setHudCoords({ x: arrival.x, y: arrival.y });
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

  // Synchronize dynamic infrastructure (racks, client PCs) onto fixed slots for the active floor
  useEffect(() => {
    const result = syncWorldObjects(worldMap, {
      floorId: currentFloor,
      racks,
      nodes,
    });
    setSlotWarnings(result.warnings);
    setHudRoom(worldMap.getRoomAt(playerRef.current.x, playerRef.current.y)?.name ?? COMPANY_FLOORS[currentFloor].label);
  }, [worldMap, currentFloor, racks, nodes]);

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
    const map = st.worldMap;
    if (p.tryMove(dir, (nx, ny) => map.isBlocked(nx, ny))) {
      setWorldPlayerPos({ x: p.x, y: p.y, dir: p.dir });
      setHudRoom(map.getRoomAt(p.x, p.y)?.name ?? COMPANY_FLOORS[st.currentFloor].label);
      setHudCoords({ x: p.x, y: p.y });
    }
  };

  const triggerInteract = () => {
    const st = stateRef.current;
    const p = playerRef.current;
    const map = st.worldMap;

    if (!st.worldIntroDone) {
      p.teleport(10, 3, 'up', map.tileSize);
      setWorldPlayerPos({ x: 10, y: 3, dir: 'up' });
      setHudRoom(map.getRoomAt(10, 3)?.name ?? 'Oficina de TI');
      setHudCoords({ x: 10, y: 3 });
      setWorldIntroDone(true);
      return;
    }

    if (st.activeDialogue) {
      const nextIdx = st.activeDialogue.npc.advanceDialogue();
      setActiveDialogue({ npc: st.activeDialogue.npc, idx: nextIdx });
      return;
    }

    if (st.activeModal) return;

    const hit = map.getTargetInFront(p.x, p.y, p.dir);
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
    } else if (obj.kind === 'stairs') {
      setActiveModal({ kind: 'stairs' });
    } else if (obj.kind === 'rack') {
      const matchedRack = obj.targetId
        ? st.racks.find((r) => r.id === obj.targetId)
        : undefined;
      if (matchedRack) {
        setActiveModal({ kind: 'racks', rackId: matchedRack.id, view: 'interior' });
      } else {
        setActiveModal({ kind: 'racks', rackId: st.racks[0]?.id ?? 'rack-01', view: 'grid' });
      }
    } else if (obj.kind === 'wall-jack') {
      setActiveModal({
        kind: 'wall-jack',
        jackId: obj.id,
        nodeId: obj.targetId ?? null,
        label: obj.label,
      });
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
        setActiveDialogue(null);
        setActiveModal(null);
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        if (st.activeModal || st.monitorNodeId || st.activeDialogue) return;
        const p = playerRef.current;
        const hit = st.worldMap.getTargetInFront(p.x, p.y, p.dir);
        if (hit?.kind === 'object' && hit.target.kind === 'employee-pc' && hit.target.targetId) {
          const jackObj = st.worldMap.objects.find(
            (o) =>
              o.interactable?.kind === 'wall-jack' &&
              o.interactable.targetId === hit.target.targetId,
          );
          if (jackObj?.interactable) {
            e.preventDefault();
            setNotice(null);
            setActiveModal({
              kind: 'wall-jack',
              jackId: jackObj.id,
              nodeId: jackObj.interactable.targetId ?? null,
              label: jackObj.interactable.label,
            });
            return;
          }
        }
      }
      if (e.key === 'e' || e.key === 'E' || e.key === 'Enter' || e.key === ' ') {
        if (st.activeModal || st.monitorNodeId) return;
        e.preventDefault();
        triggerInteract();
        return;
      }
      const dir = keyToDir[e.key];
      if (dir) {
        if (st.activeModal || st.monitorNodeId || st.activeDialogue) return;
        e.preventDefault();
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
          connectedNodeIds: st.connectedNodeIds,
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '13px', fontWeight: 700 }}>NetPulse · Empresa 2D</span>
          <span
            className="mono"
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: '6px',
              background: 'rgba(255,42,77,0.14)',
              color: '#F38BA8',
              border: '1px solid rgba(255,42,77,0.4)',
            }}
          >
            {COMPANY_FLOORS[currentFloor].label}
          </span>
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
          {slotWarnings.length > 0 && (
            <span
              className="badge badge--error mono"
              style={{ fontSize: '11px' }}
              title={slotWarnings.join('\n')}
            >
              {slotWarnings[0]}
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
            style={{ fontSize: '10px', padding: '2px 8px' }}
            onClick={() => setFocusMode((m) => (m === 'scene' ? 'overview' : 'scene'))}
          >
            {focusMode === 'scene' ? 'Vista: Foco Escena' : 'Vista: Mapa Completo'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ fontSize: '10px', padding: '2px 8px' }}
            title="Guardar y volver al Menú Principal"
            onClick={() => void logout()}
          >
            Menú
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
          onClick={(e) => {
            if (activeDialogue || activeModal) return;
            const pos = getTileFromPointer(e.clientX, e.clientY);
            if (!pos) return;
            const clickedObj = worldMap.getObjectAt(pos.tx, pos.ty);
            if (clickedObj?.interactable?.kind === 'wall-jack') {
              const p = playerRef.current;
              const playerRoom = worldMap.getRoomAt(p.x, p.y)?.id;
              const objRoom = worldMap.getRoomAt(pos.tx, pos.ty)?.id;
              const dist = Math.max(Math.abs(p.x - pos.tx), Math.abs(p.y - pos.ty));
              if (playerRoom && playerRoom === objRoom && dist <= 2) {
                setNotice(null);
                setActiveModal({
                  kind: 'wall-jack',
                  jackId: clickedObj.id,
                  nodeId: clickedObj.interactable.targetId ?? null,
                  label: clickedObj.interactable.label,
                });
                return;
              }
            }
            const hit = worldMap.getTargetInFront(
              playerRef.current.x,
              playerRef.current.y,
              playerRef.current.dir,
            );
            if (!hit) return;
            if (hit.kind === 'npc' && hit.target.x === pos.tx && hit.target.y === pos.ty) {
              triggerInteract();
            } else if (hit.kind === 'object') {
              if (clickedObj?.id === hit.target.id || (hit.target.x === pos.tx && hit.target.y === pos.ty)) {
                triggerInteract();
              }
            }
          }}
          style={{ width: '100%', height: '100%', display: 'block', cursor: 'pointer', imageRendering: 'crisp-edges' }}
        />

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

      {/* Modal: Panel de Elevador */}
      {activeModal?.kind === 'stairs' && (() => {
        const floorMeta: Record<FloorId, { code: string; title: string; subtitle: string }> = {
          'floor-2': {
            code: 'P2',
            title: 'Piso 2',
            subtitle: 'IDF-2 · Dev/QA · RH · Finanzas',
          },
          'main-company': {
            code: 'PB',
            title: 'Planta Baja',
            subtitle: 'MDF · TI · Juntas · Recepción · Ventas',
          },
          basement: {
            code: 'B1',
            title: 'Sótano',
            subtitle: 'Acometida ISP · Energía · Lab · Bodega',
          },
        };
        const currentMeta = floorMeta[currentFloor];
        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveModal(null);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(6, 8, 7, 0.82)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 70,
              padding: '20px',
            }}
          >
            {/* Brushed dark metal elevator faceplate */}
            <div
              style={{
                width: 'min(330px, 92vw)',
                background: 'linear-gradient(180deg, #212524 0%, #151817 100%)',
                border: '1px solid #353c39',
                borderRadius: '14px',
                boxShadow: '0 26px 64px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255,255,255,0.06)',
                overflow: 'hidden',
              }}
            >
              {/* Top plate header */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 16px',
                  borderBottom: '1px solid #2b312f',
                  background: '#121514',
                }}
              >
                <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background: '#FF2A4D',
                      boxShadow: '0 0 8px #FF2A4D',
                    }}
                  />
                  <strong style={{ fontSize: '12.5px', letterSpacing: '0.12em', color: '#f5f7f6' }}>
                    ELEVADOR
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="mono"
                  style={{
                    background: 'transparent',
                    border: '1px solid #2f3633',
                    borderRadius: '6px',
                    color: '#9ca8a1',
                    fontSize: '11px',
                    padding: '3px 8px',
                    cursor: 'pointer',
                  }}
                >
                  ESC
                </button>
              </div>

              <div style={{ padding: '18px 20px 22px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* LED Floor Indicator Screen */}
                <div
                  className="mono"
                  style={{
                    padding: '12px 14px',
                    borderRadius: '8px',
                    background: '#080a09',
                    border: '1px solid #2b312f',
                    boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.85)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '9.5px',
                        color: '#6e7a73',
                        textTransform: 'uppercase',
                        letterSpacing: '0.14em',
                      }}
                    >
                      Piso Actual
                    </div>
                    <div style={{ fontSize: '12px', color: '#cbd5d0', marginTop: '3px' }}>
                      {currentMeta.title}
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: '30px',
                      fontWeight: 800,
                      letterSpacing: '0.06em',
                      color: '#FF2A4D',
                      textShadow: '0 0 14px rgba(255, 42, 77, 0.55)',
                      lineHeight: 1,
                    }}
                  >
                    {currentMeta.code}
                  </div>
                </div>

                {/* Tactile Circular Elevator Buttons (top-to-bottom: P2 -> PB -> B1) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {([...FLOOR_ORDER].reverse() as FloorId[]).map((fId) => {
                    const meta = floorMeta[fId];
                    const isCurrent = currentFloor === fId;
                    return (
                      <button
                        key={fId}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => changeFloor(fId)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '14px',
                          padding: '8px 12px',
                          borderRadius: '10px',
                          border: isCurrent
                            ? '1px solid rgba(255, 42, 77, 0.45)'
                            : '1px solid #2a302e',
                          background: isCurrent ? 'rgba(255, 42, 77, 0.08)' : '#171a19',
                          cursor: isCurrent ? 'default' : 'pointer',
                          textAlign: 'left',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {/* Circular Metallic Button */}
                        <span
                          className="mono"
                          style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '50%',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '15px',
                            fontWeight: 800,
                            letterSpacing: '0.03em',
                            color: isCurrent ? '#ffffff' : '#e6ece9',
                            background: isCurrent
                              ? 'radial-gradient(circle at 35% 30%, #3a1a22 0%, #1c1013 100%)'
                              : 'radial-gradient(circle at 35% 30%, #2c3230 0%, #171a19 100%)',
                            border: isCurrent ? '2.5px solid #FF2A4D' : '2px solid #48524e',
                            boxShadow: isCurrent
                              ? '0 0 16px rgba(255, 42, 77, 0.6), inset 0 0 8px rgba(255, 42, 77, 0.35)'
                              : '0 4px 10px rgba(0, 0, 0, 0.55), inset 0 1px 2px rgba(255, 255, 255, 0.1)',
                          }}
                        >
                          {meta.code}
                        </span>

                        {/* Floor Info */}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            className="mono"
                            style={{
                              fontSize: '13px',
                              fontWeight: 700,
                              color: isCurrent ? '#F38BA8' : '#f5f7f6',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <span>{meta.title}</span>
                            {isCurrent && (
                              <span
                                style={{
                                  fontSize: '9.5px',
                                  color: '#FF2A4D',
                                  letterSpacing: '0.08em',
                                }}
                              >
                                ● ACTUAL
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              color: '#88948d',
                              marginTop: '2px',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {meta.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
        const nodeId = activeModal.nodeId;
        const pc = nodeId ? nodes.find((n) => n.id === nodeId) : undefined;
        const slotInfo = findWorkstationSlotByJackId(activeModal.jackId);
        const slot = slotInfo?.slot ?? null;
        const sw =
          (slot ? nodes.find((n) => n.id === slot.switchNodeId) : undefined) ??
          nodes.find((n) => n.id === 'sw-acc-01') ??
          nodes.find((n) => n.type === 'SWITCH');
        const patchRoute = slot
          ? formatPatchPanelRoute(slot)
          : `Patch Panel → ${sw?.name ?? 'SW-ACC-01'}`;
        const existingLink = nodeId
          ? links.find((l) => l.connected && (l.from === nodeId || l.to === nodeId))
          : undefined;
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
                width: 'min(520px, 92vw)',
                background: '#111621',
                border: '1px solid #334155',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong className="mono">{activeModal.label.replace('[E] ', '')}</strong>
                <button type="button" className="btn btn-secondary" onClick={() => setActiveModal(null)}>
                  Cerrar (Esc)
                </button>
              </div>
              {notice && (
                <div className={`badge ${notice.ok ? 'badge--ok' : 'badge--error'}`}>{notice.text}</div>
              )}
              <div
                className="mono"
                style={{
                  fontSize: '11.5px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #263143',
                  background: '#0c111b',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                }}
              >
                <div style={{ color: '#94a3b8' }}>
                  Ruta física:{' '}
                  <strong style={{ color: '#38bdf8' }}>{patchRoute}</strong>
                </div>
                {slot && (
                  <div style={{ color: '#94a3b8' }}>
                    Segmento:{' '}
                    <strong style={{ color: '#F38BA8' }}>{slot.vlanName}</strong> ·{' '}
                    <span>{slot.departmentLabel}</span>
                  </div>
                )}
                <div style={{ color: '#94a3b8' }}>
                  Equipo asignado:{' '}
                  <strong style={{ color: '#f8fafc' }}>
                    {nodeId ? (pc?.name ?? nodeId) : 'Sin equipo en este slot'}
                  </strong>
                </div>
              </div>
              {!nodeId ? (
                <div
                  className="mono muted-text"
                  style={{
                    fontSize: '12px',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid #334155',
                    background: '#1a1f29',
                  }}
                >
                  Puerto RJ45 disponible en pared. Todavía no hay una estación PC instalada en este slot.
                </div>
              ) : (
                <>
                  {existingLink ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px', borderRadius: '8px', border: '1px solid rgba(34,197,94,0.4)', background: 'rgba(34,197,94,0.1)' }}>
                      <span className="mono" style={{ fontSize: '12px', color: '#4ade80' }}>
                        UP · CONECTADO ({existingLink.bandwidthMbps} Mbps)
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
                          setNotice({ ok: false, text: 'No se encontró el Switch de acceso asignado a este piso.' });
                          return;
                        }
                        const res = await connectCableAsset(cable.id, nodeId, sw.id);
                        setNotice({ ok: res.ok, text: res.message });
                      }}
                    >
                      Conectar Cable Cat6 ({pc?.hostname ?? nodeId} ↔ {slot?.portLabel ?? 'Roseta'})
                    </button>
                  )}
                </>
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
