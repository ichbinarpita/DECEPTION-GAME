import * as THREE from 'three';
import {
  VISOR_TINT_COLORS,
  type CompanionPetId,
  type CosmeticHeadgearId,
  type VisorTintId,
} from '@deception/shared';

export type CharacterAnimState =
  | 'IDLE'
  | 'WALK'
  | 'TASK'
  | 'TALK'
  | 'ACCUSE'
  | 'DEFEND'
  | 'SHOCKED'
  | 'SMUG'
  | 'VICTORY'
  | 'CONTAINED';

export interface ArticulatedAgentRig {
  root: THREE.Group;
  hipGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  headgearGroup: THREE.Group;
  petGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  eyeLeft: THREE.Mesh;
  eyeRight: THREE.Mesh;
  visorBar: THREE.Mesh;
  suitTrimMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  darkArmorMat: THREE.MeshStandardMaterial;
  visorGlassMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  shadowDisc: THREE.Mesh;

  displayName: string;
  colorHex: string;
  currentHeadgear: CosmeticHeadgearId;
  currentVisorTint: VisorTintId;
  currentPet: CompanionPetId;
  animState: CharacterAnimState;
  animPhase: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  moving: boolean;
  isContained: boolean;
}

const EYE_MOOD_COLORS: Record<CharacterAnimState, string> = {
  IDLE: '#2EC4B6',
  WALK: '#2EC4B6',
  TASK: '#D99B26',
  TALK: '#2EC4B6',
  ACCUSE: '#E63946',
  DEFEND: '#38BDF8',
  SHOCKED: '#FDE047',
  SMUG: '#D99B26',
  VICTORY: '#2EC4B6',
  CONTAINED: '#38BDF8',
};

function disposeGroupMeshes(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children.pop()!;
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) m.dispose();
    } else if (child instanceof THREE.Group) {
      disposeGroupMeshes(child);
    }
  }
}

export function attachHeadgear3D(
  group: THREE.Group,
  headgear: CosmeticHeadgearId,
  accentHex: string
): void {
  disposeGroupMeshes(group);
  if (headgear === 'NONE') return;

  if (headgear === 'FEDORA') {
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 0.045, 16),
      new THREE.MeshStandardMaterial({ color: '#13161B', roughness: 0.72, metalness: 0.15 })
    );
    brim.position.y = 0.25;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: '#1B1F26', roughness: 0.65 })
    );
    crown.position.y = 0.4;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.34, 0.06, 12),
      new THREE.MeshStandardMaterial({
        color: '#D99B26',
        emissive: '#B87E14',
        emissiveIntensity: 0.5,
      })
    );
    band.position.y = 0.3;
    group.add(brim, crown, band);
  } else if (headgear === 'HEADSET') {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.37, 0.036, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.85, roughness: 0.28 })
    );
    band.position.y = 0.04;
    const earL = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10),
      new THREE.MeshStandardMaterial({
        color: '#2EC4B6',
        emissive: '#2EC4B6',
        emissiveIntensity: 0.8,
      })
    );
    earL.rotation.z = Math.PI / 2;
    earL.position.set(-0.37, 0.02, 0.02);
    const earR = earL.clone();
    earR.position.x = 0.37;
    const mic = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.038, 0.28),
      new THREE.MeshStandardMaterial({
        color: '#D99B26',
        emissive: '#D99B26',
        emissiveIntensity: 0.75,
      })
    );
    mic.position.set(0.31, -0.09, 0.25);
    group.add(band, earL, earR, mic);
  } else if (headgear === 'CROWN') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#F5C451',
      emissive: '#B87E14',
      emissiveIntensity: 0.55,
      metalness: 0.92,
      roughness: 0.18,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.28, 0.14, 8), goldMat);
    base.position.y = 0.32;
    group.add(base);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 6), goldMat);
      spike.position.set(Math.cos(a) * 0.23, 0.48, Math.sin(a) * 0.23);
      group.add(spike);
    }
  } else if (headgear === 'HORNS') {
    const hornMat = new THREE.MeshStandardMaterial({
      color: '#E63946',
      emissive: '#E63946',
      emissiveIntensity: 0.85,
      metalness: 0.55,
      roughness: 0.3,
    });
    const hL = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.36, 8), hornMat);
    hL.position.set(-0.22, 0.38, 0.02);
    hL.rotation.z = 0.38;
    const hR = hL.clone();
    hR.position.x = 0.22;
    hR.rotation.z = -0.38;
    group.add(hL, hR);
  } else if (headgear === 'HOLO_CAPE') {
    const cape = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 1.05, 0.05),
      new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    cape.position.set(0, -0.62, -0.44);
    cape.rotation.x = 0.2;
    group.add(cape);
  }
}

