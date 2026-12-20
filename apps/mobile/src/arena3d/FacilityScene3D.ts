import * as THREE from 'three';
import {
  ARENA_PHYSICS,
  CCTV_CAMERA_MOUNTS_3D,
  CCTV_CAMERA_ROOMS,
  CCTV_CONSOLE_3D,
  CORRIDOR_LAYOUTS_3D,
  EMERGENCY_BUTTON_3D,
  MISSION_TERMINALS_3D,
  ROOM_LAYOUTS_3D,
  VENT_LOCATIONS_3D,
  VISOR_TINT_COLORS,
  findNearbyShard3D,
  findNearbyTerminal3D,
  findNearbyVent3D,
  isNearCctvConsole3D,
  isNearEmergencyButton3D,
  isNearTechDesk3D,
  resolveSlidePosition3D,
  type ArenaPlayerPosition,
  type CosmeticHeadgearId,
  type DataShard3D,
  type DoorId,
  type FloorRect,
  type MapId,
  type MissionTerminal3D,
  type RoomId,
  type VentLocation3D,
  type VisorTintId,
} from '@deception/shared';
import { createProceduralTextures, type ProceduralTexturePack } from './proceduralTextures';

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
  CONTROL: '#22D3EE',  // Cyan
  POWER: '#EF4444',    // Red
  SECURITY: '#F59E0B', // Amber
  LAB: '#A78BFA',      // Violet
  MEDICAL: '#10B981',  // Emerald
  HUB: '#60A5FA',      // Steel-blue
};

interface AgentRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  torsoMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial;
  headgearGroup: THREE.Group;
  currentHeadgear: CosmeticHeadgearId;
  displayName: string;
  colorHex: string;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  moving: boolean;
  walkPhase: number;
  isContained: boolean;
}

interface PooledParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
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
}

interface TerminalVisual {
  missionId: string;
  beacon: THREE.Mesh;
  ring: THREE.Mesh;
  baseColor: string;
}

function attachHeadgear(group: THREE.Group, headgear: CosmeticHeadgearId, accentHex: string): void {
  while (group.children.length > 0) {
    const child = group.children.pop()!;
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) m.dispose();
    }
  }
  if (headgear === 'NONE') return;

  if (headgear === 'FEDORA') {
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.06, 16),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.7 })
    );
    brim.position.y = 1.62;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.32, 16),
      new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.65 })
    );
    crown.position.y = 1.79;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.37, 0.38, 0.07, 16),
      new THREE.MeshStandardMaterial({ color: '#F59E0B', emissive: '#D97706', emissiveIntensity: 0.4 })
    );
    band.position.y = 1.68;
    group.add(brim, crown, band);
  } else if (headgear === 'HEADSET') {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.045, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8 })
    );
    band.position.y = 1.25;
    const earL = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.09, 10),
      new THREE.MeshStandardMaterial({ color: '#22D3EE', emissive: '#22D3EE', emissiveIntensity: 0.75 })
    );
    earL.rotation.z = Math.PI / 2;
    earL.position.set(-0.46, 1.24, 0.04);
    const earR = earL.clone();
    earR.position.x = 0.46;
    const mic = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.05, 0.32),
      new THREE.MeshStandardMaterial({ color: '#22D3EE', emissive: '#22D3EE', emissiveIntensity: 0.8 })
    );
    mic.position.set(0.38, 1.04, 0.32);
    group.add(band, earL, earR, mic);
  } else if (headgear === 'CROWN') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#FACC15',
      emissive: '#CA8A04',
      emissiveIntensity: 0.55,
      metalness: 0.9,
      roughness: 0.18,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.18, 8), goldMat);
    base.position.y = 1.66;
    group.add(base);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 6), goldMat);
      spike.position.set(Math.cos(a) * 0.28, 1.84, Math.sin(a) * 0.28);
      group.add(spike);
    }
  } else if (headgear === 'HORNS') {
    const hornMat = new THREE.MeshStandardMaterial({
      color: '#F43F5E',
      emissive: '#F43F5E',
      emissiveIntensity: 0.8,
      metalness: 0.5,
    });
    const hL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 8), hornMat);
    hL.position.set(-0.26, 1.72, 0.02);
    hL.rotation.z = 0.35;
    const hR = hL.clone();
    hR.position.x = 0.26;
    hR.rotation.z = -0.35;
    group.add(hL, hR);
  } else if (headgear === 'HOLO_CAPE') {
    const cape = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.95, 0.08),
      new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    cape.position.set(0, 0.84, -0.58);
    cape.rotation.x = 0.24;
    group.add(cape);
  }
}

