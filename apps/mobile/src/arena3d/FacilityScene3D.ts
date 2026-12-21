import * as THREE from 'three';
import {
  ARENA_PHYSICS,
  VISOR_TINT_COLORS,
  findNearbyShard3D,
  findNearbyTerminal3D,
  findNearbyVent3D,
  getMapLayout3D,
  isNearCctvConsole3D,
  isNearEmergencyButton3D,
  isNearTechDesk3D,
  pointInRect,
  resolveSlidePosition3D,
  type ArenaPlayerPosition,
  type CompanionPetId,
  type CosmeticHeadgearId,
  type DataShard3D,
  type DoorId,
  type FloorRect,
  type MapId,
  type MapLayout3D,
  type MissionTerminal3D,
  type RoomId,
  type VentLocation3D,
  type VisorTintId,
} from '@deception/shared';
import type { GraphicsQuality } from '../store/settingsStore';
import { createProceduralTextures, type ProceduralTexturePack } from './proceduralTextures';
import {
  attachCompanionPet3D,
  attachHeadgear3D,
  createArticulatedAgentRig,
  updateArticulatedRig,
  type ArticulatedAgentRig,
} from './CharacterRig3D';

export interface ProjectedNameplate {
  playerId: string;
  displayName: string;
  color: string;
  isContained: boolean;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export interface NextTaskIndicator {
  missionId: string;
  roomId: RoomId;
  distance: number;
  /** Direction arrow angle in radians (0 = right, -PI/2 = up/north). */
  angleRad: number;
}

const ROOM_ATMOSPHERE_COLOR: Record<RoomId, string> = {
  CONTROL: '#22D3EE',     // Cyan
  POWER: '#EF4444',       // Red
  SECURITY: '#F59E0B',    // Amber
  LAB: '#A78BFA',         // Violet
  MEDICAL: '#10B981',     // Emerald
  HUB: '#60A5FA',         // Steel-blue
  CARGO: '#D99B26',       // Industrial Amber
  OBSERVATION: '#67E8F9', // Starlight Ice-Cyan
  COMMS: '#60A5FA',       // Deep Radio Blue
  QUARTERS: '#F4A261',    // Warm Tungsten
};

type AgentRig = ArticulatedAgentRig;

interface PooledParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseOpacity: number;
}

export type CameraMode3D = 'CLOSE' | 'OVERHEAD';

interface DoorVisual {
  doorId: DoorId;
  from: RoomId;
  to: RoomId;
  x: number;
  z: number;
  isNS: boolean;
  leftLeaf: THREE.Mesh;
  rightLeaf: THREE.Mesh;
  openAmount: number;
  barrier: THREE.Mesh;
  frameMat: THREE.MeshStandardMaterial;
  ledBarMat: THREE.MeshBasicMaterial;
}

interface TerminalVisual {
  missionId: string;
  beacon: THREE.Mesh;
  ring: THREE.Mesh;
  halo: THREE.Mesh;
  baseColor: string;
}

function computeAdaptiveFov(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return 68;
  const clamped = Math.max(0.4, Math.min(2.2, aspect));
  // Widen vertical FOV on portrait/mobile screens so horizontal view angle stays generous
  if (clamped < 1) {
    return Math.min(82, 56 + (1 - clamped) * 44);
  }
  return 56;
}

function getClosedWallSegments(
  start: number,
  end: number,
  isWallAt: (pos: number) => boolean
): Array<[number, number]> {
  const step = 0.25;
  const segments: Array<[number, number]> = [];
  let inWall = false;
  let segStart = start;
  for (let p = start; p < end - 0.01; p += step) {
    const mid = Math.min(end, p + step * 0.5);
    const shouldBuild = isWallAt(mid);
    if (shouldBuild && !inWall) {
      inWall = true;
      segStart = p;
    } else if (!shouldBuild && inWall) {
      inWall = false;
      if (p - segStart >= 0.35) {
        segments.push([segStart, p]);
      }
    }
  }
  if (inWall && end - segStart >= 0.35) {
    segments.push([segStart, end]);
  }
  return segments;
}

interface FlickerFixture {
  light: THREE.PointLight;
  barMat: THREE.MeshBasicMaterial;
  coneMat: THREE.MeshBasicMaterial;
  baseIntensity: number;
  baseConeOpacity: number;
  phase: number;
}

const STEAM_PIPE_NOZZLES: Array<{ x: number; y: number; z: number; vx: number; vz: number }> = [
  { x: 18.4, y: 1.5, z: 13.8, vx: -1.1, vz: 0 },
  { x: 10.6, y: 1.4, z: 17.8, vx: 0, vz: -1.0 },
  { x: -18.4, y: 1.4, z: 13.6, vx: 1.0, vz: 0 },
  { x: -10.4, y: 1.4, z: 17.8, vx: 0, vz: -0.9 },
];

function enableShadowsRecursive(obj: THREE.Object3D, cast: boolean, receive: boolean): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function addContactShadowDisc(parent: THREE.Group, x: number, z: number, radiusX: number, radiusZ: number, opacity = 0.42): void {
  const geo = new THREE.CircleGeometry(1, 18);
  const mat = new THREE.MeshBasicMaterial({
    color: '#020408',
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const disc = new THREE.Mesh(geo, mat);
  disc.rotation.x = -Math.PI / 2;
  disc.scale.set(radiusX, radiusZ, 1);
  disc.position.set(x, 0.012, z);
  parent.add(disc);
}

function addFloorSlab(
  parent: THREE.Group,
  rect: FloorRect,
  colorHex: string,
  trimColor?: string,
  floorMap?: THREE.DataTexture,
  normalMap?: THREE.DataTexture,
  roughnessMap?: THREE.DataTexture,
  bumpMap?: THREE.DataTexture
): void {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: roughnessMap ? 1.0 : 0.62,
    metalness: 0.48,
    map: floorMap ?? null,
    normalMap: normalMap ?? null,
    normalScale: normalMap ? new THREE.Vector2(0.85, 0.85) : new THREE.Vector2(0, 0),
    roughnessMap: roughnessMap ?? null,
    bumpMap: normalMap ? null : bumpMap ?? null,
    bumpScale: bumpMap ? 0.04 : 0,
  });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), mat);
  floor.position.set(cx, -0.08, cz);
  floor.receiveShadow = true;
  parent.add(floor);

  if (trimColor) {
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(trimColor),
      emissive: new THREE.Color(trimColor),
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.5,
    });
    const thick = 0.12;
    const h = 0.14;
    const north = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick), trimMat);
    north.position.set(cx, 0.07, rect.minZ + thick / 2);
    const south = north.clone();
    south.position.z = rect.maxZ - thick / 2;
    const west = new THREE.Mesh(new THREE.BoxGeometry(thick, h, d), trimMat);
    west.position.set(rect.minX + thick / 2, 0.07, cz);
    const east = west.clone();
    east.position.x = rect.maxX - thick / 2;
    parent.add(north, south, west, east);
  }
}

function addCutawayWallsForRect(
  parent: THREE.Group,
  rect: FloorRect,
  allWalkableRects: readonly FloorRect[],
  wallMat: THREE.MeshStandardMaterial,
  capMat: THREE.MeshStandardMaterial,
  trimColor: string,
  aoMat: THREE.MeshBasicMaterial,
  options: {
    isCorridor?: boolean;
    lowNorth?: boolean;
    lowEast?: boolean;
  } = {}
): void {
  const { isCorridor = false, lowNorth = false, lowEast = false } = options;
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;
  const t = 0.26;
  const capH = 0.1;
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(trimColor),
    emissive: new THREE.Color(trimColor),
    emissiveIntensity: isCorridor ? 0.38 : 0.72,
    roughness: 0.3,
    metalness: 0.5,
  });

  const isExterior = (x: number, z: number): boolean =>
    !allWalkableRects.some((r) => pointInRect(x, z, r, 0.01));

  const placeHorizontalSegment = (
    x0: number,
    x1: number,
    edgeZ: number,
    outDirZ: -1 | 1,
    height: number
  ) => {
    const len = x1 - x0;
    const midX = (x0 + x1) / 2;
    const wallZ = edgeZ + outDirZ * (t / 2);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(len + t * 0.6, height, t), wallMat);
    wall.position.set(midX, height / 2, wallZ);
    wall.castShadow = true;
    wall.receiveShadow = true;
    parent.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + t * 0.8, capH, t + 0.08), capMat);
    cap.position.set(midX, height + capH / 2, wallZ);
    cap.receiveShadow = true;
    parent.add(cap);

    const baseStrip = new THREE.Mesh(
      new THREE.BoxGeometry(len + 0.04, 0.1, 0.05),
      trimMat
    );
    baseStrip.position.set(midX, 0.08, edgeZ - outDirZ * 0.02);
    parent.add(baseStrip);

    const ao = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.52), aoMat);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(midX, 0.011, edgeZ - outDirZ * 0.26);
    parent.add(ao);
  };

  const placeVerticalSegment = (
    z0: number,
    z1: number,
    edgeX: number,
    outDirX: -1 | 1,
    height: number
  ) => {
    const len = z1 - z0;
    const midZ = (z0 + z1) / 2;
    const wallX = edgeX + outDirX * (t / 2);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(t, height, len + t * 0.6), wallMat);
    wall.position.set(wallX, height / 2, midZ);
    wall.castShadow = true;
    wall.receiveShadow = true;
    parent.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(t + 0.08, capH, len + t * 0.8), capMat);
    cap.position.set(wallX, height + capH / 2, midZ);
    cap.receiveShadow = true;
    parent.add(cap);

    const baseStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.1, len + 0.04),
      trimMat
    );
    baseStrip.position.set(edgeX - outDirX * 0.02, 0.08, midZ);
    parent.add(baseStrip);

    const ao = new THREE.Mesh(new THREE.PlaneGeometry(0.52, len), aoMat);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(edgeX - outDirX * 0.26, 0.011, midZ);
    parent.add(ao);
  };

  const northH = lowNorth ? 0.92 : isCorridor ? 1.55 : 2.15;
  const southH = isCorridor ? 0.85 : 0.92;
  const westH = isCorridor ? 1.25 : 1.48;
  const eastH = lowEast ? 0.92 : isCorridor ? 1.25 : 1.48;

  for (const [x0, x1] of getClosedWallSegments(rect.minX, rect.maxX, (x) =>
    isExterior(x, rect.minZ - 0.28)
  )) {
    placeHorizontalSegment(x0, x1, rect.minZ, -1, northH);
  }
  for (const [x0, x1] of getClosedWallSegments(rect.minX, rect.maxX, (x) =>
    isExterior(x, rect.maxZ + 0.28)
  )) {
    placeHorizontalSegment(x0, x1, rect.maxZ, 1, southH);
  }
  for (const [z0, z1] of getClosedWallSegments(rect.minZ, rect.maxZ, (z) =>
    isExterior(rect.minX - 0.28, z)
  )) {
    placeVerticalSegment(z0, z1, rect.minX, -1, westH);
  }
  for (const [z0, z1] of getClosedWallSegments(rect.minZ, rect.maxZ, (z) =>
    isExterior(rect.maxX + 0.28, z)
  )) {
    placeVerticalSegment(z0, z1, rect.maxX, 1, eastH);
  }

  // Grounded corner pillars on rooms for strong architectural silhouette
  if (!isCorridor) {
    const pillarGeo = new THREE.BoxGeometry(t * 2, northH * 0.78, t * 2);
    const corners: Array<[number, number]> = [
      [rect.minX, rect.minZ],
      [rect.maxX, rect.minZ],
      [rect.minX, rect.maxZ],
      [rect.maxX, rect.maxZ],
    ];
    for (const [px, pz] of corners) {
      const p = new THREE.Mesh(pillarGeo, wallMat);
      p.position.set(px, (northH * 0.78) / 2, pz);
      p.castShadow = true;
      p.receiveShadow = true;
      parent.add(p);
      addContactShadowDisc(parent, px, pz, 0.52, 0.52, 0.34);
    }
  }
  void w;
  void d;
  void cx;
  void cz;
}

/**
 * Shared pure Three.js scene controller driving both Expo Web (<canvas>)
 * and Android Expo Go (expo-gl GLView). Zero React/DOM dependencies!
 */
