import * as THREE from 'three';
import type { VehicleGraphV1 } from './contracts/arcade';
import { PALETTE } from './engine/palette';
import { paintColor } from './vehicle-paints';

export interface VehicleModel {
  /** Origin is on the ground, centred between the wheels. Faces +Z. About 2.4 wide and 3.6 long. */
  group: THREE.Group;
  /** One object per placed part, keyed by graph node id. */
  parts: Map<string, THREE.Object3D>;
  /** Spins the wheels and points the front pair. Pass signed distance travelled and steer (-1 to 1, right positive). */
  animate(distance: number, steer: number): void;
}

/** Where each chassis socket sits in vehicle space. The garage uses this to place its markers. */
export const SOCKET_POSITIONS: Record<string, [number, number, number]> = {
  'wheel-left': [1.05, 0.5, 1.15],
  'wheel-right': [-1.05, 0.5, 1.15],
  'wheel-rear-left': [1.05, 0.5, -1.15],
  'wheel-rear-right': [-1.05, 0.5, -1.15],
  'front-mount': [0, 0.7, 1.85],
  'rear-mount': [0, 1.0, -1.65],
  'top-mount': [0, 1.9, -0.2],
};

const FRONT_WHEELS = new Set(['wheel-left', 'wheel-right']);
const WHEEL_RADIUS = 0.5;
const MAX_STEER_ANGLE = 0.45;

/** The caller owns the returned objects; adding `group` to a stage's scene lets the stage dispose them. */
export function buildVehicleModel(graph: VehicleGraphV1): VehicleModel {
  const group = new THREE.Group();
  const parts = new Map<string, THREE.Object3D>();
  const wheels: Array<{ pivot: THREE.Object3D; spinner: THREE.Object3D; front: boolean }> = [];
  const paint = material(paintColor(graph.cosmetics?.paintId));

  for (const node of graph.nodes) {
    const object = node.parentId ? createPart(node.moduleId, paint) : createBody(graph.classId, paint);
    const [x, y, z] = SOCKET_POSITIONS[node.socketId ?? ''] ?? [0, 0, 0];
    const { tx, ty, tz, rx, ry, rz, sx, sy, sz } = node.transform;
    const pivot = new THREE.Group();
    pivot.position.set(x + tx, y + ty, z + tz);
    pivot.add(object);
    object.rotation.set(rx, ry, rz);
    object.scale.set(sx, sy, sz);
    group.add(pivot);
    parts.set(node.id, pivot);
    if (node.moduleId.startsWith('wheel-')) {
      wheels.push({ pivot, spinner: object, front: FRONT_WHEELS.has(node.socketId ?? '') });
    }
  }

  group.traverse((child) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });

  return {
    group,
    parts,
    animate(distance, steer) {
      for (const wheel of wheels) {
        wheel.spinner.rotation.x += distance / WHEEL_RADIUS;
        if (wheel.front) wheel.pivot.rotation.y = -steer * MAX_STEER_ANGLE;
      }
    },
  };
}

function material(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, flatShading: true, ...extra });
}

function mesh(
  geometry: THREE.BufferGeometry,
  mat: THREE.Material,
  position: [number, number, number] = [0, 0, 0],
  rotation: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, mat);
  result.position.set(...position);
  result.rotation.set(...rotation);
  return result;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

