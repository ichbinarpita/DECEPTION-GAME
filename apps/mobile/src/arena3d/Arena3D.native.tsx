import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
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
 * Native Android/iOS Expo Go wrapper using expo-gl GLView + pure Three.js.
 * Uses 3D-to-2D projected RN nameplates (NO CanvasTexture) & safe pixelStorei guard.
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
  const sceneRef = useRef<FacilityScene3D | null>(null);
  const rafRef = useRef<number | null>(null);
  const sizeRef = useRef({ width: 380, height: 360 });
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
      try {
        rendererRef.current.shadowMap.enabled = graphicsQuality !== 'PERFORMANCE';
        rendererRef.current.shadowMap.needsUpdate = true;
      } catch {
        // Ignore shadow map toggle errors on unsupported native GL drivers
      }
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
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      sceneRef.current?.dispose();
      rendererRef.current?.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  const handleLayout = (e: LayoutChangeEvent) => {
    sizeRef.current = {
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    };
    if (sceneRef.current) {
      sceneRef.current.resize(sizeRef.current.width, sizeRef.current.height);
    }
  };

  const handleContextCreate = (gl: ExpoWebGLRenderingContext) => {
    try {
      const originalPixelStorei = gl.pixelStorei.bind(gl);
      gl.pixelStorei = (pname: number, param: number | boolean) => {
        if (pname === gl.UNPACK_FLIP_Y_WEBGL || pname === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) {
          originalPixelStorei(pname, param);
        }
      };

      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      if (width <= 0 || height <= 0) return;

      const fakeCanvas = {
        width,
        height,
        style: {},
        addEventListener: () => {},
        removeEventListener: () => {},
        clientWidth: width,
        clientHeight: height,
      } as unknown as HTMLCanvasElement;

      const renderer = new THREE.WebGLRenderer({
        canvas: fakeCanvas,
        context: gl as unknown as WebGLRenderingContext,
        antialias: true,
      });
      // On expo-gl, gl.drawingBufferWidth/Height are already in physical pixels; keep pixelRatio=1
      // so viewport never clips on high-DPI Android displays.
      void pixelRatioCap;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      try {
        renderer.shadowMap.enabled = graphicsQuality !== 'PERFORMANCE';
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      } catch {
        renderer.shadowMap.enabled = false;
      }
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

      let lastMs = Date.now();
      let lastSendMs = 0;
      let lastUiMs = 0;
      let lastTerminalId: string | null = null;

      const loop = () => {
        rafRef.current = requestAnimationFrame(loop);
        try {
          const now = Date.now();
          const dtSec = (now - lastMs) / 1000;
          lastMs = now;

          const props = latestPropsRef.current;
          const result = controller.step(
            dtSec,
            props.moveVector,
            new Set(props.lockedRooms),
            props.blackoutActive,
            props.localContained,
            props.assignedMissionIds,
            props.driftActive,
            props.completedMissionIds
          );

          renderer.render(controller.scene, controller.camera);
          gl.endFrameEXP();

          if (result.moving && !props.localContained) {
            playFootstep(props.soundMuted);
          }

          const tId = result.nearbyTerminal?.missionId ?? null;
          if (tId !== lastTerminalId) {
            lastTerminalId = tId;
            props.onNearbyTerminalChange(result.nearbyTerminal);
          }

          if (now - lastUiMs >= 60) {
            lastUiMs = now;
            const { width: vw, height: vh } = sizeRef.current;
            setNameplates(controller.getProjectedNameplates(vw, vh));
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
        } catch {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
      loop();
    } catch {
      // Prevent native GL init errors from crashing the app
    }
  };

  return (
    <View style={[styles.container, fullScreen && styles.fullScreen]} onLayout={handleLayout}>
      <GLView style={styles.gl} onContextCreate={handleContextCreate} />
      {showNameplates && (
        <NameplateOverlay nameplates={nameplates} overheadEmotes={overheadEmotes} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 310,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#060A13',
  },
  fullScreen: {
    minHeight: 0,
    borderRadius: 0,
  },
  gl: { flex: 1 },
});
