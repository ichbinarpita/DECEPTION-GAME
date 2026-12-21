import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as THREE from 'three';
import {
  ARENA_PHYSICS,
  type ArenaPlayerPosition,
  type CompanionPetId,
  type CosmeticHeadgearId,
  type DataShard3D,
  type MapId,
  type MissionTerminal3D,
  type RoomId,
  type VentLocation3D,
  type VisorTintId,
} from '@deception/shared';
import {
  FacilityScene3D,
  type CameraMode3D,
  type NextTaskIndicator,
  type ProjectedNameplate,
} from './FacilityScene3D';
import { NameplateOverlay } from './NameplateOverlay';
import type { GraphicsQuality } from '../store/settingsStore';
import { playFootstep } from '../utils/feedback';

export interface Arena3DProps {
  localPlayerId: string;
  localDisplayName?: string;
  localColor: string;
  localHeadgear?: CosmeticHeadgearId;
  localVisorTint?: VisorTintId;
  localPet?: CompanionPetId;
  graphicsQuality?: GraphicsQuality;
  reducedMotion?: boolean;
  pixelRatioCap?: number;
  showNameplates?: boolean;
  overheadEmotes?: Record<string, string>;
  onFpsSample?: (fps: number) => void;
  initialRoom: RoomId;
  mapId?: MapId;
  localContained: boolean;
  cameraMode?: CameraMode3D;
  fullScreen?: boolean;
  soundMuted?: boolean;
  assignedMissionIds?: string[];
  completedMissionIds?: string[];
  positions: ArenaPlayerPosition[];
  lockedRooms: RoomId[];
  blackoutActive: boolean;
  driftActive?: boolean;
  activeCctvRooms?: RoomId[];
  watchingCctvRoom?: RoomId | null;
  shards?: DataShard3D[];
  cutsceneActive?: boolean;
  cutsceneAccentColor?: string;
  containedPodTargetId?: string | null;
  moveVector: { dx: number; dz: number };
  onPositionSend: (p: { x: number; z: number; yaw: number; moving: boolean }) => void;
  onNearbyTerminalChange: (terminal: MissionTerminal3D | null) => void;
  onNextTaskChange?: (nextTask: NextTaskIndicator | null) => void;
  onLocalPositionChange?: (pos: { x: number; z: number }) => void;
  onProximityChange?: (prox: {
    nearEmergencyButton: boolean;
    nearCctvConsole: boolean;
    nearTechDesk: boolean;
    nearbyVent: VentLocation3D | null;
    nearbyShard: DataShard3D | null;
  }) => void;
}

/**
 * Web Three.js wrapper rendering directly to an HTML5 WebGL <canvas> with
 * WASD / Arrow keys, floating RN nameplates, particles, and footstep audio.
 */
