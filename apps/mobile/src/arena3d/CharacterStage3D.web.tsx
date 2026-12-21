import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import * as THREE from 'three';
import {
  CharacterStageScene3D,
  type DialogueStageState,
  type StageCharacterInput,
  type StageMode3D,
} from './CharacterStageScene3D';

export interface CharacterStage3DProps {
  mode: StageMode3D;
  height?: number;
  accentColor?: string;
  squad?: StageCharacterInput[];
  dialogue?: DialogueStageState;
  heroYawDelta?: number;
  heroPose?: 'IDLE' | 'VICTORY' | 'TALK' | 'SMUG' | 'ACCUSE' | 'DEFEND' | null;
}

export function CharacterStage3D({
  mode,
  height = 190,
  accentColor = '#2EC4B6',
  squad = [],
  dialogue,
  heroYawDelta = 0,
  heroPose = null,
}: CharacterStage3DProps) {
  const hostRef = useRef<HTMLElement | null>(null);
  const controllerRef = useRef<CharacterStageScene3D | null>(null);

  useEffect(() => {
    controllerRef.current?.setAccentColor(accentColor);
  }, [accentColor]);

  useEffect(() => {
    controllerRef.current?.setSquad(squad);
  }, [squad]);

  useEffect(() => {
    if (dialogue) {
      controllerRef.current?.setDialogue(dialogue);
    }
  }, [dialogue]);

  useEffect(() => {
    if (heroYawDelta !== 0) {
      controllerRef.current?.addHeroRotation(heroYawDelta);
    }
  }, [heroYawDelta]);

  useEffect(() => {
    controllerRef.current?.triggerHeroPose(heroPose);
  }, [heroPose]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || typeof document === 'undefined') return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const width = container.clientWidth || 360;
    const h = container.clientHeight || height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, h, false);

    const ctrl = new CharacterStageScene3D(mode, width / Math.max(1, h));
    ctrl.setAccentColor(accentColor);
    ctrl.setSquad(squad);
    if (dialogue) ctrl.setDialogue(dialogue);
    controllerRef.current = ctrl;

    let rafId = 0;
    let lastMs = performance.now();
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = (now - lastMs) / 1000;
      lastMs = now;
      const cw = container.clientWidth || width;
      const ch = container.clientHeight || h;
      const dpr = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
        renderer.setSize(cw, ch, false);
        ctrl.resize(cw, ch);
      }
      ctrl.step(dt);
      renderer.render(ctrl.scene, ctrl.camera);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      ctrl.dispose();
      renderer.dispose();
      controllerRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [mode, height]);

  return (
    <View style={[styles.box, { height }]}>
      <View ref={hostRef as never} style={styles.fill} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#0A0B0D',
  },
  fill: { flex: 1 },
});
