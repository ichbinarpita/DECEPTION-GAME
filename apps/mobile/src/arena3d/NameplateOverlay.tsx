import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ProjectedNameplate } from './FacilityScene3D';
import { COLORS } from '../theme';

/**
 * Lightweight 2D React Native floating pill nameplates positioned from
 * Three.js 3D-to-2D head projections. Zero CanvasTexture (Expo Go & Web safe!).
 */
export function NameplateOverlay({
  nameplates,
  overheadEmotes = {},
}: {
  nameplates: ProjectedNameplate[];
  overheadEmotes?: Record<string, string>;
}) {
  return (
    <View style={styles.layer} pointerEvents="none">
      {nameplates
        .filter((np) => np.visible)
        .map((np) => {
          const emote = overheadEmotes[np.playerId];
          return (
            <React.Fragment key={np.playerId}>
              {emote && (
                <View
                  style={[
                    styles.emotePill,
                    { left: np.screenX - 32, top: np.screenY - 42 },
                  ]}
                >
                  <Text style={styles.emoteText}>{emote}</Text>
                </View>
              )}
              <View
                style={[
                  styles.pill,
                  {
                    left: np.screenX - 48,
                    top: np.screenY - 22,
                    borderColor: np.isContained ? COLORS.cyan : 'rgba(148,163,184,0.35)',
                  },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: np.color }]} />
                <Text numberOfLines={1} style={styles.name}>
                  {np.displayName}
                </Text>
                {np.isContained && <Text style={styles.ghost}>GHOST</Text>}
              </View>
            </React.Fragment>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  pill: {
    position: 'absolute',
    width: 96,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(6, 10, 19, 0.8)',
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  name: { color: COLORS.text, fontSize: 9.5, fontWeight: '800', flexShrink: 1 },
  ghost: {
    color: COLORS.cyan,
    fontSize: 7.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  emotePill: {
    position: 'absolute',
    width: 64,
    alignItems: 'center',
    backgroundColor: COLORS.amber,
    borderRadius: 2,
    paddingVertical: 1,
    paddingHorizontal: 4,
  },
  emoteText: {
    color: '#0A0B0D',
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
});
