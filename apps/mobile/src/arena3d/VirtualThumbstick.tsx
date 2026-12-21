import React, { useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { COLORS } from '../theme';

interface VirtualThumbstickProps {
  size?: number;
  opacity?: number;
  onMoveChange: (vec: { dx: number; dz: number }) => void;
}

/**
 * Smooth 360-degree touch Virtual Thumbstick (works on Android touch & Web drag).
 */
export function VirtualThumbstick({
  size = 104,
  opacity = 0.8,
  onMoveChange,
}: VirtualThumbstickProps) {
  const maxRadius = size * 0.34;
  const maxRadiusRef = useRef(maxRadius);
  maxRadiusRef.current = maxRadius;
  const onMoveRef = useRef(onMoveChange);
  onMoveRef.current = onMoveChange;
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_evt, gesture) => {
        const mr = maxRadiusRef.current;
        const dist = Math.hypot(gesture.dx, gesture.dy);
        const clampedDist = Math.min(mr, dist);
        const angle = Math.atan2(gesture.dy, gesture.dx);
        const kx = Math.cos(angle) * clampedDist;
        const ky = Math.sin(angle) * clampedDist;
        setKnob({ x: kx, y: ky });
        onMoveRef.current({
          dx: mr > 0 ? kx / mr : 0,
          dz: mr > 0 ? ky / mr : 0,
        });
      },
      onPanResponderRelease: () => {
        setKnob({ x: 0, y: 0 });
        onMoveRef.current({ dx: 0, dz: 0 });
      },
      onPanResponderTerminate: () => {
        setKnob({ x: 0, y: 0 });
        onMoveRef.current({ dx: 0, dz: 0 });
      },
    })
  ).current;

  return (
    <View
      {...panResponder.panHandlers}
      style={[
        styles.pad,
        { width: size, height: size, borderRadius: size / 2, opacity },
      ]}
    >
      <View
        style={[
          styles.knob,
          {
            transform: [{ translateX: knob.x }, { translateY: knob.y }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pad: {
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    borderWidth: 2,
    borderColor: 'rgba(34, 211, 238, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  knob: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(34, 211, 238, 0.85)',
    borderWidth: 2,
    borderColor: COLORS.text,
  },
});
