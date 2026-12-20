import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import type { EmoteKind } from '@deception/shared';
import { COLORS } from '../theme';

export interface FloatingEmoteItem {
  id: string;
  displayName: string;
  emote: EmoteKind;
  color?: string;
}

const EMOTE_LABELS: Record<EmoteKind, string> = {
  SUS: 'SUS',
  ALIBI: 'ALIBI',
  LIAR: 'LIAR',
  THINK: 'THINK',
  NICE: 'NICE',
  WAVE: 'WAVE',
  FOLLOW: 'FOLLOW',
  ALERT: 'ALERT',
  CHEER: 'CHEER',
};

function EmoteBubble({ item, index }: { item: FloatingEmoteItem; index: number }) {
  const translateY = useRef(new Animated.Value(20)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -75 - index * 20,
        duration: 2100,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.delay(1300),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [translateY, opacity, index]);

  const accent = item.color ?? COLORS.cyan;
  return (
    <Animated.View
      style={[
        styles.bubble,
        {
          borderColor: accent,
          transform: [{ translateY }],
          opacity,
        },
      ]}
    >
      <Text style={[styles.name, { color: accent }]}>{item.displayName}</Text>
      <Text style={styles.emote}>{EMOTE_LABELS[item.emote]}</Text>
    </Animated.View>
  );
}

export function FloatingEmotes({ items }: { items: FloatingEmoteItem[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.layer} pointerEvents="none">
      {items.slice(-4).map((item, idx) => (
        <EmoteBubble key={item.id} item={item} index={idx} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    bottom: 90,
    right: 16,
    alignItems: 'flex-end',
    zIndex: 40,
  },
  bubble: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: 'rgba(11,18,32,0.95)',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: { fontSize: 10, fontWeight: '800' },
  emote: { color: COLORS.text, fontSize: 11.5, fontWeight: '900' },
});
