import * as THREE from 'three';
import { box, cylinder, mesh, sideProfile, wheelArch, type VehicleMaterials } from './vehicle-kit';

const AXLES = [1.15, -1.15];
const AXLE_HEIGHT = 0.5;
const SIDES = [-1, 1];

/** Bodies stay narrow beside the wheels so the front pair can steer, and wide between and above them. */
export function createBody(
  classId: string,
  materials: VehicleMaterials,
  lift: number,
  wheelRadius: number,
): THREE.Group {
  const shell = new THREE.Group();
  shell.position.y = lift;
  if (classId === 'hauler') addHauler(shell, materials);
  else if (classId === 'glider') addGlider(shell, materials);
  else addSpeedster(shell, materials);

  const body = new THREE.Group();
  body.add(shell);
  addAxles(body, materials, lift, wheelRadius);
  return body;
}

function addAxles(body: THREE.Group, { ink, mustard }: VehicleMaterials, lift: number, wheelRadius: number): void {
  for (const z of AXLES) {
    body.add(mesh(cylinder(0.09, 0.09, 1.9, 8), ink, [0, wheelRadius, z], [0, 0, Math.PI / 2]));
    if (lift === 0) continue;
    const top = AXLE_HEIGHT + lift + 0.05;
    for (const side of SIDES) {
      body.add(
        mesh(cylinder(0.1, 0.1, top - wheelRadius, 8), mustard, [side * 0.42, (top + wheelRadius) / 2, z]),
      );
    }
  }
}

function addArches(shell: THREE.Group, material: THREE.Material, x: number, width: number): void {
  for (const z of AXLES) {
    for (const side of SIDES) {
      shell.add(mesh(wheelArch(0.6, 0.74, width, 1.05), material, [side * x, AXLE_HEIGHT, z]));
    }
  }
}

/** Big round eyes give each vehicle a face. */
function addHeadlights(shell: THREE.Group, materials: VehicleMaterials, x: number, y: number, z: number, size: number) {
  for (const side of SIDES) {
    shell.add(
      mesh(cylinder(size, size, 0.12), materials.cream, [side * x, y, z], [Math.PI / 2, 0, 0]),
      mesh(cylinder(size * 0.72, size * 0.72, 0.1), materials.lamp, [side * x, y, z + 0.05], [Math.PI / 2, 0, 0]),
    );
  }
}

/** Low wedge with bulging arches and a bubble cabin. */
function addSpeedster(shell: THREE.Group, materials: VehicleMaterials): void {
  const { paint, cream, ink, glass, tailLamp } = materials;
  const hull: Array<[number, number]> = [
    [-1.66, 0.48],
    [1.62, 0.44],
    [1.7, 0.62],
    [1.1, 0.88],
    [0.4, 0.98],
    [-1.6, 0.96],
    [-1.7, 0.8],
  ];
  const cabin: Array<[number, number]> = [
    [0.62, 0.95],
    [0.1, 1.44],
    [-0.62, 1.48],
    [-0.98, 0.95],
  ];
  shell.add(
    mesh(sideProfile(hull, 1.26), paint),
    mesh(sideProfile(cabin, 1.06, 0.06), glass),
    mesh(sideProfile([[0.02, 1.5], [-0.6, 1.54], [-0.64, 1.48], [0.08, 1.44]], 1.12, 0.06), paint),
    // Side pods fill the gap between the wheels.
    mesh(sideProfile([[-0.5, 0.42], [0.5, 0.42], [0.42, 0.78], [-0.42, 0.82]], 2.2, 0.06), paint),
    mesh(box(2.24, 0.12, 0.84), cream, [0, 0.5, 0]),
    mesh(sideProfile([[0.72, 1.02], [1.12, 0.96], [1.64, 0.72], [1.64, 0.68], [0.72, 0.95]], 0.3, 0.02), cream),
    mesh(box(0.7, 0.12, 0.1), ink, [0, 0.55, 1.77]),
    mesh(box(0.9, 0.14, 0.08), tailLamp, [0, 0.82, -1.77]),
    mesh(box(1.0, 0.12, 0.1), ink, [0, 0.55, -1.74]),
  );
  addArches(shell, paint, 0.93, 0.62);
  addHeadlights(shell, materials, 0.42, 0.86, 1.46, 0.2);
}