function createAgentRig(
  colorHex: string,
  displayName: string,
  headgear: CosmeticHeadgearId = 'NONE',
  visorTint: VisorTintId = 'CYAN'
): AgentRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.35,
    metalness: 0.15,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.12,
  });

  const tintHex = VISOR_TINT_COLORS[visorTint] ?? '#22D3EE';
  const visorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(tintHex),
    roughness: 0.08,
    metalness: 0.85,
    emissive: new THREE.Color(tintHex),
    emissiveIntensity: 0.55,
  });

  const headgearGroup = new THREE.Group();
  bodyGroup.add(headgearGroup);
  attachHeadgear(headgearGroup, headgear, colorHex);

  const packMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex).multiplyScalar(0.75),
    roughness: 0.45,
    metalness: 0.2,
  });

  // Rounded capsule torso (Among-Us-style sci-fi bean)
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.42, 0.56, 8, 16),
    torsoMat
  );
  torso.position.y = 0.96;
  bodyGroup.add(torso);

  // Glossy wide 3D cyan glass visor on front (+Z)
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 14, 10),
    visorMat
  );
  visor.scale.set(1.22, 0.62, 0.55);
  visor.position.set(0, 1.12, 0.34);
  bodyGroup.add(visor);

  // Oxygen / sensor backpack on back (-Z)
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.26),
    packMat
  );
  pack.position.set(0, 0.98, -0.4);
  bodyGroup.add(pack);

  // Articulated capsule legs
  const legGeo = new THREE.CapsuleGeometry(0.145, 0.24, 6, 10);
  const leftLeg = new THREE.Mesh(legGeo, torsoMat);
  leftLeg.position.set(-0.18, 0.28, 0);
  root.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, torsoMat);
  rightLeg.position.set(0.18, 0.28, 0);
  root.add(rightLeg);

  return {
    root,
    bodyGroup,
    leftLeg,
    rightLeg,
    torsoMat,
    visorMat,
    headgearGroup,
    currentHeadgear: headgear,
    displayName,
    colorHex,
    targetX: 0,
    targetZ: 0,
    targetYaw: 0,
    moving: false,
    walkPhase: 0,
    isContained: false,
  };
}