function createBody(classId: string, paint: THREE.Material): THREE.Object3D {
  const body = new THREE.Group();
  const glass = material(0xbfeaf5, { roughness: 0.15 });
  const trim = material(PALETTE.cream);
  const dark = material(PALETTE.ink);
  body.add(mesh(box(1.5, 0.3, 3.1), dark, [0, 0.5, 0]));

  if (classId === 'hauler') {
    body.add(
      mesh(box(1.8, 0.75, 1.3), paint, [0, 0.98, 1.0]),
      mesh(box(1.6, 0.7, 1.0), glass, [0, 1.55, 0.35]),
      mesh(box(1.75, 0.16, 1.15), paint, [0, 1.86, 0.35]),
      mesh(box(1.9, 0.7, 1.6), trim, [0, 0.98, -0.9]),
      mesh(box(1.5, 0.3, 1.25), dark, [0, 1.25, -0.9]),
    );
  } else if (classId === 'glider') {
    body.add(
      mesh(new THREE.CapsuleGeometry(0.72, 1.9, 4, 10), paint, [0, 0.95, 0], [Math.PI / 2, 0, 0]),
      mesh(new THREE.SphereGeometry(0.6, 12, 8), glass, [0, 1.4, 0.3]),
      mesh(box(3.0, 0.12, 0.7), trim, [0, 1.0, -0.35]),
      mesh(box(0.12, 0.8, 0.6), paint, [0, 1.7, -1.35], [-0.3, 0, 0]),
    );
  } else {
    body.add(
      mesh(box(1.7, 0.45, 3.4), paint, [0, 0.8, 0]),
      mesh(box(1.72, 0.2, 1.2), paint, [0, 1.05, -1.0]),
      mesh(box(1.25, 0.5, 1.3), glass, [0, 1.25, -0.15]),
      mesh(box(1.15, 0.12, 1.1), paint, [0, 1.54, -0.2]),
      mesh(box(0.35, 0.02, 1.2), trim, [0, 1.035, 1.1]),
    );
  }

  const lamp = material(0xfff6c9, { emissive: 0xffe08a, emissiveIntensity: 0.6 });
  body.add(
    mesh(new THREE.SphereGeometry(0.16, 8, 6), lamp, [0.55, 0.85, 1.68]),
    mesh(new THREE.SphereGeometry(0.16, 8, 6), lamp, [-0.55, 0.85, 1.68]),
  );
  return body;
}

function createWheel(radius: number, width: number, hub: THREE.Object3D): THREE.Object3D {
  const wheel = new THREE.Group();
  const tyre = new THREE.CylinderGeometry(radius, radius, width, 12);
  wheel.add(mesh(tyre, material(0x2b2b33, { roughness: 0.95 }), [0, 0, 0], [0, 0, Math.PI / 2]), hub);
  return wheel;
}

