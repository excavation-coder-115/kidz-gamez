import * as THREE from 'three';
import type { Stage } from '../../engine/stage';
import type { Rider } from './rider';
import { createTrackPoint, groundHeight, PODIUM, sampleTrack } from './track';

const DISTANCE = 9.2;
const HEIGHT = 4.3;
const PODIUM_DISTANCE = 17;
const BASE_FOV = 60;
const BOOST_FOV = 76;
const PORTRAIT_FOV = 82;

/** Chase view for racing, plus the grid, finish and podium shots. */
export class RaceCamera {
  private heading = 0;
  private riderY = 0;
  private fov = BASE_FOV;
  private shake = 0;
  private time = 0;
  private aside = 0;
  private readonly track = createTrackPoint();
  private readonly target = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(private readonly stage: Stage) {}

  /** Jump straight to the chase position. */
  snap(rider: Rider): void {
    this.heading = this.aheadHeading(rider);
    this.riderY = rider.y;
    this.fov = BASE_FOV;
    this.aside = 0;
  }

  kick(amount: number): void {
    if (!this.stage.reducedMotion) this.shake = Math.max(this.shake, amount);
  }

  chase(rider: Rider, dt: number): void {
    this.time += dt;
    const turn = this.aheadHeading(rider) - this.heading;
    this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt));
    this.riderY += (rider.y - this.riderY) * (1 - Math.exp(-9 * dt));
    const fast = rider.boostTime > 0 || rider.padTime > 0;
    this.setFov(fast && !this.stage.reducedMotion ? BOOST_FOV : BASE_FOV, dt);
    this.placeRider(rider, this.heading, DISTANCE, HEIGHT, 7);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    if (this.shake > 0) this.stage.camera.position.y += Math.sin(this.time * 60) * this.shake * 0.25;
  }

  /** Slow sway in front of the grid while the how-to card is up. */
  grid(rider: Rider, dt: number): void {
    this.time += dt;
    this.riderY = rider.y;
    this.setFov(BASE_FOV, dt);
    this.placeRider(rider, this.aheadHeading(rider) + 2.5 + Math.sin(this.time * 0.25) * 0.35, 9, 3, 0);
    this.slideAside(1, 9);
  }

  /** Swings round to the rider's face after the flag. */
  finish(rider: Rider, progress: number, dt: number): void {
    this.time += dt;
    this.riderY += (rider.y - this.riderY) * (1 - Math.exp(-9 * dt));
    this.setFov(BASE_FOV, dt);
    const swing = 1 - (1 - Math.min(1, progress)) ** 3;
    this.placeRider(rider, this.aheadHeading(rider) + swing * 2.6, DISTANCE - swing, HEIGHT - swing * 1.4, 2);
  }

  /** Frames the podium, then slides over to keep the player's spot in view beside the results card. */
  podium(focus: { x: number; z: number }, hasCard: boolean, dt: number): void {
    this.time += dt;
    const { camera, sunTarget } = this.stage;
    this.setFov(camera.aspect < 1 ? 66 : 46, dt * 10);
    this.aside += ((hasCard ? 1 : 0) - this.aside) * (1 - Math.exp(-4 * dt));
    const center = PODIUM.x + focus.x * this.aside;
    camera.position.set(center + Math.sin(this.time * 0.4) * 1.2, PODIUM.y + 5.4, PODIUM.z + PODIUM_DISTANCE);
    camera.lookAt(center, PODIUM.y + 2.9, PODIUM.z);
    this.slideAside(this.aside, PODIUM_DISTANCE - focus.z);
    sunTarget.set(PODIUM.x, PODIUM.y, PODIUM.z);
  }

  /** Moves the subject into the gap left of a centred card, or above it on a tall screen. */
  private slideAside(amount: number, distance: number): void {
    const { camera } = this.stage;
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360) * distance;
    if (camera.aspect < 1) camera.translateY(-0.7 * halfHeight * amount);
    else camera.translateX(0.72 * halfHeight * camera.aspect * amount);
  }

  private aheadHeading(rider: Rider): number {
    const { tx, tz } = sampleTrack(rider.dist + 7, this.track);
    return Math.atan2(tx, tz);
  }

  private placeRider(rider: Rider, heading: number, distance: number, height: number, lookAhead: number): void {
    const { camera, sunTarget } = this.stage;
    const { x, z, tx, tz } = sampleTrack(rider.dist, this.track);
    this.target.set(x - tz * rider.n, this.riderY, z + tx * rider.n);
    const forwardX = Math.sin(heading);
    const forwardZ = Math.cos(heading);
    camera.position.set(this.target.x - forwardX * distance, this.target.y + height, this.target.z - forwardZ * distance);
    camera.position.y = Math.max(camera.position.y, groundHeight(rider.dist - distance, rider.n) + 2);
    this.look.set(this.target.x + forwardX * lookAhead, this.target.y + 1.3, this.target.z + forwardZ * lookAhead);
    camera.lookAt(this.look);
    sunTarget.copy(this.target);
  }

  private setFov(goal: number, dt: number): void {
    const { camera } = this.stage;
    const widened = camera.aspect < 1 ? Math.max(goal, PORTRAIT_FOV) : goal;
    this.fov += (widened - this.fov) * Math.min(1, 1 - Math.exp(-6 * dt));
    if (Math.abs(camera.fov - this.fov) < 0.01) return;
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
  }
}
