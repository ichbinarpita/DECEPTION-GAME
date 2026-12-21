import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  THEME_PALETTES,
  useSettingsStore,
  useThemePalette,
  type ThemeId,
} from '../store/settingsStore';
import { useMatchStore } from '../store/matchStore';
import { FONTS } from '../theme';
import { playFeedback } from '../utils/feedback';
import { AgreementGate } from './AgreementGate';
import { IconClose, IconShield, IconSpeaker } from './GameIcons';

type SettingsTab = 'THEME' | 'GRAPHICS' | 'CONTROLS' | 'AUDIO' | 'SYSTEM';

interface SettingsHubProps {
  onClose?: () => void;
  title?: string;
}

function StepBar({
  label,
  value,
  onChange,
  accent,
  border,
  text,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  accent: string;
  border: string;
  text: string;
}) {
  const steps = [0, 0.25, 0.5, 0.75, 1.0];
  return (
    <View style={{ gap: 5 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: text, fontSize: 12, fontWeight: '700' }}>{label}</Text>
        <Text style={{ color: accent, fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700' }}>
          {Math.round(value * 100)}%
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 5 }}>
        {steps.map((s) => {
          const active = Math.abs(value - s) < 0.13;
          return (
            <Pressable
              key={s}
              style={{
                flex: 1,
                height: 24,
                borderRadius: 2,
                borderWidth: 1,
                borderColor: active ? accent : border,
                backgroundColor: active ? `${accent}33` : 'rgba(0,0,0,0.28)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onPress={() => onChange(s)}
            >
              <Text style={{ color: active ? accent : text, fontSize: 9.5, fontFamily: FONTS.mono }}>
                {Math.round(s * 100)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SettingsHub({ onClose, title = 'SETTINGS & CUSTOMIZATION' }: SettingsHubProps) {
  const palette = useThemePalette();
  const s = useSettingsStore();
  const { setServerUrl, serverUrl } = useMatchStore();
  const [tab, setTab] = useState<SettingsTab>('THEME');
  const [showAgreement, setShowAgreement] = useState(false);

  const chip = (active: boolean) => ({
    flex: 1,
    borderWidth: 1,
    borderColor: active ? palette.accent : palette.glassBorder,
    backgroundColor: active ? `${palette.accent}22` : palette.bgElevated,
    borderRadius: 2,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center' as const,
  });

  if (showAgreement) {
    return (
      <AgreementGate forceOpen onCloseReview={() => setShowAgreement(false)}>
        <View />
      </AgreementGate>
    );
  }

  return (
    <View style={[styles.wrap, { backgroundColor: palette.bg }]}>
      <View
        style={[
          styles.header,
          { borderBottomColor: palette.glassBorder, backgroundColor: palette.glassStrong },
        ]}
      >
        <Text style={[styles.headerTitle, { color: palette.text }]}>{title}</Text>
        {onClose && (
          <Pressable onPress={onClose} style={styles.closeBtn}>
            <IconClose size={18} color={palette.textMuted} />
          </Pressable>
        )}
      </View>

      {/* 5-Tab Navigation Bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.tabBar, { borderBottomColor: palette.glassBorder }]}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
      >
        {(['THEME', 'GRAPHICS', 'CONTROLS', 'AUDIO', 'SYSTEM'] as const).map((t) => {
          const active = tab === t;
          return (
            <Pressable
              key={t}
              style={{
                borderWidth: 1,
                borderColor: active ? palette.primary : palette.glassBorder,
                backgroundColor: active ? `${palette.primary}26` : palette.glass,
                borderRadius: 2,
                paddingHorizontal: 11,
                paddingVertical: 6,
              }}
              onPress={() => setTab(t)}
            >
              <Text
                style={{
                  color: active ? palette.text : palette.textMuted,
                  fontSize: 10.5,
                  fontFamily: FONTS.mono,
                  fontWeight: '700',
                  letterSpacing: 1,
                }}
              >
                {t === 'AUDIO' ? 'AUDIO & MIC' : t}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.body}>
        {tab === 'THEME' && (
          <>
            <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
              <Text style={[styles.secTitle, { color: palette.accent }]}>COLOR THEME</Text>
              <View style={styles.grid}>
                {(Object.keys(THEME_PALETTES) as ThemeId[]).map((tid) => {
                  const p = THEME_PALETTES[tid];
                  const active = s.themeId === tid;
                  return (
                    <Pressable
                      key={tid}
                      style={[
                        styles.themeTile,
                        {
                          backgroundColor: p.bg,
                          borderColor: active ? p.accent : p.glassBorder,
                          borderWidth: active ? 2 : 1,
                        },
                      ]}
                      onPress={() => s.update({ themeId: tid })}
                    >
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        <View style={{ width: 12, height: 12, backgroundColor: p.primary }} />
                        <View style={{ width: 12, height: 12, backgroundColor: p.accent }} />
                        <View style={{ width: 12, height: 12, backgroundColor: p.verified }} />
                      </View>
                      <Text style={{ color: p.text, fontSize: 11.5, fontWeight: '800' }}>
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
              <Text style={[styles.secTitle, { color: palette.accent }]}>UI SCALE</Text>
              <View style={styles.row}>
                {(['COMPACT', 'STANDARD', 'LARGE'] as const).map((sc) => (
                  <Pressable
                    key={sc}
                    style={chip(s.uiScale === sc)}
                    onPress={() => s.update({ uiScale: sc })}
                  >
                    <Text style={{ color: s.uiScale === sc ? palette.accent : palette.textMuted, fontSize: 10.5, fontFamily: FONTS.mono, fontWeight: '700' }}>
                      {sc}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: palette.text }]}>Colorblind Shape Markers</Text>
                <Switch
                  value={s.colorblindMode}
                  onValueChange={(v) => s.update({ colorblindMode: v })}
                  trackColor={{ false: '#334155', true: palette.verified }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: palette.text }]}>Reduced Motion</Text>
                <Switch
                  value={s.reducedMotion}
                  onValueChange={(v) => s.update({ reducedMotion: v })}
                  trackColor={{ false: '#334155', true: palette.accent }}
                />
              </View>
            </View>
          </>
        )}

        {tab === 'GRAPHICS' && (
          <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
            <Text style={[styles.secTitle, { color: palette.accent }]}>3D RENDER QUALITY</Text>
            <View style={styles.row}>
              {(['PERFORMANCE', 'BALANCED', 'ULTRA'] as const).map((q) => (
                <Pressable
                  key={q}
                  style={chip(s.graphicsQuality === q)}
                  onPress={() => s.update({ graphicsQuality: q })}
                >
                  <Text style={{ color: s.graphicsQuality === q ? palette.accent : palette.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {q}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.secTitle, { color: palette.accent, marginTop: 8 }]}>DEFAULT CAMERA</Text>
            <View style={styles.row}>
              {(['CLOSE', 'OVERHEAD', 'MAP_2D'] as const).map((c) => (
                <Pressable
                  key={c}
                  style={chip(s.defaultCamera === c)}
                  onPress={() => s.update({ defaultCamera: c })}
                >
                  <Text style={{ color: s.defaultCamera === c ? palette.accent : palette.textMuted, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {c.replace('_', ' ')}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: palette.text }]}>Show 3D Floating Nameplates</Text>
              <Switch value={s.showNameplates} onValueChange={(v) => s.update({ showNameplates: v })} />
            </View>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: palette.text }]}>Show Radar Minimap</Text>
              <Switch value={s.showMinimap} onValueChange={(v) => s.update({ showMinimap: v })} />
            </View>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: palette.text }]}>Show Live FPS Counter</Text>
              <Switch value={s.showFps} onValueChange={(v) => s.update({ showFps: v })} />
            </View>
          </View>
        )}

        {tab === 'CONTROLS' && (
          <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
            <Text style={[styles.secTitle, { color: palette.accent }]}>JOYSTICK SIZE</Text>
            <View style={styles.row}>
              {(['SM', 'MD', 'LG'] as const).map((sz) => (
                <Pressable
                  key={sz}
                  style={chip(s.joystickSize === sz)}
                  onPress={() => s.update({ joystickSize: sz })}
                >
                  <Text style={{ color: s.joystickSize === sz ? palette.accent : palette.textMuted, fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {sz}
                  </Text>
                </Pressable>
              ))}
            </View>

            <StepBar
              label="Joystick Opacity"
              value={s.joystickOpacity}
              onChange={(v) => s.update({ joystickOpacity: Math.max(0.4, v) })}
              accent={palette.accent}
              border={palette.glassBorder}
              text={palette.text}
            />

            <Text style={[styles.secTitle, { color: palette.accent, marginTop: 6 }]}>HANDEDNESS</Text>
            <View style={styles.row}>
              {(['LEFT_STICK', 'RIGHT_STICK'] as const).map((h) => (
                <Pressable
                  key={h}
                  style={chip(s.controlHandedness === h)}
                  onPress={() => s.update({ controlHandedness: h })}
                >
                  <Text style={{ color: s.controlHandedness === h ? palette.accent : palette.textMuted, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {h.replace('_', ' ')}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.secTitle, { color: palette.accent, marginTop: 6 }]}>HAPTICS LEVEL</Text>
            <View style={styles.row}>
              {(['OFF', 'SUBTLE', 'STRONG'] as const).map((hl) => (
                <Pressable
                  key={hl}
                  style={chip(s.hapticsLevel === hl)}
                  onPress={() => s.update({ hapticsLevel: hl })}
                >
                  <Text style={{ color: s.hapticsLevel === hl ? palette.accent : palette.textMuted, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {hl}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {tab === 'AUDIO' && (
          <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
            <StepBar
              label="Master Volume"
              value={s.masterVolume}
              onChange={(v) => s.update({ masterVolume: v })}
              accent={palette.accent}
              border={palette.glassBorder}
              text={palette.text}
            />
            <StepBar
              label="SFX Volume"
              value={s.sfxVolume}
              onChange={(v) => s.update({ sfxVolume: v })}
              accent={palette.verified}
              border={palette.glassBorder}
              text={palette.text}
            />
            <StepBar
              label="Ambient Music Volume"
              value={s.musicVolume}
              onChange={(v) => s.update({ musicVolume: v })}
              accent={palette.accent}
              border={palette.glassBorder}
              text={palette.text}
            />
            <StepBar
              label="Voice Chat Volume"
              value={s.voiceVolume}
              onChange={(v) => s.update({ voiceVolume: v })}
              accent={palette.verified}
              border={palette.glassBorder}
              text={palette.text}
            />

            <Text style={[styles.secTitle, { color: palette.accent, marginTop: 6 }]}>MICROPHONE MODE</Text>
            <View style={styles.row}>
              {(['HOLD', 'TOGGLE'] as const).map((mm) => (
                <Pressable
                  key={mm}
                  style={chip(s.micMode === mm)}
                  onPress={() => s.update({ micMode: mm })}
                >
                  <Text style={{ color: s.micMode === mm ? palette.accent : palette.textMuted, fontSize: 10.5, fontFamily: FONTS.mono, fontWeight: '700' }}>
                    {mm === 'HOLD' ? 'HOLD TO TALK' : 'TAP TO TOGGLE'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              style={[styles.actionBtn, { backgroundColor: palette.verified }]}
              onPress={() => playFeedback('missionSuccess', false, s.masterVolume * s.sfxVolume)}
            >
              <IconSpeaker size={15} color="#0A0B0D" />
              <Text style={styles.actionBtnText}>TEST SFX AUDIO</Text>
            </Pressable>
          </View>
        )}

        {tab === 'SYSTEM' && (
          <View style={[styles.card, { backgroundColor: palette.glass, borderColor: palette.glassBorder }]}>
            <Text style={[styles.secTitle, { color: palette.accent }]}>SERVER ENDPOINT</Text>
            <Text style={{ color: palette.textMuted, fontSize: 11, fontFamily: FONTS.mono }}>
              {serverUrl}
            </Text>
            <Pressable
              style={[styles.outlineBtn, { borderColor: palette.glassBorder }]}
              onPress={() => {
                const envUrl =
                  typeof process !== 'undefined'
                    ? process.env?.EXPO_PUBLIC_SERVER_URL?.trim()
                    : undefined;
                setServerUrl(envUrl && envUrl.length > 0 ? envUrl : 'http://localhost:3001');
              }}
            >
              <Text style={[styles.outlineBtnText, { color: palette.text }]}>
                RESET SERVER URL TO DEFAULT
              </Text>
            </Pressable>

            <Pressable
              style={[styles.outlineBtn, { borderColor: palette.accent }]}
              onPress={() => setShowAgreement(true)}
            >
              <IconShield size={14} color={palette.accent} />
              <Text style={[styles.outlineBtnText, { color: palette.accent }]}>
                VIEW USER AGREEMENT & MIC PRIVACY
              </Text>
            </Pressable>

            <Pressable
              style={[styles.outlineBtn, { borderColor: palette.danger }]}
              onPress={() => s.resetDefaults()}
            >
              <Text style={[styles.outlineBtnText, { color: palette.danger }]}>
                RESET ALL SETTINGS TO DEFAULTS
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 15, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 1.5 },
  closeBtn: { padding: 4 },
  tabBar: { maxHeight: 48, borderBottomWidth: 1 },
  body: { padding: 14, gap: 12, paddingBottom: 28 },
  card: {
    borderWidth: 1,
    borderRadius: 3,
    padding: 13,
    gap: 10,
  },
  secTitle: { fontSize: 10.5, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 1.3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  themeTile: {
    minWidth: '46%',
    flexGrow: 1,
    borderRadius: 3,
    padding: 12,
    gap: 8,
  },
  row: { flexDirection: 'row', gap: 6 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  switchLabel: { fontSize: 12.5, fontWeight: '600' },
  actionBtn: {
    flexDirection: 'row',
    gap: 7,
    borderRadius: 3,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  actionBtnText: { color: '#0A0B0D', fontFamily: FONTS.mono, fontWeight: '800', fontSize: 11.5 },
  outlineBtn: {
    flexDirection: 'row',
    gap: 6,
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: { fontFamily: FONTS.mono, fontWeight: '700', fontSize: 11 },
});