const PART_FACTORIES: Record<string, (paint: THREE.Material) => THREE.Object3D> = {
  'wheel-standard': () => {
    // An off-round hub makes the spin visible.
    return createWheel(0.5, 0.42, mesh(box(0.5, 0.42, 0.14), material(PALETTE.cream)));
  },
  'wheel-monster': () => {
    const treads = new THREE.Group();
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      const tread = box(0.7, 0.16, 0.2);
      treads.add(mesh(tread, material(0x3b3b45), [0, Math.cos(angle) * 0.66, Math.sin(angle) * 0.66], [angle, 0, 0]));
    }
    treads.add(mesh(box(0.72, 0.5, 0.2), material(PALETTE.mustard)));
    const wheel = createWheel(0.68, 0.6, treads);
    // Lift the axle so the bigger tyre still rests on the ground.
    wheel.position.y = 0.2;
    return wheel;
  },
  'wheel-star': () => {
    const star = new THREE.Group();
    for (let i = 0; i < 3; i += 1) {
      star.add(
        mesh(box(0.5, 0.8, 0.12), material(PALETTE.mustard, { emissive: PALETTE.mustard, emissiveIntensity: 0.35 }), [0, 0, 0], [(i * Math.PI) / 3, 0, 0]),
      );
    }
    return createWheel(0.5, 0.42, star);
  },
  'engine-v1': () => {
    const engine = new THREE.Group();
    engine.add(mesh(box(1.0, 0.5, 0.5), material(0x9aa3b5, { metalness: 0.4 })));
    for (const x of [-0.32, 0.32]) {
      engine.add(mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.6, 8), material(PALETTE.ink), [x, 0.1, -0.35], [Math.PI / 2.6, 0, 0]));
    }
    return engine;
  },
  'engine-rocket': () => {
    const rocket = new THREE.Group();
    const flame = material(PALETTE.mustard, { emissive: PALETTE.tomato, emissiveIntensity: 0.9 });
    for (const x of [-0.42, 0.42]) {
      rocket.add(
        mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.1, 10), material(PALETTE.cream), [x, 0.15, -0.1], [Math.PI / 2, 0, 0]),
        mesh(new THREE.ConeGeometry(0.28, 0.45, 10), material(PALETTE.tomato), [x, 0.15, 0.65], [Math.PI / 2, 0, 0]),
        mesh(new THREE.ConeGeometry(0.22, 0.6, 8), flame, [x, 0.15, -0.9], [-Math.PI / 2, 0, 0]),
      );
    }
    return rocket;
  },
  'wing-mini': (paint) => createWing(1.7, 0.5, paint),
  'wing-mega': (paint) => createWing(2.6, 0.85, paint),
  'bumper-plow': () => {
    const plow = new THREE.Group();
    const steel = material(PALETTE.mustard);
    plow.add(mesh(box(1.3, 0.7, 0.16), steel, [0.58, -0.15, 0.25], [0.2, 0.45, 0]));
    plow.add(mesh(box(1.3, 0.7, 0.16), steel, [-0.58, -0.15, 0.25], [0.2, -0.45, 0]));
    return plow;
  },
  'bumper-horns': () => {
    const horns = new THREE.Group();
    const bone = material(PALETTE.cream);
    for (const side of [-1, 1]) {
      horns.add(
        mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.6, 8), bone, [side * 0.6, 0.1, 0.1], [0, 0, (side * -Math.PI) / 2.4]),
        mesh(new THREE.ConeGeometry(0.14, 0.8, 8), bone, [side * 0.95, 0.35, 0.35], [0.9, 0, side * -0.25]),
      );
    }
    return horns;
  },
  'topper-flag': (paint) => {
    const flag = new THREE.Group();
    flag.add(
      mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), material(PALETTE.ink), [0, 0.45, -0.4]),
      mesh(box(0.05, 0.45, 0.75), paint, [0, 0.95, -0.8]),
    );
    return flag;
  },
  'topper-siren': () => {
    const siren = new THREE.Group();
    const light = (color: number) => material(color, { emissive: color, emissiveIntensity: 0.7 });
    siren.add(
      mesh(box(1.1, 0.12, 0.4), material(PALETTE.ink), [0, -0.1, 0]),
      mesh(box(0.45, 0.28, 0.34), light(PALETTE.tomato), [0.28, 0.08, 0]),
      mesh(box(0.45, 0.28, 0.34), light(0x3c8dff), [-0.28, 0.08, 0]),
    );
    return siren;
  },
  'topper-crown': () => {
    const crown = new THREE.Group();
    const gold = material(PALETTE.mustard, { metalness: 0.5, roughness: 0.3 });
    crown.add(mesh(new THREE.CylinderGeometry(0.5, 0.44, 0.3, 10), gold, [0, 0.05, 0]));
    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2;
      crown.add(mesh(new THREE.ConeGeometry(0.14, 0.4, 6), gold, [Math.sin(angle) * 0.4, 0.38, Math.cos(angle) * 0.4]));
    }
    return crown;
  },
};

function createWing(width: number, depth: number, paint: THREE.Material): THREE.Object3D {
  const wing = new THREE.Group();
  const post = material(PALETTE.ink);
  wing.add(mesh(box(width, 0.1, depth), paint, [0, 0.5, -0.1], [-0.15, 0, 0]));
  for (const side of [-1, 1]) {
    wing.add(
      mesh(box(0.1, 0.55, 0.16), post, [side * 0.5, 0.2, 0]),
      mesh(box(0.08, 0.35, depth), paint, [(side * width) / 2, 0.55, -0.1]),
    );
  }
  return wing;
}

function createPart(moduleId: string, paint: THREE.Material): THREE.Object3D {
  return PART_FACTORIES[moduleId]?.(paint) ?? new THREE.Group();
}
