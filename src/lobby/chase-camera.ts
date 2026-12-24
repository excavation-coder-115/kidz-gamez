import * as THREE from 'three';
import type { CarState } from './car';
import { clearFraction, type BoxCollider } from './collision';

const HEIGHT = 5.6;
const LOOK_AHEAD = 5;
const WALL_MARGIN = 1;
const MIN_FRACTION = 0.2;
/** Low enough to stay under the garage roof. */
const CLOSE_LIFT = 1.4;

/** Follows behind the vehicle; pulls in and up when a building would block the view. */
export class ChaseCamera {
  private readonly focus = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly wanted = { x: 0, z: 0 };
  private heading: number;
  private zoom = 1;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly walls: readonly BoxCollider[],
    car: CarState,
  ) {
    this.heading = car.heading;
    this.focus.set(car.x, car.y, car.z);
  }

  update(car: CarState, dt: number): void {
    const follow = 1 - Math.exp(-4.5 * dt);
    this.heading += Math.atan2(Math.sin(car.heading - this.heading), Math.cos(car.heading - this.heading)) * follow;
    this.focus.x = car.x;
    this.focus.z = car.z;
    this.focus.y += (car.y * 0.6 - this.focus.y) * follow;

    // Tall screens see less to the sides, so stand further back.
    const distance = this.camera.aspect < 1 ? 16 : 11.5;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    this.wanted.x = car.x - sin * distance;
    this.wanted.z = car.z - cos * distance;
    const clear = Math.max(MIN_FRACTION, clearFraction(car, this.wanted, this.walls, WALL_MARGIN));
    this.zoom += (clear - this.zoom) * (1 - Math.exp(-(clear < this.zoom ? 16 : 3) * dt));

    this.camera.position.set(
      car.x - sin * distance * this.zoom,
      this.focus.y + HEIGHT + (1 - this.zoom) * CLOSE_LIFT,
      car.z - cos * distance * this.zoom,
    );
    // Up close, look down at the vehicle or it drops out of the frame.
    const ahead = LOOK_AHEAD * this.zoom;
    this.look.set(car.x + sin * ahead, this.focus.y + 1 + 1.6 * this.zoom, car.z + cos * ahead);
    this.camera.lookAt(this.look);
  }
}
