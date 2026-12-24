import { PALETTE } from '../../engine/palette';

export type BlockKind = 'plain' | 'heavy' | 'gold' | 'boom';
export type BlockShape = 'box' | 'pillar' | 'cone' | 'flag';
export type Rng = () => number;

/** One block of a layout, relative to the structure's centre on the ground. Positions are block centres. */
export interface BlockSpec {
  x: number;
  y: number;
  z: number;
  /** Half extents. */
  hx: number;
  hy: number;
  hz: number;
  kind: BlockKind;
  shape: BlockShape;
  color: number;
}

export type StructureName = 'tower' | 'pyramid' | 'wall' | 'castle' | 'boomFort' | 'bridge' | 'dominoes' | 'skittles';

const PAINTS = [PALETTE.tomato, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum, 0x3c8dff, PALETTE.grass];
const STONE = 0xb9c2d6;
const HALF = 0.65;

/** `bottom` is the height of the block's underside, which reads better than a centre when stacking. */
function block(
  x: number,
  bottom: number,
  z: number,
  half: [number, number, number],
  color: number,
  shape: BlockShape = 'box',
  kind: BlockKind = 'plain',
): BlockSpec {
  return { x, y: bottom + half[1], z, hx: half[0], hy: half[1], hz: half[2], kind, shape, color };
}

const cube = (x: number, bottom: number, z: number, color: number): BlockSpec =>
  block(x, bottom, z, [HALF, HALF, HALF], color);
const gold = (x: number, bottom: number, z: number): BlockSpec =>
  block(x, bottom, z, [HALF, HALF, HALF], PALETTE.white, 'box', 'gold');
const boom = (x: number, bottom: number, z: number): BlockSpec =>
  block(x, bottom, z, [HALF, HALF, HALF], PALETTE.white, 'box', 'boom');
const stone = (x: number, bottom: number, z: number, half: [number, number, number]): BlockSpec =>
  block(x, bottom, z, half, STONE, 'box', 'heavy');

function pickPaints(rng: Rng): number[] {
  const start = Math.floor(rng() * PAINTS.length);
  return PAINTS.map((_, i) => PAINTS[(start + i) % PAINTS.length]);
}

function tower(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  const layers = 6;
  for (let layer = 0; layer < layers; layer += 1) {
    for (const x of [-HALF, HALF]) {
      for (const z of [-HALF, HALF]) blocks.push(cube(x, layer * HALF * 2, z, paints[layer % 3]));
    }
  }
  const top = layers * HALF * 2;
  blocks.push(block(0, top, 0, [1.55, 0.2, 1.55], PALETTE.cream), gold(0, top + 0.4, 0));
  return blocks;
}

function pyramid(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  for (let layer = 0; layer < 4; layer += 1) {
    const size = 4 - layer;
    const edge = (size - 1) * HALF;
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j < size; j += 1) {
        const x = i * HALF * 2 - edge;
        const z = j * HALF * 2 - edge;
        blocks.push(size === 1 ? gold(x, layer * HALF * 2, z) : cube(x, layer * HALF * 2, z, paints[layer]));
      }
    }
  }
  return blocks;
}

function wall(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  const height = 1.1;
  for (let row = 0; row < 5; row += 1) {
    const offset = row % 2 === 1;
    const bricks = offset ? 4 : 5;
    for (let i = 0; i < bricks; i += 1) {
      const color = paints[(row + i) % 2];
      blocks.push(block((i - (bricks - 1) / 2) * 2.4, row * height, 0, [1.2, height / 2, 0.55], color));
    }
    // Half bricks square off the ends of the offset rows.
    if (offset) {
      for (const x of [-5.4, 5.4]) blocks.push(block(x, row * height, 0, [0.6, height / 2, 0.55], paints[2]));
    }
  }
  blocks.push(gold(0, 5 * height, 0));
  for (const x of [-6.95, 6.95]) blocks.push(stone(x, 0, 0, [0.95, 1.2, 0.95]));
  return blocks;
}

