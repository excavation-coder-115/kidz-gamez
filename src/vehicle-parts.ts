import * as THREE from 'three';
import { box, cylinder, mesh, starShape, type VehicleMaterials } from './vehicle-kit';

export const WHEEL_RADIUS = 0.5;
const SIDES = [-1, 1];

const WHEEL_RADII: Record<string, number> = {
  'wheel-standard': WHEEL_RADIUS,
  'wheel-monster': 0.72,
  'wheel-star': WHEEL_RADIUS,
};

/** null for parts that are not wheels. */
export function wheelRadius(moduleId: string): number | null {
  return WHEEL_RADII[moduleId] ?? null;
}

/**
 * Wheels are centred on the axle, look the same from both sides and roll about X. Other parts have their origin where they touch the
 * body: the nose for bumpers (built towards +Z), the deck or roof for the rest (built upwards).
 */
export function createPart(moduleId: string, materials: VehicleMaterials): THREE.Group {
  const part = new THREE.Group();
  PART_BUILDERS[moduleId]?.(part, materials);
  return part;
}

type PartBuilder = (part: THREE.Group, materials: VehicleMaterials) => void;

const PART_BUILDERS: Record<string, PartBuilder> = {
  'wheel-standard': (part, { rubber, cream, ink }) => {
    addTyre(part, rubber, WHEEL_RADIUS, 0.42);
    part.add(mesh(cylinder(0.32, 0.32, 0.46), cream, [0, 0, 0], [0, 0, Math.PI / 2]));
    // Spokes make the spin visible.
    for (let i = 0; i < 2; i += 1) part.add(mesh(box(0.5, 0.56, 0.1), ink, [0, 0, 0], [(i * Math.PI) / 2, 0, 0]));
    part.add(mesh(cylinder(0.1, 0.1, 0.54, 8), cream, [0, 0, 0], [0, 0, Math.PI / 2]));
  },
  'wheel-monster': (part, { rubber, tread, mustard, ink }) => {
    addTyre(part, rubber, 0.65, 0.6);
    const lugs = 10;
    for (let i = 0; i < lugs; i += 1) {
      const angle = (i / lugs) * Math.PI * 2;
      for (const side of SIDES) {
        const turn = angle + (side * Math.PI) / lugs / 2;
        part.add(
          mesh(box(0.33, 0.12, 0.2), tread, [side * 0.16, Math.cos(turn) * 0.655, Math.sin(turn) * 0.655], [turn, 0, 0]),
        );
      }
    }
    part.add(mesh(cylinder(0.38, 0.38, 0.64), mustard, [0, 0, 0], [0, 0, Math.PI / 2]));
    for (let i = 0; i < 3; i += 1) part.add(mesh(box(0.7, 0.6, 0.12), ink, [0, 0, 0], [(i * Math.PI) / 3, 0, 0]));
    part.add(mesh(cylinder(0.14, 0.14, 0.78, 8), mustard, [0, 0, 0], [0, 0, Math.PI / 2]));
  },
  'wheel-star': (part, { rubber, ink, star }) => {
    addTyre(part, rubber, WHEEL_RADIUS, 0.42);
    part.add(mesh(cylinder(0.4, 0.4, 0.45, 14), ink, [0, 0, 0], [0, 0, Math.PI / 2]));
    const shape = new THREE.ExtrudeGeometry(starShape(0.38, 0.18), { depth: 0.54, bevelEnabled: false });
    part.add(mesh(shape.translate(0, 0, -0.27).rotateY(Math.PI / 2), star));
  },
  'engine-v1': (part, { steel, ink, tomato }) => {
    part.add(mesh(box(0.9, 0.36, 0.56), steel, [0, 0.18, 0]), mesh(box(0.5, 0.14, 0.4), tomato, [0, 0.43, 0]));
    for (const side of SIDES) {
      part.add(
        mesh(cylinder(0.15, 0.15, 0.6, 10), ink, [side * 0.33, 0.42, 0], [Math.PI / 2, 0, 0]),
        mesh(cylinder(0.11, 0.15, 0.62, 8), steel, [side * 0.3, 0.26, -0.5], [Math.PI / 2 - 0.35, 0, 0]),
      );
    }
  },
  'engine-rocket': (part, { cream, tomato, flame, ink, steel }) => {
    part.add(mesh(box(1.0, 0.16, 0.5), ink, [0, 0.08, -0.15]));
    for (const side of SIDES) {
      const x = side * 0.36;
      part.add(
        mesh(cylinder(0.29, 0.29, 0.86, 10), cream, [x, 0.4, -0.15], [Math.PI / 2, 0, 0]),
        mesh(cylinder(0.3, 0.3, 0.14, 10), tomato, [x, 0.4, -0.02], [Math.PI / 2, 0, 0]),
        mesh(new THREE.ConeGeometry(0.29, 0.42, 10), tomato, [x, 0.4, 0.49], [Math.PI / 2, 0, 0]),
        mesh(cylinder(0.2, 0.28, 0.16, 10), steel, [x, 0.4, -0.64], [Math.PI / 2, 0, 0]),
        mesh(new THREE.ConeGeometry(0.2, 0.5, 8), flame, [x, 0.4, -0.94], [-Math.PI / 2, 0, 0]),
        mesh(box(0.3, 0.06, 0.36), tomato, [side * 0.76, 0.4, -0.36]),
        mesh(box(0.06, 0.3, 0.36), tomato, [x, 0.8, -0.36]),
      );
    }
  },
  'wing-mini': (part, materials) => addWing(part, materials, 1.7, 0.48, 0.46),
  'wing-mega': (part, materials) => {
    addWing(part, materials, 2.6, 0.72, 0.72);
    part.add(mesh(box(2.3, 0.08, 0.4), materials.cream, [0, 0.42, -0.06], [-0.12, 0, 0]));
  },
  'bumper-plow': (part, { mustard, ink }) => {
    for (const side of SIDES) {
      part.add(
        mesh(box(0.14, 0.14, 0.5), ink, [side * 0.36, -0.08, 0.16]),
        mesh(box(1.32, 0.66, 0.12), mustard, [side * 0.58, -0.1, 0.44], [0.18, side * 0.36, 0]),
        mesh(box(1.34, 0.12, 0.16), ink, [side * 0.58, -0.42, 0.42], [0.18, side * 0.36, 0]),
      );
    }
  },
  'bumper-horns': (part, { cream, ink, gold }) => {
    part.add(
      mesh(box(1.0, 0.2, 0.2), ink, [0, 0, 0.06]),
      mesh(new THREE.TorusGeometry(0.15, 0.045, 6, 12), gold, [0, -0.16, 0.2]),
    );
    for (const side of SIDES) addHorn(part, cream, side);
  },
  'topper-flag': (part, { ink, paint, gold, cream }) => {
    part.add(
      mesh(cylinder(0.16, 0.2, 0.1, 8), ink, [0, 0.05, 0]),
      mesh(cylinder(0.035, 0.035, 1.2, 6), cream, [0, 0.62, 0]),
      mesh(new THREE.SphereGeometry(0.08, 8, 6), gold, [0, 1.24, 0]),
      mesh(pennant(), paint, [0, 0.95, -0.03]),
    );
  },
  'topper-siren': (part, { ink, sirenRed, sirenBlue, steel }) => {
    part.add(
      mesh(box(1.0, 0.12, 0.36), ink, [0, 0.06, 0]),
      mesh(box(0.38, 0.26, 0.3), sirenRed, [0.27, 0.25, 0]),
      mesh(box(0.38, 0.26, 0.3), sirenBlue, [-0.27, 0.25, 0]),
      mesh(box(0.14, 0.2, 0.3), steel, [0, 0.22, 0]),
    );
  },
  'topper-crown': (part, { gold, tomato, sirenBlue }) => {
    part.add(mesh(cylinder(0.46, 0.42, 0.26, 10), gold, [0, 0.13, 0]));
    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      part.add(
        mesh(new THREE.ConeGeometry(0.17, 0.4, 4), gold, [x * 0.35, 0.42, z * 0.35], [0, angle, 0]),
        mesh(new THREE.SphereGeometry(0.07, 8, 6), tomato, [x * 0.35, 0.64, z * 0.35]),
        mesh(new THREE.SphereGeometry(0.07, 8, 6), sirenBlue, [x * 0.43, 0.13, z * 0.43]),
      );
    }
  },
};

