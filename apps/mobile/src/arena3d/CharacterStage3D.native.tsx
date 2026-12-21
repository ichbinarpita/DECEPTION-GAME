import React, { useEffect, useRef } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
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
  const controllerRef = useRef<CharacterStageScene3D | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestRef = useRef({ accentColor, squad, dialogue });
  latestRef.current = { accentColor, squad, dialogue };

  useEffect(() => {
    controllerRef.current?.setAccentColor(accentColor);
  }, [accentColor]);

  useEffect(() => {
    controllerRef.current?.setSquad(squad);
  }, [squad]);

  useEffect(() => {
    if (dialogue) controllerRef.current?.setDialogue(dialogue);
  }, [dialogue]);

  useEffect(() => {
    if (heroYawDelta !== 0) controllerRef.current?.addHeroRotation(heroYawDelta);
  }, [heroYawDelta]);

  useEffect(() => {
    controllerRef.current?.triggerHeroPose(heroPose);
  }, [heroPose]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      controllerRef.current?.dispose();
      rendererRef.current?.dispose();
      rendererRef.current = null;
      controllerRef.current = null;
    };
  }, []);

  const handleLayout = (e: LayoutChangeEvent) => {
    controllerRef.current?.resize(e.nativeEvent.layout.width, e.nativeEvent.layout.height);
  };

  const handleContextCreate = (gl: ExpoWebGLRenderingContext) => {
    try {
      const orig = gl.pixelStorei.bind(gl);
      gl.pixelStorei = (pname: number, param: number | boolean) => {
        if (pname === gl.UNPACK_FLIP_Y_WEBGL || pname === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) {
          orig(pname, param);
        }
      };
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      if (w <= 0 || h <= 0) return;

      const fakeCanvas = {
        width: w,
        height: h,
        style: {},
        addEventListener: () => {},
        removeEventListener: () => {},
        clientWidth: w,
        clientHeight: h,
      } as unknown as HTMLCanvasElement;

      const renderer = new THREE.WebGLRenderer({
        canvas: fakeCanvas,
        context: gl as unknown as WebGLRenderingContext,
        antialias: true,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      rendererRef.current = renderer;

      const ctrl = new CharacterStageScene3D(mode, w / Math.max(1, h));
      ctrl.setAccentColor(latestRef.current.accentColor);
      ctrl.setSquad(latestRef.current.squad);
      if (latestRef.current.dialogue) ctrl.setDialogue(latestRef.current.dialogue);
      controllerRef.current = ctrl;

      let lastMs = Date.now();
      const loop = () => {
        rafRef.current = requestAnimationFrame(loop);
        try {
          const now = Date.now();
          const dt = (now - lastMs) / 1000;
          lastMs = now;
          ctrl.step(dt);
          renderer.render(ctrl.scene, ctrl.camera);
          gl.endFrameEXP();
        } catch {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
      loop();
    } catch {
      // Fallback cleanly to dark background if GPU context fails to initialize
    }
  };

  return (
    <View style={[styles.box, { height }]} onLayout={handleLayout}>
      <GLView style={styles.fill} onContextCreate={handleContextCreate} />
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
