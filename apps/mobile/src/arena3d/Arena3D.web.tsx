import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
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
 * Web Three.js wrapper rendering directly to an HTML5 WebGL <canvas> with
 * WASD / Arrow key support alongside the on-screen touch VirtualThumbstick.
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
  const hostRef = useRef<HTMLElement | null>(null);
  const sceneRef = useRef<FacilityScene3D | null>(null);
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
    const container = hostRef.current as unknown as HTMLElement | null;
    if (!container || typeof document === 'undefined') return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.borderRadius = '14px';
    container.appendChild(canvas);

    const width = container.clientWidth || 380;
    const height = container.clientHeight || 360;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);

    const controller = new FacilityScene3D(
      localPlayerId,
      localColor,
      initialRoom,
      width / Math.max(1, height)
    );
    sceneRef.current = controller;

    // Keyboard WASD / Arrow keys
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
    let lastTerminalId: string | null = null;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dtSec = (now - lastMs) / 1000;
      lastMs = now;

      const w = container.clientWidth || width;
      const h = container.clientHeight || height;
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) {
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
        props.localContained
      );
      renderer.render(controller.scene, controller.camera);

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
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controller.dispose();
      renderer.dispose();
      sceneRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [localPlayerId, localColor, initialRoom]);

  return <View ref={hostRef as never} style={styles.container} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 310,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#060A13',
  },
});
