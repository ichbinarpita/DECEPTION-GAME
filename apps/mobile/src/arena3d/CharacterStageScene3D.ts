import * as THREE from 'three';
import type { CompanionPetId, CosmeticHeadgearId, DialogueMood, VisorTintId } from '@deception/shared';
import {
  attachCompanionPet3D,
  attachHeadgear3D,
  createArticulatedAgentRig,
  disposeArticulatedRig,
  updateArticulatedRig,
  type ArticulatedAgentRig,
  type CharacterAnimState,
} from './CharacterRig3D';

export type StageMode3D = 'DIALOGUE' | 'LOBBY' | 'ENDGAME' | 'TITLE';

export interface StageCharacterInput {
  id: string;
  displayName: string;
  color: string;
  headgear?: CosmeticHeadgearId;
  visorTint?: VisorTintId;
  pet?: CompanionPetId;
  isReady?: boolean;
  isWinner?: boolean;
  isContained?: boolean;
  animOverride?: CharacterAnimState;
}

export interface DialogueStageState {
  speaker: StageCharacterInput | null;
  target: StageCharacterInput | null;
  mood: DialogueMood;
  speaking: boolean;
}

function moodToAnim(mood: DialogueMood, speaking: boolean): CharacterAnimState {
  if (mood === 'ACCUSE') return 'ACCUSE';
  if (mood === 'DEFEND') return 'DEFEND';
  if (mood === 'SHOCKED') return 'SHOCKED';
  if (mood === 'SMUG') return 'SMUG';
  return speaking ? 'TALK' : 'IDLE';
}

/**
 * Pure Three.js Cinematic Stage Controller (ZERO CanvasTexture / DOM deps):
 * Powers:
 *  - Episode-style 3D Dialogue Stage (Pinboard)
 *  - 3D Squad Hangar (Lobby)
 *  - 3D Victory & Containment Showcase (EndMatchScreen)
 *  - Live 3D Operative Hero Preview (Title Screen)
 */
export class CharacterStageScene3D {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly mode: StageMode3D;
  private readonly keyLight: THREE.PointLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly accentLight: THREE.PointLight;
  private readonly containmentCell: THREE.Mesh;
  private readonly rigs = new Map<string, ArticulatedAgentRig>();
  private clockSec = 0;

  private dialogueState: DialogueStageState = {
    speaker: null,
    target: null,
    mood: 'CALM',
    speaking: false,
  };
  private squadList: StageCharacterInput[] = [];
  private stageAccent = '#2EC4B6';
  private heroYawOffset = 0;
  private heroPoseOverride: CharacterAnimState | null = null;

  constructor(mode: StageMode3D, aspect = 16 / 9) {
    this.mode = mode;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0A0B0D');
    this.scene.fog = new THREE.FogExp2('#0A0B0D', mode === 'TITLE' ? 0.08 : 0.055);

    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.2, 60);
    if (mode === 'DIALOGUE') {
      this.camera.position.set(0, 1.55, 3.85);
      this.camera.lookAt(0, 1.35, 0);
    } else if (mode === 'LOBBY') {
      this.camera.position.set(0, 2.0, 6.2);
      this.camera.lookAt(0, 1.15, 0);
    } else if (mode === 'ENDGAME') {
      this.camera.position.set(0, 2.4, 7.2);
      this.camera.lookAt(0, 1.2, -0.5);
    } else {
      this.camera.position.set(1.4, 1.65, 3.4);
      this.camera.lookAt(0, 1.2, 0);
    }

    // Dramatic 3-point sci-fi dossier lighting
    this.scene.add(new THREE.AmbientLight('#8A919E', 0.52));

    this.keyLight = new THREE.PointLight('#F5EBDC', 22, 16, 1.3);
    this.keyLight.position.set(2.5, 4.2, 3.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#E63946', 1.1);
    this.rimLight.position.set(-4, 3.2, -4);
    this.scene.add(this.rimLight);

    this.accentLight = new THREE.PointLight('#2EC4B6', 14, 12, 1.2);
    this.accentLight.position.set(-2.5, 2.2, 1.8);
    this.scene.add(this.accentLight);

    // Stage Floor Platform + Subtle Grid
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(7.2, 7.8, 0.2, 32),
      new THREE.MeshStandardMaterial({
        color: '#13161B',
        roughness: 0.42,
        metalness: 0.65,
      })
    );
    floor.position.y = -0.1;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(16, 16, '#262B35', '#151921');
    grid.position.y = 0.01;
    this.scene.add(grid);