export class FacilityScene3D {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ProceduralTexturePack;
  private readonly mapId: MapId;
  private readonly layout: MapLayout3D;
  private readonly fog: THREE.FogExp2;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly followLight: THREE.PointLight;
  private readonly flashlightTargetLight: THREE.PointLight;
  private readonly strobeLight: THREE.PointLight;
  private readonly spotlightCutscene: THREE.PointLight;
  private readonly agents = new Map<string, AgentRig>();
  private readonly doors: DoorVisual[] = [];
  private readonly terminals: TerminalVisual[] = [];
  private readonly roomLights: Array<{ light: THREE.PointLight; baseIntensity: number }> = [];
  private readonly flickerFixtures: FlickerFixture[] = [];
  private readonly volumetricCones: THREE.Mesh[] = [];
  private readonly animatedProps: Array<{ update: (t: number, dt: number) => void }> = [];
  private readonly dustPool: PooledParticle[] = [];
  private readonly sparkPool: PooledParticle[] = [];
  private readonly steamPool: PooledParticle[] = [];
  private readonly cctvLedMats = new Map<RoomId, THREE.MeshBasicMaterial>();
  private readonly shardMeshes = new Map<string, { mesh: THREE.Mesh; data: DataShard3D }>();
  private readonly containmentPod: THREE.Mesh;
  private readonly projVec = new THREE.Vector3();

  private dustMotesPoints: THREE.Points | null = null;
  private exteriorSnowPoints: THREE.Points | null = null;
  private snowVelocities: Float32Array | null = null;
  private exteriorPlanet: THREE.Mesh | null = null;
  private serverLedInst: THREE.InstancedMesh | null = null;
  private serverLedBaseColors: Array<{ r: number; g: number; b: number; phase: number }> = [];

  private graphicsQuality: GraphicsQuality;
  private reducedMotion: boolean;
  private localPlayerId: string;
  private localX = 0;
  private localZ = 0;
  private localYaw = 0;
  private clockSec = 0;
  private dustCooldown = 0;
  private sparkCooldown = 0;
  private steamCooldown = 0;
  private pipeSteamCooldown = 0;
  private ledTickCooldown = 0;
  private walkBobPhase = 0;
  private walkBobBlend = 0;
  private cameraMode: CameraMode3D = 'CLOSE';
  private activeCctvRooms = new Set<RoomId>();
  private watchingCctvRoom: RoomId | null = null;
  private cutsceneActive = false;
  private cutsceneAccentColor = '#22D3EE';
  private currentShards: DataShard3D[] = [];
  private containedPodTargetId: string | null = null;

  constructor(
    localPlayerId: string,
    localColor: string,
    initialRoom: RoomId,
    aspect = 9 / 14,
    localDisplayName = 'You',
    mapId: MapId = 'LAST_FACILITY',
    localHeadgear: CosmeticHeadgearId = 'NONE',
    localVisorTint: VisorTintId = 'CYAN',
    localPet: CompanionPetId = 'NONE',
    graphicsQuality: GraphicsQuality = 'BALANCED',
    reducedMotion = false
  ) {
    this.localPlayerId = localPlayerId;
    this.mapId = mapId;
    this.layout = getMapLayout3D(mapId);
    this.graphicsQuality = graphicsQuality;
    this.reducedMotion = reducedMotion;
    this.textures = createProceduralTextures();
    const spawn = this.layout.rooms[initialRoom]?.center ?? { x: 0, z: 0 };
    this.localX = spawn.x;
    this.localZ = spawn.z;

    const isCryo = mapId === 'CRYO_STATION_ZERO';
    const isAegis = mapId === 'AEGIS_ORBITAL_STATION';
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(isCryo ? '#061523' : '#04070F');
    this.fog = new THREE.FogExp2(
      isCryo ? '#0B2034' : '#050812',
      isCryo ? 0.013 : isAegis ? 0.009 : 0.011
    );
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      computeAdaptiveFov(aspect),
      aspect,
      0.5,
      isAegis ? 240 : 180
    );
    this.camera.position.set(this.localX, 10.6, this.localZ + 11.8);
    this.camera.lookAt(this.localX, 0.8, this.localZ - 0.5);

    // 3-Point Cinematic Key (Shadow-Casting) + Fill + Rim Lighting
    this.ambientLight = new THREE.AmbientLight(isCryo ? '#BAE6FD' : '#94A3B8', isCryo ? 0.72 : 0.52);
    this.scene.add(this.ambientLight);

    const shadowSpan = isAegis ? 40 : 26;
    this.keyLight = new THREE.DirectionalLight(isCryo ? '#E0F2FE' : '#F8EBD7', 1.45);
    this.keyLight.position.set(isAegis ? 22 : 16, isAegis ? 36 : 28, isAegis ? 24 : 18);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = isAegis ? 96 : 68;
    this.keyLight.shadow.camera.left = -shadowSpan;
    this.keyLight.shadow.camera.right = shadowSpan;
    this.keyLight.shadow.camera.top = shadowSpan;
    this.keyLight.shadow.camera.bottom = -shadowSpan;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(isCryo ? '#38BDF8' : '#E63946', 0.58);
    rimLight.position.set(-18, 14, -18);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight('#2EC4B6', 0.36);
    fillLight.position.set(12, 8, -14);
    this.scene.add(fillLight);

    this.followLight = new THREE.PointLight(isCryo ? '#67E8F9' : '#22D3EE', 14, 20, 1.3);
    this.followLight.position.set(this.localX, 4.2, this.localZ);
    this.scene.add(this.followLight);

    this.flashlightTargetLight = new THREE.PointLight('#E0F2FE', 5, 15, 1.15);
    this.scene.add(this.flashlightTargetLight);

    this.strobeLight = new THREE.PointLight('#F43F5E', 0, 26, 1.1);
    this.strobeLight.position.set(0, 6.2, 0);
    this.scene.add(this.strobeLight);

    this.spotlightCutscene = new THREE.PointLight('#22D3EE', 0, 12, 1.1);
    this.scene.add(this.spotlightCutscene);

    // Holographic Containment Glass Pod / Beam shown around eliminated player
    this.containmentPod = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.05, 3.6, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#22D3EE',
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.containmentPod.visible = false;
    this.scene.add(this.containmentPod);

    this.buildEnvironment();
    this.buildExteriorBackdrop();
    this.buildParticlePools();
    this.buildDustMotes();

    // Spawn local player articulated sci-fi operative rig with equipped 3D cosmetics
    const localRig = createArticulatedAgentRig(
      localColor,
      localDisplayName,
      localHeadgear,
      localVisorTint,
      localPet
    );
    enableShadowsRecursive(localRig.root, true, true);
    localRig.targetX = this.localX;
    localRig.targetZ = this.localZ;
    localRig.root.position.set(this.localX, 0, this.localZ);
    this.agents.set(localPlayerId, localRig);
    this.scene.add(localRig.root);

