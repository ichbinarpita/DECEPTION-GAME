import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type {
  ArenaPlayerPosition,
  AvatarId,
  BotDifficulty,
  ChaosPreset,
  ClientMatchSnapshot,
  ClientToServerEvents,
  ClueCard,
  ClueLink,
  ClueReaction,
  CompanionPetId,
  CosmeticHeadgearId,
  CustomMatchRules,
  DataShard3D,
  DialogueMood,
  EmoteKind,
  MapId,
  PublicLobbySnapshot,
  RoleId,
  RoomId,
  RoomVisibility,
  SabotageKind,
  ServerToClientEvents,
  Team,
  TechDoorLogEntry,
  TruthTimelinePayload,
  VisorTintId,
} from '@deception/shared';
import { playFeedback } from '../utils/feedback';
import { playVoiceClip } from '../utils/voiceChat';
import { generateActionId } from '../utils/id';
import type { FloatingEmoteItem } from '../components/FloatingEmotes';

export interface TickerItem {
  id: string;
  kind: 'MISSION' | 'SABOTAGE' | 'ALERT' | 'PING' | 'VOTE';
  text: string;
  sentAtMs: number;
}

export interface TypingItem {
  playerId: string;
  displayName: string;
  activity: string;
}

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface DailyCasePayload {
  caseDate: string;
  title: string;
  briefing: string;
  timeLimitSec: number;
  suspects: Array<{ id: string; name: string }>;
  logs: ClueCard[];
  stats: { completionCount: number; correctCount: number; solveRate: number };
}

export interface DailyCaseResult {
  correct: boolean;
  timedOut: boolean;
  saboteurId: string;
  saboteurName: string;
  contradictionLogIds: [string, string];
  explanation: string;
  streak: number;
  stats: { completionCount: number; correctCount: number; solveRate: number };
}

export interface ProfileSummary {
  matchesPlayed: number;
  wins: number;
  losses: number;
  roleStats: Record<string, { played: number; wins: number }>;
  awardsEarned: Array<{ matchId: string; title: string }>;
  recentMatches: Array<{
    matchId: string;
    roleId: RoleId;
    team: Team;
    result: 'WIN' | 'LOSS';
    awardTitle?: string;
    endedAt?: string;
  }>;
  dailyStreak: number;
  xp: number;
  level: number;
  rankTitle: string;
  nextXp: number | null;
  medals: string[];
  equippedHeadgear: CosmeticHeadgearId;
  equippedVisorTint: VisorTintId;
  unlockedHeadgear: CosmeticHeadgearId[];
  unlockedVisorTints: VisorTintId[];
}

export interface LeaderboardRow {
  userId: string;
  displayName: string;
  rankTitle: string;
  level: number;
  xp: number;
  wins: number;
  matchesPlayed: number;
  winRate: number;
  unlockedBadgeCount: number;
}

/**
 * Resolves the default backend server URL:
 * 1) EXPO_PUBLIC_SERVER_URL (set for cloud APK / production web builds)
 * 2) Current browser hostname on port 3001 (Expo Web dev)
 * 3) Auto-detected PC LAN IP on port 3001 (Expo Go native dev)
 */
function detectDefaultServerUrl(): string {
  const envUrl =
    typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_SERVER_URL?.trim() : undefined;
  if (envUrl && envUrl.length > 0) {
    return envUrl.replace(/\/+$/, '');
  }
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return `http://${window.location.hostname}:3001`;
    }
    return 'http://localhost:3001';
  }
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.manifest2 as { extra?: { expoGo?: { debuggerHost?: string } } } | null)
      ?.extra?.expoGo?.debuggerHost;
  if (hostUri && typeof hostUri === 'string') {
    const host = hostUri.split(':')[0];
    if (host && host.length > 0) {
      return `http://${host}:3001`;
    }
  }
  return 'http://localhost:3001';
}

export interface ChatItem {
  id: string;
  senderId: string;
  text: string;
  sentAtMs: number;
  isWhisper?: boolean;
  mood?: DialogueMood;
  targetPlayerId?: string;
  isVoice?: boolean;
}

interface AuthUser {
  id: string;
  displayName: string;
  isGuest: boolean;
}