/**
 * Builds a high-end stylized sci-fi operative rig (zero CanvasTexture, 100% expo-gl safe):
 * Angular helmet, recessed visor + mood-reactive eye bars, armored chest + trims,
 * articulated shoulders/elbows/hands, hips/boots, thruster backpack, & contact shadow.
 */
export function attachCompanionPet3D(
  group: THREE.Group,
  pet: CompanionPetId,
  accentHex: string
): void {
  disposeGroupMeshes(group);
  if (pet === 'NONE') return;

  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.7,
  });
  const shellMat = new THREE.MeshStandardMaterial({
    color: '#1E242E',
    roughness: 0.4,
    metalness: 0.75,
  });

  if (pet === 'ORB_DRONE') {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), shellMat);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), coreMat);
    eye.position.set(0, 0, 0.16);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 18), coreMat);
    ring.rotation.x = Math.PI / 2;
    group.add(orb, eye, ring);
  } else if (pet === 'SCOUT_BOT') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.24), shellMat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.05), coreMat);
    visor.position.set(0, 0.02, 0.12);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), coreMat);
    ant.position.set(0, 0.22, 0);
    group.add(body, visor, ant);
  } else if (pet === 'HEX_CUBE') {
    const cube = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), coreMat);
    const frame = new THREE.Mesh(
      new THREE.TorusGeometry(0.26, 0.02, 6, 6),
      new THREE.MeshBasicMaterial({ color: accentHex, wireframe: true })
    );
    group.add(cube, frame);
  } else if (pet === 'HOLO_CAT') {
    const mat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.62,
    });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), mat);
    const earL = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 5), mat);
    earL.position.set(-0.1, 0.17, 0);
    const earR = earL.clone();
    earR.position.x = 0.1;
    group.add(head, earL, earR);
  }
}