function castle(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  const corner = 3.25;
  for (const x of [-corner, corner]) {
    for (const z of [-corner, corner]) {
      for (let layer = 0; layer < 3; layer += 1) {
        blocks.push(block(x, layer * 1.3, z, [0.85, HALF, 0.85], layer % 2 ? PALETTE.cream : paints[0], 'pillar'));
      }
      blocks.push(block(x, 3.9, z, [1.05, 0.75, 1.05], paints[1], 'cone'));
    }
  }
  for (const row of [0, 1]) {
    for (const along of [-1.2, 1.2]) {
      const bottom = row * 1.2;
      blocks.push(
        block(along, bottom, corner, [1.18, 0.6, 0.5], PALETTE.cream),
        block(-corner, bottom, along, [0.5, 0.6, 1.18], PALETTE.cream),
        block(corner, bottom, along, [0.5, 0.6, 1.18], PALETTE.cream),
      );
    }
    for (const x of [-1.75, 1.75]) blocks.push(block(x, row * 1.2, -corner, [0.6, 0.6, 0.5], PALETTE.cream));
  }
  blocks.push(
    block(0, 2.4, -corner, [2.35, 0.22, 0.55], paints[1]),
    stone(0, 0, 0, [1.15, 1.15, 1.15]),
    block(0, 2.3, 0, [0.85, HALF, 0.85], paints[0], 'pillar'),
    block(0, 3.6, 0, [0.6, 1.4, 0.6], paints[0], 'flag'),
    gold(0, 0, 1.85),
  );
  return blocks;
}

function boomFort(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [boom(0, 0, 0), boom(0, 1.3, 0)];
  for (let layer = 0; layer < 3; layer += 1) {
    for (const x of [-1.3, 0, 1.3]) {
      for (const z of [-1.3, 0, 1.3]) {
        const centre = x === 0 && z === 0;
        const crenel = layer === 2 && (x === 0) !== (z === 0);
        if (!centre && !crenel) blocks.push(cube(x, layer * 1.3, z, paints[layer]));
      }
    }
  }
  blocks.push(gold(0, 2.6, 0));
  return blocks;
}

function bridge(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  const span = 2.6;
  for (let pier = 0; pier < 4; pier += 1) {
    const x = (pier - 1.5) * span;
    for (let layer = 0; layer < 3; layer += 1) {
      blocks.push(block(x, layer * 1.2, 0, [0.7, 0.6, 0.7], paints[layer % 2], 'pillar'));
    }
  }
  for (const x of [-span, 0, span]) blocks.push(block(x, 3.6, 0, [span / 2, 0.2, 1], PALETTE.wood));
  for (const x of [-span, span]) {
    blocks.push(cube(x, 4, 0, paints[2]), block(x, 5.3, 0, [0.8, 0.65, 0.8], paints[3], 'cone'));
  }
  blocks.push(gold(0, 4, 0));
  return blocks;
}

function dominoes(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  for (let i = 0; i < 9; i += 1) {
    blocks.push(block((i - 4) * 1.5, 0, 0, [0.22, 1.5, 0.8], paints[i % 3]));
  }
  for (const x of [-7.4, 7.4]) blocks.push(boom(x, 0, 0), gold(x, 1.3, 0));
  return blocks;
}

function skittles(paints: number[]): BlockSpec[] {
  const blocks: BlockSpec[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let i = 0; i <= row; i += 1) {
      const x = (i - row / 2) * 1.7;
      const z = (row - 1.5) * 1.5;
      blocks.push(block(x, 0, z, [0.5, 1.1, 0.5], PALETTE.cream, 'pillar'));
      blocks.push(block(x, 2.2, z, [0.55, 0.45, 0.55], paints[row % 2], 'cone'));
    }
  }
  return blocks;
}

const LAYOUTS: Record<StructureName, (paints: number[]) => BlockSpec[]> = {
  tower,
  pyramid,
  wall,
  castle,
  boomFort,
  bridge,
  dominoes,
  skittles,
};

export const STRUCTURE_NAMES = Object.keys(LAYOUTS) as StructureName[];

export function buildStructure(name: StructureName, rng: Rng): BlockSpec[] {
  const blocks = LAYOUTS[name](pickPaints(rng));
  // A quarter turn keeps every block axis-aligned, which the simulation relies on for standing blocks.
  if (rng() < 0.5) return blocks;
  return blocks.map((entry) => ({ ...entry, x: entry.z, z: -entry.x, hx: entry.hz, hz: entry.hx }));
}

/** Distance from the centre to the furthest block corner on the ground plane. */
export function structureRadius(blocks: BlockSpec[]): number {
  return blocks.reduce(
    (radius, { x, z, hx, hz }) => Math.max(radius, Math.hypot(Math.abs(x) + hx, Math.abs(z) + hz)),
    0,
  );
}
