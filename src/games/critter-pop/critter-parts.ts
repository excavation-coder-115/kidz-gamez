import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { BADGE, type ColorName, type Species } from './rounds';
import { badgeTile, ball, box, cone, merge, part, rod } from './shapes';

export const CRITTER_COLORS: Record<ColorName, number> = {
  red: PALETTE.tomato,
  blue: 0x3a86e8,
  yellow: 0xffc62e,
  purple: 0x9156cf,
};
const BADGE_RIMS: Record<ColorName, number> = { red: 0x9c2415, blue: 0x1c4a94, yellow: 0xa86400, purple: 0x4c2585 };
const PINK = PALETTE.bubblegum;
const BLACK = 0x1d2238;
const ORANGE = 0xff8a1f;

export interface SpeciesParts {
  /** Takes the critter's colour. */
  tinted: THREE.BufferGeometry;
  /** Keeps its own colours: noses, bellies, beaks. */
  details: THREE.BufferGeometry;
  /** Drawn around the eye centre so a blink can squash it. */
  eyes: THREE.BufferGeometry;
  happyEyes: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  eyeHeight: number;
  shoulder: { x: number; y: number };
}

export function buildSpecies(species: Species): SpeciesParts {
  return BUILDERS[species]();
}

export function buildBadge(color: ColorName): THREE.BufferGeometry {
  const shape = BADGE[color];
  return merge([
    part(badgeTile(shape), BADGE_RIMS[color], { size: [0.33, 0.33, 0.2] }),
    part(badgeTile(shape), PALETTE.white, { at: [0, 0, 0.05], size: [0.24, 0.24, 0.2] }),
  ]);
}

const BUILDERS: Record<Species, () => SpeciesParts> = {
  bunny: () => ({
    tinted: tinted([
      part(ball(), 0, { at: [0, 0.6, 0], size: [0.62, 0.72, 0.55] }),
      part(ball(), 0, { at: [0, 1.4, 0.05], size: [0.56, 0.5, 0.5] }),
      part(ball(1), 0, { at: [-0.27, 2.2, 0], size: [0.17, 0.55, 0.13], turn: [0, 0, 0.16] }),
      part(ball(1), 0, { at: [0.33, 2.14, 0], size: [0.17, 0.55, 0.13], turn: [0, 0, -0.3] }),
    ]),
    details: merge([
      part(ball(1), PINK, { at: [-0.27, 2.2, 0.09], size: [0.09, 0.4, 0.08], turn: [0, 0, 0.16] }),
      part(ball(1), PINK, { at: [0.33, 2.14, 0.09], size: [0.09, 0.4, 0.08], turn: [0, 0, -0.3] }),
      part(ball(1), PALETTE.cream, { at: [-0.13, 1.24, 0.48], size: [0.17, 0.13, 0.12] }),
      part(ball(1), PALETTE.cream, { at: [0.13, 1.24, 0.48], size: [0.17, 0.13, 0.12] }),
      part(ball(1), PINK, { at: [0, 1.36, 0.58], size: [0.1, 0.07, 0.07] }),
      part(box(), PALETTE.white, { at: [0, 1.1, 0.52], size: [0.16, 0.16, 0.06] }),
      ...cheeks(1.27, 0.43, 0.36),
    ]),
    ...eyes(0.25, 0.48, 0.13),
    arm: limb(),
    eyeHeight: 1.52,
    shoulder: { x: 0.56, y: 0.85 },
  }),
  frog: () => ({
    tinted: tinted([
      part(ball(), 0, { at: [0, 0.55, 0], size: [0.68, 0.68, 0.55] }),
      part(ball(), 0, { at: [0, 1.17, 0.05], size: [0.84, 0.45, 0.58] }),
      part(ball(), 0, { at: [-0.42, 1.62, 0.06], size: 0.32 }),
      part(ball(), 0, { at: [0.42, 1.62, 0.06], size: 0.32 }),
    ]),
    details: merge([
      part(ball(1), PALETTE.white, { at: [-0.42, 1.66, 0.22], size: [0.24, 0.24, 0.19] }),
      part(ball(1), PALETTE.white, { at: [0.42, 1.66, 0.22], size: [0.24, 0.24, 0.19] }),
      part(smile(0.44, 0.045), BLACK, { at: [0, 1.32, 0.5], size: [1, 0.75, 1], turn: [-0.25, 0, 0] }),
      ...cheeks(1.17, 0.6, 0.4),
    ]),
    ...eyes(0.42, 0.4, 0.13),
    arm: limb(),
    eyeHeight: 1.66,
    shoulder: { x: 0.66, y: 0.75 },
  }),
  mole: () => ({
    tinted: tinted([
      part(ball(), 0, { at: [0, 0.7, 0], size: [0.72, 1.05, 0.62] }),
      part(ball(1), 0, { at: [0, 1.22, 0.42], size: [0.36, 0.3, 0.42], turn: [0.15, 0, 0] }),
    ]),
    details: merge([
      part(ball(), PINK, { at: [0, 1.25, 0.88], size: [0.23, 0.2, 0.18] }),
      ...[-1, 1].flatMap((side) =>
        [0.12, -0.06].map((tilt) =>
          part(rod(4), BLACK, { at: [side * 0.45, 1.15 + tilt, 0.62], size: [0.018, 0.4, 0.018], turn: [0, 0, side * (1.45 + tilt)] }),
        ),
      ),
      part(ball(1), PALETTE.cream, { at: [-0.1, 1.02, 0.7], size: [0.07, 0.11, 0.05] }),
      part(ball(1), PALETTE.cream, { at: [0.1, 1.02, 0.7], size: [0.07, 0.11, 0.05] }),
    ]),
    ...eyes(0.28, 0.46, 0.1),
    arm: merge([
      part(ball(1), PINK, { at: [0, 0.42, 0.06], size: [0.27, 0.23, 0.12] }),
      ...[-0.16, 0, 0.16].map((x) => part(cone(5), PALETTE.cream, { at: [x, 0.68, 0.08], size: [0.07, 0.24, 0.07] })),
    ]),
    eyeHeight: 1.48,
    shoulder: { x: 0.7, y: 0.7 },
  }),
  chick: () => ({
    tinted: tinted([
      part(ball(), 0, { at: [0, 0.55, 0], size: [0.7, 0.66, 0.62] }),
      part(ball(), 0, { at: [0, 1.27, 0.05], size: 0.52 }),
      part(cone(5), 0, { at: [0, 1.98, 0], size: [0.11, 0.5, 0.11] }),
      part(cone(5), 0, { at: [-0.18, 1.88, 0], size: [0.1, 0.42, 0.1], turn: [0, 0, 0.55] }),
      part(cone(5), 0, { at: [0.18, 1.88, 0], size: [0.1, 0.42, 0.1], turn: [0, 0, -0.55] }),
    ]),
    details: merge([
      part(cone(4), ORANGE, { at: [0, 1.2, 0.7], size: [0.21, 0.42, 0.15], turn: [Math.PI / 2, 0, 0] }),
      ...cheeks(1.13, 0.37, 0.4),
    ]),
    ...eyes(0.23, 0.47, 0.12),
    arm: part(ball(1), PALETTE.white, { at: [0, 0.32, 0], size: [0.2, 0.42, 0.11] }),
    eyeHeight: 1.4,
    shoulder: { x: 0.62, y: 0.72 },
  }),
  hedgehog: () => ({
    tinted: tinted([part(ball(), 0, { at: [0, 0.65, -0.05], size: [0.7, 0.8, 0.56] }), part(ball(), 0, { at: [0, 1.25, -0.08], size: [0.62, 0.55, 0.5] }), ...quills()]),
    details: merge([
      part(ball(), PALETTE.cream, { at: [0, 1.2, 0.2], size: [0.46, 0.4, 0.36] }),
      part(cone(8), PALETTE.cream, { at: [0, 1.14, 0.62], size: [0.2, 0.36, 0.17], turn: [Math.PI / 2, 0, 0] }),
      part(ball(1), BLACK, { at: [0, 1.16, 0.82], size: 0.1 }),
      ...cheeks(1.07, 0.3, 0.46),
    ]),
    ...eyes(0.2, 0.5, 0.1),
    arm: limb(),
    eyeHeight: 1.34,
    shoulder: { x: 0.6, y: 0.8 },
  }),
};

