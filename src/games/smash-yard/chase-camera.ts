import * as THREE from 'three';
import type { Driver } from './driver';

const DISTANCE = 10.5;
const HEIGHT = 7.2;
const LOOK_AHEAD = 6;
const MAX_SHAKE = 0.55;

/** Follows from behind and a little high, so a structure's shape stays readable on approach. */
export class ChaseCamera {
  private heading = 0;
  private shake = 0;
  private readonly look = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly limit: number,
    private readonly calm: boolean,
  ) {}

  snapTo(driver: Driver): void {
    this.heading = driver.heading;
    this.shake = 0;
    this.place(driver, 1);
  }

  kick(amount: number): void {
    if (!this.calm) this.shake = Math.min(MAX_SHAKE, Math.max(this.shake, amount));
  }

  update(driver: Driver, dt: number): void {
    const turn = Math.atan2(Math.sin(driver.heading - this.heading), Math.cos(driver.heading - this.heading));
    this.heading += turn * (1 - Math.exp(-3.4 * dt));
    this.shake *= Math.exp(-7 * dt);
    this.place(driver, 1 - Math.exp(-9 * dt));
    const wideFov = !this.calm && driver.dashing ? 66 : 58;
    this.camera.fov += (wideFov - this.camera.fov) * (1 - Math.exp(-5 * dt));
    this.camera.updateProjectionMatrix();
  }

  /** Signed angle from the middle of the view to a point, and how far away it is. */
  bearingTo(x: number, z: number): { angle: number; distance: number } {
    const dx = x - this.camera.position.x;
    const dz = z - this.camera.position.z;
    const turn = Math.atan2(dx, dz) - this.heading;
    return { angle: Math.atan2(Math.sin(turn), Math.cos(turn)), distance: Math.hypot(dx, dz) };
  }

  get halfFov(): number {
    return Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect);
  }

  private place(driver: Driver, blend: number): void {
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const { position } = this.camera;
    const clamp = (value: number) => THREE.MathUtils.clamp(value, -this.limit, this.limit);
    const x = clamp(driver.x - sin * DISTANCE);
    const z = clamp(driver.z - cos * DISTANCE);
    position.x += (x - position.x) * blend;
    position.z += (z - position.z) * blend;
    position.y += (HEIGHT + driver.y * 0.6 - position.y) * blend;
    this.look.set(driver.x + sin * LOOK_AHEAD, 1.6 + driver.y * 0.5, driver.z + cos * LOOK_AHEAD);
    this.camera.lookAt(this.look);
    if (this.shake < 0.01) return;
    this.camera.rotateZ((Math.random() - 0.5) * this.shake * 0.08);
    this.camera.rotateX((Math.random() - 0.5) * this.shake * 0.08);
  }
}