    this.applyGraphicsQualitySettings();
  }

  public setGraphicsQuality(q: GraphicsQuality): void {
    if (this.graphicsQuality === q) return;
    this.graphicsQuality = q;
    this.applyGraphicsQualitySettings();
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  private applyGraphicsQualitySettings(): void {
    const isPerf = this.graphicsQuality === 'PERFORMANCE';
    const isUltra = this.graphicsQuality === 'ULTRA';

    this.keyLight.castShadow = !isPerf;
    if (!isPerf) {
      const sz = isUltra ? 2048 : 1024;
      if (this.keyLight.shadow.mapSize.x !== sz) {
        this.keyLight.shadow.mapSize.set(sz, sz);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    }

    for (const cone of this.volumetricCones) {
      cone.visible = !isPerf;
      const mat = cone.material as THREE.MeshBasicMaterial;
      if (isUltra) {
        mat.opacity = 0.085;
      } else if (!isPerf) {
        mat.opacity = 0.045;
      }
    }

    if (this.dustMotesPoints) {
      this.dustMotesPoints.visible = !isPerf;
    }
  }

  private buildEnvironment(): void {
    const env = new THREE.Group();
    this.scene.add(env);

    // Subtle deep-station structural under-grid
    const grid = new THREE.GridHelper(
      this.mapId === 'AEGIS_ORBITAL_STATION' ? 92 : 64,
      this.mapId === 'AEGIS_ORBITAL_STATION' ? 46 : 32,
      '#1E293B',
      '#0B1220'
    );
    grid.position.y = -0.26;
    env.add(grid);

    const aoMat = new THREE.MeshBasicMaterial({
      color: '#02040A',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });

    const pillarTransforms: THREE.Matrix4[] = [];
    const tmpDummy = new THREE.Object3D();

    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    const isAegis = this.mapId === 'AEGIS_ORBITAL_STATION';
    const roomFloorTex = isCryo ? this.textures.cryoFloor : this.textures.metalFloor;
    const roomFloorNormal = isCryo ? this.textures.cryoFloorNormal : this.textures.metalFloorNormal;
    const roomFloorRough = isCryo
      ? this.textures.cryoFloorRoughness
      : this.textures.metalFloorRoughness;
    const roomFloorHex = isCryo ? '#9AD8EB' : '#D5E1EF';

    // Shared visible bulkhead wall materials for every room & corridor perimeter
    const wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isCryo ? '#8BA6BE' : '#7C8FA6'),
      roughness: 0.85,
      metalness: 0.5,
      emissive: new THREE.Color(isCryo ? '#0C2538' : '#0F172A'),
      emissiveIntensity: 0.42,
      map: this.textures.bulkheadWall,
      normalMap: this.textures.bulkheadWallNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: this.textures.bulkheadWallRoughness,
    });
    const wallCapMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isCryo ? '#BAE6FD' : '#94A3B8'),
      emissive: new THREE.Color(isCryo ? '#0E7490' : '#1E293B'),
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.78,
    });

    for (const room of Object.values(this.layout.rooms)) {
      if (!room) continue;
      const atmColor = isCryo ? '#67E8F9' : ROOM_ATMOSPHERE_COLOR[room.roomId];
      addFloorSlab(
        env,
        room.bounds,
        roomFloorHex,
        atmColor,
        roomFloorTex,
        roomFloorNormal,
        roomFloorRough,
        this.textures.metalFloorBump
      );
      const hasNorthViewport =
        room.roomId === 'CONTROL' ||
        room.roomId === 'SECURITY' ||
        room.roomId === 'OBSERVATION';
      const hasEastViewport = room.roomId === 'CARGO';
      addCutawayWallsForRect(
        env,
        room.bounds,
        this.layout.walkableRects,
        wallMat,
        wallCapMat,
        atmColor,
        aoMat,
        { lowNorth: hasNorthViewport, lowEast: hasEastViewport }
      );

      const light = new THREE.PointLight(atmColor, isCryo ? 13 : isAegis ? 14 : 11.5, isAegis ? 22 : 19, 1.3);
      light.position.set(room.center.x, 4.3, room.center.z);
      env.add(light);
      this.roomLights.push({ light, baseIntensity: isCryo ? 13 : 11.5 });

      // Overhead industrial light bar + subtle additive volumetric haze cone
      this.addOverheadLightFixture(env, room.center.x, 4.45, room.center.z, atmColor, false);

      // Collect ribbed bulkhead pillars for single InstancedMesh draw call
      const { minX, maxX, minZ } = room.bounds;
      for (const px of [minX + 1.2, maxX - 1.2]) {
        tmpDummy.position.set(px, 1.1, minZ + 0.35);
        tmpDummy.rotation.set(0, 0, 0);
        tmpDummy.scale.set(1, 1, 1);
        tmpDummy.updateMatrix();
        pillarTransforms.push(tmpDummy.matrix.clone());
      }
    }

    // Extra glowing cryogenic conduit pipes on Map 2 (CRYO_STATION_ZERO)
    if (isCryo) {
      const pipeMat = new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#06B6D4',
        emissiveIntensity: 0.72,
        roughness: 0.25,
        metalness: 0.6,
      });
      const pipeGeo = new THREE.CylinderGeometry(0.18, 0.18, 18, 8);
      pipeGeo.rotateZ(Math.PI / 2);
      for (const pz of [-15.5, 15.5]) {
        const pipe = new THREE.Mesh(pipeGeo, pipeMat);
        pipe.position.set(0, 2.7, pz);
        env.add(pipe);
      }
    }

    // Single InstancedMesh for sci-fi ribbed bulkhead pillars (ultra-low draw calls!)
    if (pillarTransforms.length > 0) {
      const ribGeo = new THREE.BoxGeometry(0.46, 2.2, 0.46);
      const ribMat = new THREE.MeshStandardMaterial({
        color: isCryo ? '#7C93AA' : '#586A80',
        roughness: 1.0,
        metalness: 0.62,
        map: this.textures.bulkheadWall,
        normalMap: this.textures.bulkheadWallNormal,
        roughnessMap: this.textures.bulkheadWallRoughness,
      });
      const ribInst = new THREE.InstancedMesh(ribGeo, ribMat, pillarTransforms.length);
      pillarTransforms.forEach((m, i) => ribInst.setMatrixAt(i, m));
      ribInst.instanceMatrix.needsUpdate = true;
      ribInst.castShadow = true;
      ribInst.receiveShadow = true;
      env.add(ribInst);
    }

    // Build detailed low-poly procedural interiors for all 6 rooms
    this.buildRoomInteriors(env);

    // Corridors + 8 Twin Sliding Sci-Fi Bulkhead Doors (D1–D8) + Guidance Chevrons + LED Status Bars
    const leafGeo = new THREE.BoxGeometry(0.24, 2.1, 1.72);
    const hazardMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: this.textures.hazardStripe,
      roughness: 0.55,
      metalness: 0.28,
    });
    const chevronMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: this.textures.walkwayChevron,
      roughness: 0.58,
      metalness: 0.25,
    });

    for (const cor of this.layout.corridors) {
      for (const rect of cor.rects) {
        addFloorSlab(
          env,
          rect,
          isCryo ? '#7DC4DC' : '#BCCADF',
          undefined,
          roomFloorTex,
          roomFloorNormal,
          roomFloorRough,
          this.textures.metalFloorBump
        );
        addCutawayWallsForRect(
          env,
          rect,
          this.layout.walkableRects,
          wallMat,
          wallCapMat,
          isCryo ? '#38BDF8' : '#334155',
          aoMat,
          {
            isCorridor: true,
            lowNorth: cor.doorId === 'D8',
            lowEast: cor.doorId === 'D6',
          }
        );
      }

      const isNS = cor.doorPos.orientation === 'NS';
      const threshold = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.95 : 4.0, 0.04, isNS ? 4.0 : 0.95),
        hazardMat
      );
      threshold.position.set(cor.doorPos.x, 0.02, cor.doorPos.z);
      threshold.receiveShadow = true;
      env.add(threshold);

      // Directional walkway guidance chevron strips flanking each door threshold
      for (const dir of [-1, 1]) {
        const strip = new THREE.Mesh(
          new THREE.PlaneGeometry(2.6, 1.15),
          chevronMat
        );
        strip.rotation.x = -Math.PI / 2;
        if (isNS) {
          strip.position.set(cor.doorPos.x + dir * 1.85, 0.014, cor.doorPos.z);
          if (dir === -1) strip.rotation.z = Math.PI;
        } else {
          strip.rotation.z = dir === -1 ? Math.PI / 2 : -Math.PI / 2;
          strip.position.set(cor.doorPos.x, 0.014, cor.doorPos.z + dir * 1.85);
        }
        strip.receiveShadow = true;
        env.add(strip);
      }

      const frameMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#22D3EE'),
        emissive: new THREE.Color('#22D3EE'),
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.7,
      });
      const postA = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.5, 0.34), frameMat);
      const postB = postA.clone();
      postA.castShadow = true;
      postB.castShadow = true;
      if (isNS) {
        postA.position.set(cor.doorPos.x, 1.25, cor.doorPos.z - 1.9);
        postB.position.set(cor.doorPos.x, 1.25, cor.doorPos.z + 1.9);
      } else {
        postA.position.set(cor.doorPos.x - 1.9, 1.25, cor.doorPos.z);
        postB.position.set(cor.doorPos.x + 1.9, 1.25, cor.doorPos.z);
      }
      const lintel = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.38 : 4.15, 0.3, isNS ? 4.15 : 0.38),
        frameMat
      );
      lintel.position.set(cor.doorPos.x, 2.48, cor.doorPos.z);
      lintel.castShadow = true;
      env.add(postA, postB, lintel);

      // Horizontal emissive LED status bar above every doorway (emerald/amber/crimson)
      const ledBarMat = new THREE.MeshBasicMaterial({ color: '#2EC4B6' });
      const ledBar = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.48 : 2.8, 0.12, isNS ? 2.8 : 0.48),
        ledBarMat
      );
      ledBar.position.set(cor.doorPos.x, 2.68, cor.doorPos.z);
      env.add(ledBar);

      // Twin sliding armored bulkhead leaves with ribbed PBR wall normal map
      const leafMat = new THREE.MeshStandardMaterial({
        color: '#2A384D',
        roughness: 1.0,
        metalness: 0.78,
        map: this.textures.bulkheadWall,
        normalMap: this.textures.bulkheadWallNormal,
        roughnessMap: this.textures.bulkheadWallRoughness,
        emissive: '#0EA5E9',
        emissiveIntensity: 0.1,
      });
      const leftLeaf = new THREE.Mesh(leafGeo, leafMat);
      const rightLeaf = new THREE.Mesh(leafGeo, leafMat);
      leftLeaf.castShadow = true;
      leftLeaf.receiveShadow = true;
      rightLeaf.castShadow = true;
      rightLeaf.receiveShadow = true;
      if (!isNS) {
        leftLeaf.rotation.y = Math.PI / 2;
        rightLeaf.rotation.y = Math.PI / 2;
      }
      leftLeaf.position.set(cor.doorPos.x, 1.05, cor.doorPos.z);
      rightLeaf.position.set(cor.doorPos.x, 1.05, cor.doorPos.z);
      env.add(leftLeaf, rightLeaf);

      // Solid red laser barrier shown when BULKHEAD_LOCK seals the connected room
      const barrier = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.18 : 3.6, 2.0, isNS ? 3.6 : 0.18),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color('#F43F5E'),
          transparent: true,
          opacity: 0.6,
        })
      );
      barrier.position.set(cor.doorPos.x, 1.05, cor.doorPos.z);
      barrier.visible = false;
      env.add(barrier);

      this.doors.push({
        doorId: cor.doorId,
        from: cor.from,
        to: cor.to,
        x: cor.doorPos.x,
        z: cor.doorPos.z,
        isNS,
        leftLeaf,
        rightLeaf,
        openAmount: 0,
        barrier,
        frameMat,
        ledBarMat,
      });
    }

    // 2 Occasionally Flickering Corridor Light Fixtures (intensify during BLACKOUT / DRIFT)
    this.addOverheadLightFixture(env, -7.5, 3.85, -2.5, '#D99B26', true);
    this.addOverheadLightFixture(env, 0, 3.85, -14.0, '#67E8F9', true);

    // Exterior Reinforced Glass Viewport Windows (looking out to Space or Cryo Canyon!)
    this.buildViewportWindows(env);

    // Recessed Under-Floor Glass Grates revealing spinning fans & glowing coolant pipes
    this.buildUnderFloorGrates(env);

    // Instanced "Lived-In" Micro-Clutter (cables, server racks + LEDs, crates, med-carts, pipes, bollards)
    this.buildInstancedClutter(env);

    // Glowing 3D Mission Terminals
    for (const t of this.layout.terminals) {
      const consoleBase = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 1.25, 0.75),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color('#2A3649'),
          roughness: 0.4,
          metalness: 0.72,
          normalMap: this.textures.bulkheadWallNormal,
        })
      );
      consoleBase.position.set(t.x, 0.62, t.z);
      consoleBase.castShadow = true;
      consoleBase.receiveShadow = true;
      env.add(consoleBase);
      addContactShadowDisc(env, t.x, t.z, 0.85, 0.65, 0.45);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(t.color),
          emissive: new THREE.Color(t.color),
          emissiveIntensity: 0.9,
          roughness: 0.15,
        })
      );
      beacon.position.set(t.x, 1.85, t.z);
      env.add(beacon);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1.15, 24),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(t.color),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(t.x, 0.04, t.z);
      env.add(ring);

      const halo = new THREE.Mesh(
        new THREE.CircleGeometry(1.65, 18),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(t.color),
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(t.x, 0.02, t.z);
      env.add(halo);

      this.terminals.push({
        missionId: t.missionId,
        beacon,
        ring,
        halo,
        baseColor: t.color,
      });
    }
  }

  private addOverheadLightFixture(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    colorHex: string,
    flickering: boolean
  ): void {
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.14, 0.42),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.45, metalness: 0.78 })
    );
    housing.position.set(x, y + 0.08, z);
    parent.add(housing);

    const barMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.24), barMat);
    bar.position.set(x, y - 0.01, z);
    parent.add(bar);

    const coneHeight = y - 0.05;
    const coneMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(2.45, coneHeight, 14, 1, true),
      coneMat
    );
    cone.position.set(x, coneHeight / 2 + 0.02, z);
    parent.add(cone);
    this.volumetricCones.push(cone);

    if (flickering) {
      const light = new THREE.PointLight(colorHex, 7.5, 11, 1.4);
      light.position.set(x, y - 0.25, z);
      parent.add(light);
      this.flickerFixtures.push({
        light,
        barMat,
        coneMat,
        baseIntensity: 7.5,
        baseConeOpacity: 0.055,
        phase: Math.random() * 10,
      });
    }
  }

  private buildViewportWindows(env: THREE.Group): void {
    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#2A3649',
      roughness: 0.4,
      metalness: 0.78,
      normalMap: this.textures.bulkheadWallNormal,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: isCryo ? '#BAE6FD' : '#93C5FD',
      transparent: true,
      opacity: 0.16,
      roughness: 0.08,
      metalness: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const addWindowBay = (
      cx: number,
      cz: number,
      length: number,
      alongX: boolean,
      mullionCount: number
    ): void => {
      const height = 3.2;
      const paneGeo = alongX
        ? new THREE.PlaneGeometry(length, height)
        : new THREE.PlaneGeometry(length, height);
      const pane = new THREE.Mesh(paneGeo, glassMat);
      pane.position.set(cx, height / 2, cz);
      if (!alongX) pane.rotation.y = Math.PI / 2;
      env.add(pane);

      // Top & bottom reinforced sills
      const sillGeo = alongX
        ? new THREE.BoxGeometry(length + 0.35, 0.28, 0.34)
        : new THREE.BoxGeometry(0.34, 0.28, length + 0.35);
      const bottomSill = new THREE.Mesh(sillGeo, frameMat);
      bottomSill.position.set(cx, 0.14, cz);
      const topSill = bottomSill.clone();
      topSill.position.y = height + 0.05;
      env.add(bottomSill, topSill);

      // Vertical steel mullions dividing glass panes
      const mullionGeo = new THREE.BoxGeometry(0.2, height + 0.15, 0.24);
      for (let i = 0; i <= mullionCount; i++) {
        const offset = -length / 2 + (length * i) / mullionCount;
        const m = new THREE.Mesh(mullionGeo, frameMat);
        m.position.set(
          alongX ? cx + offset : cx,
          height / 2,
          alongX ? cz : cz + offset
        );
        m.castShadow = true;
        env.add(m);
      }
    };

    if (this.mapId === 'AEGIS_ORBITAL_STATION') {
      // Expansive panoramic north viewport wrapping OBSERVATION Dome + flanking bays
      addWindowBay(0, -30.08, 15.6, true, 6);
      addWindowBay(-8.08, -24.5, 10.6, false, 4);
      addWindowBay(8.08, -24.5, 10.6, false, 4);
      addWindowBay(-16, -18.08, 8.0, true, 3);
      addWindowBay(16, -18.08, 8.0, true, 3);
      // Outer cargo & comms viewports
      addWindowBay(34.08, 0, 10.8, false, 4);
      addWindowBay(-34.08, 0, 10.8, false, 4);
    } else {
      // North outer panoramic bay along D8 corridor + CONTROL + SECURITY
      addWindowBay(0, -16.08, 16.4, true, 5);
      addWindowBay(-14, -19.08, 6.8, true, 3);
      addWindowBay(14, -19.08, 6.8, true, 3);
      // East outer bay along D6 corridor
      addWindowBay(19.68, 0, 16.4, false, 5);
    }
  }

  private buildExteriorBackdrop(): void {
    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    if (isCryo) {
      // Dark glacial canyon silhouettes surrounding north & east viewports
      const ridgeMat = new THREE.MeshStandardMaterial({
        color: '#0E2438',
        roughness: 0.78,
        metalness: 0.18,
      });
      const ridgePositions: Array<[number, number, number, number]> = [
        [-22, -34, 14, 22],
        [-8, -38, 12, 26],
        [9, -35, 15, 24],
        [28, -32, 16, 28],
        [36, -12, 13, 25],
        [38, 6, 15, 21],
        [35, 22, 12, 19],
      ];
      const beaconMat = new THREE.MeshBasicMaterial({ color: '#38BDF8' });
      for (const [x, z, r, h] of ridgePositions) {
        const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), ridgeMat);
        peak.position.set(x, h * 0.25 - 6, z);
        peak.rotation.y = x * 0.25;
        this.scene.add(peak);

        const ridgeLight = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), beaconMat);
        ridgeLight.position.set(x, h * 0.72 - 6, z);
        this.scene.add(ridgeLight);
      }

      // Blowing exterior blizzard / snow drift particles
      const count = 420;
      const positions = new Float32Array(count * 3);
      this.snowVelocities = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        positions[i * 3] = -28 + Math.random() * 72;
        positions[i * 3 + 1] = -2 + Math.random() * 20;
        positions[i * 3 + 2] = -36 + Math.random() * 58;
        this.snowVelocities[i * 3] = -3.8 - Math.random() * 2.5;
        this.snowVelocities[i * 3 + 1] = -1.6 - Math.random() * 1.4;
        this.snowVelocities[i * 3 + 2] = 1.4 + Math.random() * 1.8;
      }
      const snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const snowMat = new THREE.PointsMaterial({
        color: '#E0F2FE',
        size: 0.28,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      this.exteriorSnowPoints = new THREE.Points(snowGeo, snowMat);
      this.scene.add(this.exteriorSnowPoints);
      return;
    }

    // Deep-space starfield + slowly rotating illuminated planet + exterior trusses
    const isAegis = this.mapId === 'AEGIS_ORBITAL_STATION';
    const starCount = isAegis ? 850 : 600;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const radius = (isAegis ? 66 : 48) + Math.random() * (isAegis ? 68 : 55);
      starPos[i * 3] = Math.cos(theta) * radius;
      starPos[i * 3 + 1] = -14 + Math.random() * 58;
      starPos[i * 3 + 2] = Math.sin(theta) * radius;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#DCEBFF',
      size: 0.42,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    this.scene.add(stars);

    // Distant illuminated gas giant planet & subtle orbital ring beyond the north viewport
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(13.5, 24, 18),
      new THREE.MeshStandardMaterial({
        color: '#1E4E79',
        emissive: '#0B2540',
        emissiveIntensity: 0.65,
        roughness: 0.82,
        metalness: 0.1,
      })
    );
    planet.position.set(isAegis ? 12 : 16, isAegis ? 6.5 : 4.5, isAegis ? -74 : -56);
    this.scene.add(planet);
    this.exteriorPlanet = planet;

    const planetRing = new THREE.Mesh(
      new THREE.RingGeometry(17.5, 22.5, 36),
      new THREE.MeshBasicMaterial({
        color: '#67E8F9',
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    planetRing.position.copy(planet.position);
    planetRing.rotation.set(Math.PI * 0.41, 0.28, -0.18);
    this.scene.add(planetRing);

    // Soft nebula glow halo behind the planet
    const nebulaGlow = new THREE.Mesh(
      new THREE.CircleGeometry(24, 24),
      new THREE.MeshBasicMaterial({
        color: '#0EA5E9',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    nebulaGlow.position.set(12, 3, -72);
    this.scene.add(nebulaGlow);

    // Distant exterior station support trusses visible through north & east glass
    const trussMat = new THREE.MeshStandardMaterial({
      color: '#1B2536',
      roughness: 0.65,
      metalness: 0.72,
    });
    for (const tx of [-12, 4, 20]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 28), trussMat);
      beam.position.set(tx, -2.1, -30);
      this.scene.add(beam);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(42, 0.55, 0.55), trussMat);
    crossBeam.position.set(6, -2.1, -24);
    this.scene.add(crossBeam);

    const eastTruss = new THREE.Mesh(new THREE.BoxGeometry(16, 0.55, 0.55), trussMat);
    eastTruss.position.set(27, -2.0, -4);
    this.scene.add(eastTruss);
  }

  private buildUnderFloorGrates(env: THREE.Group): void {
    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    const wellMat = new THREE.MeshBasicMaterial({ color: '#030711' });
    const pipeMat = new THREE.MeshStandardMaterial({
      color: isCryo ? '#38BDF8' : '#2EC4B6',
      emissive: isCryo ? '#0EA5E9' : '#2EC4B6',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const fanBladeMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.4,
      metalness: 0.85,
    });
    const grateMat = new THREE.MeshStandardMaterial({
      color: '#94A3B8',
      map: this.textures.ventGrate,
      normalMap: this.textures.ventGrateNormal,
      transparent: true,
      roughness: 0.45,
      metalness: 0.72,
    });
    const borderMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.42,
      metalness: 0.78,
    });

    const grateSites: Array<{ x: number; z: number; w: number; d: number; spinDir: number }> = [
      { x: 0, z: -1.6, w: 3.4, d: 1.5, spinDir: 1 },        // HUB north floor trench
      { x: 14, z: 12.6, w: 3.0, d: 1.6, spinDir: -1 },     // POWER coolant trench
      { x: -14, z: 12.2, w: 3.0, d: 1.6, spinDir: 1 },     // LAB sub-floor vent
      { x: 0, z: 7.1, w: 2.2, d: 1.8, spinDir: 1 },        // D5 corridor grate
      { x: -4.2, z: -14.0, w: 3.2, d: 1.6, spinDir: -1 },  // D8 north corridor grate
    ];

    for (const g of grateSites) {
      // Dark recessed well illusion flush slightly above slab (no z-fighting!)
      const well = new THREE.Mesh(new THREE.PlaneGeometry(g.w - 0.16, g.d - 0.16), wellMat);
      well.rotation.x = -Math.PI / 2;
      well.position.set(g.x, 0.008, g.z);
      env.add(well);

      // Glowing coolant pipes underneath grate
      for (const pz of [-0.32, 0.32]) {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, g.w - 0.3, 8),
          pipeMat
        );
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(g.x, 0.015, g.z + pz);
        env.add(pipe);
      }

      // Spinning sub-floor ventilation fan blades
      const fanGroup = new THREE.Group();
      fanGroup.position.set(g.x, 0.02, g.z);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(g.w, g.d) * 0.72, 0.015, 0.16),
          fanBladeMat
        );
        blade.rotation.y = (b * Math.PI) / 4;
        fanGroup.add(blade);
      }
      env.add(fanGroup);
      this.animatedProps.push({
        update: (_t, dt) => {
          fanGroup.rotation.y += dt * 3.1 * g.spinDir;
        },
      });

      // Semi-transparent grated metal glass top pane
      const top = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.d), grateMat);
      top.rotation.x = -Math.PI / 2;
      top.position.set(g.x, 0.032, g.z);
      top.receiveShadow = true;
      env.add(top);

      // Thin steel bevel border frame
      const bN = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.14, 0.04, 0.1), borderMat);
      bN.position.set(g.x, 0.022, g.z - g.d / 2);
      const bS = bN.clone();
      bS.position.z = g.z + g.d / 2;
      const bW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, g.d + 0.14), borderMat);
      bW.position.set(g.x - g.w / 2, 0.022, g.z);
      const bE = bW.clone();
      bE.position.x = g.x + g.w / 2;
      env.add(bN, bS, bW, bE);
    }
  }

  private buildInstancedClutter(env: THREE.Group): void {
    const dummy = new THREE.Object3D();

    // 1. Cargo Crates & Supply Boxes (POWER / HUB)
    const crateCoords: Array<[number, number, number, number]> = [
      [17.6, 17.5, 0.9, 0.1],
      [17.6, 16.4, 0.72, -0.2],
      [16.5, 17.8, 0.65, 0.3],
      [-4.9, 4.9, 0.8, 0.05],
      [4.9, 4.9, 0.85, -0.15],
      [-4.8, -4.8, 0.7, 0.25],
    ];
    const crateGeo = new THREE.BoxGeometry(0.75, 0.65, 0.75);
    const crateMat = new THREE.MeshStandardMaterial({
      color: '#6B7280',
      roughness: 0.62,
      metalness: 0.38,
      normalMap: this.textures.bulkheadWallNormal,
    });
    const crateInst = new THREE.InstancedMesh(crateGeo, crateMat, crateCoords.length);
    crateCoords.forEach(([x, z, s, ry], i) => {
      dummy.position.set(x, (0.65 * s) / 2, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      crateInst.setMatrixAt(i, dummy.matrix);
    });
    crateInst.instanceMatrix.needsUpdate = true;
    crateInst.castShadow = true;
    crateInst.receiveShadow = true;
    env.add(crateInst);

    // 2. Pressurized Fuel / Cryo Canisters (POWER / LAB)
    const canCoords: Array<[number, number]> = [
      [10.2, 17.9], [10.8, 17.9], [18.1, 14.5],
      [-18.1, 15.2], [-18.1, 14.5], [-10.0, 17.7],
    ];
    const canGeo = new THREE.CylinderGeometry(0.2, 0.22, 0.92, 10);
    const canMat = new THREE.MeshStandardMaterial({
      color: '#D99B26',
      roughness: 0.36,
      metalness: 0.68,
    });
    const canInst = new THREE.InstancedMesh(canGeo, canMat, canCoords.length);
    canCoords.forEach(([x, z], i) => {
      dummy.position.set(x, 0.46, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      canInst.setMatrixAt(i, dummy.matrix);
    });
    canInst.instanceMatrix.needsUpdate = true;
    canInst.castShadow = true;
    canInst.receiveShadow = true;
    env.add(canInst);

    // 3. Server Racks (CONTROL / SECURITY) + Blinking Status LEDs InstancedMesh
    const rackCoords: Array<[number, number, number]> = [
      [-17.8, -17.5, 0],
      [-17.8, -15.9, 0],
      [-10.2, -17.6, Math.PI],
      [17.8, -17.6, Math.PI],
      [17.8, -15.8, Math.PI],
    ];
    const rackGeo = new THREE.BoxGeometry(0.82, 2.05, 1.15);
    const rackMat = new THREE.MeshStandardMaterial({
      color: '#1E293B',
      roughness: 0.48,
      metalness: 0.68,
      normalMap: this.textures.bulkheadWallNormal,
    });
    const rackInst = new THREE.InstancedMesh(rackGeo, rackMat, rackCoords.length);
    const ledMatrices: THREE.Matrix4[] = [];
    this.serverLedBaseColors = [];

    rackCoords.forEach(([x, z, ry], i) => {
      dummy.position.set(x, 1.025, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rackInst.setMatrixAt(i, dummy.matrix);

      // Add 4 tiny blinking LED strips on each rack front face
      const faceDir = ry === 0 ? 1 : -1;
      for (let li = 0; li < 4; li++) {
        dummy.position.set(x + faceDir * 0.43, 0.55 + li * 0.36, z + ((li % 2) - 0.5) * 0.42);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ledMatrices.push(dummy.matrix.clone());
        const paletteChoice = li % 3;
        this.serverLedBaseColors.push(
          paletteChoice === 0
            ? { r: 0.18, g: 0.85, b: 0.72, phase: i * 1.7 + li * 0.9 }
            : paletteChoice === 1
            ? { r: 0.85, g: 0.61, b: 0.15, phase: i * 2.3 + li * 1.3 }
            : { r: 0.22, g: 0.74, b: 0.98, phase: i * 1.1 + li * 2.1 }
        );
      }
    });
    rackInst.instanceMatrix.needsUpdate = true;
    rackInst.castShadow = true;
    rackInst.receiveShadow = true;
    env.add(rackInst);

    if (ledMatrices.length > 0) {
      const ledGeo = new THREE.BoxGeometry(0.05, 0.08, 0.14);
      const ledMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
      const ledInst = new THREE.InstancedMesh(ledGeo, ledMat, ledMatrices.length);
      ledMatrices.forEach((m, i) => ledInst.setMatrixAt(i, m));
      ledInst.instanceMatrix.needsUpdate = true;
      env.add(ledInst);
      this.serverLedInst = ledInst;
    }

    // 4. Wheeled Med-Carts / Specimen Rack Frames (LAB / MEDICAL)
    const cartCoords: Array<[number, number]> = [
      [-10.4, 14.0], [-16.8, 12.2], [-3.7, 17.5], [3.7, 17.5],
    ];
    const cartGeo = new THREE.BoxGeometry(0.95, 0.78, 0.56);
    const cartMat = new THREE.MeshStandardMaterial({
      color: '#CBD5E1',
      roughness: 0.32,
      metalness: 0.58,
    });
    const cartInst = new THREE.InstancedMesh(cartGeo, cartMat, cartCoords.length);
    cartCoords.forEach(([x, z], i) => {
      dummy.position.set(x, 0.48, z);
      dummy.rotation.set(0, (i % 2) * 0.45, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cartInst.setMatrixAt(i, dummy.matrix);
    });
    cartInst.instanceMatrix.needsUpdate = true;
    cartInst.castShadow = true;
    cartInst.receiveShadow = true;
    env.add(cartInst);

    // 5. Bundled Floor Power Cable Conduits along room perimeters & corridors
    const cableCoords: Array<[number, number, number, boolean]> = [
      [0, -5.2, 8.5, true],
      [0, 5.2, 8.5, true],
      [14, 10.2, 7.6, true],
      [-14, 10.2, 7.6, true],
      [18.6, 0, 15.0, false],
      [-14, -10.2, 7.2, true],
    ];
    const cableGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 6);
    cableGeo.rotateZ(Math.PI / 2);
    const cableMat = new THREE.MeshStandardMaterial({
      color: '#1F2937',
      roughness: 0.72,
      metalness: 0.25,
    });
    const cableInst = new THREE.InstancedMesh(cableGeo, cableMat, cableCoords.length);
    cableCoords.forEach(([x, z, len, alongX], i) => {
      dummy.position.set(x, 0.07, z);
      dummy.rotation.set(0, alongX ? 0 : Math.PI / 2, 0);
      dummy.scale.set(len, 1, 1);
      dummy.updateMatrix();
      cableInst.setMatrixAt(i, dummy.matrix);
    });
    cableInst.instanceMatrix.needsUpdate = true;
    cableInst.receiveShadow = true;
    env.add(cableInst);

    // 6. Safety Bollards flanking key doorways & machinery
    const bollardCoords: Array<[number, number]> = [
      [-5.6, -4.6], [-5.6, -0.4],
      [5.6, 0.4], [5.6, 4.6],
      [5.6, -4.6], [5.6, -0.4],
      [-5.6, 0.4], [-5.6, 4.6],
      [-2.0, 5.6], [2.0, 5.6],
      [12.2, 12.2], [15.8, 12.2],
    ];
    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.72, 8);
    const bollardMat = new THREE.MeshStandardMaterial({
      color: '#D99B26',
      roughness: 0.42,
      metalness: 0.45,
    });
    const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCoords.length);
    bollardCoords.forEach(([x, z], i) => {
      dummy.position.set(x, 0.36, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(i, dummy.matrix);
    });
    bollardInst.instanceMatrix.needsUpdate = true;
    bollardInst.castShadow = true;
    bollardInst.receiveShadow = true;
    env.add(bollardInst);

    // 7. Industrial Wall Pipes in POWER & LAB (sources of steam puffs!)
    const wallPipeMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.38,
      metalness: 0.78,
    });
    const wallPipeGeo = new THREE.CylinderGeometry(0.14, 0.14, 1.8, 8);
    const pipeInst = new THREE.InstancedMesh(wallPipeGeo, wallPipeMat, STEAM_PIPE_NOZZLES.length);
    STEAM_PIPE_NOZZLES.forEach((n, i) => {
      dummy.position.set(n.x, n.y, n.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pipeInst.setMatrixAt(i, dummy.matrix);
    });
    pipeInst.instanceMatrix.needsUpdate = true;
    pipeInst.castShadow = true;
    env.add(pipeInst);
  }

  private buildDustMotes(): void {
    const count = this.mapId === 'AEGIS_ORBITAL_STATION' ? 140 : 90;
    const spanX = this.mapId === 'AEGIS_ORBITAL_STATION' ? 66 : 36;
    const minX = -spanX / 2;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = minX + Math.random() * spanX;
      positions[i * 3 + 1] = 0.6 + Math.random() * 3.8;
      positions[i * 3 + 2] = (this.mapId === 'AEGIS_ORBITAL_STATION' ? -30 : -18) + Math.random() * (this.mapId === 'AEGIS_ORBITAL_STATION' ? 62 : 37);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: this.mapId === 'CRYO_STATION_ZERO' ? '#BAE6FD' : '#E2E8F0',
      size: 0.11,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.dustMotesPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustMotesPoints);
  }

  private buildRoomInteriors(env: THREE.Group): void {
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#2A3649',
      roughness: 0.38,
      metalness: 0.72,
      normalMap: this.textures.bulkheadWallNormal,
    });
    const darkPanelMat = new THREE.MeshStandardMaterial({
      color: '#111A28',
      roughness: 0.5,
      metalness: 0.55,
    });

    // 1. HUB — Octagonal centerpiece console + floating holo
    const hubPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 2.1, 0.8, 8),
      metalMat
    );
    hubPlinth.position.set(0, 0.4, 0.8);
    hubPlinth.castShadow = true;
    hubPlinth.receiveShadow = true;
    env.add(hubPlinth);
    addContactShadowDisc(env, 0, 0.8, 2.45, 2.45, 0.46);
    const hubHolo = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55),
      new THREE.MeshStandardMaterial({
        color: '#60A5FA',
        emissive: '#38BDF8',
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.85,
      })
    );
    hubHolo.position.set(0, 1.65, 0.8);
    env.add(hubHolo);
    this.animatedProps.push({
      update: (t, dt) => {
        hubHolo.rotation.y += dt * 1.1;
        hubHolo.position.y = 1.65 + Math.sin(t * 2.4) * 0.12;
      },
    });

    // 2. POWER — Spinning glowing reactor core + rotating energy rings (+ sunken pit & railings on Aegis!)
    const pC = this.layout.rooms.POWER?.center ?? { x: 14, z: 14 };
    if (this.mapId === 'AEGIS_ORBITAL_STATION') {
      const pitWell = new THREE.Mesh(
        new THREE.CylinderGeometry(2.35, 2.35, 0.06, 20),
        new THREE.MeshBasicMaterial({ color: '#03060C' })
      );
      pitWell.position.set(pC.x, 0.015, pC.z - 0.5);
      env.add(pitWell);
      const pitGlow = new THREE.Mesh(
        new THREE.TorusGeometry(2.25, 0.09, 8, 28),
        new THREE.MeshBasicMaterial({ color: '#EF4444' })
      );
      pitGlow.rotation.x = Math.PI / 2;
      pitGlow.position.set(pC.x, 0.06, pC.z - 0.5);
      env.add(pitGlow);
      // Steel safety railings framing the sunken reactor pit
      const railMat = new THREE.MeshStandardMaterial({ color: '#D99B26', roughness: 0.4, metalness: 0.65 });
      for (let ri = 0; ri < 8; ri++) {
        const a = (ri * Math.PI * 2) / 8;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.12), railMat);
        post.position.set(pC.x + Math.cos(a) * 2.55, 0.36, pC.z - 0.5 + Math.sin(a) * 2.55);
        post.castShadow = true;
        env.add(post);
      }
      const railRing = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.06, 6, 24), railMat);
      railRing.rotation.x = Math.PI / 2;
      railRing.position.set(pC.x, 0.72, pC.z - 0.5);
      env.add(railRing);
    }
    const reactorCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 2.4, 12),
      new THREE.MeshStandardMaterial({
        color: '#EF4444',
        emissive: '#F59E0B',
        emissiveIntensity: 0.95,
      })
    );
    reactorCore.position.set(pC.x, 1.2, pC.z - 0.5);
    reactorCore.castShadow = true;
    env.add(reactorCore);
    addContactShadowDisc(env, pC.x, pC.z - 0.5, 1.75, 1.75, 0.48);

    const ringGeo = new THREE.TorusGeometry(1.45, 0.08, 8, 24);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#F59E0B',
      emissive: '#EF4444',
      emissiveIntensity: 0.85,
    });
    const r1 = new THREE.Mesh(ringGeo, ringMat);
    r1.position.set(pC.x, 1.4, pC.z - 0.5);
    const r2 = r1.clone();
    env.add(r1, r2);
    this.animatedProps.push({
      update: (_t, dt) => {
        reactorCore.rotation.y += dt * 0.8;
        r1.rotation.x += dt * 1.4;
        r1.rotation.y += dt * 0.9;
        r2.rotation.z -= dt * 1.3;
        r2.rotation.x += dt * 0.5;
      },
    });

    // 3. CONTROL — Curved command console + glowing screens (+ raised Command dais & ramp on Aegis!)
    const cC = this.layout.rooms.CONTROL?.center ?? { x: -14, z: -14 };
    if (this.mapId === 'AEGIS_ORBITAL_STATION') {
      const daisMat = new THREE.MeshStandardMaterial({
        color: '#243247',
        roughness: 0.55,
        metalness: 0.62,
        normalMap: this.textures.metalFloorNormal,
      });
      const dais = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 3.8), daisMat);
      dais.position.set(cC.x, 0.12, cC.z - 1.5);
      dais.receiveShadow = true;
      dais.castShadow = true;
      env.add(dais);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 1.45), daisMat);
      ramp.position.set(cC.x, 0.07, cC.z + 0.95);
      ramp.rotation.x = 0.17;
      ramp.receiveShadow = true;
      env.add(ramp);
      // Raised dais platform inside HUB too
      const hubDais = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.18, 8), daisMat);
      hubDais.position.set(0, 0.09, 0.8);
      hubDais.receiveShadow = true;
      env.add(hubDais);
      const hubRamp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 1.3), daisMat);
      hubRamp.position.set(0, 0.05, 4.1);
      hubRamp.rotation.x = 0.14;
      hubRamp.receiveShadow = true;
      env.add(hubRamp);
    }
    const desk = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.9, 1.1), metalMat);
    desk.position.set(cC.x, 0.45, cC.z - 1.2);
    desk.castShadow = true;
    desk.receiveShadow = true;
    env.add(desk);
    addContactShadowDisc(env, cC.x, cC.z - 1.2, 2.3, 0.95, 0.42);
    const screenMat = new THREE.MeshStandardMaterial({
      color: '#22D3EE',
      emissive: '#22D3EE',
      emissiveIntensity: 0.75,
    });
    for (let i = -1; i <= 1; i++) {
      const scr = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.65, 0.1), screenMat);
      scr.position.set(cC.x + i * 1.2, 1.25, cC.z - 1.4);
      scr.rotation.y = -i * 0.22;
      env.add(scr);
    }

    // 4. LAB — Vertical cryo-containment tubes with suspended cores
    const lC = this.layout.rooms.LAB?.center ?? { x: -14, z: 14 };
    const cryoMat = new THREE.MeshStandardMaterial({
      color: '#A78BFA',
      emissive: '#8B5CF6',
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.55,
    });
    for (let i = -1; i <= 1; i++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 2.5, 12), cryoMat);
      tube.position.set(lC.x + i * 1.65, 1.25, lC.z - 1.4);
      tube.castShadow = true;
      env.add(tube);
      addContactShadowDisc(env, lC.x + i * 1.65, lC.z - 1.4, 0.72, 0.72, 0.4);
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#E9D5FF' })
      );
      core.position.set(lC.x + i * 1.65, 1.25, lC.z - 1.4);
      env.add(core);
      this.animatedProps.push({
        update: (t) => {
          core.position.y = 1.25 + Math.sin(t * 2.2 + i) * 0.35;
        },
      });
    }

    // 5. MEDICAL — Med-bay pods with hovering emerald scan rings
    const mC = this.layout.rooms.MEDICAL?.center ?? { x: 0, z: 15.5 };
    const scanRings: THREE.Mesh[] = [];
    for (const dx of [-2.1, 2.1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 2.2), metalMat);
      pod.position.set(mC.x + dx, 0.28, mC.z - 0.6);
      pod.castShadow = true;
      pod.receiveShadow = true;
      env.add(pod);
      addContactShadowDisc(env, mC.x + dx, mC.z - 0.6, 0.9, 1.45, 0.4);
      const scan = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.05, 6, 18),
        new THREE.MeshBasicMaterial({ color: '#10B981' })
      );
      scan.rotation.x = Math.PI / 2;
      scan.position.set(mC.x + dx, 0.9, mC.z - 0.6);
      env.add(scan);
      scanRings.push(scan);
    }
    this.animatedProps.push({
      update: (t) => {
        scanRings.forEach((s, idx) => {
          s.position.y = 0.72 + ((Math.sin(t * 2 + idx) + 1) / 2) * 0.85;
        });
      },
    });

    // 6. SECURITY — Surveillance screen wall + rotating overhead amber scanner
    const sC = this.layout.rooms.SECURITY?.center ?? { x: 14, z: -14 };
    const camWall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.8, 0.35), darkPanelMat);
    camWall.position.set(sC.x, 1.35, sC.z - 3.9);
    camWall.castShadow = true;
    env.add(camWall);
    const secMat = new THREE.MeshStandardMaterial({
      color: '#F59E0B',
      emissive: '#F59E0B',
      emissiveIntensity: 0.75,
    });
    for (let i = -1; i <= 1; i++) {
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.68, 0.08), secMat);
      mon.position.set(sC.x + i * 1.25, 1.45, sC.z - 3.7);
      env.add(mon);
    }
    const scannerArm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.22), secMat);
    scannerArm.position.set(sC.x, 2.85, sC.z);
    env.add(scannerArm);
    this.animatedProps.push({
      update: (_t, dt) => {
        scannerArm.rotation.y += dt * 1.6;
      },
    });

    // HUB Emergency Meeting Console (glass-encased glowing red button)
    const emBtnPos = this.layout.emergencyButton;
    const emBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 0.9, 12),
      darkPanelMat
    );
    emBase.position.set(emBtnPos.x, 0.45, emBtnPos.z);
    emBase.castShadow = true;
    env.add(emBase);
    const emBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.2, 16),
      new THREE.MeshStandardMaterial({
        color: '#EF4444',
        emissive: '#F43F5E',
        emissiveIntensity: 1.0,
      })
    );
    emBtn.position.set(emBtnPos.x, 0.98, emBtnPos.z);
    env.add(emBtn);
    const emGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#FDE68A',
        transparent: true,
        opacity: 0.24,
      })
    );
    emGlass.position.set(emBtnPos.x, 0.92, emBtnPos.z);
    env.add(emGlass);

    // SECURITY Live CCTV Console
    const cctvPos = this.layout.cctvConsole;
    const cctvDesk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.85), metalMat);
    cctvDesk.position.set(cctvPos.x, 0.58, cctvPos.z);
    cctvDesk.castShadow = true;
    cctvDesk.receiveShadow = true;
    env.add(cctvDesk);
    addContactShadowDisc(env, cctvPos.x, cctvPos.z, 0.95, 0.65, 0.4);
    const cctvScreen = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.65, 0.08),
      new THREE.MeshStandardMaterial({
        color: '#10B981',
        emissive: '#10B981',
        emissiveIntensity: 0.85,
      })
    );
    cctvScreen.position.set(cctvPos.x, 1.4, cctvPos.z - 0.12);
    env.add(cctvScreen);

    // Wall-mounted 3D Security Cameras (3 on 6-room maps, 5 on AEGIS_ORBITAL_STATION)
    for (const rid of this.layout.cctvRooms) {
      const mount = this.layout.cctvMounts[rid];
      if (!mount) continue;
      const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.72), darkPanelMat);
      camBody.position.set(mount.x, 2.7, mount.z);
      camBody.lookAt(mount.lookX, 0.8, mount.lookZ);
      camBody.castShadow = true;
      env.add(camBody);

      const ledMat = new THREE.MeshBasicMaterial({ color: '#F43F5E' });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), ledMat);
      led.position.set(mount.x, 2.92, mount.z);
      env.add(led);
      this.cctvLedMats.set(rid, ledMat);
    }

    // Metallic Floor Vent Grates (3 on 6-room maps, 4 on AEGIS_ORBITAL_STATION)
    for (const v of this.layout.vents) {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.07, 1.25),
        new THREE.MeshStandardMaterial({
          color: '#7C8BA1',
          roughness: 0.38,
          metalness: 0.85,
          normalMap: this.textures.ventGrateNormal,
        })
      );
      frame.position.set(v.x, 0.035, v.z);
      frame.receiveShadow = true;
      env.add(frame);
      const slitMat = new THREE.MeshBasicMaterial({ color: '#020617' });
      for (let i = -1; i <= 1; i++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 0.14), slitMat);
        slit.position.set(v.x, 0.045, v.z + i * 0.34);
        env.add(slit);
      }
    }

    // Sprint 11B: Distinctive 3D interiors for AEGIS_ORBITAL_STATION new wings
    if (this.mapId === 'AEGIS_ORBITAL_STATION') {
      this.buildAegisWingInteriors(env, metalMat, darkPanelMat);
    }
  }

  private buildAegisWingInteriors(
    env: THREE.Group,
    metalMat: THREE.MeshStandardMaterial,
    darkPanelMat: THREE.MeshStandardMaterial
  ): void {
    const dummy = new THREE.Object3D();

    // 7. OBSERVATION — Astrogation hologram table + celestial starlight ring
    const oC = this.layout.rooms.OBSERVATION?.center;
    if (oC) {
      const table = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.8, 0.85, 16), metalMat);
      table.position.set(oC.x, 0.425, oC.z);
      table.castShadow = true;
      table.receiveShadow = true;
      env.add(table);
      addContactShadowDisc(env, oC.x, oC.z, 2.5, 2.5, 0.45);

      const globe = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.75, 1),
        new THREE.MeshBasicMaterial({ color: '#67E8F9', wireframe: true, transparent: true, opacity: 0.78 })
      );
      globe.position.set(oC.x, 1.75, oC.z);
      env.add(globe);
      const orbitRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.3, 0.05, 6, 28),
        new THREE.MeshBasicMaterial({ color: '#2EC4B6' })
      );
      orbitRing.rotation.x = Math.PI / 2.6;
      orbitRing.position.set(oC.x, 1.75, oC.z);
      env.add(orbitRing);
      this.animatedProps.push({
        update: (t, dt) => {
          globe.rotation.y += dt * 0.7;
          orbitRing.rotation.z -= dt * 0.55;
          globe.position.y = 1.75 + Math.sin(t * 2) * 0.09;
        },
      });
    }

    // 8. CARGO — Towering instanced shipping containers, loading bay zone & high cutaway gantry beams
    const caC = this.layout.rooms.CARGO?.center;
    if (caC) {
      const bayPad = new THREE.Mesh(
        new THREE.PlaneGeometry(6.8, 7.6),
        new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          map: this.textures.hazardStripe,
          roughness: 0.65,
          metalness: 0.2,
        })
      );
      bayPad.rotation.x = -Math.PI / 2;
      bayPad.position.set(caC.x, 0.015, caC.z);
      bayPad.receiveShadow = true;
      env.add(bayPad);

      const containerGeo = new THREE.BoxGeometry(2.1, 1.65, 3.2);
      const containerMat = new THREE.MeshStandardMaterial({
        color: '#D99B26',
        roughness: 0.55,
        metalness: 0.45,
        normalMap: this.textures.bulkheadWallNormal,
      });
      const stacks: Array<[number, number, number, string]> = [
        [caC.x + 2.8, 0.825, caC.z - 2.9, '#D99B26'],
        [caC.x + 2.8, 2.48, caC.z - 2.9, '#475569'],
        [caC.x + 2.8, 0.825, caC.z + 2.6, '#E63946'],
        [caC.x - 2.9, 0.825, caC.z + 3.2, '#2EC4B6'],
      ];
      const containerInst = new THREE.InstancedMesh(containerGeo, containerMat, stacks.length);
      const col = new THREE.Color();
      stacks.forEach(([x, y, z, hex], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        containerInst.setMatrixAt(i, dummy.matrix);
        col.set(hex);
        containerInst.setColorAt(i, col);
      });
      containerInst.instanceMatrix.needsUpdate = true;
      if (containerInst.instanceColor) containerInst.instanceColor.needsUpdate = true;
      containerInst.castShadow = true;
      containerInst.receiveShadow = true;
      env.add(containerInst);

      // High cutaway gantry beams (y = 4.6 so camera never clips!)
      for (const gz of [-3.4, 3.4]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.28, 0.34), darkPanelMat);
        beam.position.set(caC.x, 4.6, caC.z + gz);
        env.add(beam);
      }
    }

    // 9. COMMS — Spinning holographic dish-array console + pulsing signal relay towers
    const coC = this.layout.rooms.COMMS?.center;
    if (coC) {
      const dishBase = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 1.1, 12), metalMat);
      dishBase.position.set(coC.x, 0.55, coC.z);
      dishBase.castShadow = true;
      env.add(dishBase);
      addContactShadowDisc(env, coC.x, coC.z, 1.6, 1.6, 0.44);

      const dishCone = new THREE.Mesh(
        new THREE.ConeGeometry(1.5, 0.85, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#60A5FA',
          wireframe: true,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
        })
      );
      dishCone.rotation.x = Math.PI * 0.75;
      dishCone.position.set(coC.x, 1.95, coC.z);
      env.add(dishCone);

      const relayMat = new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#38BDF8',
        emissiveIntensity: 0.9,
      });
      const relays: THREE.Mesh[] = [];
      for (const dz of [-3.8, 3.8]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.7, 0.75), darkPanelMat);
        tower.position.set(coC.x - 3.6, 1.35, coC.z + dz);
        tower.castShadow = true;
        env.add(tower);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), relayMat.clone());
        tip.position.set(coC.x - 3.6, 2.9, coC.z + dz);
        env.add(tip);
        relays.push(tip);
      }
      this.animatedProps.push({
        update: (t, dt) => {
          dishCone.rotation.z += dt * 1.15;
          relays.forEach((r, idx) => {
            (r.material as THREE.MeshStandardMaterial).emissiveIntensity =
              0.45 + Math.abs(Math.sin(t * 3.1 + idx * 1.6)) * 1.1;
          });
        },
      });
    }

    // 10. QUARTERS — Crew sleep pods, personal steel lockers & central mess bench
    const qC = this.layout.rooms.QUARTERS?.center;
    if (qC) {
      const podMat = new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.5,
        metalness: 0.5,
        normalMap: this.textures.bulkheadWallNormal,
      });
      const pillowGlowMat = new THREE.MeshBasicMaterial({ color: '#F4A261' });
      for (let i = -1; i <= 1; i++) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.05, 1.25), podMat);
        pod.position.set(qC.x - 5.4, 0.525, qC.z + i * 2.1);
        pod.castShadow = true;
        pod.receiveShadow = true;
        env.add(pod);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.95), pillowGlowMat);
        trim.position.set(qC.x - 4.2, 0.85, qC.z + i * 2.1);
        env.add(trim);
      }
      // Personal steel lockers along east wall
      const lockerGeo = new THREE.BoxGeometry(0.8, 2.0, 0.9);
      const lockerInst = new THREE.InstancedMesh(lockerGeo, metalMat, 4);
      for (let i = 0; i < 4; i++) {
        dummy.position.set(qC.x + 6.4, 1.0, qC.z - 2.4 + i * 1.2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lockerInst.setMatrixAt(i, dummy.matrix);
      }
      lockerInst.instanceMatrix.needsUpdate = true;
      lockerInst.castShadow = true;
      lockerInst.receiveShadow = true;
      env.add(lockerInst);

      // Central mess bench
      const tableTop = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.22, 1.6), podMat);
      tableTop.position.set(qC.x, 0.78, qC.z);
      tableTop.castShadow = true;
      tableTop.receiveShadow = true;
      env.add(tableTop);
      addContactShadowDisc(env, qC.x, qC.z, 2.2, 1.2, 0.4);
    }

    // Structural blind-spot pillars inside main Mega-Map corridors
    const blindPillarGeo = new THREE.BoxGeometry(0.55, 2.1, 0.55);
    const blindPillars: Array<[number, number]> = [
      [-5.2, -14.0], [5.2, -14.0],
      [-28.0, -12.5], [28.0, -12.5],
      [-28.0, 13.5], [28.0, 13.5],
    ];
    const bpInst = new THREE.InstancedMesh(blindPillarGeo, darkPanelMat, blindPillars.length);
    blindPillars.forEach(([x, z], i) => {
      dummy.position.set(x, 1.05, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bpInst.setMatrixAt(i, dummy.matrix);
    });
    bpInst.instanceMatrix.needsUpdate = true;
    bpInst.castShadow = true;
    bpInst.receiveShadow = true;
    env.add(bpInst);
  }

  public setCameraMode(mode: CameraMode3D): void {
    this.cameraMode = mode;
  }

  public setActiveCctvRooms(activeCams: RoomId[]): void {
    this.activeCctvRooms = new Set(activeCams);
  }

  public setWatchingCctvRoom(camRoomId: RoomId | null): void {
    this.watchingCctvRoom = camRoomId;
  }

  public setCutsceneState(active: boolean, accentColor = '#22D3EE'): void {
    this.cutsceneActive = active;
    this.cutsceneAccentColor = accentColor;
  }

  public setContainmentPodTarget(playerId: string | null): void {
    this.containedPodTargetId = playerId;
  }

  public syncShards(shards: DataShard3D[]): void {
    this.currentShards = shards;
    const activeIds = new Set(shards.map((s) => s.shardId));
    for (const [sid, entry] of this.shardMeshes.entries()) {
      if (!activeIds.has(sid)) {
        this.scene.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        this.shardMeshes.delete(sid);
      }
    }
    for (const s of shards) {
      if (this.shardMeshes.has(s.shardId)) continue;
      const color = s.kind === 'VENT' ? '#F59E0B' : '#22D3EE';
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.0,
          roughness: 0.15,
          metalness: 0.4,
        })
      );
      mesh.position.set(s.x, 0.75, s.z);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.shardMeshes.set(s.shardId, { mesh, data: s });
    }
  }

  private buildParticlePools(): void {
    const dustGeo = new THREE.SphereGeometry(0.11, 6, 6);
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#94A3B8',
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(dustGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dustPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.45, baseOpacity: 0.45 });
    }

    const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#F43F5E' : '#F59E0B',
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.38, baseOpacity: 1.0 });
    }

    // Shared steam pool: wall-pipe steam puffs in POWER/LAB + rising cryo mist on Map 2
    const steamGeo = new THREE.SphereGeometry(0.22, 6, 6);
    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    for (let i = 0; i < (isCryo ? 28 : 18); i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: isCryo ? '#BAE6FD' : '#CBD5E1',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(steamGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.steamPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1.4, baseOpacity: 0.22 });
    }
  }

  private spawnDust(x: number, z: number): void {
    const p = this.dustPool.find((item) => item.life <= 0);
    if (!p) return;
    p.life = p.maxLife;
    p.mesh.visible = true;
    p.mesh.position.set(x + (Math.random() - 0.5) * 0.25, 0.14, z + (Math.random() - 0.5) * 0.25);
    p.mesh.scale.setScalar(0.8);
    p.vx = (Math.random() - 0.5) * 0.6;
    p.vy = 0.55 + Math.random() * 0.45;
    p.vz = (Math.random() - 0.5) * 0.6;
  }

  private spawnSpark(x: number, y: number, z: number): void {
    const p = this.sparkPool.find((item) => item.life <= 0);
    if (!p) return;
    p.life = p.maxLife;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(1);
    p.vx = (Math.random() - 0.5) * 3.4;
    p.vy = 1.0 + Math.random() * 2.2;
    p.vz = (Math.random() - 0.5) * 3.4;
  }

  private spawnSteam(x: number, y: number, z: number, vx: number, vy: number, vz: number, maxLife = 1.35, baseOpacity = 0.22): void {
    const s = this.steamPool.find((item) => item.life <= 0);
    if (!s) return;
    s.life = maxLife;
    s.maxLife = maxLife;
    s.baseOpacity = baseOpacity;
    s.mesh.visible = true;
    s.mesh.position.set(x, y, z);
    s.mesh.scale.setScalar(0.6);
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
  }

  public syncRemotePositions(positions: ArenaPlayerPosition[]): void {
    const present = new Set<string>();
    for (const p of positions) {
      present.add(p.playerId);
      if (p.playerId === this.localPlayerId) {
        const me = this.agents.get(p.playerId);
        if (me) {
          me.isContained = p.isContained;
          me.displayName = p.displayName;
        }
        continue;
      }

      let rig = this.agents.get(p.playerId);
      const hg = p.headgear ?? 'NONE';
      const vt = p.visorTint ?? 'CYAN';
      const pet = p.pet ?? 'NONE';
      if (!rig) {
        rig = createArticulatedAgentRig(p.avatarColor, p.displayName, hg, vt, pet);
        enableShadowsRecursive(rig.root, true, true);
        rig.root.position.set(p.x, 0, p.z);
        this.agents.set(p.playerId, rig);
        this.scene.add(rig.root);
      } else {
        if (rig.currentHeadgear !== hg) {
          rig.currentHeadgear = hg;
          attachHeadgear3D(rig.headgearGroup, hg, p.avatarColor);
          enableShadowsRecursive(rig.headgearGroup, true, false);
        }
        if (rig.currentPet !== pet) {
          rig.currentPet = pet;
          attachCompanionPet3D(rig.petGroup, pet, p.avatarColor);
        }
      }
      rig.currentVisorTint = vt;
      const tintHex = VISOR_TINT_COLORS[vt] ?? '#2EC4B6';
      rig.visorGlassMat.emissive.set(tintHex);
      rig.displayName = p.displayName;
      rig.colorHex = p.avatarColor;
      rig.targetX = p.x;
      rig.targetZ = p.z;
      rig.targetYaw = p.yaw;
      rig.moving = p.moving;
      rig.isContained = p.isContained;
    }

    // Hide/remove players culled outside vision radius (Zero-Leak Fog-of-War!)
    for (const [pid, rig] of this.agents.entries()) {
      if (pid === this.localPlayerId) continue;
      rig.root.visible = present.has(pid);
    }
  }

  public setLocalPosition(x: number, z: number): void {
    this.localX = x;
    this.localZ = z;
  }

  public resize(width: number, height: number): void {
    if (height <= 0) return;
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.fov = computeAdaptiveFov(aspect);
    this.camera.updateProjectionMatrix();
  }

  public step(
    dtSec: number,
    moveInput: { dx: number; dz: number },
    lockedRooms: ReadonlySet<RoomId>,
    blackoutActive: boolean,
    localContained: boolean,
    assignedMissionIds: readonly string[] = [],
    driftActive = false,
    completedMissionIds: readonly string[] = []
  ): {
    x: number;
    z: number;
    yaw: number;
    moving: boolean;
    nearbyTerminal: MissionTerminal3D | null;
    nextTask: NextTaskIndicator | null;
    nearEmergencyButton: boolean;
    nearCctvConsole: boolean;
    nearTechDesk: boolean;
    nearbyVent: VentLocation3D | null;
    nearbyShard: DataShard3D | null;
  } {
    const dt = Math.min(0.08, Math.max(0.004, dtSec));
    this.clockSec += dt;
    const isPerf = this.graphicsQuality === 'PERFORMANCE';

    // 1. Local player movement + wall/Bulkhead Lock sliding collision
    const inputLen =
      this.watchingCctvRoom || this.cutsceneActive
        ? 0
        : Math.hypot(moveInput.dx, moveInput.dz);
    const moving = inputLen > 0.08;
    if (moving) {
      const nx = moveInput.dx / Math.max(1, inputLen);
      const nz = moveInput.dz / Math.max(1, inputLen);
      const speed = ARENA_PHYSICS.maxSpeedUnitsPerSec * Math.min(1, inputLen);
      const targetX = this.localX + nx * speed * dt;
      const targetZ = this.localZ + nz * speed * dt;
      const resolved = resolveSlidePosition3D(
        this.localX,
        this.localZ,
        targetX,
        targetZ,
        lockedRooms,
        this.mapId
      );
      this.localX = resolved.x;
      this.localZ = resolved.z;
      this.localYaw = Math.atan2(nx, nz);
    }

    const localRig = this.agents.get(this.localPlayerId);
    if (localRig) {
      localRig.targetX = this.localX;
      localRig.targetZ = this.localZ;
      localRig.targetYaw = this.localYaw;
      localRig.moving = moving;
      localRig.isContained = localContained;
      localRig.root.position.set(this.localX, 0, this.localZ);
      localRig.root.rotation.y = this.localYaw;
    }

    // 2. Smooth 60 FPS interpolation, walk-cycle bobbing, & footstep dust puffs
    this.dustCooldown -= dt;
    for (const [pid, rig] of this.agents.entries()) {
      if (pid !== this.localPlayerId) {
        const lerp = Math.min(1, dt * 10);
        rig.root.position.x += (rig.targetX - rig.root.position.x) * lerp;
        rig.root.position.z += (rig.targetZ - rig.root.position.z) * lerp;
        rig.root.rotation.y = rig.targetYaw;
      }

      if (!isPerf && rig.moving && rig.root.visible && this.dustCooldown <= 0 && !rig.isContained) {
        this.spawnDust(rig.root.position.x, rig.root.position.z);
      }
      updateArticulatedRig(rig, dt, this.clockSec);
    }
    if (this.dustCooldown <= 0) this.dustCooldown = isPerf ? 0.35 : 0.14;

    // 3. Twin Sliding Bulkhead Doors + LED status bars (emerald / amber / crimson) + sparks
    this.sparkCooldown -= dt;
    const anySabotage = blackoutActive || driftActive || lockedRooms.size > 0;
    const doorPulse = 0.45 + 0.25 * Math.sin(this.clockSec * 9);
    for (const d of this.doors) {
      const sealed = lockedRooms.has(d.from) || lockedRooms.has(d.to);

      let playerNear = false;
      if (!sealed) {
        for (const rig of this.agents.values()) {
          if (!rig.root.visible) continue;
          const dist = Math.hypot(rig.root.position.x - d.x, rig.root.position.z - d.z);
          if (dist <= 3.2) {
            playerNear = true;
            break;
          }
        }
      }
      const targetOpen = sealed ? 0 : playerNear ? 1 : 0;
      const prevOpen = d.openAmount;
      d.openAmount += (targetOpen - d.openAmount) * Math.min(1, dt * 8);
      const isSliding = Math.abs(d.openAmount - prevOpen) > 0.008 && d.openAmount > 0.04 && d.openAmount < 0.96;

      const slideOffset = 0.86 + d.openAmount * 1.02;
      if (d.isNS) {
        d.leftLeaf.position.set(d.x, 1.05, d.z - slideOffset);
        d.rightLeaf.position.set(d.x, 1.05, d.z + slideOffset);
      } else {
        d.leftLeaf.position.set(d.x - slideOffset, 1.05, d.z);
        d.rightLeaf.position.set(d.x + slideOffset, 1.05, d.z);
      }

      d.barrier.visible = sealed;
      if (sealed) {
        (d.barrier.material as THREE.MeshBasicMaterial).opacity = doorPulse;
        d.frameMat.color.set('#E63946');
        d.frameMat.emissive.set('#E63946');
        d.ledBarMat.color.set('#E63946');
        if (!isPerf && this.sparkCooldown <= 0) {
          this.spawnSpark(d.barrier.position.x, 1.3, d.barrier.position.z);
        }
      } else if (isSliding) {
        d.frameMat.color.set('#D99B26');
        d.frameMat.emissive.set('#D99B26');
        d.ledBarMat.color.set('#D99B26');
      } else {
        d.frameMat.color.set(anySabotage ? '#D99B26' : '#22D3EE');
        d.frameMat.emissive.set(anySabotage ? '#D99B26' : '#22D3EE');
        d.ledBarMat.color.set('#2EC4B6');
      }
    }

    // Animate room interior machinery & under-floor fans
    for (const ap of this.animatedProps) {
      ap.update(this.clockSec, dt);
    }

    // Slowly rotate distant exterior space planet
    if (this.exteriorPlanet) {
      this.exteriorPlanet.rotation.y += dt * 0.04;
    }

    // Blink server rack status LEDs via InstancedMesh color updates
    this.ledTickCooldown -= dt;
    if (this.serverLedInst && this.ledTickCooldown <= 0) {
      this.ledTickCooldown = 0.25;
      const tmpCol = new THREE.Color();
      for (let i = 0; i < this.serverLedBaseColors.length; i++) {
        const entry = this.serverLedBaseColors[i];
        const on = Math.sin(this.clockSec * 2.8 + entry.phase) > -0.15;
        const mult = on ? 1.0 : 0.16;
        tmpCol.setRGB(entry.r * mult, entry.g * mult, entry.b * mult);
        this.serverLedInst.setColorAt(i, tmpCol);
      }
      if (this.serverLedInst.instanceColor) {
        this.serverLedInst.instanceColor.needsUpdate = true;
      }
    }

    // Flickering corridor light fixtures (intensify during SENSOR_BLACKOUT / TIMESTAMP_DRIFT)
    for (const f of this.flickerFixtures) {
      const wave = Math.sin(this.clockSec * 19 + f.phase) * Math.sin(this.clockSec * 7.3 + f.phase * 2);
      const glitchThreshold = blackoutActive || driftActive ? 0.12 : 0.84;
      const dipped = wave > glitchThreshold;
      f.light.intensity = dipped
        ? f.baseIntensity * 0.18
        : blackoutActive
        ? f.baseIntensity * 0.32
        : f.baseIntensity;
      f.barMat.color.set(dipped ? '#334155' : blackoutActive || driftActive ? '#D99B26' : '#67E8F9');
      if (!isPerf) {
        f.coneMat.opacity = dipped ? 0.008 : f.baseConeOpacity * (this.graphicsQuality === 'ULTRA' ? 1.55 : 0.85);
      }
    }

    // Rotating red emergency strobe during any active sabotage
    if (anySabotage) {
      this.strobeLight.intensity = Math.max(0, Math.sin(this.clockSec * 10)) * 24;
      this.strobeLight.position.set(
        this.localX + Math.cos(this.clockSec * 4.5) * 4,
        6,
        this.localZ + Math.sin(this.clockSec * 4.5) * 4
      );
    } else {
      this.strobeLight.intensity = 0;
    }
    if (!isPerf && (blackoutActive || driftActive) && this.sparkCooldown <= 0) {
      this.spawnSpark(
        this.localX + (Math.random() - 0.5) * 7,
        1.6,
        this.localZ + (Math.random() - 0.5) * 7
      );
    }
    if (this.sparkCooldown <= 0) this.sparkCooldown = isPerf ? 0.4 : 0.16;

    // Periodic hissing steam puffs from wall pipes in POWER / LAB
    if (!isPerf) {
      this.pipeSteamCooldown -= dt;
      if (this.pipeSteamCooldown <= 0) {
        this.pipeSteamCooldown = 0.55;
        const nozzle = STEAM_PIPE_NOZZLES[Math.floor(Math.random() * STEAM_PIPE_NOZZLES.length)];
        this.spawnSteam(
          nozzle.x,
          nozzle.y,
          nozzle.z,
          nozzle.vx * (0.7 + Math.random() * 0.6),
          0.65 + Math.random() * 0.45,
          nozzle.vz * (0.7 + Math.random() * 0.6),
          1.05,
          0.26
        );
      }
    }

    // Update pooled dust, spark & steam particles
    for (const p of this.dustPool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      p.mesh.scale.setScalar(0.8 + (1 - ratio) * 1.1);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * p.baseOpacity;
    }
    for (const p of this.sparkPool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 6.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (p.life / p.maxLife) * p.baseOpacity;
    }

    // Cryo-steam rising mist particles on Map 2 (CRYO_STATION_ZERO)
    if (this.mapId === 'CRYO_STATION_ZERO' && !isPerf) {
      this.steamCooldown -= dt;
      if (this.steamCooldown <= 0) {
        this.steamCooldown = 0.22;
        this.spawnSteam(
          this.localX + (Math.random() - 0.5) * 14,
          0.25,
          this.localZ + (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 0.25,
          0.75 + Math.random() * 0.45,
          (Math.random() - 0.5) * 0.25,
          1.8,
          0.2
        );
      }
    }
    for (const s of this.steamPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      const ratio = s.life / s.maxLife;
      s.mesh.scale.setScalar(0.85 + (1 - ratio) * 1.55);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * s.baseOpacity;
    }

    // Floating atmospheric dust motes drifting through overhead light cones
    if (this.dustMotesPoints && this.dustMotesPoints.visible) {
      const attr = this.dustMotesPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += Math.sin(this.clockSec * 0.4 + i) * 0.14 * dt;
        arr[i + 1] += 0.08 * dt;
        if (arr[i + 1] > 4.4) arr[i + 1] = 0.4;
      }
      attr.needsUpdate = true;
    }

    // Blowing exterior blizzard particles on CRYO_STATION_ZERO
    if (this.exteriorSnowPoints && this.snowVelocities) {
      const attr = this.exteriorSnowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += this.snowVelocities[i] * dt;
        arr[i + 1] += this.snowVelocities[i + 1] * dt;
        arr[i + 2] += this.snowVelocities[i + 2] * dt;
        if (arr[i] < -32) arr[i] = 44;
        if (arr[i + 1] < -4) arr[i + 1] = 18;
        if (arr[i + 2] > 24) arr[i + 2] = -36;
      }
      attr.needsUpdate = true;
    }

    // 4. Floating spinning Mission Terminal beacons + pulsing rings (hide/dim completed tasks!)
    const completedSet = new Set(completedMissionIds);
    const rawNearbyTerminal = findNearbyTerminal3D(this.localX, this.localZ, this.mapId);
    const nearbyTerminal =
      rawNearbyTerminal && !completedSet.has(rawNearbyTerminal.missionId)
        ? rawNearbyTerminal
        : null;
    const assignedSet = new Set(assignedMissionIds);
    for (const t of this.terminals) {
      const isDone = completedSet.has(t.missionId);
      const isNearby = nearbyTerminal?.missionId === t.missionId;
      const isAssigned = !isDone && assignedSet.has(t.missionId);
      t.beacon.visible = !isDone;
      t.halo.visible = !isDone;
      if (isDone) {
        t.ring.scale.setScalar(0.92);
        const rMat = t.ring.material as THREE.MeshBasicMaterial;
        rMat.color.set('#475569');
        rMat.opacity = 0.22;
      } else {
        t.beacon.rotation.y += dt * 1.8;
        t.beacon.position.y = 1.85 + Math.sin(this.clockSec * 3.2) * 0.14;
        const pulseScale = isNearby
          ? 1.3 + Math.sin(this.clockSec * 8) * 0.12
          : isAssigned
          ? 1.15 + Math.sin(this.clockSec * 5) * 0.22
          : 1;
        t.ring.scale.setScalar(pulseScale);
        const rMat = t.ring.material as THREE.MeshBasicMaterial;
        rMat.color.set(t.baseColor);
        rMat.opacity = isNearby
          ? 0.9
          : isAssigned
          ? 0.55 + Math.sin(this.clockSec * 5) * 0.3
          : 0.25;
      }
    }

    // 5. Fog-of-War lighting (no triangular visor cone mesh blocking view!)
    this.fog.density = blackoutActive
      ? 0.056
      : this.mapId === 'CRYO_STATION_ZERO'
      ? 0.013
      : this.mapId === 'AEGIS_ORBITAL_STATION'
      ? 0.009
      : 0.011;
    this.ambientLight.intensity = blackoutActive ? 0.22 : this.mapId === 'CRYO_STATION_ZERO' ? 0.78 : 0.62;
    this.keyLight.intensity = blackoutActive ? 0.25 : 1.5;
    for (const rl of this.roomLights) {
      rl.light.intensity = blackoutActive ? rl.baseIntensity * 0.28 : rl.baseIntensity;
    }
    this.followLight.color.set(blackoutActive ? '#F43F5E' : '#22D3EE');
    this.followLight.distance = blackoutActive ? 12.5 : 24;
    this.followLight.position.set(this.localX, 4.6, this.localZ);

    this.flashlightTargetLight.intensity = blackoutActive ? 22 : 4.5;
    this.flashlightTargetLight.position.set(
      this.localX + Math.sin(this.localYaw) * 3.4,
      1.6,
      this.localZ + Math.cos(this.localYaw) * 3.4
    );

    // Animate CCTV camera LEDs
    for (const [rid, mat] of this.cctvLedMats.entries()) {
      const watched = this.activeCctvRooms.has(rid);
      if (watched) {
        mat.color.set('#FF1E42');
      } else {
        const blinkOn = Math.sin(this.clockSec * 3.5 + rid.length) > 0.25;
        mat.color.set(blinkOn ? '#991B1B' : '#1E293B');
      }
    }

    // Animate spinning crime-scene Data Shards
    for (const entry of this.shardMeshes.values()) {
      entry.mesh.rotation.y += dt * 2.8;
      entry.mesh.rotation.x += dt * 0.9;
      entry.mesh.position.y = 0.72 + Math.sin(this.clockSec * 4.2 + entry.data.x) * 0.16;
    }

    // Holographic Containment pod beam around eliminated player
    if (this.containedPodTargetId) {
      const targetRig = this.agents.get(this.containedPodTargetId);
      if (targetRig && targetRig.root.visible) {
        this.containmentPod.visible = true;
        this.containmentPod.position.set(
          targetRig.root.position.x,
          1.8,
          targetRig.root.position.z
        );
        this.containmentPod.rotation.y += dt * 1.4;
      } else {
        this.containmentPod.visible = false;
      }
    } else {
      this.containmentPod.visible = false;
    }

    // 6. Camera Mode: Role Reveal Spotlight Orbit | Live CCTV Feed | CLOSE (+ subtle bob) | OVERHEAD
    const damping = Math.min(1, dt * 6.5);
    if (this.cutsceneActive) {
      const orbitAngle = this.clockSec * 1.35;
      const orbitR = 3.6;
      const cx = this.localX + Math.sin(orbitAngle) * orbitR;
      const cz = this.localZ + Math.cos(orbitAngle) * orbitR;
      this.camera.position.x += (cx - this.camera.position.x) * Math.min(1, dt * 5);
      this.camera.position.z += (cz - this.camera.position.z) * Math.min(1, dt * 5);
      this.camera.position.y += (2.4 - this.camera.position.y) * Math.min(1, dt * 5);
      this.camera.lookAt(this.localX, 1.0, this.localZ);
      this.spotlightCutscene.color.set(this.cutsceneAccentColor);
      this.spotlightCutscene.intensity = 28;
      this.spotlightCutscene.position.set(this.localX, 4.0, this.localZ);
    } else if (
      this.watchingCctvRoom &&
      this.layout.cctvRooms.includes(this.watchingCctvRoom)
    ) {
      this.spotlightCutscene.intensity = 0;
      const mount = this.layout.cctvMounts[this.watchingCctvRoom];
      if (mount) {
        this.camera.position.x += (mount.x - this.camera.position.x) * damping;
        this.camera.position.z += (mount.z - this.camera.position.z) * damping;
        this.camera.position.y += (6.8 - this.camera.position.y) * damping;
        this.camera.lookAt(mount.lookX, 0.4, mount.lookZ);
      }
    } else {
      this.spotlightCutscene.intensity = 0;
      const isClose = this.cameraMode === 'CLOSE';
      const bobActive = isClose && !this.reducedMotion && moving && !localContained;
      this.walkBobBlend += ((bobActive ? 1 : 0) - this.walkBobBlend) * Math.min(1, dt * 8);
      if (bobActive) {
        this.walkBobPhase += dt * 11.2;
      }
      const bobY = Math.sin(this.walkBobPhase) * 0.08 * this.walkBobBlend;
      const swayX = Math.cos(this.walkBobPhase * 0.5) * 0.06 * this.walkBobBlend;

      const camHeight = (isClose ? (blackoutActive ? 8.4 : 10.6) : 20.5) + bobY;
      const camBack = isClose ? 11.8 : 13.8;
      const desiredCamX = this.localX + swayX;
      const desiredCamZ = this.localZ + camBack;
      this.camera.position.x += (desiredCamX - this.camera.position.x) * damping;
      this.camera.position.z += (desiredCamZ - this.camera.position.z) * damping;
      this.camera.position.y += (camHeight - this.camera.position.y) * damping;
      this.camera.lookAt(this.localX, (isClose ? 0.8 : 0.4) + bobY * 0.4, this.localZ - 0.5);
    }

    // 7. Nearest uncompleted assigned Mission Terminal compass vector
    let nextTask: NextTaskIndicator | null = null;
    let bestDist = Infinity;
    for (const t of this.layout.terminals) {
      if (completedSet.has(t.missionId)) continue;
      if (assignedSet.size > 0 && !assignedSet.has(t.missionId)) continue;
      const dx = t.x - this.localX;
      const dz = t.z - this.localZ;
      const d = Math.hypot(dx, dz);
      if (d < bestDist) {
        bestDist = d;
        nextTask = {
          missionId: t.missionId,
          roomId: t.roomId,
          distance: d,
          angleRad: Math.atan2(dz, dx),
        };
      }
    }

    return {
      x: this.localX,
      z: this.localZ,
      yaw: this.localYaw,
      moving,
      nearbyTerminal,
      nextTask,
      nearEmergencyButton: isNearEmergencyButton3D(this.localX, this.localZ, this.mapId),
      nearCctvConsole: isNearCctvConsole3D(this.localX, this.localZ, this.mapId),
      nearTechDesk: isNearTechDesk3D(this.localX, this.localZ, this.mapId),
      nearbyVent: findNearbyVent3D(this.localX, this.localZ, this.mapId),
      nearbyShard: findNearbyShard3D(this.localX, this.localZ, this.currentShards),
    };
  }

  /**
   * Projects every visible character's head position (x, y + 2.05, z) into 2D
   * viewport pixels — ZERO CanvasTexture, 100% safe on Android expo-gl & Web!
   */
  public getProjectedNameplates(
    viewWidth: number,
    viewHeight: number
  ): ProjectedNameplate[] {
    const out: ProjectedNameplate[] = [];
    if (viewWidth <= 0 || viewHeight <= 0) return out;
    this.camera.updateMatrixWorld();

    for (const [pid, rig] of this.agents.entries()) {
      if (!rig.root.visible) continue;
      this.projVec.set(
        rig.root.position.x,
        rig.root.position.y + 2.05,
        rig.root.position.z
      );
      this.projVec.project(this.camera);

      const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      const screenX = (this.projVec.x * 0.5 + 0.5) * viewWidth;
      const screenY = (-this.projVec.y * 0.5 + 0.5) * viewHeight;
      const onScreen =
        inFront &&
        screenX >= -20 &&
        screenX <= viewWidth + 20 &&
        screenY >= -20 &&
        screenY <= viewHeight + 20;

      out.push({
        playerId: pid,
        displayName: rig.displayName,
        color: rig.colorHex,
        isContained: rig.isContained,
        screenX,
        screenY,
        visible: onScreen,
      });
    }
    return out;
  }

  public dispose(): void {
    this.textures.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
