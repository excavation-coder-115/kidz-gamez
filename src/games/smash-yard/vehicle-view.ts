import * as THREE from 'three';
import type { VehicleGraphV1 } from '../../contracts/arcade';
import { PALETTE } from '../../engine/palette';
import { buildVehicleModel } from '../../vehicle-mesh';
import type { Driver } from './driver';

const SQUASH_STIFFNESS = 260;
const SQUASH_DAMPING = 15;

/** The child's own vehicle, with a springy body and turbo flames. */
export class VehicleView {
  readonly group = new THREE.Group();
  private readonly model;
  private readonly flames = new THREE.Group();
  private squash = 0;
  private squashSpeed = 0;
  private lean = 0;

  constructor(graph: VehicleGraphV1) {
    this.model = buildVehicleModel(graph);
    const flame = new THREE.MeshBasicMaterial({ color: PALETTE.mustard });
    for (const side of [-0.55, 0.55]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.8, 7), flame);
      cone.position.set(side, 0.75, -2.7);
      cone.rotation.x = -Math.PI / 2;
      this.flames.add(cone);
    }
    this.group.rotation.order = 'YXZ';
    this.group.add(this.model.group, this.flames);
  }

  reset(): void {
    this.squash = this.squashSpeed = this.lean = 0;
  }

  /** `amount` around 0.1 is a nudge and 0.4 a big hit. */
  bump(amount: number): void {
    this.squashSpeed = Math.min(this.squashSpeed, -amount * 14);
  }

  update(driver: Driver, steer: number, time: number, dt: number): void {
    // Two half steps keep the spring stable on slow frames.
    for (let i = 0; i < 2; i += 1) {
      this.squashSpeed += (-this.squash * SQUASH_STIFFNESS - this.squashSpeed * SQUASH_DAMPING) * (dt / 2);
      this.squash = THREE.MathUtils.clamp(this.squash + this.squashSpeed * (dt / 2), -0.35, 0.25);
    }
    this.lean += (steer * Math.min(1, Math.abs(driver.speed) / 12) * 0.09 - this.lean) * Math.min(1, 8 * dt);
    this.group.position.set(driver.x, driver.y, driver.z);
    this.group.rotation.set(driver.pitch, driver.heading, this.lean);
    this.group.scale.set(1 - this.squash * 0.5, 1 + this.squash, 1 - this.squash * 0.5);
    this.flames.visible = driver.dashing;
    this.flames.scale.z = 0.8 + Math.sin(time * 50) * 0.2;
    this.model.animate(driver.speed * dt, steer);
  }
}