interface MatchStoreState {
  serverUrl: string;
  user: AuthUser | null;
  token: string | null;
  reconnectToken: string | null;
  lobby: PublicLobbySnapshot | null;
  snapshot: ClientMatchSnapshot | null;
  truthTimeline: TruthTimelinePayload | null;
  chatMessages: ChatItem[];
  whisperMessages: ChatItem[];
  connected: boolean;
  loading: boolean;
  serverStatus: 'IDLE' | 'WAKING' | 'READY' | 'ERROR';
  serverStatusMessage: string | null;
  errorBanner: string | null;
  alertBanner: string | null;
  myVoteTarget: string | 'SKIP' | null;
  medicShieldTarget: string | null;
  analystAudited: boolean;
  colorblindMode: boolean;
  blockedUserIds: string[];
  dailyStreak: number;
  profileSummary: ProfileSummary | null;
  readyToVoteSent: boolean;
  selectedAvatarId: AvatarId;
  selectedAvatarColor: string;
  selectedHeadgear: CosmeticHeadgearId;
  selectedVisorTint: VisorTintId;
  selectedPet: CompanionPetId;
  soundMuted: boolean;
  latestTicker: TickerItem | null;
  floatingEmotes: FloatingEmoteItem[];
  overheadEmotes: Record<string, string>;
  typingPlayers: TypingItem[];
  arenaPositions: ArenaPlayerPosition[];
  activeCctvRooms: RoomId[];
  watchingCctvRoom: RoomId | null;
  arenaShards: DataShard3D[];
  clueLinks: ClueLink[];
  techDoorLogs: TechDoorLogEntry[] | null;
  leaderboard: LeaderboardRow[];
  publicRooms: PublicLobbySnapshot[];
  cameraMode: 'CLOSE' | 'OVERHEAD';
  speakingPlayerIds: string[];
  voiceDeafened: boolean;

  setServerUrl: (url: string) => void;
  setCameraMode: (mode: 'CLOSE' | 'OVERHEAD') => void;
  toggleVoiceDeafened: () => void;
  sendVoiceState: (speaking: boolean, micEnabled: boolean) => void;
  sendVoiceClip: (clip: { audioBase64: string; mimeType: string; durationMs: number }) => void;
  clearError: () => void;
  clearAlert: () => void;
  clearTechDoorLogs: () => void;
  toggleColorblindMode: () => void;
  toggleSoundMuted: () => void;
  setAvatarSelection: (
    avatarId: AvatarId,
    avatarColor: string,
    headgear?: CosmeticHeadgearId,
    visorTint?: VisorTintId,
    pet?: CompanionPetId
  ) => Promise<void>;
  updateCustomRules: (rules: CustomMatchRules) => Promise<void>;
  blockUser: (userId: string) => void;
  sendEmote: (emote: EmoteKind) => void;
  sendTyping: (activity: string, isActive: boolean) => void;
  sendArenaPosition: (p: { x: number; z: number; yaw: number; moving: boolean }) => void;
  toggleCctv: (active: boolean, camRoomId?: RoomId) => void;
  callEmergencyMeeting: () => void;
  useVent: (targetRoom: RoomId) => void;
  scanShard: (shardId: string) => void;
  requestTechDoorLogs: () => void;
  linkClues: (
    clueAId: string,
    clueBId: string,
    label: 'CONTRADICTS' | 'CORROBORATES'
  ) => void;
  updateMapId: (mapId: MapId) => Promise<void>;
  updateWildcards: (enabled: boolean) => Promise<void>;
  fetchLeaderboard: () => Promise<void>;

  loginGuest: (displayName: string) => Promise<boolean>;
  wakeServer: (maxAttempts?: number) => Promise<boolean>;
  createRoom: (preset?: ChaosPreset) => Promise<boolean>;
  startSoloMatch: (
    targetSize: 4 | 6,
    botDifficulty: BotDifficulty,
    preset?: ChaosPreset
  ) => Promise<boolean>;
  manageBots: (payload: {
    action: 'add' | 'remove' | 'fill' | 'difficulty';
    targetCount?: number;
    difficulty?: BotDifficulty;
  }) => Promise<void>;
  joinRoom: (roomCode: string) => Promise<boolean>;
  fetchPublicRooms: () => Promise<PublicLobbySnapshot[]>;
  quickPlay: (
    targetPlayers: 4 | 6,
    botDifficulty: BotDifficulty,
    autoFillBots?: boolean
  ) => Promise<boolean>;
  updateRoomVisibility: (
    visibility: RoomVisibility,
    autoFillBots?: boolean,
    targetPlayers?: number
  ) => Promise<void>;
  toggleReady: (isReady: boolean) => Promise<void>;
  updatePreset: (preset: ChaosPreset) => Promise<void>;
  startMatch: () => Promise<boolean>;
  rematchRoom: () => Promise<boolean>;
  markReadyToVote: () => void;

  fetchDailyCase: () => Promise<DailyCasePayload | null>;
  submitDailyCase: (
    caseDate: string,
    selectedSuspectId: string,
    elapsedSec: number
  ) => Promise<DailyCaseResult | null>;
  fetchProfile: () => Promise<void>;
  reportPlayer: (
    reportedUserId: string,
    category: 'HARASSMENT' | 'CHEATING' | 'SPAM' | 'GRIEFING' | 'OTHER',
    chatExcerpt?: string
  ) => Promise<boolean>;

  connectSocket: () => void;
  disconnectSocket: () => void;
  leaveToHome: () => void;

