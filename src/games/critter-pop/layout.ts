import * as THREE from 'three';
import { COLUMNS } from './board';
import { BURROW_COUNT } from './rounds';

export interface GardenLayout {
  burrows: THREE.Vector3[];
  sign: { at: THREE.Vector3; scale: number; turn: number };
  camera: { fov: number; direction: THREE.Vector3; tiltUp: number };
}

/** Pixels kept clear for the HUD, the corner buttons and thumbs. */
const MARGIN = { top: 84, side: 14, bottom: 14 };
const CRITTER_HEIGHT = 2;
const SIGN_HALF_WIDTH = 2.3;
export const SIGN_HEIGHT = 4.7;

/** Tall screens put the sign behind the burrows; wide screens put it beside them. */
export function gardenLayout(isTall: boolean): GardenLayout {
  const gap = isTall ? { x: 2.65, z: 2.9 } : { x: 3.3, z: 2.75 };
  const burrows = Array.from({ length: BURROW_COUNT }, (_, i) => {
    const column = (i % COLUMNS) - 1;
    const row = Math.floor(i / COLUMNS) - 1;
    // Slightly crooked rows look dug by critters rather than by a ruler.
    const sway = isTall ? 0.12 : 0.35;
    return new THREE.Vector3(column * gap.x + (row === 0 ? sway : -sway), 0, row * gap.z + (column === 0 ? 0.25 : 0));
  });
  const sign = isTall
    ? { at: new THREE.Vector3(0, 0, -5.9), scale: 1.45, turn: 0 }
    : { at: new THREE.Vector3(-7.3, 0, -0.4), scale: 1.12, turn: 0.2 };
  // Tall screens have height to spare, so the camera tilts up to let some sky in.
  const camera = isTall
    ? { fov: 50, direction: new THREE.Vector3(0, 0.72, 1).normalize(), tiltUp: 0.22 }
    : { fov: 34, direction: new THREE.Vector3(0, 0.82, 1).normalize(), tiltUp: 0 };
  return { burrows, sign, camera };
}

/** Moves the camera back and across until the whole playground sits inside the clear part of the screen. */
export function frameGarden(camera: THREE.PerspectiveCamera, layout: GardenLayout, width: number, height: number): void {
  const { at, scale } = layout.sign;
  const { direction, tiltUp, fov } = layout.camera;
  camera.fov = fov;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  const points = [
    ...layout.burrows.flatMap(({ x, z }) => [
      new THREE.Vector3(x - 1, 0, z + 0.9),
      new THREE.Vector3(x + 1, 0, z + 0.9),
      new THREE.Vector3(x, CRITTER_HEIGHT, z),
    ]),
    new THREE.Vector3(at.x - SIGN_HALF_WIDTH * scale, 0.6, at.z),
    new THREE.Vector3(at.x - SIGN_HALF_WIDTH * scale, SIGN_HEIGHT * scale, at.z),
    new THREE.Vector3(at.x + SIGN_HALF_WIDTH * scale, SIGN_HEIGHT * scale, at.z),
  ];
  const left = -1 + (MARGIN.side * 2) / width;
  const right = -left;
  const top = 1 - (MARGIN.top * 2) / height;
  const bottom = -1 + (MARGIN.bottom * 2) / height;
  const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const target = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const box = new THREE.Box2();
  let distance = 20;

  for (let i = 0; i < 16; i += 1) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.rotateX(tiltUp);
    camera.updateMatrixWorld();
    box.makeEmpty();
    points.forEach((point) => {
      projected.copy(point).project(camera);
      box.expandByPoint(new THREE.Vector2(projected.x, projected.y));
    });
    const zoom = Math.max((box.max.x - box.min.x) / (right - left), (box.max.y - box.min.y) / (top - bottom));
    const shiftX = (box.min.x + box.max.x - left - right) / 2;
    const shiftY = tiltUp > 0 ? box.min.y - bottom : (box.min.y + box.max.y - bottom - top) / 2;
    target.x += shiftX * slope * camera.aspect * distance;
    target.addScaledVector(camera.up, shiftY * slope * distance);
    distance *= zoom;
  }
}
