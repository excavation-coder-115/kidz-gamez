import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import type { ChaseCamera } from './chase-camera';
import type { Driver } from './driver';
import { isInView } from './rules';

const SHOW_AFTER_SECONDS = 0.35;

/** A big arrow over the vehicle, plus a marker over the target, for when there is nothing to smash in view. */
export class Guide {
  readonly group = new THREE.Group();
  private readonly arrow = buildArrow();
  private readonly marker = buildArrow();
  private lost = 0;
  private size = 0;

  constructor() {
    this.marker.rotation.x = Math.PI / 2;
    this.marker.scale.setScalar(1.5);
    this.group.add(this.arrow, this.marker);
  }

  update(target: { x: number; z: number } | null, driver: Driver, camera: ChaseCamera, active: boolean, time: number, dt: number): void {
    let hidden = false;
    if (active && target) {
      const { angle, distance } = camera.bearingTo(target.x, target.z);
      hidden = !isInView(angle, distance, camera.halfFov);
    }
    this.lost = hidden ? this.lost + dt : 0;
    const wanted = this.lost > SHOW_AFTER_SECONDS ? 1 : 0;
    this.size += (wanted - this.size) * Math.min(1, 10 * dt);
    this.group.visible = this.size > 0.03;
    if (!this.group.visible || !target) return;
    this.arrow.position.set(driver.x, driver.y + 4.4 + Math.sin(time * 6) * 0.2, driver.z);
    this.arrow.rotation.y = Math.atan2(target.x - driver.x, target.z - driver.z);
    this.arrow.scale.setScalar(this.size);
    this.marker.position.set(target.x, 11.5 + Math.sin(time * 5) * 0.8, target.z);
  }
}

/** Points along +Z. */
function buildArrow(): THREE.Object3D {
  const outline = new THREE.Shape();
  const points: Array<[number, number]> = [[0, 1.7], [1.3, 0.3], [0.55, 0.3], [0.55, -1.3], [-0.55, -1.3], [-0.55, 0.3], [-1.3, 0.3]];
  points.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y)));
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: 0.35, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 });
  geometry.rotateX(Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({
    color: PALETTE.mustard,
    emissive: PALETTE.mustard,
    emissiveIntensity: 0.45,
    flatShading: true,
  });
  const arrow = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  arrow.add(mesh);
  return arrow;
}