export function createArticulatedAgentRig(
  colorHex: string,
  displayName: string,
  headgear: CosmeticHeadgearId = 'NONE',
  visorTint: VisorTintId = 'CYAN',
  pet: CompanionPetId = 'NONE'
): ArticulatedAgentRig {
  const root = new THREE.Group();

  // Soft dark contact shadow disc beneath boots
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 18),
    new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  const armorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.34,
    metalness: 0.42,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.08,
  });

  const darkArmorMat = new THREE.MeshStandardMaterial({
    color: '#191D24',
    roughness: 0.48,
    metalness: 0.68,
  });

  const suitTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.5,
  });

  const tintHex = VISOR_TINT_COLORS[visorTint] ?? '#2EC4B6';
  const visorGlassMat = new THREE.MeshStandardMaterial({
    color: '#0A0F18',
    roughness: 0.08,
    metalness: 0.92,
    emissive: new THREE.Color(tintHex),
    emissiveIntensity: 0.22,
  });

  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(tintHex) });

  // Hip root pivot
  const hipGroup = new THREE.Group();
  hipGroup.position.y = 0.72;
  root.add(hipGroup);

  // Pelvis block
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.2, 0.34), darkArmorMat);
  hipGroup.add(pelvis);

  // Articulated Legs + Boots
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.16, -0.04, 0);

    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.22), armorMat);
    thigh.position.y = -0.18;
    legPivot.add(thigh);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.25), darkArmorMat);
    kneePad.position.set(0, -0.35, 0.02);
    legPivot.add(kneePad);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.2), darkArmorMat);
    shin.position.y = -0.49;
    legPivot.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.12, 0.3), darkArmorMat);
    boot.position.set(0, -0.62, 0.05);
    legPivot.add(boot);

    return legPivot;
  };
  const leftHip = makeLeg(-1);
  const rightHip = makeLeg(1);
  hipGroup.add(leftHip, rightHip);

  // Upper torso pivot (leans/twists for breathing, walk, accuse, shocked, smug)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.12;
  hipGroup.add(torsoGroup);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.38), armorMat);
  chest.position.y = 0.32;
  torsoGroup.add(chest);

  // Chest armored plate + glowing tactical emblem strip
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.1), darkArmorMat);
  chestPlate.position.set(0, 0.38, 0.18);
  torsoGroup.add(chestPlate);

  const chestCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.04), suitTrimMat);
  chestCore.position.set(0, 0.42, 0.23);
  torsoGroup.add(chestCore);

  // Neck collar
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.26, 0.12, 10),
    darkArmorMat
  );
  collar.position.y = 0.64;
  torsoGroup.add(collar);

  // Detailed thruster backpack on back (-Z)
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.24), darkArmorMat);
  pack.position.set(0, 0.34, -0.29);
  torsoGroup.add(pack);
  for (const sx of [-0.12, 0.12]) {
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.1, 8), suitTrimMat);
    vent.position.set(sx, 0.06, -0.32);
    torsoGroup.add(vent);
  }

  // Articulated Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand)
  const makeArm = (side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.41, 0.54, 0);

    const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.26), armorMat);
    pauldron.position.y = -0.02;
    shoulder.add(pauldron);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.26, 0.16), darkArmorMat);
    upper.position.y = -0.18;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.17), armorMat);
    forearm.position.y = -0.14;
    elbow.add(forearm);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.14), darkArmorMat);
    hand.position.y = -0.31;
    elbow.add(hand);

    return { shoulder, elbow };
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torsoGroup.add(leftArm.shoulder, rightArm.shoulder);

  // Sculpted angular Helmet + Recessed Glossy Visor + Mood-Reactive Eyes
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.94;
  torsoGroup.add(headGroup);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.5, 0.52), armorMat);
  headGroup.add(helmet);

  // Angled top crest fin
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.46), darkArmorMat);
  crest.position.set(0, 0.26, -0.02);
  headGroup.add(crest);

  // Recessed visor recess
  const visorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.26, 0.1), darkArmorMat);
  visorFrame.position.set(0, 0.02, 0.24);
  headGroup.add(visorFrame);

  const visorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.06), visorGlassMat);
  visorGlass.position.set(0, 0.02, 0.27);
  headGroup.add(visorGlass);

  // Emissive mood-reactive visor eye strips + horizontal light bar
  const eyeGeo = new THREE.BoxGeometry(0.12, 0.045, 0.03);
  const eyeLeft = new THREE.Mesh(eyeGeo, eyeMat);
  eyeLeft.position.set(-0.11, 0.03, 0.305);
  const eyeRight = new THREE.Mesh(eyeGeo, eyeMat);
  eyeRight.position.set(0.11, 0.03, 0.305);
  const visorBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.025), eyeMat);
  visorBar.position.set(0, -0.04, 0.302);
  headGroup.add(eyeLeft, eyeRight, visorBar);

  // Cosmetic headgear attachment group mounted directly to helmet
  const headgearGroup = new THREE.Group();
  headGroup.add(headgearGroup);
  attachHeadgear3D(headgearGroup, headgear, colorHex);

  // Orbiting 3D Companion Mini-Drone Pet
  const petGroup = new THREE.Group();
  petGroup.position.set(-0.78, 1.45, -0.45);
  root.add(petGroup);
  attachCompanionPet3D(petGroup, pet, tintHex);

  return {
    root,
    hipGroup,
    torsoGroup,
    headGroup,
    headgearGroup,
    petGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip,
    rightHip,
    eyeLeft,
    eyeRight,
    visorBar,
    suitTrimMat,
    armorMat,
    darkArmorMat,
    visorGlassMat,
    eyeMat,
    shadowDisc,
    displayName,
    colorHex,
    currentHeadgear: headgear,
    currentVisorTint: visorTint,
    currentPet: pet,
    animState: 'IDLE',
    animPhase: 0,
    targetX: 0,
    targetZ: 0,
    targetYaw: 0,
    moving: false,
    isContained: false,
  };
}

