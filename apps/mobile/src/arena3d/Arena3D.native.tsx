import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import {
  ARENA_PHYSICS,
  type ArenaPlayerPosition,
  type MissionTerminal3D,
  type RoomId,
} from '@deception/shared';
import { FacilityScene3D } from './FacilityScene3D';

export interface Arena3DProps {
  localPlayerId: string;
  localColor: string;
  initialRoom: RoomId;
  localContained: boolean;
  positions: ArenaPlayerPosition[];
  lockedRooms: RoomId[];
  blackoutActive: boolean;
  moveVector: { dx: number; dz: number };
  onPositionSend: (p: { x: number; z: number; yaw: number; moving: boolean }) => void;
  onNearbyTerminalChange: (terminal: MissionTerminal3D | null) => void;
}

/**
 * Native Android/iOS Expo Go wrapper using expo-gl GLView + pure Three.js.
 * Applies a safe pixelStorei guard for Three.js compatibility inside Expo GL.
 */
export function Arena3D({
  localPlayerId,
  localColor,
  initialRoom,
  localContained,
  positions,
  lockedRooms,
  blackoutActive,
  moveVector,
  onPositionSend,
  onNearbyTerminalChange,
}: Arena3DProps) {
  const sceneRef = useRef<FacilityScene3D | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestPropsRef = useRef({
    moveVector,
    lockedRooms,
    blackoutActive,
    localContained,
    onPositionSend,
    onNearbyTerminalChange,
  });
  latestPropsRef.current = {
    moveVector,
    lockedRooms,
    blackoutActive,
    localContained,
    onPositionSend,
    onNearbyTerminalChange,
  };

  useEffect(() => {
    sceneRef.current?.syncRemotePositions(positions);
  }, [positions]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const handleContextCreate = (gl: ExpoWebGLRenderingContext) => {
    // Safe pixelStorei guard for Expo GL + Three.js
    const originalPixelStorei = gl.pixelStorei.bind(gl);
    gl.pixelStorei = (pname: number, param: number | boolean) => {
      if (pname === gl.UNPACK_FLIP_Y_WEBGL || pname === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) {
        originalPixelStorei(pname, param);
      }
    };

    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;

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
    renderer.setSize(width, height, false);

    const controller = new FacilityScene3D(
      localPlayerId,
      localColor,
      initialRoom,
      width / Math.max(1, height)
    );
    sceneRef.current = controller;

    let lastMs = Date.now();
    let lastSendMs = 0;
    let lastTerminalId: string | null = null;

    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      const now = Date.now();
      const dtSec = (now - lastMs) / 1000;
      lastMs = now;

      const props = latestPropsRef.current;
      const result = controller.step(
        dtSec,
        props.moveVector,
        new Set(props.lockedRooms),
        props.blackoutActive,
        props.localContained
      );

      renderer.render(controller.scene, controller.camera);
      gl.endFrameEXP();

      const tId = result.nearbyTerminal?.missionId ?? null;
      if (tId !== lastTerminalId) {
        lastTerminalId = tId;
        props.onNearbyTerminalChange(result.nearbyTerminal);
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
    loop();
  };

  return (
    <View style={styles.container}>
      <GLView style={styles.gl} onContextCreate={handleContextCreate} />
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
  gl: { flex: 1 },
});