    // Glowing rear dossier backdrop ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.04, 8, 48),
      new THREE.MeshBasicMaterial({
        color: '#262B35',
        transparent: true,
        opacity: 0.85,
      })
    );
    ring.position.set(0, 1.65, -2.5);
    this.scene.add(ring);

    // Glowing translucent holographic containment cell for Endgame losers
    this.containmentCell = new THREE.Mesh(
      new THREE.CylinderGeometry(2.3, 2.3, 3.2, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#E63946',
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.containmentCell.position.set(0, 1.6, -2.2);
    this.containmentCell.visible = false;
    this.scene.add(this.containmentCell);
  }

  public setAccentColor(hex: string): void {
    this.stageAccent = hex;
    this.accentLight.color.set(hex);
  }

  public setDialogue(state: DialogueStageState): void {
    this.dialogueState = state;
  }

  public setSquad(list: StageCharacterInput[]): void {
    this.squadList = list;
  }

  public addHeroRotation(deltaYaw: number): void {
    this.heroYawOffset += deltaYaw;
  }

  public triggerHeroPose(pose: CharacterAnimState | null): void {
    this.heroPoseOverride = pose;
  }

  public resize(width: number, height: number): void {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private ensureRig(input: StageCharacterInput): ArticulatedAgentRig {
    const hg = input.headgear ?? 'NONE';
    const vt = input.visorTint ?? 'CYAN';
    const pet = input.pet ?? 'NONE';
    let rig = this.rigs.get(input.id);
    if (!rig) {
      rig = createArticulatedAgentRig(input.color, input.displayName, hg, vt, pet);
      this.rigs.set(input.id, rig);
      this.scene.add(rig.root);
    } else {
      if (rig.currentHeadgear !== hg) {
        rig.currentHeadgear = hg;
        attachHeadgear3D(rig.headgearGroup, hg, input.color);
      }
      if (rig.currentPet !== pet) {
        rig.currentPet = pet;
        attachCompanionPet3D(rig.petGroup, pet, input.color);
      }
    }
    rig.colorHex = input.color;
    rig.displayName = input.displayName;
    rig.currentVisorTint = vt;
    rig.armorMat.color.set(input.color);
    rig.suitTrimMat.color.set(input.color);
    rig.suitTrimMat.emissive.set(input.color);
    rig.isContained = Boolean(input.isContained);
    rig.root.visible = true;
    return rig;
  }

  public step(dtSec: number): void {
    const dt = Math.min(0.08, Math.max(0.004, dtSec));
    this.clockSec += dt;
    const damp = Math.min(1, dt * 6);

    // Hide all rigs before activating mode-specific lineup
    for (const r of this.rigs.values()) r.root.visible = false;

    if (this.mode === 'DIALOGUE') {
      const { speaker, target, mood, speaking } = this.dialogueState;
      this.containmentCell.visible = false;

      if (speaker) {
        const sRig = this.ensureRig(speaker);
        const hasTarget = Boolean(target && target.id !== speaker.id);
        const sx = hasTarget ? -0.95 : 0;
        sRig.root.position.set(sx, 0, 0);
        sRig.root.rotation.y = hasTarget ? 0.38 : 0.08;
        const anim = speaker.animOverride ?? moodToAnim(mood, speaking);
        updateArticulatedRig(sRig, dt, this.clockSec, anim);

        // Camera smoothly pans to favor the active speaker
        const camX = hasTarget ? -0.28 : 0;
        this.camera.position.x += (camX - this.camera.position.x) * damp;
        this.camera.position.y += (1.52 - this.camera.position.y) * damp;
        this.camera.position.z += (3.55 - this.camera.position.z) * damp;
        this.camera.lookAt(hasTarget ? -0.15 : 0, 1.32, 0);

        this.rimLight.color.set(
          mood === 'ACCUSE' ? '#E63946' : mood === 'DEFEND' ? '#38BDF8' : '#D99B26'
        );

        if (hasTarget && target) {
          const tRig = this.ensureRig(target);
          tRig.root.position.set(0.95, 0, -0.25);
          tRig.root.rotation.y = -0.45;
          const reactAnim: CharacterAnimState =
            mood === 'ACCUSE' ? 'SHOCKED' : mood === 'SMUG' ? 'IDLE' : 'IDLE';
          updateArticulatedRig(tRig, dt, this.clockSec, target.animOverride ?? reactAnim);
        }
      }
      return;
    }

    if (this.mode === 'TITLE') {
      this.containmentCell.visible = false;
      const hero = this.squadList[0];
      if (hero) {
        const rig = this.ensureRig(hero);
        rig.root.position.set(0, 0, 0);
        rig.root.rotation.y = this.heroYawOffset + Math.sin(this.clockSec * 0.4) * 0.12;
        updateArticulatedRig(rig, dt, this.clockSec, this.heroPoseOverride ?? 'IDLE');
      }
      this.camera.position.x = Math.sin(this.clockSec * 0.25) * 0.7;
      this.camera.position.y = 1.6;
      this.camera.position.z = 3.6;
      this.camera.lookAt(0, 1.25, 0);
      return;
    }

    if (this.mode === 'LOBBY') {
      this.containmentCell.visible = false;
      const count = this.squadList.length;
      const span = Math.min(6.2, Math.max(2.4, count * 1.15));
      this.squadList.forEach((p, idx) => {
        const rig = this.ensureRig(p);
        const frac = count <= 1 ? 0 : idx / (count - 1) - 0.5;
        const x = frac * span;
        const z = -Math.abs(frac) * 1.2;
        rig.root.position.set(x, 0, z);
        rig.root.rotation.y = -frac * 0.45;
        const anim: CharacterAnimState = p.isReady ? 'VICTORY' : 'IDLE';
        updateArticulatedRig(rig, dt, this.clockSec, p.animOverride ?? anim);
      });
      this.camera.position.x = Math.sin(this.clockSec * 0.28) * 0.65;
      this.camera.position.y = 2.0;
      this.camera.position.z = 5.9 + Math.max(0, count - 4) * 0.42;
      this.camera.lookAt(0, 1.15, -0.3);
      return;
    }

    // ENDGAME: Orbiting victory lineup in front, defeated/exposed players in Containment cell behind
    const winners = this.squadList.filter((p) => p.isWinner);
    const losers = this.squadList.filter((p) => !p.isWinner);
    const wSpan = Math.min(5.0, Math.max(1.8, winners.length * 1.25));
    winners.forEach((p, idx) => {
      const rig = this.ensureRig(p);
      const frac = winners.length <= 1 ? 0 : idx / (winners.length - 1) - 0.5;
      rig.root.position.set(frac * wSpan, 0, 1.0);
      rig.root.rotation.y = -frac * 0.25;
      updateArticulatedRig(rig, dt, this.clockSec, 'VICTORY');
    });

    this.containmentCell.visible = losers.length > 0;
    this.containmentCell.rotation.y += dt * 0.65;
    (this.containmentCell.material as THREE.MeshBasicMaterial).color.set(this.stageAccent);
    const lSpan = Math.min(3.2, Math.max(1.0, losers.length * 0.9));
    losers.forEach((p, idx) => {
      const rig = this.ensureRig({ ...p, isContained: true });
      const frac = losers.length <= 1 ? 0 : idx / (losers.length - 1) - 0.5;
      rig.root.position.set(frac * lSpan, 0, -2.2);
      rig.root.rotation.y = 0;
      updateArticulatedRig(rig, dt, this.clockSec, 'CONTAINED');
    });

    const orbit = Math.sin(this.clockSec * 0.4) * 2.2;
    this.camera.position.x = orbit;
    this.camera.position.y = 2.4;
    this.camera.position.z = 6.9;
    this.camera.lookAt(0, 1.2, -0.4);
  }

  public dispose(): void {
    for (const r of this.rigs.values()) {
      disposeArticulatedRig(r);
    }
    this.rigs.clear();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
