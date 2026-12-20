import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

export type ThemeId = 'OBSIDIAN_OPS' | 'NEON_CYBER' | 'ARCTIC_CRYO' | 'GOLD_SYNDICATE';
export type UiScale = 'COMPACT' | 'STANDARD' | 'LARGE';
export type GraphicsQuality = 'PERFORMANCE' | 'BALANCED' | 'ULTRA';
export type DefaultCamera = 'CLOSE' | 'OVERHEAD' | 'MAP_2D';
export type JoystickSize = 'SM' | 'MD' | 'LG';
export type ControlHandedness = 'LEFT_STICK' | 'RIGHT_STICK';
export type HapticsLevel = 'OFF' | 'SUBTLE' | 'STRONG';
export type MicMode = 'HOLD' | 'TOGGLE';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  bg: string;
  bgElevated: string;
  glass: string;
  glassStrong: string;
  glassBorder: string;
  text: string;
  textMuted: string;
  textDim: string;
  primary: string;
  accent: string;
  verified: string;
  danger: string;
}

export const THEME_PALETTES: Record<ThemeId, ThemePalette> = {
  OBSIDIAN_OPS: {
    id: 'OBSIDIAN_OPS',
    label: 'Obsidian Ops',
    bg: '#0A0B0D',
    bgElevated: '#101318',
    glass: '#13161B',
    glassStrong: '#161A21',
    glassBorder: '#262B35',
    text: '#EDE9E0',
    textMuted: '#8A919E',
    textDim: '#575E6B',
    primary: '#E63946',
    accent: '#D99B26',
    verified: '#2EC4B6',
    danger: '#E63946',
  },
  NEON_CYBER: {
    id: 'NEON_CYBER',
    label: 'Neon Cyber',
    bg: '#070816',
    bgElevated: '#0D1026',
    glass: '#121633',
    glassStrong: '#171C42',
    glassBorder: '#2E3A6E',
    text: '#F1F5FF',
    textMuted: '#8F9CD1',
    textDim: '#5A6799',
    primary: '#FF2E97',
    accent: '#00F0FF',
    verified: '#39FFB6',
    danger: '#FF3B6B',
  },
  ARCTIC_CRYO: {
    id: 'ARCTIC_CRYO',
    label: 'Arctic Cryo',
    bg: '#07141F',
    bgElevated: '#0C2030',
    glass: '#102A3E',
    glassStrong: '#15364F',
    glassBorder: '#285878',
    text: '#ECF8FF',
    textMuted: '#8EB8D1',
    textDim: '#5A849E',
    primary: '#38BDF8',
    accent: '#67E8F9',
    verified: '#34D399',
    danger: '#FB7185',
  },
  GOLD_SYNDICATE: {
    id: 'GOLD_SYNDICATE',
    label: 'Gold Syndicate',
    bg: '#0C0A07',
    bgElevated: '#17130D',
    glass: '#1D1810',
    glassStrong: '#241E14',
    glassBorder: '#473B24',
    text: '#FAF3E3',
    textMuted: '#B8A889',
    textDim: '#7A6D54',
    primary: '#F5C451',
    accent: '#E09F3E',
    verified: '#6EE7B7',
    danger: '#E63946',
  },
};

export interface GameSettings {
  themeId: ThemeId;
  uiScale: UiScale;
  colorblindMode: boolean;
  reducedMotion: boolean;
  graphicsQuality: GraphicsQuality;
  defaultCamera: DefaultCamera;
  showNameplates: boolean;
  showMinimap: boolean;
  showFps: boolean;
  joystickSize: JoystickSize;
  joystickOpacity: number;
  controlHandedness: ControlHandedness;
  hapticsLevel: HapticsLevel;
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  voiceVolume: number;
  micMode: MicMode;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  themeId: 'OBSIDIAN_OPS',
  uiScale: 'STANDARD',
  colorblindMode: false,
  reducedMotion: false,
  graphicsQuality: 'BALANCED',
  defaultCamera: 'CLOSE',
  showNameplates: true,
  showMinimap: true,
  showFps: false,
  joystickSize: 'MD',
  joystickOpacity: 0.78,
  controlHandedness: 'LEFT_STICK',
  hapticsLevel: 'SUBTLE',
  masterVolume: 0.85,
  sfxVolume: 0.85,
  musicVolume: 0.55,
  voiceVolume: 0.95,
  micMode: 'HOLD',
};

const STORAGE_KEY = 'deception_settings_v1';

async function readSettings(): Promise<Partial<GameSettings>> {
  try {
    const raw =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.localStorage.getItem(STORAGE_KEY)
        : await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<GameSettings>;
  } catch {
    return {};
  }
}

async function writeSettings(s: GameSettings): Promise<void> {
  try {
    const raw = JSON.stringify(s);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, raw);
      return;
    }
    await AsyncStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Graceful no-op
  }
}

interface SettingsStoreState extends GameSettings {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<GameSettings>) => void;
  resetDefaults: () => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  ...DEFAULT_GAME_SETTINGS,
  hydrated: false,

  hydrate: async () => {
    const saved = await readSettings();
    set({ ...DEFAULT_GAME_SETTINGS, ...saved, hydrated: true });
  },

  update: (patch) => {
    set((state) => {
      const next: GameSettings = {
        themeId: patch.themeId ?? state.themeId,
        uiScale: patch.uiScale ?? state.uiScale,
        colorblindMode: patch.colorblindMode ?? state.colorblindMode,
        reducedMotion: patch.reducedMotion ?? state.reducedMotion,
        graphicsQuality: patch.graphicsQuality ?? state.graphicsQuality,
        defaultCamera: patch.defaultCamera ?? state.defaultCamera,
        showNameplates: patch.showNameplates ?? state.showNameplates,
        showMinimap: patch.showMinimap ?? state.showMinimap,
        showFps: patch.showFps ?? state.showFps,
        joystickSize: patch.joystickSize ?? state.joystickSize,
        joystickOpacity: patch.joystickOpacity ?? state.joystickOpacity,
        controlHandedness: patch.controlHandedness ?? state.controlHandedness,
        hapticsLevel: patch.hapticsLevel ?? state.hapticsLevel,
        masterVolume: patch.masterVolume ?? state.masterVolume,
        sfxVolume: patch.sfxVolume ?? state.sfxVolume,
        musicVolume: patch.musicVolume ?? state.musicVolume,
        voiceVolume: patch.voiceVolume ?? state.voiceVolume,
        micMode: patch.micMode ?? state.micMode,
      };
      void writeSettings(next);
      return next;
    });
  },

  resetDefaults: () => {
    set({ ...DEFAULT_GAME_SETTINGS });
    void writeSettings(DEFAULT_GAME_SETTINGS);
    void get();
  },
}));

export function useThemePalette(): ThemePalette {
  const themeId = useSettingsStore((s) => s.themeId);
  return THEME_PALETTES[themeId] ?? THEME_PALETTES.OBSIDIAN_OPS;
}

export function joystickSizePx(sz: JoystickSize): number {
  if (sz === 'SM') return 86;
  if (sz === 'LG') return 124;
  return 104;
}

export function graphicsPixelRatioCap(q: GraphicsQuality): number {
  if (q === 'PERFORMANCE') return 1.25;
  if (q === 'ULTRA') return 2.0;
  return 1.5;
}