/** White vertex colours, so the material's own colour shows through. */
function tinted(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = merge(parts);
  geometry.deleteAttribute('color');
  return geometry;
}

function limb(): THREE.BufferGeometry {
  return part(ball(1), PALETTE.white, { at: [0, 0.27, 0.04], size: [0.15, 0.32, 0.15] });
}

function cheeks(y: number, x: number, z: number): THREE.BufferGeometry[] {
  return [-x, x].map((side) => part(ball(1), PINK, { at: [side, y, z], size: [0.1, 0.07, 0.07] }));
}

function eyes(x: number, z: number, size: number): Pick<SpeciesParts, 'eyes' | 'happyEyes'> {
  return {
    eyes: merge(
      [-x, x].flatMap((side) => [
        part(ball(1), BLACK, { at: [side, 0, z], size: [size, size * 1.25, size * 0.7] }),
        part(ball(1), PALETTE.white, { at: [side + size * 0.35, size * 0.5, z + size * 0.55], size: size * 0.36 }),
      ]),
    ),
    happyEyes: merge(
      [-x, x].map((side) =>
        part(new THREE.TorusGeometry(size, size * 0.3, 5, 8, Math.PI), BLACK, { at: [side, -size * 0.4, z + size * 0.4] }),
      ),
    ),
  };
}

function smile(radius: number, thickness: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, thickness, 5, 12, Math.PI * 0.8).rotateZ(Math.PI * 1.1);
}

function quills(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const turn = new THREE.Euler();
  for (const [count, reach, z] of [
    [9, 0.62, 0.05],
    [8, 0.6, -0.25],
  ]) {
    for (let i = 0; i < count; i += 1) {
      const angle = -0.5 + ((Math.PI + 1) * i) / (count - 1);
      const outward = new THREE.Vector3(Math.cos(angle), Math.sin(angle), z * 0.8).normalize();
      turn.setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, outward));
      parts.push(
        part(cone(5), 0, {
          at: [outward.x * reach, 1.22 + outward.y * reach, z],
          size: [0.17, 0.5, 0.17],
          turn: [turn.x, turn.y, turn.z],
        }),
      );
    }
  }
  return parts;
}
