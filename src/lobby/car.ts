import { driveStep, type DriverState } from '../engine/driving';
import type { VehicleStats } from '../vehicle-stats';
import { resolveCollisions, type CircleCollider, type Collider } from './collision';

export const CAR_RADIUS = 1.6;
const GRAVITY = 18;
const MAX_LAUNCH_SPEED = 9;
const TRAMPOLINE_SPEED = 11;
const KNOCK_DECAY = 4;
const WALL_DRAG = 12;
const WALL_TURN_RATE = 1.7;
const SLIDE_HOLD_SECONDS = 0.6;
const BUMP_SPEED = 7;
const LANDING_SPEED = 4;

export interface CarState extends DriverState {
  y: number;
  vy: number;
  /** Shove from bouncy things, on top of the driving speed. */
  knockX: number;
  knockZ: number;
  /** Which way a wall is turning the nose, held briefly so a corner cannot turn it back and forth forever. */
  slideSide: number;
  slideHold: number;
}

/** A flat-topped mound with sloping ends and steeper sides. Drive along local Z to jump. */
export interface Ramp {
  x: number;
  z: number;
  rotation: number;
  halfWidth: number;
  halfLength: number;
  height: number;
  endRun: number;
  sideRun: number;
}

const RAMP_SHAPE = { halfWidth: 4, halfLength: 6.2, height: 1.9, endRun: 4.8, sideRun: 1.4 };
export const RAMPS: Ramp[] = [
  { x: -13, z: -8, rotation: 0.35, ...RAMP_SHAPE },
  { x: 13, z: -8, rotation: -0.35, ...RAMP_SHAPE },
];
export const TRAMPOLINE = { x: 0, z: 8, radius: 4.6 };

export interface CarEvents {
  bounce(from: CircleCollider): void;
  bump(): void;
  trampoline(): void;
  land(): void;
}

export interface CarWorld {
  colliders: readonly Collider[];
  parkRadius: number;
}

export function createCar(spawn: { x: number; z: number; heading: number }): CarState {
  return { ...spawn, speed: 0, y: 0, vy: 0, knockX: 0, knockZ: 0, slideSide: 1, slideHold: 0 };
}

export function groundHeight(x: number, z: number): number {
  let height = 0;
  for (const ramp of RAMPS) {
    const sin = Math.sin(ramp.rotation);
    const cos = Math.cos(ramp.rotation);
    const across = Math.abs((x - ramp.x) * cos - (z - ramp.z) * sin);
    const along = Math.abs((x - ramp.x) * sin + (z - ramp.z) * cos);
    const climb = Math.min(1, (ramp.halfLength - along) / ramp.endRun, (ramp.halfWidth - across) / ramp.sideRun);
    height = Math.max(height, climb * ramp.height);
  }
  return height;
}

export function stepCar(
  car: CarState,
  throttle: number,
  steer: number,
  stats: VehicleStats,
  world: CarWorld,
  events: CarEvents,
  dt: number,
): void {
  driveStep(car, throttle, steer, stats, dt);
  car.x += car.knockX * dt;
  car.z += car.knockZ * dt;
  const decay = Math.exp(-KNOCK_DECAY * dt);
  car.knockX *= decay;
  car.knockZ *= decay;
  car.slideHold -= dt;

  resolveCollisions(car, CAR_RADIUS, world.colliders, world.parkRadius, (nx, nz, collider) => {
    if (collider?.kind === 'circle' && collider.bounce) {
      car.knockX = nx * collider.bounce;
      car.knockZ = nz * collider.bounce;
      car.speed *= 0.5;
      events.bounce(collider);
    } else {
      slideAlong(car, nx, nz, events, dt);
    }
  });
  stepHeight(car, events, dt);
}

/** Bleeds off speed and turns the nose along the wall, so holding forwards always gets you moving again. */
function slideAlong(car: CarState, nx: number, nz: number, events: CarEvents, dt: number): void {
  const direction = Math.sign(car.speed);
  const fx = Math.sin(car.heading) * direction;
  const fz = Math.cos(car.heading) * direction;
  const headOn = -(fx * nx + fz * nz);
  if (headOn <= 0) return;
  if (Math.abs(car.speed) * headOn > BUMP_SPEED) events.bump();
  car.speed *= 1 - headOn * headOn * Math.min(1, WALL_DRAG * dt);
  if (car.slideHold <= 0) car.slideSide = fx * nz - fz * nx > 0 ? -1 : 1;
  car.slideHold = SLIDE_HOLD_SECONDS;
  car.heading += car.slideSide * headOn * WALL_TURN_RATE * dt;
}

function stepHeight(car: CarState, events: CarEvents, dt: number): void {
  const ground = groundHeight(car.x, car.z);
  const falling = car.y + car.vy * dt - (GRAVITY * dt * dt) / 2;
  if (falling > ground) {
    car.y = falling;
    car.vy -= GRAVITY * dt;
    return;
  }

  if (Math.hypot(car.x - TRAMPOLINE.x, car.z - TRAMPOLINE.z) < TRAMPOLINE.radius) {
    car.y = ground;
    car.vy = TRAMPOLINE_SPEED;
    events.trampoline();
    return;
  }

  if (car.vy < -LANDING_SPEED) events.land();
  // Keeping the climb rate is what throws the vehicle into the air at the top of a ramp.
  car.vy = Math.min(MAX_LAUNCH_SPEED, Math.max(0, (ground - car.y) / dt));
  car.y = ground;
}
