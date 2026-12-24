import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { MUD_HALF, MUD_PATCHES, PAD_HALF, SPEED_PADS } from './layout';
import { toyMaterial } from './mesh-kit';
import {
  CREEK_LIP,
  FAST_HALF_WIDTH,
  RIBBON_HALF_WIDTH,
  SKIRT_HALF_WIDTH,
  STREAM,
  TABLETOPS,
  terrainAt,
  TRACK_LENGTH,
  trackToWorld,
} from './track';

const FAST = new THREE.Color(0xd29355);
const RUT = new THREE.Color(0xb87a42);
const RAMP = new THREE.Color(0xe9b473);
const LIP = new THREE.Color(PALETTE.cream);
const SOFT = new THREE.Color(0x8a5530);
const GRASS = new THREE.Color(PALETTE.grass);
const GRASS_DARK = new THREE.Color(0x76b843);
const BANK = new THREE.Color(PALETTE.sand);

/** Doubled columns give a crisp edge between fast dirt, soft dirt and grass. */
const COLUMNS: Array<[n: number, surface: 'grass' | 'soft' | 'fast' | 'rut']> = [
  [-SKIRT_HALF_WIDTH, 'grass'],
  [-RIBBON_HALF_WIDTH - 0.05, 'grass'],
  [-RIBBON_HALF_WIDTH, 'soft'],
  [-FAST_HALF_WIDTH - 0.05, 'soft'],
  [-FAST_HALF_WIDTH, 'fast'],
  [-4.6, 'fast'],
  [-3.4, 'rut'],
  [-2.2, 'fast'],
  [0, 'rut'],
  [2.2, 'fast'],
  [3.4, 'rut'],
  [4.6, 'fast'],
  [FAST_HALF_WIDTH, 'fast'],
  [FAST_HALF_WIDTH + 0.05, 'soft'],
  [RIBBON_HALF_WIDTH, 'soft'],
  [RIBBON_HALF_WIDTH + 0.05, 'grass'],
  [SKIRT_HALF_WIDTH, 'grass'],
];

export function createRibbon(): THREE.Mesh {
  const rows = Math.round(TRACK_LENGTH);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const spot = { x: 0, y: 0, z: 0 };
  const color = new THREE.Color();
  for (let i = 0; i <= rows; i += 1) {
    const s = (i / rows) * TRACK_LENGTH;
    for (const [n, surface] of COLUMNS) {
      trackToWorld(s, n, 0, spot);
      const y = Math.abs(n) >= SKIRT_HALF_WIDTH ? terrainAt(spot.x, spot.z).height - 0.35 : spot.y;
      positions.push(spot.x, y, spot.z);
      ribbonColor(surface, s, i, color).toArray(colors, colors.length);
    }
  }
  const width = COLUMNS.length;
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < width - 1; j += 1) {
      const a = i * width + j;
      indices.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  }
  return coloredSurface(positions, colors, indices);
}

function ribbonColor(surface: string, s: number, row: number, out: THREE.Color): THREE.Color {
  if (surface === 'grass') return out.copy(GRASS);
  const shade = 0.96 + ((row * 7) % 5) * 0.02;
  if (surface === 'soft') return out.copy(SOFT).multiplyScalar(row % 2 ? 0.92 : 1.08);
  if (isLip(s)) return out.copy(LIP);
  if (isRamp(s)) return out.copy(RAMP);
  return out.copy(surface === 'rut' ? RUT : FAST).multiplyScalar(shade);
}

const isLip = (s: number) =>
  Math.abs(s - CREEK_LIP + 0.5) < 1.2 || TABLETOPS.some((jump) => Math.abs(s - jump.start - jump.up + 0.5) < 1.2);
const isRamp = (s: number) =>
  (s > CREEK_LIP - 12 && s < CREEK_LIP) || TABLETOPS.some((jump) => s > jump.start + 1 && s < jump.start + jump.up);

const TERRAIN = { x: 0, z: 22, width: 330, depth: 310, cell: 5 };

export function createTerrain(): THREE.Mesh {
  const columns = TERRAIN.width / TERRAIN.cell;
  const rows = TERRAIN.depth / TERRAIN.cell;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= columns; i += 1) {
      const x = TERRAIN.x - TERRAIN.width / 2 + i * TERRAIN.cell;
      const z = TERRAIN.z - TERRAIN.depth / 2 + j * TERRAIN.cell;
      const { height } = terrainAt(x, z);
      positions.push(x, height, z);
      color.lerpColors(GRASS, GRASS_DARK, (Math.sin(x * 0.13) * Math.cos(z * 0.11) + 1) / 2);
      if (Math.abs(x - STREAM.x) < STREAM.halfWidth + 5 && z > STREAM.fromZ - 5) color.copy(BANK);
      color.toArray(colors, colors.length);
    }
  }
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const a = j * (columns + 1) + i;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return coloredSurface(positions, colors, indices);
}

