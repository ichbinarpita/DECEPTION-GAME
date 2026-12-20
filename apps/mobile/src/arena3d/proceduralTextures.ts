import * as THREE from 'three';

export interface ProceduralTexturePack {
  metalFloor: THREE.DataTexture;
  metalFloorBump: THREE.DataTexture;
  metalFloorNormal: THREE.DataTexture;
  metalFloorRoughness: THREE.DataTexture;
  hazardStripe: THREE.DataTexture;
  walkwayChevron: THREE.DataTexture;
  bulkheadWall: THREE.DataTexture;
  bulkheadWallNormal: THREE.DataTexture;
  bulkheadWallRoughness: THREE.DataTexture;
  cryoFloor: THREE.DataTexture;
  cryoFloorNormal: THREE.DataTexture;
  cryoFloorRoughness: THREE.DataTexture;
  ventGrate: THREE.DataTexture;
  ventGrateNormal: THREE.DataTexture;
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
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi);
  const b = hash2d(xi + 1, yi);
  const c = hash2d(xi, yi + 1);
  const d = hash2d(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Converts a scalar heightfield (0..1 per texel) into a seamless tangent-space
 * RGB normal map stored as a linear THREE.DataTexture.
 */
function heightToNormalTexture(
  size: number,
  heights: Float32Array,
  repeatX: number,
  repeatY: number,
  strength: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);

      let nx = (hL - hR) * strength;
      let ny = (hD - hU) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const i = (y * size + x) * 4;
      data[i] = clampByte((nx * 0.5 + 0.5) * 255);
      data[i + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      data[i + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  return makeDataTexture(size, data, repeatX, repeatY, false);
}

/**
 * Generates paired procedural PBR textures (albedo, bump, tangent-space normal,
 * roughness, hazard chevrons, and grating) using pure Uint8Array RGBA DataTextures.
 * 100% safe for native Android/iOS expo-gl (ZERO document.createElement('canvas')).
 */
export function createProceduralTextures(): ProceduralTexturePack {
  const size = 128;

  // 1. Riveted steel tread-plate floor: Albedo + Bump + Normal + Roughness
  const floorData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const floorRoughData = new Uint8Array(size * size * 4);
  const floorHeights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const brush = (hash2d(y, 17) - 0.5) * 10;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const lx = x % 64;
      const ly = y % 64;
      const isMajorSeam = x < 3 || y < 3 || x === 64 || x === 65 || y === 64 || y === 65;
      const isTrimBorder =
        !isMajorSeam && (lx < 7 || lx > 56 || ly < 7 || ly > 56);
      const isRivet =
        (lx === 10 || lx === 53) && (ly === 10 || ly === 53);

      // Subtle diamond tread plate stamping inside panel centers
      const cellX = lx % 16;
      const cellY = ly % 16;
      const alt = ((Math.floor(lx / 16) + Math.floor(ly / 16)) & 1) === 0;
      const d = alt ? Math.abs(cellX - cellY) : Math.abs(cellX + cellY - 15);
      const isTread = !isMajorSeam && !isTrimBorder && d < 2 && cellX > 2 && cellX < 13 && cellY > 2 && cellY < 13;

      const grain = (hash2d(x, y) - 0.5) * 6 + brush * 0.65;
      const scuff = smoothNoise(x * 0.08, y * 0.08);
      const coolantPatch = smoothNoise(x * 0.055 + 11.3, y * 0.055 + 4.7);
      const isWet = coolantPatch > 0.72 && !isMajorSeam;

      let r = 30 + grain - scuff * 6;
      let g = 42 + grain - scuff * 4;
      let b = 60 + grain - scuff * 2;
      let h = 0.52 + (hash2d(x, y) - 0.5) * 0.03;
      let rough = 0.72 + (scuff - 0.5) * 0.16; // Scuffed matte walkable center

      if (isTrimBorder) {
        r = 46 + grain * 0.8;
        g = 62 + grain * 0.8;
        b = 86 + grain * 0.8;
        h = 0.62;
        rough = 0.34; // Glossy metallic trim border
      }

      if (isTread) {
        r += 10;
        g += 12;
        b += 14;
        h = 0.72;
        rough = 0.44;
      }

      if (isWet) {
        // Subtle wet / coolant reflection patch
        const wetAmt = Math.min(1, (coolantPatch - 0.72) / 0.18);
        r -= wetAmt * 5;
        g += wetAmt * 4;
        b += wetAmt * 8;
        rough = Math.max(0.16, rough * (1 - wetAmt * 0.62));
      }

      if (isMajorSeam) {
        r = 10;
        g = 15;
        b = 24;
        h = 0.12;
        rough = 0.9;
      } else if (isRivet) {
        r = 82;
        g = 98;
        b = 122;
        h = 0.95;
        rough = 0.25;
      }

      floorData[i] = clampByte(r);
      floorData[i + 1] = clampByte(g);
      floorData[i + 2] = clampByte(b);
      floorData[i + 3] = 255;

      floorHeights[y * size + x] = h;
      const bv = clampByte(h * 255);
      bumpData[i] = bv;
      bumpData[i + 1] = bv;
      bumpData[i + 2] = bv;
      bumpData[i + 3] = 255;

      const rv = clampByte(rough * 255);
      floorRoughData[i] = rv;
      floorRoughData[i + 1] = rv;
      floorRoughData[i + 2] = rv;
      floorRoughData[i + 3] = 255;
    }
  }

  // 2. Yellow-and-black diagonal hazard stripe trim (D1–D8 thresholds)
  const hazardSize = 64;
  const hazardData = new Uint8Array(hazardSize * hazardSize * 4);
  for (let y = 0; y < hazardSize; y++) {
    for (let x = 0; x < hazardSize; x++) {
      const i = (y * hazardSize + x) * 4;
      const band = Math.floor((x + y) / 10) % 2 === 0;
      const wear = (hash2d(x, y) - 0.5) * 14;
      if (band) {
        hazardData[i] = clampByte(228 + wear);
        hazardData[i + 1] = clampByte(168 + wear);
        hazardData[i + 2] = clampByte(28 + wear * 0.5);
      } else {
        hazardData[i] = clampByte(16 + wear * 0.6);
        hazardData[i + 1] = clampByte(20 + wear * 0.6);
        hazardData[i + 2] = clampByte(26 + wear * 0.6);
      }
      hazardData[i + 3] = 255;
    }
  }

  // 3. Directional Walkway Guidance Trim + Hazard Chevrons (near D1–D8 corridors)
  const chevronData = new Uint8Array(hazardSize * hazardSize * 4);
  for (let y = 0; y < hazardSize; y++) {
    const cy = Math.abs(y - hazardSize / 2);
    for (let x = 0; x < hazardSize; x++) {
      const i = (y * hazardSize + x) * 4;
      const edgeLine = y < 5 || y >= hazardSize - 5;
      const innerLine = (y >= 9 && y <= 10) || (y >= hazardSize - 11 && y <= hazardSize - 10);
      const chevronPhase = ((x + cy * 1.15) % 24 + 24) % 24;
      const isChevron = cy < 20 && chevronPhase < 7;
      const grain = (hash2d(x, y) - 0.5) * 8;

      let r = 20 + grain;
      let g = 28 + grain;
      let b = 40 + grain;

      if (edgeLine) {
        r = 217;
        g = 155;
        b = 38;
      } else if (innerLine) {
        r = 46;
        g = 196;
        b = 182;
      } else if (isChevron) {
        r = 210 + grain * 0.5;
        g = 160 + grain * 0.5;
        b = 44 + grain * 0.5;
      }

      chevronData[i] = clampByte(r);
      chevronData[i + 1] = clampByte(g);
      chevronData[i + 2] = clampByte(b);
      chevronData[i + 3] = 255;
    }
  }

  // 4. Ribbed sci-fi bulkhead wall panels: Albedo + Normal + Roughness
  const wallData = new Uint8Array(size * size * 4);
  const wallRoughData = new Uint8Array(size * size * 4);
  const wallHeights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const ribWave = Math.sin((x / size) * Math.PI * 16);
      const isPanelEdge = y < 5 || y > size - 6 || x % 64 < 3;
      const isChannel = y >= 56 && y <= 68;
      const isAccentStrip = y >= 60 && y <= 64;
      const isBolt =
        (x % 64 === 9 || x % 64 === 55) &&
        (y === 12 || y === size - 13);
      const wear = (hash2d(x, y) - 0.5) * 6;

      let r = 40 + ribWave * 10 + wear;
      let g = 52 + ribWave * 10 + wear;
      let b = 72 + ribWave * 11 + wear;
      let h = 0.56 + ribWave * 0.14;
      let rough = 0.5 + (1 - ribWave) * 0.08;

      if (isChannel) {
        r = 22 + wear;
        g = 30 + wear;
        b = 44 + wear;
        h = 0.25;
        rough = 0.82;
      }
      if (isAccentStrip) {
        r = 56;
        g = 98;
        b = 132;
        h = 0.42;
        rough = 0.28;
      }
      if (isPanelEdge) {
        r = 14;
        g = 20;
        b = 32;
        h = 0.08;
        rough = 0.92;
      } else if (isBolt) {
        r = 98;
        g = 116;
        b = 142;
        h = 0.94;
        rough = 0.22;
      }

      wallData[i] = clampByte(r);
      wallData[i + 1] = clampByte(g);
      wallData[i + 2] = clampByte(b);
      wallData[i + 3] = 255;

      wallHeights[y * size + x] = h;
      const rv = clampByte(rough * 255);
      wallRoughData[i] = rv;
      wallRoughData[i + 1] = rv;
      wallRoughData[i + 2] = rv;
      wallRoughData[i + 3] = 255;
    }
  }

  // 5. Frost/ice metallic deck texture for Map 2 (CRYO_STATION_ZERO): Albedo + Normal + Roughness
  const cryoData = new Uint8Array(size * size * 4);
  const cryoRoughData = new Uint8Array(size * size * 4);
  const cryoHeights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const frost = smoothNoise(x * 0.14, y * 0.14) * 28;
      const ridge = smoothNoise(x * 0.07 + 7.2, y * 0.07 + 3.1);
      const isSeam = x < 3 || y < 3 || x === 64 || x === 65 || y === 64 || y === 65;
      const isTrim = !isSeam && (x % 64 < 6 || x % 64 > 58 || y % 64 < 6 || y % 64 > 58);
      const sheen = Math.sin((x + y) * 0.14) * 8;

      let r = 68 + frost + sheen;
      let g = 112 + frost * 1.15 + sheen;
      let b = 148 + frost * 1.2 + sheen;
      let h = 0.5 + ridge * 0.18;
      let rough = 0.36 + (frost / 28) * 0.38; // Glossy ice patches + frosted matte drifts

      if (isTrim) {
        r = 88;
        g = 140;
        b = 178;
        h = 0.65;
        rough = 0.24;
      }
      if (isSeam) {
        r = 24;
        g = 48;
        b = 72;
        h = 0.12;
        rough = 0.88;
      }

      cryoData[i] = clampByte(r);
      cryoData[i + 1] = clampByte(g);
      cryoData[i + 2] = clampByte(b);
      cryoData[i + 3] = 255;

      cryoHeights[y * size + x] = h;
      const rv = clampByte(rough * 255);
      cryoRoughData[i] = rv;
      cryoRoughData[i + 1] = rv;
      cryoRoughData[i + 2] = rv;
      cryoRoughData[i + 3] = 255;
    }
  }

  // 6. Grated ventilation panel texture (for vents & under-floor grates): Albedo + Normal
  const grateSize = 64;
  const grateData = new Uint8Array(grateSize * grateSize * 4);
  const grateHeights = new Float32Array(grateSize * grateSize);
  for (let y = 0; y < grateSize; y++) {
    for (let x = 0; x < grateSize; x++) {
      const i = (y * grateSize + x) * 4;
      const border = x < 4 || x >= grateSize - 4 || y < 4 || y >= grateSize - 4;
      const barY = y % 12 < 3;
      const barX = x % 32 < 3;
      const solid = border || barY || barX;

      if (solid) {
        const wear = (hash2d(x, y) - 0.5) * 14;
        grateData[i] = clampByte(78 + wear);
        grateData[i + 1] = clampByte(92 + wear);
        grateData[i + 2] = clampByte(112 + wear);
        grateData[i + 3] = 255;
        grateHeights[y * grateSize + x] = border ? 0.92 : 0.78;
      } else {
        grateData[i] = 8;
        grateData[i + 1] = 12;
        grateData[i + 2] = 18;
        grateData[i + 3] = 110; // Semi-transparent slot to reveal fan & pipes underneath
        grateHeights[y * grateSize + x] = 0.05;
      }
    }
  }

  const metalFloor = makeDataTexture(size, floorData, 3, 3, true);
  const metalFloorBump = makeDataTexture(size, bumpData, 3, 3, false);
  const metalFloorNormal = heightToNormalTexture(size, floorHeights, 3, 3, 3.2);
  const metalFloorRoughness = makeDataTexture(size, floorRoughData, 3, 3, false);

  const hazardStripe = makeDataTexture(hazardSize, hazardData, 3, 1, true);
  const walkwayChevron = makeDataTexture(hazardSize, chevronData, 3, 1, true);

  const bulkheadWall = makeDataTexture(size, wallData, 2, 1, true);
  const bulkheadWallNormal = heightToNormalTexture(size, wallHeights, 2, 1, 3.6);
  const bulkheadWallRoughness = makeDataTexture(size, wallRoughData, 2, 1, false);

  const cryoFloor = makeDataTexture(size, cryoData, 3, 3, true);
  const cryoFloorNormal = heightToNormalTexture(size, cryoHeights, 3, 3, 2.4);
  const cryoFloorRoughness = makeDataTexture(size, cryoRoughData, 3, 3, false);

  const ventGrate = makeDataTexture(grateSize, grateData, 2, 2, true);
  const ventGrateNormal = heightToNormalTexture(grateSize, grateHeights, 2, 2, 4.0);

  return {
    metalFloor,
    metalFloorBump,
    metalFloorNormal,
    metalFloorRoughness,
    hazardStripe,
    walkwayChevron,
    bulkheadWall,
    bulkheadWallNormal,
    bulkheadWallRoughness,
    cryoFloor,
    cryoFloorNormal,
    cryoFloorRoughness,
    ventGrate,
    ventGrateNormal,
    dispose: () => {
      metalFloor.dispose();
      metalFloorBump.dispose();
      metalFloorNormal.dispose();
      metalFloorRoughness.dispose();
      hazardStripe.dispose();
      walkwayChevron.dispose();
      bulkheadWall.dispose();
      bulkheadWallNormal.dispose();
      bulkheadWallRoughness.dispose();
      cryoFloor.dispose();
      cryoFloorNormal.dispose();
      cryoFloorRoughness.dispose();
      ventGrate.dispose();
      ventGrateNormal.dispose();
    },
  };
}
