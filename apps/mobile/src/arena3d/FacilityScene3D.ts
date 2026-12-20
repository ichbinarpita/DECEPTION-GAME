import * as THREE from 'three';
import {
  ARENA_PHYSICS,
  CORRIDOR_LAYOUTS_3D,
  MISSION_TERMINALS_3D,
  ROOM_LAYOUTS_3D,
  findNearbyTerminal3D,
  resolveSlidePosition3D,
  type ArenaPlayerPosition,
  type DoorId,
  type FloorRect,
  type MissionTerminal3D,
  type RoomId,
} from '@deception/shared';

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

interface DoorVisual {
  doorId: DoorId;
  from: RoomId;
  to: RoomId;
  barrier: THREE.Mesh;
  frameMat: THREE.MeshStandardMaterial;
}

interface TerminalVisual {
  missionId: string;
  beacon: THREE.Mesh;
  ring: THREE.Mesh;
  baseColor: string;
}

function createAgentRig(colorHex: string, displayName: string): AgentRig {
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

  const visorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7DD3FC'),
    roughness: 0.08,
    metalness: 0.85,
    emissive: new THREE.Color('#22D3EE'),
    emissiveIntensity: 0.45,
  });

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
  trimColor?: string
): void {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.16, d),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.72,
      metalness: 0.35,
    })
  );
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