function coloredSurface(positions: number[], colors: number[], indices: number[]): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, toyMaterial({ roughness: 1, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Collects flat shapes draped over the track into one mesh. */
class DecalBuilder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private readonly color = new THREE.Color();
  private readonly spot = { x: 0, y: 0, z: 0 };

  /** Quad between four [s, n] corners given in order around the shape. */
  quad(corners: Array<[number, number]>, color: number, lift = 0.05): void {
    const start = this.positions.length / 3;
    this.color.set(color);
    for (const [s, n] of corners) {
      trackToWorld(s, n, lift, this.spot);
      this.positions.push(this.spot.x, this.spot.y, this.spot.z);
      this.color.toArray(this.colors, this.colors.length);
    }
    this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  blob(s: number, n: number, halfS: number, halfN: number, color: number, lift: number): void {
    const sides = 16;
    for (let i = 0; i < sides; i += 1) {
      const edge = (k: number): [number, number] => {
        const angle = (k / sides) * Math.PI * 2;
        const wave = 1 + Math.sin((k % sides) * 2.4) * 0.12;
        return [s + Math.cos(angle) * halfS * wave, n + Math.sin(angle) * halfN * wave];
      };
      this.quad([[s, n], edge(i), edge((i + 1) % sides), [s, n]], color, lift);
    }
  }
}

/** Start line, speed pads and mud, all in one draw call. */
export function createDecals(): THREE.Mesh {
  const decals = new DecalBuilder();
  const squares = 10;
  const square = (FAST_HALF_WIDTH * 2) / squares;
  for (let i = 0; i < squares; i += 1) {
    for (let row = 0; row < 2; row += 1) {
      const n = -FAST_HALF_WIDTH + i * square;
      const s = row * square;
      decals.quad([[s, n], [s + square, n], [s + square, n + square], [s, n + square]], (i + row) % 2 ? PALETTE.ink : PALETTE.white);
    }
  }
  for (const pad of SPEED_PADS) addPad(decals, pad.s, pad.n);
  for (const mud of MUD_PATCHES) {
    decals.blob(mud.s, mud.n, MUD_HALF.s, MUD_HALF.n, 0x7d4a26, 0.05);
    decals.blob(mud.s, mud.n, MUD_HALF.s * 0.84, MUD_HALF.n * 0.8, 0x48290f, 0.08);
    // Shiny spots so it reads as a wet puddle, not a shadow.
    for (const [ds, dn, size] of [[-2, 0.7, 0.8], [0.6, -0.9, 1], [2, 0.8, 0.6], [-0.4, 1, 0.45]]) {
      decals.blob(mud.s + ds, mud.n + dn, size, size * 0.55, 0xb98a5e, 0.11);
    }
  }
  const mesh = coloredSurface(decals.positions, decals.colors, decals.indices);
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.roughness = 0.6;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  return mesh;
}

function addPad(decals: DecalBuilder, s: number, n: number): void {
  const half = PAD_HALF.n;
  decals.quad(
    [[s - PAD_HALF.s, n - half], [s + PAD_HALF.s, n - half], [s + PAD_HALF.s, n + half], [s - PAD_HALF.s, n + half]],
    PALETTE.teal,
  );
  for (let i = 0; i < 3; i += 1) {
    const back = s - PAD_HALF.s + 0.35 + i * 1.6;
    for (const side of [-1, 1]) {
      const edge = n + side * half * 0.85;
      decals.quad([[back, edge], [back + 0.7, edge], [back + 1.5, n], [back + 0.8, n]], PALETTE.mustard, 0.1);
    }
  }
}

export function createWater(): THREE.Mesh {
  const length = STREAM.toZ - STREAM.fromZ;
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(STREAM.halfWidth * 2 + 12, length),
    new THREE.MeshStandardMaterial({ color: 0x3fb8e0, roughness: 0.25, transparent: true, opacity: 0.88 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(STREAM.x, STREAM.waterY, (STREAM.fromZ + STREAM.toZ) / 2);
  water.receiveShadow = true;
  return water;
}