  // Game actions (every mutating packet sends UUID clientActionId)
  moveToRoom: (targetRoom: RoomId) => void;
  submitTask: (missionId: string, solutionHash: string, elapsedMs: number) => void;
  triggerSabotage: (kind: SabotageKind, targetRoom?: RoomId) => void;
  triggerDiagnosticPing: (targetRoom: RoomId) => void;
  medicShield: (targetPlayerId: string) => void;
  analystAudit: (clueId: string) => void;
  shareClue: (clueId: string, redactField?: 'actor' | 'room' | 'timeWindow') => void;
  forgeClue: (clueId: string, field: 'actor' | 'room', fakeValue: string) => void;
  reactToClue: (clueId: string, reaction: ClueReaction) => void;
  sendChat: (text: string, mood?: DialogueMood, targetPlayerId?: string) => void;
  sendWhisper: (targetPlayerId: string, text: string) => void;
  castVote: (targetPlayerId: string | 'SKIP') => void;
}

let activeSocket: TypedSocket | null = null;
let alertTimer: ReturnType<typeof setTimeout> | null = null;
let errorTimer: ReturnType<typeof setTimeout> | null = null;

function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

async function apiJson<T>(
  url: string,
  method: 'GET' | 'POST',
  body?: unknown,
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.message ?? data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export const useMatchStore = create<MatchStoreState>((set, get) => {
  const showError = (message: string) => {
    set({ errorBanner: message });
    if (errorTimer) clearTimeout(errorTimer);
    errorTimer = setTimeout(() => set({ errorBanner: null }), 4500);
  };

  const showAlert = (message: string) => {
    set({ alertBanner: message });
    if (alertTimer) clearTimeout(alertTimer);
    alertTimer = setTimeout(() => set({ alertBanner: null }), 4500);
  };

  return {
    serverUrl: detectDefaultServerUrl(),
    user: null,
    token: null,
    reconnectToken: null,
    lobby: null,
    snapshot: null,
    truthTimeline: null,
    chatMessages: [],
    whisperMessages: [],
    connected: false,
    loading: false,
    serverStatus: 'IDLE',
    serverStatusMessage: null,
    errorBanner: null,
    alertBanner: null,
    myVoteTarget: null,
    medicShieldTarget: null,
    analystAudited: false,
    colorblindMode: false,
    blockedUserIds: [],
    dailyStreak: 0,
    profileSummary: null,
    readyToVoteSent: false,
    selectedAvatarId: 'VISOR',
    selectedAvatarColor: '#22D3EE',
    selectedHeadgear: 'NONE',
    selectedVisorTint: 'CYAN',
    selectedPet: 'NONE',
    soundMuted: false,
    latestTicker: null,
    floatingEmotes: [],
    overheadEmotes: {},
    typingPlayers: [],
    arenaPositions: [],
    activeCctvRooms: [],
    watchingCctvRoom: null,
    arenaShards: [],
    clueLinks: [],
    techDoorLogs: null,
    leaderboard: [],
    publicRooms: [],
    cameraMode: 'CLOSE',
    speakingPlayerIds: [],
    voiceDeafened: false,

    setServerUrl: (url) => set({ serverUrl: url }),
    setCameraMode: (mode) => set({ cameraMode: mode }),
    toggleVoiceDeafened: () => set((s) => ({ voiceDeafened: !s.voiceDeafened })),
    clearError: () => set({ errorBanner: null }),
    clearAlert: () => set({ alertBanner: null }),
    clearTechDoorLogs: () => set({ techDoorLogs: null }),
    toggleColorblindMode: () =>
      set((state) => ({ colorblindMode: !state.colorblindMode })),
    toggleSoundMuted: () => set((state) => ({ soundMuted: !state.soundMuted })),
    setAvatarSelection: async (avatarId, avatarColor, headgear, visorTint, pet) => {
      const nextHg = headgear ?? get().selectedHeadgear;
      const nextVt = visorTint ?? get().selectedVisorTint;
      const nextPet = pet ?? get().selectedPet;
      set({
        selectedAvatarId: avatarId,
        selectedAvatarColor: avatarColor,
        selectedHeadgear: nextHg,
        selectedVisorTint: nextVt,
        selectedPet: nextPet,
      });
      const { token, serverUrl, lobby } = get();
      if (token && lobby) {
        try {
          const res = await apiJson<{ room: PublicLobbySnapshot }>(
            `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/avatar`,
            'POST',
            { avatarId, avatarColor, headgear: nextHg, visorTint: nextVt, pet: nextPet },
            token
          );
          set({ lobby: res.room });
        } catch {
          // Local selection still applies for next room create/join
        }
      }
    },

    updateCustomRules: async (rules) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/rules`,
          'POST',
          rules,
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to update custom rules');
      }
    },
    blockUser: (userId) =>
      set((state) => ({
        blockedUserIds: state.blockedUserIds.includes(userId)
          ? state.blockedUserIds
          : [...state.blockedUserIds, userId],
        chatMessages: state.chatMessages.filter((m) => m.senderId !== userId),
        whisperMessages: state.whisperMessages.filter((m) => m.senderId !== userId),
      })),

    wakeServer: async (maxAttempts = 4) => {
      const base = normalizeServerUrl(get().serverUrl);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        set({
          serverStatus: 'WAKING',
          serverStatusMessage:
            attempt === 1
              ? 'CONNECTING / WAKING SERVER...'
              : `WAKING CLOUD SERVER... (RETRY ${attempt}/${maxAttempts})`,
        });
        try {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 10_000) : null;
          const res = await fetch(`${base}/health`, {
            method: 'GET',
            ...(controller ? { signal: controller.signal } : {}),
          });
          if (timer) clearTimeout(timer);
          if (res.ok) {
            const data = (await res.json().catch(() => ({}))) as { status?: string; ok?: boolean };
            if (data.status === 'ok' || data.ok) {
              set({ serverStatus: 'READY', serverStatusMessage: null });
              return true;
            }
          }
        } catch {
          // Server may be spinning up from free-tier sleep; wait and retry cleanly
        }
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      }
      set({
        serverStatus: 'ERROR',
        serverStatusMessage: 'Server unreachable. Check URL or try again in 30s.',
      });
      return false;
    },

    loginGuest: async (displayName) => {
      const cleaned = displayName.trim();
      if (cleaned.length < 2) {
        showError('Enter a name (at least 2 characters).');
        return false;
      }
      const base = normalizeServerUrl(get().serverUrl);
      set({ loading: true, errorBanner: null });
      try {
        const res = await apiJson<{ user: AuthUser; token: string }>(
          `${base}/auth/guest`,
          'POST',
          { displayName: cleaned }
        );
        set({
          user: res.user,
          token: res.token,
          loading: false,
          serverStatus: 'READY',
          serverStatusMessage: null,
        });
        return true;
      } catch (firstErr) {
        // Attempt graceful cloud-server wake ping via GET /health before surfacing an error
        const awake = await get().wakeServer(3);
        if (awake) {
          try {
            const res = await apiJson<{ user: AuthUser; token: string }>(
              `${base}/auth/guest`,
              'POST',
              { displayName: cleaned }
            );
            set({
              user: res.user,
              token: res.token,
              loading: false,
              serverStatus: 'READY',
              serverStatusMessage: null,
            });
            return true;
          } catch (retryErr) {
            showError(retryErr instanceof Error ? retryErr.message : 'Unable to reach server');
            set({ loading: false });
            return false;
          }
        }
        showError(
          firstErr instanceof Error
            ? `Waking cloud server timed out — ${firstErr.message}`
            : 'Unable to reach server'
        );
        set({ loading: false });
        return false;
      }
    },

    createRoom: async (preset = 'STANDARD') => {
      const { token, serverUrl } = get();
      if (!token) {
        showError('Sign in first.');
        return false;
      }
      set({ loading: true, errorBanner: null });
      try {
        const res = await apiJson<{
          room: PublicLobbySnapshot;
          reconnectToken: string;
        }>(
          `${normalizeServerUrl(serverUrl)}/rooms`,
          'POST',
          {
            preset,
            avatarId: get().selectedAvatarId,
            avatarColor: get().selectedAvatarColor,
          },
          token
        );
        set({
          lobby: res.room,
          reconnectToken: res.reconnectToken,
          snapshot: null,
          truthTimeline: null,
          chatMessages: [],
          whisperMessages: [],
          myVoteTarget: null,
          medicShieldTarget: null,
          analystAudited: false,
          loading: false,
        });
        get().connectSocket();
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not create room');
        set({ loading: false });
        return false;
      }
    },

    startSoloMatch: async (targetSize, botDifficulty, preset = 'STANDARD') => {
      const { token, serverUrl } = get();
      if (!token) {
        showError('Sign in first.');
        return false;
      }
      set({ loading: true, errorBanner: null });
      try {
        const res = await apiJson<{
          room: PublicLobbySnapshot;
          matchId: string;
          reconnectToken: string;
        }>(
          `${normalizeServerUrl(serverUrl)}/rooms/solo`,
          'POST',
          {
            targetSize,
            botDifficulty,
            preset,
            avatarId: get().selectedAvatarId,
            avatarColor: get().selectedAvatarColor,
          },
          token
        );
        set({
          lobby: res.room,
          reconnectToken: res.reconnectToken,
          snapshot: null,
          truthTimeline: null,
          chatMessages: [],
          whisperMessages: [],
          myVoteTarget: null,
          medicShieldTarget: null,
          analystAudited: false,
          readyToVoteSent: false,
          loading: false,
        });
        get().connectSocket();
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not launch Solo match');
        set({ loading: false });
        return false;
      }
    },

    manageBots: async (payload) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/bots`,
          'POST',
          payload,
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not update AI bots');
      }
    },

    joinRoom: async (roomCode) => {
      const { token, serverUrl } = get();
      if (!token) {
        showError('Sign in first.');
        return false;
      }
      const code = roomCode.trim().toUpperCase();
      if (code.length !== 6) {
        showError('Room code must be 6 characters.');
        return false;
      }
      set({ loading: true, errorBanner: null });
      try {
        const res = await apiJson<{
          room: PublicLobbySnapshot;
          reconnectToken: string;
        }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${code}/join`,
          'POST',
          {
            avatarId: get().selectedAvatarId,
            avatarColor: get().selectedAvatarColor,
          },
          token
        );
        set({
          lobby: res.room,
          reconnectToken: res.reconnectToken,
          snapshot: null,
          truthTimeline: null,
          chatMessages: [],
          whisperMessages: [],
          myVoteTarget: null,
          medicShieldTarget: null,
          analystAudited: false,
          loading: false,
        });
        get().connectSocket();
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not join room');
        set({ loading: false });
        return false;
      }
    },

    fetchPublicRooms: async () => {
      const base = normalizeServerUrl(get().serverUrl);
      try {
        const res = await apiJson<{ rooms: PublicLobbySnapshot[] }>(
          `${base}/api/rooms/public`,
          'GET'
        );
        set({ publicRooms: res.rooms });
        return res.rooms;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not fetch public lobbies');
        return [];
      }
    },

    quickPlay: async (targetPlayers, botDifficulty, autoFillBots = true) => {
      const { token, serverUrl } = get();
      if (!token) {
        showError('Sign in first.');
        return false;
      }
      set({ loading: true, errorBanner: null });
      try {
        const res = await apiJson<{
          room: PublicLobbySnapshot;
          created: boolean;
          reconnectToken: string;
        }>(
          `${normalizeServerUrl(serverUrl)}/api/matchmaking/quick-play`,
          'POST',
          {
            targetPlayers,
            botDifficulty,
            autoFillBots,
            preset: 'STANDARD',
            avatarId: get().selectedAvatarId,
            avatarColor: get().selectedAvatarColor,
          },
          token
        );
        set({
          lobby: res.room,
          reconnectToken: res.reconnectToken,
          snapshot: null,
          truthTimeline: null,
          chatMessages: [],
          whisperMessages: [],
          myVoteTarget: null,
          medicShieldTarget: null,
          analystAudited: false,
          readyToVoteSent: false,
          loading: false,
        });
        get().connectSocket();
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Quick Play matchmaking failed');
        set({ loading: false });
        return false;
      }
    },

    updateRoomVisibility: async (visibility, autoFillBots, targetPlayers) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/visibility`,
          'POST',
          { visibility, autoFillBots, targetPlayers },
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to update room visibility');
      }
    },

    toggleReady: async (isReady) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/ready`,
          'POST',
          { isReady },
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to update ready state');
      }
    },

    updatePreset: async (preset) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/preset`,
          'POST',
          { preset },
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to update preset');
      }
    },

    startMatch: async () => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return false;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot; matchId: string }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/start`,
          'POST',
          {},
          token
        );
        set({ lobby: res.room });
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Cannot start match yet');
        return false;
      }
    },

    rematchRoom: async () => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return false;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/rematch`,
          'POST',
          {},
          token
        );
        set({
          lobby: res.room,
          snapshot: null,
          truthTimeline: null,
          chatMessages: [],
          whisperMessages: [],
          myVoteTarget: null,
          medicShieldTarget: null,
          analystAudited: false,
        });
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Unable to start rematch');
        return false;
      }
    },

    fetchDailyCase: async () => {
      const base = normalizeServerUrl(get().serverUrl);
      try {
        return await apiJson<DailyCasePayload>(`${base}/api/daily-case`, 'GET');
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not load Daily Case');
        return null;
      }
    },

    submitDailyCase: async (caseDate, selectedSuspectId, elapsedSec) => {
      const { serverUrl, token } = get();
      try {
        const result = await apiJson<DailyCaseResult>(
          `${normalizeServerUrl(serverUrl)}/api/daily-case/submit`,
          'POST',
          { caseDate, selectedSuspectId, elapsedSec },
          token
        );
        set({ dailyStreak: result.streak });
        return result;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to submit Daily Case');
        return null;
      }
    },

    fetchProfile: async () => {
      const { serverUrl, token } = get();
      if (!token) return;
      try {
        const res = await apiJson<ProfileSummary>(
          `${normalizeServerUrl(serverUrl)}/api/profile`,
          'GET',
          undefined,
          token
        );
        set({ profileSummary: res, dailyStreak: res.dailyStreak });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Could not load profile');
      }
    },

    reportPlayer: async (reportedUserId, category, chatExcerpt) => {
      const { serverUrl, token, snapshot } = get();
      if (!token) {
        showError('Sign in to report a player.');
        return false;
      }
      try {
        await apiJson(
          `${normalizeServerUrl(serverUrl)}/api/moderation/report`,
          'POST',
          {
            reportedUserId,
            matchId: snapshot?.matchId,
            category,
            chatExcerpt,
          },
          token
        );
        showAlert('Report submitted to moderation.');
        return true;
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to submit report');
        return false;
      }
    },

    connectSocket: () => {
      const { serverUrl, token, reconnectToken } = get();
      if (!token && !reconnectToken) return;

      if (activeSocket) {
        activeSocket.removeAllListeners();
        activeSocket.disconnect();
        activeSocket = null;
      }

      const socket: TypedSocket = io(normalizeServerUrl(serverUrl), {
        auth: { token, reconnectToken },
        transports: ['websocket'],
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
      });

      activeSocket = socket;

      socket.on('connect', () => {
        set({ connected: true });
        const rt = get().reconnectToken;
        const lastAckSeq = get().snapshot?.seq ?? 0;
        if (rt) {
          socket.emit('room:reconnect', { reconnectToken: rt, lastAckSeq });
        }
      });

      socket.on('disconnect', () => {
        set({ connected: false });
      });

      socket.on('connect_error', (err) => {
        set({ connected: false });
        showError(`Socket error: ${err.message}`);
      });

      socket.on('lobby:updated', (lobby) => {
        // When host triggers Rematch, smoothly reset all connected players back to Lobby state
        const hadMatch = get().snapshot !== null;
        if (hadMatch && lobby.status === 'LOBBY' && lobby.matchId === null) {
          set({
            lobby,
            snapshot: null,
            truthTimeline: null,
            chatMessages: [],
            whisperMessages: [],
            myVoteTarget: null,
            medicShieldTarget: null,
            analystAudited: false,
          });
        } else {
          set({ lobby });
        }
      });

      socket.on('match:snapshot', (snapshot) => {
        const prev = get().snapshot;
        // Reset per-round local selection markers when entering Voting / leaving Discussion
        const resetVote =
          prev && prev.phase !== 'VOTING' && snapshot.phase === 'VOTING'
            ? { myVoteTarget: null }
            : {};
        const resetReady =
          prev && prev.phase !== snapshot.phase ? { readyToVoteSent: false } : {};
        set({ snapshot, ...resetVote, ...resetReady });
      });

      socket.on('match:phase_change', (payload) => {
        if (payload.phase !== 'MISSION') {
          set({ watchingCctvRoom: null });
        }
        if (payload.phase === 'VOTING') {
          set({ myVoteTarget: null });
          playFeedback('voteCountdownTick', get().soundMuted);
          showAlert('Voting phase open — cast your secret vote.');
        } else if (payload.phase === 'EVIDENCE') {
          playFeedback('cluePin', get().soundMuted);
          showAlert('Evidence Sync — inspect your pocket Case File.');
        } else if (payload.phase === 'DISCUSSION') {
          playFeedback('cluePin', get().soundMuted);
          showAlert('Discussion open — pin clues & cross-reference.');
        } else if (payload.phase === 'ENDED') {
          playFeedback('matchReveal', get().soundMuted);
        }
      });

      socket.on('match:ticker', (item) => {
        set({ latestTicker: item });
        if (item.kind === 'SABOTAGE') {
          playFeedback('sabotageAlarm', get().soundMuted);
        } else if (item.kind === 'MISSION') {
          playFeedback('missionSuccess', get().soundMuted);
        }
      });

      socket.on('chat:emote_received', (ev) => {
        if (get().blockedUserIds.includes(ev.senderId)) return;
        const item: FloatingEmoteItem = {
          id: `em_${ev.senderId}_${ev.sentAtMs}_${Math.random().toString(36).slice(2, 5)}`,
          displayName: ev.displayName,
          emote: ev.emote,
          color: ev.color,
        };
        set((state) => ({
          floatingEmotes: [...state.floatingEmotes.slice(-5), item],
          overheadEmotes: { ...state.overheadEmotes, [ev.senderId]: ev.emote },
        }));
        playFeedback('chatPing', get().soundMuted);
        setTimeout(() => {
          set((state) => {
            const nextOverhead = { ...state.overheadEmotes };
            if (nextOverhead[ev.senderId] === ev.emote) {
              delete nextOverhead[ev.senderId];
            }
            return {
              floatingEmotes: state.floatingEmotes.filter((e) => e.id !== item.id),
              overheadEmotes: nextOverhead,
            };
          });
        }, 2800);
      });

      socket.on('chat:typing_update', (ev) => {
        set((state) => {
          const filtered = state.typingPlayers.filter((t) => t.playerId !== ev.playerId);
          if (!ev.isActive) return { typingPlayers: filtered };
          return {
            typingPlayers: [
              ...filtered.slice(-2),
              { playerId: ev.playerId, displayName: ev.displayName, activity: ev.activity },
            ],
          };
        });
        if (ev.isActive) {
          setTimeout(() => {
            set((state) => ({
              typingPlayers: state.typingPlayers.filter((t) => t.playerId !== ev.playerId),
            }));
          }, 3500);
        }
      });

      socket.on('arena:positions', (positions) => {
        set({ arenaPositions: positions });
      });

      socket.on('arena:cctv_status', (payload) => {
        set({ activeCctvRooms: payload.activeCams });
      });

      socket.on('arena:shards', (shards) => {
        set({ arenaShards: shards });
      });

      socket.on('arena:vent_alert', (payload) => {
        playFeedback('ventClank', get().soundMuted);
        showAlert(`⚠ ${payload.message}`);
      });

      socket.on('pinboard:links_updated', (links) => {
        set({ clueLinks: links });
      });

      socket.on('tech:door_logs', (logs) => {
        playFeedback('shardScan', get().soundMuted);
        set({ techDoorLogs: logs });
      });

      socket.on('clue:received', (clue) => {
        playFeedback('shardScan', get().soundMuted);
        showAlert(`🔍 New Clue: ${clue.headline.slice(0, 60)}`);
      });

      socket.on('chat:broadcast', (msg) => {
        if (get().blockedUserIds.includes(msg.senderId)) return;
        set((state) => ({
          chatMessages: [
            ...state.chatMessages.slice(-99),
            {
              id: `${msg.senderId}_${msg.sentAtMs}_${Math.random().toString(36).slice(2, 6)}`,
              senderId: msg.senderId,
              text: msg.text,
              sentAtMs: msg.sentAtMs,
              mood: msg.mood ?? 'CALM',
              targetPlayerId: msg.targetPlayerId,
            },
          ],
        }));
      });

      socket.on('voice:state', (ev) => {
        if (get().blockedUserIds.includes(ev.playerId)) return;
        set((state) => {
          const without = state.speakingPlayerIds.filter((id) => id !== ev.playerId);
          return {
            speakingPlayerIds: ev.speaking ? [...without, ev.playerId] : without,
          };
        });
      });

      socket.on('voice:clip', (clip) => {
        if (get().blockedUserIds.includes(clip.playerId)) return;
        playVoiceClip(clip, get().soundMuted || get().voiceDeafened);
        set((state) => ({
          chatMessages: [
            ...state.chatMessages.slice(-99),
            {
              id: `vc_${clip.playerId}_${Date.now()}`,
              senderId: clip.playerId,
              text: `VOICE TRANSMISSION (${Math.max(1, Math.round(clip.durationMs / 1000))}s)`,
              sentAtMs: Date.now(),
              mood: 'CALM',
              isVoice: true,
            },
          ],
        }));
      });

      socket.on('chat:whisper_received', (msg) => {
        if (get().blockedUserIds.includes(msg.fromPlayerId)) return;
        set((state) => ({
          whisperMessages: [
            ...state.whisperMessages.slice(-99),
            {
              id: `w_${msg.fromPlayerId}_${msg.sentAtMs}_${Math.random().toString(36).slice(2, 6)}`,
              senderId: msg.fromPlayerId,
              text: msg.text,
              sentAtMs: msg.sentAtMs,
              isWhisper: true,
            },
          ],
        }));
        showAlert('New Proximity Whisper received!');
      });

      socket.on('match:error', (err) => {
        showError(err.message || err.code);
      });

      socket.on('match:truth_timeline', (timeline) => {
        set({ truthTimeline: timeline });
      });
    },

    disconnectSocket: () => {
      if (activeSocket) {
        activeSocket.removeAllListeners();
        activeSocket.disconnect();
        activeSocket = null;
      }
      set({ connected: false });
    },

    leaveToHome: () => {
      get().disconnectSocket();
      set({
        lobby: null,
        snapshot: null,
        truthTimeline: null,
        reconnectToken: null,
        chatMessages: [],
        whisperMessages: [],
        myVoteTarget: null,
        medicShieldTarget: null,
        analystAudited: false,
      });
    },

    moveToRoom: (targetRoom) => {
      playFeedback('tapMove', get().soundMuted);
      activeSocket?.emit('action:move', {
        clientActionId: generateActionId(),
        targetRoom,
      });
    },

    submitTask: (missionId, solutionHash, elapsedMs) => {
      const cur = get().snapshot;
      if (cur?.myState.completedMissionIds?.includes(missionId)) {
        return;
      }
      if (cur) {
        const nextCompleted = [...(cur.myState.completedMissionIds ?? []), missionId];
        set({
          snapshot: {
            ...cur,
            myState: {
              ...cur.myState,
              completedMissionIds: nextCompleted,
            },
          },
        });
      }
      playFeedback('missionSuccess', get().soundMuted);
      activeSocket?.emit('action:task_submit', {
        clientActionId: generateActionId(),
        missionId,
        solutionHash,
        elapsedMs,
      });
      showAlert(`Mission completed: ${missionId.replace(/_/g, ' ')}`);
    },

    triggerSabotage: (kind, targetRoom) => {
      activeSocket?.emit('action:sabotage', {
        clientActionId: generateActionId(),
        kind,
        targetRoom,
      });
      showAlert(`Sabotage triggered: ${kind.replace(/_/g, ' ')}`);
    },

    triggerDiagnosticPing: (targetRoom) => {
      activeSocket?.emit('action:diagnostic_ping', {
        clientActionId: generateActionId(),
        targetRoom,
      });
      showAlert(`Diagnostic Ping dropped on ${targetRoom}`);
    },

    medicShield: (targetPlayerId) => {
      activeSocket?.emit('action:medic_shield', {
        clientActionId: generateActionId(),
        targetPlayerId,
      });
      set({ medicShieldTarget: targetPlayerId });
      showAlert('Medic Shield armed.');
    },

    analystAudit: (clueId) => {
      activeSocket?.emit('action:analyst_audit', {
        clientActionId: generateActionId(),
        clueId,
      });
      set({ analystAudited: true });
      showAlert('Audit requested.');
    },

    shareClue: (clueId, redactField) => {
      playFeedback('cluePin', get().soundMuted);
      activeSocket?.emit('clue:share', {
        clientActionId: generateActionId(),
        clueId,
        redactField,
      });
      showAlert('Clue pinned to board.');
    },

    forgeClue: (clueId, field, fakeValue) => {
      activeSocket?.emit('clue:forge', {
        clientActionId: generateActionId(),
        clueId,
        field,
        fakeValue,
      });
      showAlert('Clue forged silently.');
    },

    reactToClue: (clueId, reaction) => {
      activeSocket?.emit('clue:react', {
        clientActionId: generateActionId(),
        clueId,
        reaction,
      });
    },

    sendChat: (text, mood = 'CALM', targetPlayerId) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      activeSocket?.emit('chat:message', {
        clientActionId: generateActionId(),
        text: cleaned,
        mood,
        ...(targetPlayerId ? { targetPlayerId } : {}),
      });
    },

    sendVoiceState: (speaking, micEnabled) => {
      activeSocket?.emit('voice:state', { speaking, micEnabled });
    },

    sendVoiceClip: (clip) => {
      activeSocket?.emit('voice:clip', clip);
    },

    sendWhisper: (targetPlayerId, text) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      activeSocket?.emit('chat:whisper', {
        clientActionId: generateActionId(),
        targetPlayerId,
        text: cleaned,
      });
      const me = get().user;
      if (me) {
        set((state) => ({
          whisperMessages: [
            ...state.whisperMessages.slice(-99),
            {
              id: `ws_${Date.now()}`,
              senderId: me.id,
              text: `[To partner] ${cleaned}`,
              sentAtMs: Date.now(),
              isWhisper: true,
            },
          ],
        }));
      }
    },

    castVote: (targetPlayerId) => {
      playFeedback('voteLock', get().soundMuted);
      activeSocket?.emit('vote:cast', {
        clientActionId: generateActionId(),
        targetPlayerId,
      });
      set({ myVoteTarget: targetPlayerId });
    },

    markReadyToVote: () => {
      activeSocket?.emit('discussion:ready_to_vote', {
        clientActionId: generateActionId(),
      });
      set({ readyToVoteSent: true });
      showAlert('Marked Ready to Vote — waiting on other human players.');
    },

    sendEmote: (emote) => {
      activeSocket?.emit('chat:emote', {
        clientActionId: generateActionId(),
        emote,
      });
    },

    sendTyping: (activity, isActive) => {
      activeSocket?.emit('chat:typing', { activity, isActive });
    },

    sendArenaPosition: (p) => {
      activeSocket?.emit('arena:move_pos', p);
    },

    toggleCctv: (active, camRoomId) => {
      set({ watchingCctvRoom: active ? camRoomId ?? 'HUB' : null });
      activeSocket?.emit('arena:cctv_toggle', { active, camRoomId });
    },

    callEmergencyMeeting: () => {
      playFeedback('emergencyAlarm', get().soundMuted);
      activeSocket?.emit('action:emergency_meeting', {
        clientActionId: generateActionId(),
      });
    },

    useVent: (targetRoom) => {
      playFeedback('tapMove', get().soundMuted);
      activeSocket?.emit('action:vent', {
        clientActionId: generateActionId(),
        targetRoom,
      });
      showAlert(`Vented to ${targetRoom}!`);
    },

    scanShard: (shardId) => {
      playFeedback('shardScan', get().soundMuted);
      activeSocket?.emit('action:scan_shard', {
        clientActionId: generateActionId(),
        shardId,
      });
    },

    requestTechDoorLogs: () => {
      activeSocket?.emit('action:tech_logs', {
        clientActionId: generateActionId(),
      });
    },

    linkClues: (clueAId, clueBId, label) => {
      playFeedback('cluePin', get().soundMuted);
      activeSocket?.emit('pinboard:link_clues', {
        clientActionId: generateActionId(),
        clueAId,
        clueBId,
        label,
      });
    },

    updateMapId: async (mapId) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/map`,
          'POST',
          { mapId },
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to update map');
      }
    },

    updateWildcards: async (enabled) => {
      const { token, serverUrl, lobby } = get();
      if (!token || !lobby) return;
      try {
        const res = await apiJson<{ room: PublicLobbySnapshot }>(
          `${normalizeServerUrl(serverUrl)}/rooms/${lobby.roomCode}/wildcards`,
          'POST',
          { enabled },
          token
        );
        set({ lobby: res.room });
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to toggle wildcard roles');
      }
    },

    fetchLeaderboard: async () => {
      const base = normalizeServerUrl(get().serverUrl);
      try {
        const res = await apiJson<{ leaderboard: LeaderboardRow[] }>(
          `${base}/api/leaderboard`,
          'GET'
        );
        set({ leaderboard: res.leaderboard });
      } catch {
        // Non-blocking leaderboard fetch
      }
    },
  };
});