function addLowRoomWalls(parent: THREE.Group, rect: FloorRect): void {
  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1E293B'),
    roughness: 0.6,
    metalness: 0.45,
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
  private readonly fog: THREE.FogExp2;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly followLight: THREE.PointLight;
  private readonly agents = new Map<string, AgentRig>();
  private readonly doors: DoorVisual[] = [];
  private readonly terminals: TerminalVisual[] = [];
  private readonly roomLights: Array<{ light: THREE.PointLight; baseIntensity: number }> = [];
  private readonly dustPool: PooledParticle[] = [];
  private readonly sparkPool: PooledParticle[] = [];
  private readonly projVec = new THREE.Vector3();

  private localPlayerId: string;
  private localX = 0;
  private localZ = 0;
  private localYaw = 0;
  private clockSec = 0;
  private dustCooldown = 0;
  private sparkCooldown = 0;

  constructor(
    localPlayerId: string,
    localColor: string,
    initialRoom: RoomId,
    aspect = 9 / 14,
    localDisplayName = 'You'
  ) {
    this.localPlayerId = localPlayerId;
    const spawn = ROOM_LAYOUTS_3D[initialRoom].center;
    this.localX = spawn.x;
    this.localZ = spawn.z;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060A13');
    this.fog = new THREE.FogExp2('#060A13', 0.024);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.5, 110);
    this.camera.position.set(this.localX, 13.5, this.localZ + 11.5);
    this.camera.lookAt(this.localX, 0.6, this.localZ);

    // Sci-fi moody lighting + player torch light for Fog-of-War
    this.ambientLight = new THREE.AmbientLight('#94A3B8', 0.85);
    this.scene.add(this.ambientLight);

    const dirLight = new THREE.DirectionalLight('#E2E8F0', 1.1);
    dirLight.position.set(16, 28, 18);
    this.scene.add(dirLight);

    this.followLight = new THREE.PointLight('#22D3EE', 16, 20, 1.3);
    this.followLight.position.set(this.localX, 4.5, this.localZ);
    this.scene.add(this.followLight);

    this.buildEnvironment();
    this.buildParticlePools();

    // Spawn local player Among-Us-style rig
    const localRig = createAgentRig(localColor, localDisplayName);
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

    // 6 Neon-trimmed rooms with distinct soft role atmosphere lighting
    for (const room of Object.values(ROOM_LAYOUTS_3D)) {
      const atmColor = ROOM_ATMOSPHERE_COLOR[room.roomId];
      addFloorSlab(env, room.bounds, '#111827', atmColor);
      addLowRoomWalls(env, room.bounds);

      const light = new THREE.PointLight(atmColor, 11, 18, 1.4);
      light.position.set(room.center.x, 4.2, room.center.z);
      env.add(light);
      this.roomLights.push({ light, baseIntensity: 11 });
    }

    // Corridors + 8 Glowing Sensor Doors (D1–D8)
    for (const cor of CORRIDOR_LAYOUTS_3D) {
      for (const rect of cor.rects) {
        addFloorSlab(env, rect, '#0D1424');
      }

      const frameMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#22D3EE'),
        emissive: new THREE.Color('#22D3EE'),
        emissiveIntensity: 0.75,
      });

      const isNS = cor.doorPos.orientation === 'NS';
      const postA = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), frameMat);
      const postB = postA.clone();
      if (isNS) {
        postA.position.set(cor.doorPos.x, 1.1, cor.doorPos.z - 1.8);
        postB.position.set(cor.doorPos.x, 1.1, cor.doorPos.z + 1.8);
      } else {
        postA.position.set(cor.doorPos.x - 1.8, 1.1, cor.doorPos.z);
        postB.position.set(cor.doorPos.x + 1.8, 1.1, cor.doorPos.z);
      }
      const lintel = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.32 : 3.9, 0.26, isNS ? 3.9 : 0.32),
        frameMat
      );
      lintel.position.set(cor.doorPos.x, 2.2, cor.doorPos.z);
      env.add(postA, postB, lintel);

      // Solid red laser barrier shown when BULKHEAD_LOCK seals the connected room
      const barrier = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 0.18 : 3.6, 1.9, isNS ? 3.6 : 0.18),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color('#F43F5E'),
          transparent: true,
          opacity: 0.58,
        })
      );
      barrier.position.set(cor.doorPos.x, 1.0, cor.doorPos.z);
      barrier.visible = false;
      env.add(barrier);

      this.doors.push({
        doorId: cor.doorId,
        from: cor.from,
        to: cor.to,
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
      if (!rig) {
        rig = createAgentRig(p.avatarColor, p.displayName);
        rig.root.position.set(p.x, 0, p.z);
        this.agents.set(p.playerId, rig);
        this.scene.add(rig.root);
      }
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
  } {
    const dt = Math.min(0.08, Math.max(0.004, dtSec));
    this.clockSec += dt;

    // 1. Local player movement + wall/Bulkhead Lock sliding collision
    const inputLen = Math.hypot(moveInput.dx, moveInput.dz);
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

    // 3. Door laser barriers & electrical sparks during BULKHEAD_LOCK / BLACKOUT / DRIFT
    this.sparkCooldown -= dt;
    const doorPulse = 0.45 + 0.25 * Math.sin(this.clockSec * 9);
    for (const d of this.doors) {
      const sealed = lockedRooms.has(d.from) || lockedRooms.has(d.to);
      d.barrier.visible = sealed;
      if (sealed) {
        (d.barrier.material as THREE.MeshBasicMaterial).opacity = doorPulse;
        d.frameMat.color.set('#F43F5E');
        d.frameMat.emissive.set('#F43F5E');
        if (this.sparkCooldown <= 0) {
          this.spawnSpark(d.barrier.position.x, 1.3, d.barrier.position.z);
        }
      } else {
        d.frameMat.color.set('#22D3EE');
        d.frameMat.emissive.set('#22D3EE');
      }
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

    // 5. Fog-of-War lighting & per-room glow dim dramatically during SENSOR_BLACKOUT
    this.fog.density = blackoutActive ? 0.072 : 0.024;
    this.ambientLight.intensity = blackoutActive ? 0.2 : 0.72;
    for (const rl of this.roomLights) {
      rl.light.intensity = blackoutActive ? rl.baseIntensity * 0.25 : rl.baseIntensity;
    }
    this.followLight.color.set(blackoutActive ? '#F43F5E' : '#22D3EE');
    this.followLight.distance = blackoutActive ? 10.5 : 21;
    this.followLight.position.set(this.localX, 4.5, this.localZ);

    // 6. Smooth angled isometric follow camera
    const desiredCamX = this.localX;
    const desiredCamZ = this.localZ + 11.2;
    this.camera.position.x += (desiredCamX - this.camera.position.x) * Math.min(1, dt * 6);
    this.camera.position.z += (desiredCamZ - this.camera.position.z) * Math.min(1, dt * 6);
    this.camera.position.y = blackoutActive ? 11.5 : 13.5;
    this.camera.lookAt(this.localX, 0.7, this.localZ - 0.3);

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
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