function damp(cur: number, target: number, alpha: number): number {
  return cur + (target - cur) * alpha;
}

/**
 * Updates the articulated rig's smooth animation state machine every frame.
 */
export function updateArticulatedRig(
  rig: ArticulatedAgentRig,
  dt: number,
  clockSec: number,
  overrideState?: CharacterAnimState
): void {
  const state: CharacterAnimState = rig.isContained
    ? 'CONTAINED'
    : overrideState ?? (rig.moving ? 'WALK' : rig.animState);
  rig.animPhase += dt;
  const t = rig.animPhase;
  const a = Math.min(1, dt * 10);

  // Target joint angles
  let hipY = 0.72;
  let torsoRotX = 0;
  let torsoRotY = 0;
  let headRotX = 0;
  let headRotY = 0;
  let headRotZ = 0;
  let lsX = 0;
  let lsZ = 0.08;
  let leX = -0.18;
  let rsX = 0;
  let rsZ = -0.08;
  let reX = -0.18;
  let lhX = 0;
  let rhX = 0;

  // Mood-reactive eye angles & scale
  let eyeScaleY = 1.0;
  let eyeRotZL = 0;
  let eyeRotZR = 0;

  switch (state) {
    case 'IDLE':
      hipY = 0.72 + Math.sin(clockSec * 2.4) * 0.022;
      headRotY = Math.sin(clockSec * 0.9) * 0.14;
      lsX = Math.sin(clockSec * 1.8) * 0.04;
      rsX = -lsX;
      break;
    case 'WALK': {
      const w = clockSec * 10.5;
      hipY = 0.72 + Math.abs(Math.sin(w)) * 0.065;
      torsoRotX = 0.12;
      torsoRotY = Math.sin(w) * 0.08;
      lhX = Math.sin(w) * 0.62;
      rhX = -lhX;
      lsX = -lhX * 0.7;
      rsX = lhX * 0.7;
      leX = -0.4;
      reX = -0.4;
      break;
    }
    case 'TASK':
      torsoRotX = 0.14;
      headRotX = 0.18;
      lsX = -0.78 + Math.sin(t * 9) * 0.09;
      rsX = -0.8 + Math.cos(t * 10) * 0.09;
      leX = -0.65;
      reX = -0.65;
      break;
    case 'TALK':
      hipY = 0.72 + Math.sin(t * 3.2) * 0.02;
      headRotX = Math.sin(t * 5.2) * 0.07;
      headRotY = Math.sin(t * 2.3) * 0.12;
      lsX = -0.42 + Math.sin(t * 4.5) * 0.14;
      rsX = -0.58 + Math.cos(t * 4.8) * 0.16;
      leX = -0.55;
      reX = -0.65;
      eyeScaleY = 1.05 + Math.sin(t * 5) * 0.1;
      break;
    case 'ACCUSE':
      torsoRotX = 0.2;
      torsoRotY = -0.2;
      headRotY = 0.18;
      rsX = -1.42 + Math.sin(t * 5) * 0.04;
      reX = -0.05;
      lsX = -0.3;
      leX = -0.6;
      eyeRotZL = -0.28;
      eyeRotZR = 0.28;
      eyeScaleY = 0.72;
      break;
    case 'DEFEND':
      torsoRotX = -0.08;
      headRotY = Math.sin(t * 7.5) * 0.16;
      lsX = -1.1;
      lsZ = 0.35;
      leX = -0.9;
      rsX = -1.1;
      rsZ = -0.35;
      reX = -0.9;
      eyeScaleY = 1.15;
      eyeRotZL = 0.18;
      eyeRotZR = -0.18;
      break;
    case 'SHOCKED':
      torsoRotX = -0.22;
      hipY = 0.75 + Math.sin(t * 8) * 0.025;
      lsX = -1.55;
      lsZ = 0.45;
      rsX = -1.55;
      rsZ = -0.45;
      leX = -0.4;
      reX = -0.4;
      eyeScaleY = 1.75;
      break;
    case 'SMUG':
      torsoRotX = -0.06;
      torsoRotY = 0.16;
      headRotZ = -0.16;
      headRotY = -0.12;
      lsX = -0.92;
      lsZ = -0.34;
      leX = -1.2;
      rsX = -0.92;
      rsZ = 0.34;
      reX = -1.2;
      eyeScaleY = 0.55;
      eyeRotZL = -0.15;
      eyeRotZR = 0.15;
      break;
    case 'VICTORY':
      hipY = 0.75 + Math.abs(Math.sin(t * 4.5)) * 0.12;
      rsX = -2.45 + Math.sin(t * 6) * 0.15;
      reX = -0.25;
      lsX = -0.45;
      lsZ = 0.3;
      leX = -0.6;
      eyeScaleY = 1.25;
      break;
    case 'CONTAINED':
      hipY = 0.88 + Math.sin(clockSec * 2.2) * 0.12;
      headRotX = 0.2;
      lsX = -0.25;
      rsX = -0.25;
      eyeScaleY = 0.5;
      break;
  }

  rig.hipGroup.position.y = damp(rig.hipGroup.position.y, hipY, a);
  rig.torsoGroup.rotation.x = damp(rig.torsoGroup.rotation.x, torsoRotX, a);
  rig.torsoGroup.rotation.y = damp(rig.torsoGroup.rotation.y, torsoRotY, a);
  rig.headGroup.rotation.x = damp(rig.headGroup.rotation.x, headRotX, a);
  rig.headGroup.rotation.y = damp(rig.headGroup.rotation.y, headRotY, a);
  rig.headGroup.rotation.z = damp(rig.headGroup.rotation.z, headRotZ, a);
  rig.leftShoulder.rotation.x = damp(rig.leftShoulder.rotation.x, lsX, a);
  rig.leftShoulder.rotation.z = damp(rig.leftShoulder.rotation.z, lsZ, a);
  rig.leftElbow.rotation.x = damp(rig.leftElbow.rotation.x, leX, a);
  rig.rightShoulder.rotation.x = damp(rig.rightShoulder.rotation.x, rsX, a);
  rig.rightShoulder.rotation.z = damp(rig.rightShoulder.rotation.z, rsZ, a);
  rig.rightElbow.rotation.x = damp(rig.rightElbow.rotation.x, reX, a);
  rig.leftHip.rotation.x = damp(rig.leftHip.rotation.x, lhX, a);
  rig.rightHip.rotation.x = damp(rig.rightHip.rotation.x, rhX, a);

  rig.eyeLeft.scale.y = damp(rig.eyeLeft.scale.y, eyeScaleY, a);
  rig.eyeRight.scale.y = damp(rig.eyeRight.scale.y, eyeScaleY, a);
  rig.eyeLeft.rotation.z = damp(rig.eyeLeft.rotation.z, eyeRotZL, a);
  rig.eyeRight.rotation.z = damp(rig.eyeRight.rotation.z, eyeRotZR, a);

  const moodHex =
    state === 'IDLE' || state === 'WALK'
      ? VISOR_TINT_COLORS[rig.currentVisorTint] ?? '#2EC4B6'
      : EYE_MOOD_COLORS[state];
  rig.eyeMat.color.set(moodHex);

  const ghost = state === 'CONTAINED';
  const op = ghost ? 0.44 : 1.0;
  rig.armorMat.transparent = ghost;
  rig.armorMat.opacity = op;
  rig.darkArmorMat.transparent = ghost;
  rig.darkArmorMat.opacity = op;
  rig.visorGlassMat.transparent = ghost;
  rig.visorGlassMat.opacity = op;
  rig.shadowDisc.visible = !ghost;

  // Gentle hovering bob + slow orbit for companion drone pet
  if (rig.petGroup.children.length > 0) {
    rig.petGroup.visible = !ghost;
    rig.petGroup.position.set(
      Math.cos(clockSec * 1.4) * 0.16 - 0.78,
      1.42 + Math.sin(clockSec * 3.1) * 0.12,
      Math.sin(clockSec * 1.4) * 0.16 - 0.42
    );
    rig.petGroup.rotation.y = clockSec * 1.5;
  }
}

export function disposeArticulatedRig(rig: ArticulatedAgentRig): void {
  rig.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.dispose();
    }
  });
}
