import * as THREE from 'three';
import type { VehicleGraphV1 } from './contracts/arcade';
import { createBody } from './vehicle-bodies';
import { createMaterials, mergeByMaterial, type Vec3 } from './vehicle-kit';
import { createPart, WHEEL_RADIUS, wheelRadius } from './vehicle-parts';

export interface VehicleModel {
  /** Origin is on the ground, centred between the wheels. Faces +Z. About 2.6 wide and 3.7 long. */
  group: THREE.Group;
  /** One object per placed part, keyed by graph node id. */
  parts: Map<string, THREE.Object3D>;
  /** Where a mount socket is on this model, including any lift from big wheels. */
  mountPoint(socketId: string): THREE.Vector3;
  /** Spins the wheels and points the front pair. Pass signed distance travelled and steer (-1 to 1, right positive). */
  animate(distance: number, steer: number): void;
}

/** Roughly where each chassis socket sits in vehicle space. `socketPosition` is exact for a given class. */
export const SOCKET_POSITIONS: Record<string, Vec3> = {
  'wheel-left': [1.05, 0.5, 1.15],
  'wheel-right': [-1.05, 0.5, 1.15],
  'wheel-rear-left': [1.05, 0.5, -1.15],
  'wheel-rear-right': [-1.05, 0.5, -1.15],
  'front-mount': [0, 0.7, 1.85],
  'rear-mount': [0, 1.0, -1.65],
  'top-mount': [0, 1.9, -0.2],
};

/** Mount points on each body's surface: the nose, the rear deck and the roof. */
const CLASS_MOUNTS: Record<string, Record<string, Vec3>> = {
  speedster: { 'front-mount': [0, 0.66, 1.78], 'rear-mount': [0, 1.04, -1.3], 'top-mount': [0, 1.62, -0.4] },
  hauler: { 'front-mount': [0, 0.72, 1.8], 'rear-mount': [0, 1.26, -1.0], 'top-mount': [0, 2.22, 0.75] },
  glider: { 'front-mount': [0, 0.8, 1.86], 'rear-mount': [0, 1.18, -1.4], 'top-mount': [0, 1.86, 0.2] },
};

const FRONT_WHEELS = new Set(['wheel-left', 'wheel-right']);
const MAX_STEER_ANGLE = 0.45;
/** Big tyres raise the body by this much per unit of extra radius, so the arches still clear them. */
const LIFT_PER_RADIUS = 1.8;

function socketPosition(classId: string, socketId: string): Vec3 {
  return (CLASS_MOUNTS[classId] ?? CLASS_MOUNTS.speedster)[socketId] ?? SOCKET_POSITIONS[socketId] ?? [0, 0, 0];
}

/** The caller owns the returned objects; adding `group` to a stage's scene lets the stage dispose them. */
export function buildVehicleModel(graph: VehicleGraphV1): VehicleModel {
  const group = new THREE.Group();
  const parts = new Map<string, THREE.Object3D>();
  const wheels: Array<{ pivot: THREE.Object3D; spinner: THREE.Object3D; radius: number; front: boolean }> = [];
  const materials = createMaterials(graph.cosmetics?.paintId);
  const biggestWheel = Math.max(WHEEL_RADIUS, ...graph.nodes.map((node) => wheelRadius(node.moduleId) ?? 0));
  const lift = (biggestWheel - WHEEL_RADIUS) * LIFT_PER_RADIUS;

  for (const node of graph.nodes) {
    const isBody = !node.parentId;
    const radius = wheelRadius(node.moduleId);
    const object = mergeByMaterial(
      isBody ? createBody(graph.classId, materials, lift, biggestWheel) : createPart(node.moduleId, materials),
    );
    const [x, y, z] = isBody ? [0, 0, 0] : socketPosition(graph.classId, node.socketId ?? '');
    const { tx, ty, tz, rx, ry, rz, sx, sy, sz } = node.transform;
    const pivot = new THREE.Group();
    pivot.position.set(x + tx, y + ty, z + tz);
    if (radius === null) {
      // The body lifts its own shell, because its axles stay down with the wheels.
      if (!isBody) pivot.position.y += lift;
    } else {
      pivot.position.y += radius - WHEEL_RADIUS;
      // Wide tyres sit further out so they clear the body when they steer.
      pivot.position.x += Math.sign(x) * (radius - WHEEL_RADIUS) * 0.7;
      wheels.push({ pivot, spinner: object, radius, front: FRONT_WHEELS.has(node.socketId ?? '') });
    }
    pivot.add(object);
    object.rotation.set(rx, ry, rz);
    object.scale.set(sx, sy, sz);
    group.add(pivot);
    parts.set(node.id, pivot);
  }

  return {
    group,
    parts,
    mountPoint(socketId) {
      const [x, y, z] = socketPosition(graph.classId, socketId);
      return new THREE.Vector3(x, y + lift, z);
    },
    animate(distance, steer) {
      for (const wheel of wheels) {
        wheel.spinner.rotation.x += distance / wheel.radius;
        if (wheel.front) wheel.pivot.rotation.y = -steer * MAX_STEER_ANGLE;
      }
    },
  };
}

/** A single part on its own, for pictures of it. The caller disposes it. */
export function buildPartModel(moduleId: string, paintId?: string): THREE.Group {
  return mergeByMaterial(createPart(moduleId, createMaterials(paintId)));
}