function addTyre(part: THREE.Group, rubber: THREE.Material, radius: number, width: number): void {
  const shoulder = radius * 0.86;
  const profile = [
    [0, -width / 2],
    [shoulder, -width / 2],
    [radius, -width * 0.28],
    [radius, width * 0.28],
    [shoulder, width / 2],
    [0, width / 2],
  ].map(([r, along]) => new THREE.Vector2(r, along));
  part.add(mesh(new THREE.LatheGeometry(profile, 16), rubber, [0, 0, 0], [0, 0, Math.PI / 2]));
}

function addWing(
  part: THREE.Group,
  { paint, ink, cream }: VehicleMaterials,
  width: number,
  depth: number,
  height: number,
): void {
  part.add(mesh(box(width, 0.1, depth), paint, [0, height, -0.06], [-0.12, 0, 0]));
  for (const side of SIDES) {
    part.add(
      mesh(box(0.1, height, 0.18), ink, [side * 0.38, height / 2, 0]),
      mesh(box(0.08, 0.34, depth + 0.1), cream, [(side * width) / 2, height + 0.04, -0.06]),
    );
  }
}

/** Short tapering segments along an arc: out, then forwards and up. */
function addHorn(part: THREE.Group, bone: THREE.Material, side: number): void {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.42, 0.02, 0.08),
    new THREE.Vector3(side * 0.8, 0.02, 0.16),
    new THREE.Vector3(side * 0.98, 0.26, 0.42),
    new THREE.Vector3(side * 0.9, 0.58, 0.62),
  ]);
  const steps = 6;
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < steps; i += 1) {
    const from = curve.getPoint(i / steps);
    const to = curve.getPoint((i + 1) / steps);
    const along = to.clone().sub(from);
    const segment = mesh(cylinder(taper((i + 1) / steps), taper(i / steps), along.length() * 1.08, 8), bone);
    segment.position.copy(from).add(to).multiplyScalar(0.5);
    segment.quaternion.setFromUnitVectors(up, along.normalize());
    part.add(segment);
  }
}

function taper(progress: number): number {
  return 0.17 * (1 - progress) + 0.015;
}

function pennant(): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(0, 0.24),
    new THREE.Vector2(0.8, 0),
    new THREE.Vector2(0, -0.24),
  ]);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false })
    .translate(0, 0, -0.025)
    .rotateY(Math.PI / 2);
}