function addFloorSlab(
  parent: THREE.Group,
  rect: FloorRect,
  colorHex: string,
  trimColor?: string,
  floorMap?: THREE.DataTexture,
  bumpMap?: THREE.DataTexture
): void {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.62,
    metalness: 0.42,
    map: floorMap ?? null,
    bumpMap: bumpMap ?? null,
    bumpScale: bumpMap ? 0.04 : 0,
  });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), mat);
  floor.position.set(cx, -0.08, cz);
  parent.add(floor);

  if (trimColor) {
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(trimColor),
      emissive: new THREE.Color(trimColor),
      emissiveIntensity: 0.7,
      roughness: 0.3,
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

function addLowRoomWalls(
  parent: THREE.Group,
  rect: FloorRect,
  wallTex?: THREE.DataTexture
): void {
  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#334155'),
    roughness: 0.55,
    metalness: 0.48,
    map: wallTex ?? null,
  });
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;
  const h = 0.85;
  const t = 0.24;

  // Decorative low corner pillars so corridors stay wide open visually
  const pillarGeo = new THREE.BoxGeometry(t * 2, h * 1.45, t * 2);
  const corners: Array<[number, number]> = [
    [rect.minX, rect.minZ],
    [rect.maxX, rect.minZ],
    [rect.minX, rect.maxZ],
    [rect.maxX, rect.maxZ],
  ];
  for (const [px, pz] of corners) {
    const p = new THREE.Mesh(pillarGeo, wallMat);
    p.position.set(px, (h * 1.45) / 2, pz);
    parent.add(p);
  }

  // Subtle cutaway perimeter curb on north edge for strong spatial orientation
  const northCap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, h, t), wallMat);
  northCap.position.set(cx, h / 2, rect.minZ);
  parent.add(northCap);
  void d;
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
  private readonly fog: THREE.FogExp2;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly followLight: THREE.PointLight;
  private readonly flashlightTargetLight: THREE.PointLight;
  private readonly strobeLight: THREE.PointLight;
  private readonly spotlightCutscene: THREE.PointLight;
  private readonly visorCone: THREE.Mesh;
  private readonly agents = new Map<string, AgentRig>();
  private readonly doors: DoorVisual[] = [];
  private readonly terminals: TerminalVisual[] = [];
  private readonly roomLights: Array<{ light: THREE.PointLight; baseIntensity: number }> = [];
  private readonly animatedProps: Array<{ update: (t: number, dt: number) => void }> = [];
  private readonly dustPool: PooledParticle[] = [];
  private readonly sparkPool: PooledParticle[] = [];
  private readonly steamPool: PooledParticle[] = [];
  private readonly cctvLedMats = new Map<RoomId, THREE.MeshBasicMaterial>();
  private readonly shardMeshes = new Map<string, { mesh: THREE.Mesh; data: DataShard3D }>();
  private readonly containmentPod: THREE.Mesh;
  private readonly projVec = new THREE.Vector3();

  private localPlayerId: string;
  private localX = 0;
  private localZ = 0;
  private localYaw = 0;
  private clockSec = 0;
  private dustCooldown = 0;
  private sparkCooldown = 0;
  private steamCooldown = 0;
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
    localVisorTint: VisorTintId = 'CYAN'
  ) {
    this.localPlayerId = localPlayerId;
    this.mapId = mapId;
    this.textures = createProceduralTextures();
    const spawn = ROOM_LAYOUTS_3D[initialRoom].center;
    this.localX = spawn.x;
    this.localZ = spawn.z;

    const isCryo = mapId === 'CRYO_STATION_ZERO';
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(isCryo ? '#081826' : '#060A13');
    this.fog = new THREE.FogExp2(isCryo ? '#0C2236' : '#060A13', isCryo ? 0.026 : 0.022);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.5, 110);
    this.camera.position.set(this.localX, 7.6, this.localZ + 9.2);
    this.camera.lookAt(this.localX, 0.9, this.localZ);

    // Sci-fi moody lighting + player torch + visor flashlight cone + emergency strobe + cutscene spotlight
    this.ambientLight = new THREE.AmbientLight(isCryo ? '#BAE6FD' : '#94A3B8', isCryo ? 0.95 : 0.8);
    this.scene.add(this.ambientLight);

    const dirLight = new THREE.DirectionalLight(isCryo ? '#E0F2FE' : '#E2E8F0', 1.2);
    dirLight.position.set(16, 28, 18);
    this.scene.add(dirLight);

    this.followLight = new THREE.PointLight(isCryo ? '#67E8F9' : '#22D3EE', 15, 20, 1.3);
    this.followLight.position.set(this.localX, 4.2, this.localZ);
    this.scene.add(this.followLight);

    this.flashlightTargetLight = new THREE.PointLight('#BAE6FD', 0, 14, 1.2);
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

    // Soft translucent directional visor flashlight cone attached to local player facing yaw
    const coneGeo = new THREE.ConeGeometry(2.3, 6.2, 16, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, 3.3);
    this.visorCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: '#7DD3FC',
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.visorCone.position.set(this.localX, 1.05, this.localZ);
    this.scene.add(this.visorCone);

    this.buildEnvironment();
    this.buildParticlePools();

    // Spawn local player Among-Us-style rig with equipped 3D cosmetics
    const localRig = createAgentRig(localColor, localDisplayName, localHeadgear, localVisorTint);
    localRig.targetX = this.localX;
    localRig.targetZ = this.localZ;
    localRig.root.position.set(this.localX, 0, this.localZ);
    this.agents.set(localPlayerId, localRig);
    this.scene.add(localRig.root);
  }

  private buildEnvironment(): void {
    const env = new THREE.Group();
    this.scene.add(env);

    // Global sci-fi metallic under-grid
    const grid = new THREE.GridHelper(64, 32, '#1E293B', '#0F172A');
    grid.position.y = -0.18;
    env.add(grid);

    // 6 Neon-trimmed rooms with distinct soft role atmosphere lighting + rich interiors
    const pillarTransforms: THREE.Matrix4[] = [];
    const tmpDummy = new THREE.Object3D();

    const isCryo = this.mapId === 'CRYO_STATION_ZERO';
    const roomFloorTex = isCryo ? this.textures.cryoFloor : this.textures.metalFloor;
    const roomFloorHex = isCryo ? '#8DD3E8' : '#FFFFFF';

    for (const room of Object.values(ROOM_LAYOUTS_3D)) {
      const atmColor = isCryo ? '#67E8F9' : ROOM_ATMOSPHERE_COLOR[room.roomId];
      addFloorSlab(
        env,
        room.bounds,
        roomFloorHex,
        atmColor,
        roomFloorTex,
        this.textures.metalFloorBump
      );
      addLowRoomWalls(env, room.bounds, this.textures.bulkheadWall);

      const light = new THREE.PointLight(atmColor, isCryo ? 12 : 11, 18, 1.4);
      light.position.set(room.center.x, 4.2, room.center.z);
      env.add(light);
      this.roomLights.push({ light, baseIntensity: isCryo ? 12 : 11 });

      // Collect ribbed bulkhead pillars for single InstancedMesh draw call
      const { minX, maxX, minZ } = room.bounds;
      for (const px of [minX + 1.2, maxX - 1.2]) {
        tmpDummy.position.set(px, 1.1, minZ + 0.35);
        tmpDummy.updateMatrix();
        pillarTransforms.push(tmpDummy.matrix.clone());
      }
    }

    // Extra glowing cryogenic conduit pipes on Map 2 (CRYO_STATION_ZERO)
    if (isCryo) {
      const pipeMat = new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#06B6D4',
        emissiveIntensity: 0.7,
        roughness: 0.25,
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
      const ribGeo = new THREE.BoxGeometry(0.45, 2.2, 0.45);
      const ribMat = new THREE.MeshStandardMaterial({
        color: isCryo ? '#64748B' : '#475569',
        roughness: 0.45,
        metalness: 0.6,
        map: this.textures.bulkheadWall,
      });
      const ribInst = new THREE.InstancedMesh(ribGeo, ribMat, pillarTransforms.length);
      pillarTransforms.forEach((m, i) => ribInst.setMatrixAt(i, m));
      ribInst.instanceMatrix.needsUpdate = true;
      env.add(ribInst);
    }

    // Build detailed low-poly procedural interiors for all 6 rooms
    this.buildRoomInteriors(env);

    // Corridors + 8 Twin Sliding Sci-Fi Bulkhead Doors (D1–D8) + Hazard Threshold Strips
    const leafGeo = new THREE.BoxGeometry(0.24, 2.1, 1.72);
    const hazardMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: this.textures.hazardStripe,
      roughness: 0.55,
      metalness: 0.25,
    });
    for (const cor of CORRIDOR_LAYOUTS_3D) {
      for (const rect of cor.rects) {
        addFloorSlab(
          env,
          rect,
          isCryo ? '#6DB6D1' : '#CBD5E1',
          undefined,
          roomFloorTex,
          this.textures.metalFloorBump
        );
      }

      const isNS = cor.doorPos.orientation === 'NS';
      const threshold = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.95 : 4.0, 0.04, isNS ? 4.0 : 0.95),
        hazardMat
      );
      threshold.position.set(cor.doorPos.x, 0.02, cor.doorPos.z);
      env.add(threshold);

      const frameMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#22D3EE'),
        emissive: new THREE.Color('#22D3EE'),
        emissiveIntensity: 0.75,
      });
      const postA = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.4, 0.32), frameMat);
      const postB = postA.clone();
      if (isNS) {
        postA.position.set(cor.doorPos.x, 1.2, cor.doorPos.z - 1.9);
        postB.position.set(cor.doorPos.x, 1.2, cor.doorPos.z + 1.9);
      } else {
        postA.position.set(cor.doorPos.x - 1.9, 1.2, cor.doorPos.z);
        postB.position.set(cor.doorPos.x + 1.9, 1.2, cor.doorPos.z);
      }
      const lintel = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.36 : 4.1, 0.28, isNS ? 4.1 : 0.36),
        frameMat
      );
      lintel.position.set(cor.doorPos.x, 2.4, cor.doorPos.z);
      env.add(postA, postB, lintel);

      // Twin sliding armored bulkhead leaves
      const leafMat = new THREE.MeshStandardMaterial({
        color: '#1E293B',
        roughness: 0.35,
        metalness: 0.78,
        emissive: '#0EA5E9',
        emissiveIntensity: 0.12,
      });
      const leftLeaf = new THREE.Mesh(leafGeo, leafMat);
      const rightLeaf = new THREE.Mesh(leafGeo, leafMat);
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
      });
    }

    // Glowing 3D Mission Terminals
    for (const t of MISSION_TERMINALS_3D) {
      const consoleBase = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 1.25, 0.75),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color('#1E293B'),
          roughness: 0.35,
          metalness: 0.65,
        })
      );
      consoleBase.position.set(t.x, 0.62, t.z);
      env.add(consoleBase);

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
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(t.x, 0.04, t.z);
      env.add(ring);

      this.terminals.push({
        missionId: t.missionId,
        beacon,
        ring,
        baseColor: t.color,
      });
    }
  }

  private buildRoomInteriors(env: THREE.Group): void {
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#1E293B',
      roughness: 0.38,
      metalness: 0.7,
    });
    const darkPanelMat = new THREE.MeshStandardMaterial({
      color: '#0F172A',
      roughness: 0.5,
      metalness: 0.5,
    });

    // 1. HUB — Octagonal centerpiece console + cutaway ceiling frame beams
    const hubPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 2.1, 0.8, 8),
      metalMat
    );
    hubPlinth.position.set(0, 0.4, 0.8);
    env.add(hubPlinth);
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

    // 2. POWER — Spinning glowing reactor core + rotating energy rings + conduits
    const pC = ROOM_LAYOUTS_3D.POWER.center;
    const reactorCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 2.4, 12),
      new THREE.MeshStandardMaterial({
        color: '#EF4444',
        emissive: '#F59E0B',
        emissiveIntensity: 0.95,
      })
    );
    reactorCore.position.set(pC.x, 1.2, pC.z - 0.5);
    env.add(reactorCore);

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

    // 3. CONTROL — Curved command console + glowing screens + server racks
    const cC = ROOM_LAYOUTS_3D.CONTROL.center;
    const desk = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.9, 1.1), metalMat);
    desk.position.set(cC.x, 0.45, cC.z - 1.2);
    env.add(desk);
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
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 1.2), darkPanelMat);
    rack.position.set(cC.x - 3.6, 1.1, cC.z - 2.2);
    env.add(rack);

    // 4. LAB — Vertical cryo-containment tubes with suspended cores
    const lC = ROOM_LAYOUTS_3D.LAB.center;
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
      env.add(tube);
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
    const mC = ROOM_LAYOUTS_3D.MEDICAL.center;
    const scanRings: THREE.Mesh[] = [];
    for (const dx of [-2.1, 2.1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 2.2), metalMat);
      pod.position.set(mC.x + dx, 0.28, mC.z - 0.6);
      env.add(pod);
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
    const sC = ROOM_LAYOUTS_3D.SECURITY.center;
    const camWall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.8, 0.35), darkPanelMat);
    camWall.position.set(sC.x, 1.35, sC.z - 3.9);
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

    // Sprint 10A: HUB Emergency Meeting Console (glass-encased glowing red button)
    const emBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 0.9, 12),
      darkPanelMat
    );
    emBase.position.set(EMERGENCY_BUTTON_3D.x, 0.45, EMERGENCY_BUTTON_3D.z);
    env.add(emBase);
    const emBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.2, 16),
      new THREE.MeshStandardMaterial({
        color: '#EF4444',
        emissive: '#F43F5E',
        emissiveIntensity: 1.0,
      })
    );
    emBtn.position.set(EMERGENCY_BUTTON_3D.x, 0.98, EMERGENCY_BUTTON_3D.z);
    env.add(emBtn);
    const emGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#FDE68A',
        transparent: true,
        opacity: 0.24,
      })
    );
    emGlass.position.set(EMERGENCY_BUTTON_3D.x, 0.92, EMERGENCY_BUTTON_3D.z);
    env.add(emGlass);

    // Sprint 10A: SECURITY Live CCTV Console
    const cctvDesk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.85), metalMat);
    cctvDesk.position.set(CCTV_CONSOLE_3D.x, 0.58, CCTV_CONSOLE_3D.z);
    env.add(cctvDesk);
    const cctvScreen = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.65, 0.08),
      new THREE.MeshStandardMaterial({
        color: '#10B981',
        emissive: '#10B981',
        emissiveIntensity: 0.85,
      })
    );
    cctvScreen.position.set(CCTV_CONSOLE_3D.x, 1.4, CCTV_CONSOLE_3D.z - 0.12);
    env.add(cctvScreen);

    // Sprint 10A: Wall-mounted 3D Security Cameras in HUB, POWER, LAB with blinking/solid red LEDs
    for (const rid of CCTV_CAMERA_ROOMS) {
      const mount = CCTV_CAMERA_MOUNTS_3D[rid as 'HUB' | 'POWER' | 'LAB'];
      const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.72), darkPanelMat);
      camBody.position.set(mount.x, 2.7, mount.z);
      camBody.lookAt(mount.lookX, 0.8, mount.lookZ);
      env.add(camBody);

      const ledMat = new THREE.MeshBasicMaterial({ color: '#F43F5E' });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), ledMat);
      led.position.set(mount.x, 2.92, mount.z);
      env.add(led);
      this.cctvLedMats.set(rid, ledMat);
    }

    // Sprint 10A: Metallic Floor Vent Grates in POWER, LAB, SECURITY
    for (const v of VENT_LOCATIONS_3D) {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.08, 1.25),
        new THREE.MeshStandardMaterial({
          color: '#64748B',
          roughness: 0.35,
          metalness: 0.85,
        })
      );
      frame.position.set(v.x, 0.04, v.z);
      env.add(frame);
      const slitMat = new THREE.MeshBasicMaterial({ color: '#020617' });
      for (let i = -1; i <= 1; i++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.09, 0.14), slitMat);
        slit.position.set(v.x, 0.05, v.z + i * 0.34);
        env.add(slit);
      }
    }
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
      this.dustPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.45 });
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
      this.sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.38 });
    }

    // Rising cryo-steam mist pool for Map 2 (CRYO_STATION_ZERO)
    if (this.mapId === 'CRYO_STATION_ZERO') {
      const steamGeo = new THREE.SphereGeometry(0.24, 6, 6);
      for (let i = 0; i < 20; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: '#BAE6FD',
          transparent: true,
          opacity: 0,
        });
        const mesh = new THREE.Mesh(steamGeo, mat);
        mesh.visible = false;
        this.scene.add(mesh);
        this.steamPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1.8 });
      }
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
      if (!rig) {
        rig = createAgentRig(p.avatarColor, p.displayName, hg, vt);
        rig.root.position.set(p.x, 0, p.z);
        this.agents.set(p.playerId, rig);
        this.scene.add(rig.root);
      } else if (rig.currentHeadgear !== hg) {
        rig.currentHeadgear = hg;
        attachHeadgear(rig.headgearGroup, hg, p.avatarColor);
      }
      const tintHex = VISOR_TINT_COLORS[vt] ?? '#22D3EE';
      rig.visorMat.color.set(tintHex);
      rig.visorMat.emissive.set(tintHex);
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
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public step(
    dtSec: number,
    moveInput: { dx: number; dz: number },
    lockedRooms: ReadonlySet<RoomId>,
    blackoutActive: boolean,
    localContained: boolean,
    assignedMissionIds: readonly string[] = [],
    driftActive = false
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

    // 1. Local player movement + wall/Bulkhead Lock sliding collision (locked when watching CCTV or cutscene)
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
        lockedRooms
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

      if (rig.moving) {
        rig.walkPhase += dt * 11;
        const swing = Math.sin(rig.walkPhase) * 0.55;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.bodyGroup.position.y = Math.abs(Math.sin(rig.walkPhase)) * 0.09;
        if (rig.root.visible && this.dustCooldown <= 0 && !rig.isContained) {
          this.spawnDust(rig.root.position.x, rig.root.position.z);
        }
      } else {
        rig.leftLeg.rotation.x *= 0.8;
        rig.rightLeg.rotation.x *= 0.8;
        rig.bodyGroup.position.y = Math.sin(this.clockSec * 2.5) * 0.025;
      }

      // Holographic transparency when Contained
      const targetOpacity = rig.isContained ? 0.42 : 1;
      rig.torsoMat.transparent = rig.isContained;
      rig.torsoMat.opacity = targetOpacity;
      rig.visorMat.transparent = rig.isContained;
      rig.visorMat.opacity = targetOpacity;
    }
    if (this.dustCooldown <= 0) this.dustCooldown = 0.14;

    // 3. Twin Sliding Bulkhead Doors, laser barriers, strobe & sparks
    this.sparkCooldown -= dt;
    const anySabotage = blackoutActive || driftActive || lockedRooms.size > 0;
    const doorPulse = 0.45 + 0.25 * Math.sin(this.clockSec * 9);
    for (const d of this.doors) {
      const sealed = lockedRooms.has(d.from) || lockedRooms.has(d.to);

      // Slide twin doors open when any visible player is within 3.2 units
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
      d.openAmount += (targetOpen - d.openAmount) * Math.min(1, dt * 8);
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
        d.frameMat.color.set('#F43F5E');
        d.frameMat.emissive.set('#F43F5E');
        if (this.sparkCooldown <= 0) {
          this.spawnSpark(d.barrier.position.x, 1.3, d.barrier.position.z);
        }
      } else {
        d.frameMat.color.set(anySabotage ? '#F59E0B' : '#22D3EE');
        d.frameMat.emissive.set(anySabotage ? '#F59E0B' : '#22D3EE');
      }
    }

    // Animate room interior machinery (reactor rings, cryo cores, med scan rings, radar arm)
    for (const ap of this.animatedProps) {
      ap.update(this.clockSec, dt);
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
    if ((blackoutActive || driftActive) && this.sparkCooldown <= 0) {
      this.spawnSpark(
        this.localX + (Math.random() - 0.5) * 7,
        1.6,
        this.localZ + (Math.random() - 0.5) * 7
      );
    }
    if (this.sparkCooldown <= 0) this.sparkCooldown = 0.16;

    // Update pooled dust & spark particles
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
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.45;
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
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = p.life / p.maxLife;
    }

    // 4. Floating spinning Mission Terminal beacons + pulsing rings on assigned tasks
    const nearbyTerminal = findNearbyTerminal3D(this.localX, this.localZ);
    const assignedSet = new Set(assignedMissionIds);
    for (const t of this.terminals) {
      t.beacon.rotation.y += dt * 1.8;
      t.beacon.position.y = 1.85 + Math.sin(this.clockSec * 3.2) * 0.14;
      const isNearby = nearbyTerminal?.missionId === t.missionId;
      const isAssigned = assignedSet.has(t.missionId);
      const pulseScale = isNearby
        ? 1.3 + Math.sin(this.clockSec * 8) * 0.12
        : isAssigned
        ? 1.15 + Math.sin(this.clockSec * 5) * 0.22
        : 1;
      t.ring.scale.setScalar(pulseScale);
      (t.ring.material as THREE.MeshBasicMaterial).opacity = isNearby
        ? 0.9
        : isAssigned
        ? 0.55 + Math.sin(this.clockSec * 5) * 0.3
        : 0.25;
    }

    // 5. Fog-of-War lighting + directional visor flashlight cone during SENSOR_BLACKOUT
    this.fog.density = blackoutActive ? 0.068 : 0.022;
    this.ambientLight.intensity = blackoutActive ? 0.2 : 0.78;
    for (const rl of this.roomLights) {
      rl.light.intensity = blackoutActive ? rl.baseIntensity * 0.25 : rl.baseIntensity;
    }
    this.followLight.color.set(blackoutActive ? '#F43F5E' : '#22D3EE');
    this.followLight.distance = blackoutActive ? 10.5 : 21;
    this.followLight.position.set(this.localX, 4.2, this.localZ);

    // Visor flashlight cone follows local player's facing yaw
    this.visorCone.position.set(this.localX, 1.05, this.localZ);
    this.visorCone.rotation.y = this.localYaw;
    (this.visorCone.material as THREE.MeshBasicMaterial).opacity = blackoutActive ? 0.2 : 0.06;
    this.flashlightTargetLight.intensity = blackoutActive ? 22 : 4;
    this.flashlightTargetLight.position.set(
      this.localX + Math.sin(this.localYaw) * 3.6,
      1.6,
      this.localZ + Math.cos(this.localYaw) * 3.6
    );

    // Animate CCTV camera LEDs (blink slowly normally, solid bright red when actively watched)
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

    // Cryo-steam rising mist particles on Map 2 (CRYO_STATION_ZERO)
    if (this.steamPool.length > 0) {
      this.steamCooldown -= dt;
      if (this.steamCooldown <= 0) {
        this.steamCooldown = 0.18;
        const s = this.steamPool.find((item) => item.life <= 0);
        if (s) {
          s.life = s.maxLife;
          s.mesh.visible = true;
          s.mesh.position.set(
            this.localX + (Math.random() - 0.5) * 14,
            0.25,
            this.localZ + (Math.random() - 0.5) * 14
          );
          s.vx = (Math.random() - 0.5) * 0.25;
          s.vy = 0.75 + Math.random() * 0.45;
          s.vz = (Math.random() - 0.5) * 0.25;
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
        s.mesh.scale.setScalar(0.9 + (1 - ratio) * 1.6);
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.22;
      }
    }

    // 6. Camera Mode: Role Reveal Spotlight Orbit | Live CCTV Feed | CLOSE | OVERHEAD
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
      CCTV_CAMERA_ROOMS.includes(this.watchingCctvRoom)
    ) {
      this.spotlightCutscene.intensity = 0;
      const mount = CCTV_CAMERA_MOUNTS_3D[this.watchingCctvRoom as 'HUB' | 'POWER' | 'LAB'];
      this.camera.position.x += (mount.x - this.camera.position.x) * damping;
      this.camera.position.z += (mount.z - this.camera.position.z) * damping;
      this.camera.position.y += (6.8 - this.camera.position.y) * damping;
      this.camera.lookAt(mount.lookX, 0.4, mount.lookZ);
    } else {
      this.spotlightCutscene.intensity = 0;
      const isClose = this.cameraMode === 'CLOSE';
      const camHeight = isClose ? (blackoutActive ? 6.8 : 7.6) : 14.8;
      const camBack = isClose ? 9.1 : 11.4;
      const desiredCamX = this.localX;
      const desiredCamZ = this.localZ + camBack;
      this.camera.position.x += (desiredCamX - this.camera.position.x) * damping;
      this.camera.position.z += (desiredCamZ - this.camera.position.z) * damping;
      this.camera.position.y += (camHeight - this.camera.position.y) * damping;
      this.camera.lookAt(this.localX, isClose ? 0.9 : 0.5, this.localZ - 0.35);
    }

    // 7. Nearest assigned Mission Terminal compass vector
    let nextTask: NextTaskIndicator | null = null;
    let bestDist = Infinity;
    for (const t of MISSION_TERMINALS_3D) {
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
      nearEmergencyButton: isNearEmergencyButton3D(this.localX, this.localZ),
      nearCctvConsole: isNearCctvConsole3D(this.localX, this.localZ),
      nearTechDesk: isNearTechDesk3D(this.localX, this.localZ),
      nearbyVent: findNearbyVent3D(this.localX, this.localZ),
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
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