/** Tall square cab, chrome stacks and a flatbed. */
function addHauler(shell: THREE.Group, materials: VehicleMaterials): void {
  const { paint, cream, ink, glass, steel, tailLamp, mustard } = materials;
  shell.add(
    mesh(box(1.1, 0.34, 3.4), ink, [0, 0.62, 0]),
    // Nose and cab.
    mesh(sideProfile([[0.12, 0.62], [1.66, 0.62], [1.7, 1.14], [1.5, 1.24], [0.12, 1.24]], 1.24, 0.06), paint),
    mesh(sideProfile([[0.1, 1.18], [1.5, 1.18], [1.22, 1.98], [0.1, 1.98]], 1.7, 0.08), paint),
    mesh(sideProfile([[0.02, 2.06], [1.3, 2.06], [1.24, 2.16], [0.1, 2.16]], 1.76, 0.06), cream),
    // The windscreen leans with the cab front.
    mesh(box(1.36, 0.56, 0.08), glass, [0, 1.62, 1.44], [-0.33, 0, 0]),
    mesh(box(1.76, 0.46, 0.62), glass, [0, 1.66, 0.62]),
    mesh(box(0.66, 0.4, 0.08), steel, [0, 0.84, 1.78]),
    mesh(box(0.56, 0.05, 0.12), ink, [0, 0.76, 1.79]),
    mesh(box(0.56, 0.05, 0.12), ink, [0, 0.9, 1.79]),
    // Flatbed.
    mesh(box(2.1, 0.14, 1.72), cream, [0, 1.19, -0.92]),
    mesh(box(2.16, 0.24, 0.1), paint, [0, 1.24, -1.78]),
    mesh(box(1.2, 0.3, 1.6), ink, [0, 0.98, -0.92]),
    mesh(box(1.5, 0.12, 0.08), tailLamp, [0, 1.24, -1.84]),
  );
  for (const side of SIDES) {
    shell.add(
      mesh(box(0.1, 0.24, 1.72), paint, [side * 1.03, 1.24, -0.92]),
      mesh(cylinder(0.09, 0.09, 1.3, 8), steel, [side * 0.96, 1.85, -0.06]),
      mesh(cylinder(0.12, 0.09, 0.16, 8), ink, [side * 0.96, 2.52, -0.06]),
      mesh(box(0.36, 0.4, 0.86), mustard, [side * 0.86, 0.72, 0]),
    );
  }
  addArches(shell, paint, 0.92, 0.6);
  addHeadlights(shell, materials, 0.46, 0.98, 1.78, 0.18);
}

/** Little plane on wheels: round nose, bubble canopy, swept wings with tips. */
function addGlider(shell: THREE.Group, materials: VehicleMaterials): void {
  const { paint, cream, ink, glass, mustard, tailLamp } = materials;
  const fuselage = new THREE.LatheGeometry(
    [
      [0, -1.8],
      [0.26, -1.78],
      [0.42, -1.2],
      [0.62, -0.3],
      [0.66, 0.5],
      [0.56, 1.2],
      [0.36, 1.62],
    ].map(([radius, along]) => new THREE.Vector2(radius, along)),
    10,
  );
  shell.add(
    mesh(fuselage, paint, [0, 0.86, 0], [Math.PI / 2, 0, 0]),
    mesh(new THREE.SphereGeometry(0.38, 10, 7), mustard, [0, 0.86, 1.56]),
    mesh(new THREE.SphereGeometry(0.56, 12, 8).scale(0.95, 1, 1.35), glass, [0, 1.3, 0.3]),
    mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 14, Math.PI), cream, [0, 1.3, 0.2]),
    // Tail plane doubles as the rear deck.
    mesh(box(1.3, 0.12, 0.72), cream, [0, 1.12, -1.4]),
    mesh(box(0.5, 0.12, 0.08), tailLamp, [0, 0.9, -1.8]),
    mesh(box(0.8, 0.3, 2.6), ink, [0, 0.45, 0]),
  );
  for (const side of SIDES) {
    const wing = new THREE.Shape([
      new THREE.Vector2(0, 0.55),
      new THREE.Vector2(1.02, 0.02),
      new THREE.Vector2(1.02, -0.42),
      new THREE.Vector2(0, -0.42),
    ]);
    const slab = new THREE.ExtrudeGeometry(wing, { depth: 0.12, bevelEnabled: false }).rotateX(Math.PI / 2);
    shell.add(
      mesh(side > 0 ? slab : mirrorX(slab), cream, [side * 0.45, 1.12, 0]),
      mesh(sideProfile([[0.06, 1.0], [-0.46, 1.0], [-0.56, 1.52], [-0.28, 1.52]], 0.14, 0.02), paint, [side * 1.47, 0, 0]),
    );
  }
  addHeadlights(shell, materials, 0.42, 1.06, 1.3, 0.17);
}

/** Scaling by -1 alone would turn the faces inside out, so this also swaps two corners of every triangle. */
function mirrorX(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.scale(-1, 1, 1);
  for (const attribute of Object.values(flat.attributes)) {
    for (let i = 0; i < attribute.count; i += 3) {
      for (let axis = 0; axis < attribute.itemSize; axis += 1) {
        const kept = attribute.getComponent(i, axis);
        attribute.setComponent(i, axis, attribute.getComponent(i + 1, axis));
        attribute.setComponent(i + 1, axis, kept);
      }
    }
  }
  return flat;
}
