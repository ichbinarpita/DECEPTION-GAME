import * as THREE from 'three';

export interface ProceduralTexturePack {
  metalFloor: THREE.DataTexture;
  metalFloorBump: THREE.DataTexture;
  hazardStripe: THREE.DataTexture;
  bulkheadWall: THREE.DataTexture;
  cryoFloor: THREE.DataTexture;
  dispose: () => void;
}

function makeDataTexture(
  size: number,
  data: Uint8Array,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Generates crisp repeating PBR textures using pure Uint8Array RGBA DataTextures.
 * 100% safe for native Android/iOS expo-gl (ZERO document.createElement('canvas')).
 */
export function createProceduralTextures(): ProceduralTexturePack {
  const size = 64;

  // 1. Brushed metallic floor grid + bump map
  const floorData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const brush = (hash2d(y, 17) - 0.5) * 14;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const isMajorSeam = x < 2 || y < 2 || x === 32 || y === 32;
      const isRivet =
        (x === 5 || x === 27 || x === 37 || x === 59) &&
        (y === 5 || y === 27 || y === 37 || y === 59);
      const grain = (hash2d(x, y) - 0.5) * 6 + brush;

      let r = 24 + grain;
      let g = 34 + grain;
      let b = 52 + grain;
      let h = 140 + grain * 0.8;

      if (isMajorSeam) {
        r = 10;
        g = 16;
        b = 26;
        h = 35;
      } else if (isRivet) {
        r = 56;
        g = 72;
        b = 98;
        h = 225;
      }

      floorData[i] = Math.max(0, Math.min(255, Math.round(r)));
      floorData[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      floorData[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      floorData[i + 3] = 255;

      const bv = Math.max(0, Math.min(255, Math.round(h)));
      bumpData[i] = bv;
      bumpData[i + 1] = bv;
      bumpData[i + 2] = bv;
      bumpData[i + 3] = 255;
    }
  }

  // 2. Yellow-and-black diagonal hazard stripe trim (D1–D8 thresholds)
  const hazardData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const band = Math.floor((x + y) / 10) % 2 === 0;
      const wear = (hash2d(x, y) - 0.5) * 10;
      if (band) {
        hazardData[i] = Math.max(0, Math.min(255, Math.round(238 + wear)));
        hazardData[i + 1] = Math.max(0, Math.min(255, Math.round(186 + wear)));
        hazardData[i + 2] = Math.max(0, Math.min(255, Math.round(28 + wear)));
      } else {
        hazardData[i] = Math.max(0, Math.min(255, Math.round(18 + wear)));
        hazardData[i + 1] = Math.max(0, Math.min(255, Math.round(22 + wear)));
        hazardData[i + 2] = Math.max(0, Math.min(255, Math.round(28 + wear)));
      }
      hazardData[i + 3] = 255;
    }
  }

  // 3. Ribbed sci-fi bulkhead wall panels
  const wallData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const rib = Math.sin((x / size) * Math.PI * 8) * 12;
      const panelEdge = y < 3 || y > size - 4 || x % 32 === 0;
      const accentStrip = y >= 28 && y <= 31;
      let r = 36 + rib;
      let g = 48 + rib;
      let b = 68 + rib;
      if (panelEdge) {
        r = 16;
        g = 24;
        b = 38;
      } else if (accentStrip) {
        r = 52;
        g = 86;
        b = 118;
      }
      wallData[i] = Math.max(0, Math.min(255, Math.round(r)));
      wallData[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      wallData[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      wallData[i + 3] = 255;
    }
  }

  // 4. Frost/ice metallic deck texture for Map 2 (CRYO_STATION_ZERO)
  const cryoData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const frost = hash2d(Math.floor(x / 2), Math.floor(y / 2)) * 28;
      const isSeam = x < 2 || y < 2 || x === 32 || y === 32;
      const sheen = Math.sin((x + y) * 0.2) * 8;
      let r = 64 + frost + sheen;
      let g = 104 + frost * 1.15 + sheen;
      let b = 136 + frost * 1.2 + sheen;
      if (isSeam) {
        r = 26;
        g = 52;
        b = 76;
      }
      cryoData[i] = Math.max(0, Math.min(255, Math.round(r)));
      cryoData[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      cryoData[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      cryoData[i + 3] = 255;
    }
  }

  const metalFloor = makeDataTexture(size, floorData, 4, 4, true);
  const metalFloorBump = makeDataTexture(size, bumpData, 4, 4, false);
  const hazardStripe = makeDataTexture(size, hazardData, 3, 1, true);
  const bulkheadWall = makeDataTexture(size, wallData, 2, 1, true);
  const cryoFloor = makeDataTexture(size, cryoData, 4, 4, true);

  return {
    metalFloor,
    metalFloorBump,
    hazardStripe,
    bulkheadWall,
    cryoFloor,
    dispose: () => {
      metalFloor.dispose();
      metalFloorBump.dispose();
      hazardStripe.dispose();
      bulkheadWall.dispose();
      cryoFloor.dispose();
    },
  };
}