export function Arena3D({
  localPlayerId,
  localDisplayName = 'You',
  localColor,
  localHeadgear = 'NONE',
  localVisorTint = 'CYAN',
  localPet = 'NONE',
  graphicsQuality = 'BALANCED',
  reducedMotion = false,
  pixelRatioCap = 1.5,
  showNameplates = true,
  overheadEmotes = {},
  onFpsSample,
  initialRoom,
  mapId = 'LAST_FACILITY',
  localContained,
  cameraMode = 'CLOSE',
  fullScreen = false,
  soundMuted = false,
  assignedMissionIds = [],
  completedMissionIds = [],
  positions,
  lockedRooms,
  blackoutActive,
  driftActive = false,
  activeCctvRooms = [],
  watchingCctvRoom = null,
  shards = [],
  cutsceneActive = false,
  cutsceneAccentColor = '#22D3EE',
  containedPodTargetId = null,
  moveVector,
  onPositionSend,
  onNearbyTerminalChange,
  onNextTaskChange,
  onLocalPositionChange,
  onProximityChange,
}: Arena3DProps) {
  const hostRef = useRef<HTMLElement | null>(null);
  const sceneRef = useRef<FacilityScene3D | null>(null);
  const [nameplates, setNameplates] = useState<ProjectedNameplate[]>([]);

  useEffect(() => {
    sceneRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    sceneRef.current?.setActiveCctvRooms(activeCctvRooms);
  }, [activeCctvRooms]);

  useEffect(() => {
    sceneRef.current?.setWatchingCctvRoom(watchingCctvRoom);
  }, [watchingCctvRoom]);

  useEffect(() => {
    sceneRef.current?.syncShards(shards);
  }, [shards]);

  useEffect(() => {
    sceneRef.current?.setCutsceneState(cutsceneActive, cutsceneAccentColor);
  }, [cutsceneActive, cutsceneAccentColor]);

  useEffect(() => {
    sceneRef.current?.setContainmentPodTarget(containedPodTargetId);
  }, [containedPodTargetId]);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  useEffect(() => {
    sceneRef.current?.setGraphicsQuality(graphicsQuality);
    if (rendererRef.current) {
      rendererRef.current.shadowMap.enabled = graphicsQuality !== 'PERFORMANCE';
      rendererRef.current.shadowMap.needsUpdate = true;
    }
  }, [graphicsQuality]);

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  const latestPropsRef = useRef({
    moveVector,
    lockedRooms,
    blackoutActive,
    driftActive,
    localContained,
    soundMuted,
    assignedMissionIds,
    completedMissionIds,
    onPositionSend,
    onNearbyTerminalChange,
    onNextTaskChange,
    onLocalPositionChange,
    onProximityChange,
  });
  latestPropsRef.current = {
    moveVector,
    lockedRooms,
    blackoutActive,
    driftActive,
    localContained,
    soundMuted,
    assignedMissionIds,
    completedMissionIds,
    onPositionSend,
    onNearbyTerminalChange,
    onNextTaskChange,
    onLocalPositionChange,
    onProximityChange,
  };

  useEffect(() => {
    sceneRef.current?.syncRemotePositions(positions);
  }, [positions]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || typeof document === 'undefined') return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.borderRadius = fullScreen ? '0px' : '14px';
    container.appendChild(canvas);

    const width = container.clientWidth || 380;
    const height = container.clientHeight || 360;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = graphicsQuality !== 'PERFORMANCE';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    const controller = new FacilityScene3D(
      localPlayerId,
      localColor,
      initialRoom,
      width / Math.max(1, height),
      localDisplayName,
      mapId,
      localHeadgear,
      localVisorTint,
      localPet,
      graphicsQuality,
      reducedMotion
    );
    sceneRef.current = controller;

    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      keys.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let rafId = 0;
    let lastMs = performance.now();
    let lastSendMs = 0;
    let lastUiMs = 0;
    let frameCount = 0;
    let fpsTimerMs = performance.now();
    let lastTerminalId: string | null = null;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dtSec = (now - lastMs) / 1000;
      lastMs = now;

      const w = container.clientWidth || width;
      const h = container.clientHeight || height;
      const dpr = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        renderer.setSize(w, h, false);
        controller.resize(w, h);
      }

      const props = latestPropsRef.current;
      let dx = props.moveVector.dx;
      let dz = props.moveVector.dz;
      if (keys.has('w') || keys.has('arrowup')) dz -= 1;
      if (keys.has('s') || keys.has('arrowdown')) dz += 1;
      if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
      if (keys.has('d') || keys.has('arrowright')) dx += 1;

      const result = controller.step(
        dtSec,
        { dx, dz },
        new Set(props.lockedRooms),
        props.blackoutActive,
        props.localContained,
        props.assignedMissionIds,
        props.driftActive,
        props.completedMissionIds
      );
      renderer.render(controller.scene, controller.camera);
      frameCount += 1;
      if (now - fpsTimerMs >= 1000) {
        onFpsSample?.(Math.round((frameCount * 1000) / (now - fpsTimerMs)));
        frameCount = 0;
        fpsTimerMs = now;
      }

      if (result.moving && !props.localContained) {
        playFootstep(props.soundMuted);
      }

      const tId = result.nearbyTerminal?.missionId ?? null;
      if (tId !== lastTerminalId) {
        lastTerminalId = tId;
        props.onNearbyTerminalChange(result.nearbyTerminal);
      }

      // Throttled floating nameplate & compass updates (~20Hz) for zero React jitter
      if (now - lastUiMs >= 50) {
        lastUiMs = now;
        setNameplates(controller.getProjectedNameplates(w, h));
        props.onNextTaskChange?.(result.nextTask);
        props.onLocalPositionChange?.({ x: result.x, z: result.z });
        props.onProximityChange?.({
          nearEmergencyButton: result.nearEmergencyButton,
          nearCctvConsole: result.nearCctvConsole,
          nearTechDesk: result.nearTechDesk,
          nearbyVent: result.nearbyVent,
          nearbyShard: result.nearbyShard,
        });
      }

      if (now - lastSendMs >= ARENA_PHYSICS.sendIntervalMs) {
        lastSendMs = now;
        props.onPositionSend({
          x: result.x,
          z: result.z,
          yaw: result.yaw,
          moving: result.moving,
        });
      }
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controller.dispose();
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [localPlayerId, localDisplayName, localColor, initialRoom, mapId, localHeadgear, localVisorTint, localPet, pixelRatioCap]);

  return (
    <View style={[styles.container, fullScreen && styles.fullScreen]}>
      <View ref={hostRef as never} style={styles.canvasHost} />
      {showNameplates && (
        <NameplateOverlay nameplates={nameplates} overheadEmotes={overheadEmotes} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    minHeight: 380,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#060A13',
  },
  fullScreen: {
    minHeight: 0,
    borderRadius: 0,
  },
  canvasHost: { flex: 1, width: '100%', height: '100%' },
});
