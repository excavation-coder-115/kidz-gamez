import type { VehicleStats } from '../vehicle-stats';

export interface DriverState {
  x: number;
  z: number;
  /** Radians. The vehicle faces (sin heading, cos heading); 0 is +Z. */
  heading: number;
  /** Signed: negative is reverse. */
  speed: number;
}

const COAST_DRAG = 1.6;
const BRAKE_FACTOR = 2.2;
const REVERSE_FACTOR = 0.45;
/** Speed at which steering reaches full strength, so a parked vehicle does not spin on the spot. */
const FULL_STEER_SPEED = 5;

/** Forgiving arcade steering shared by the lobby and Smash Yard. `steer` is +1 for right. */
export function driveStep(state: DriverState, throttle: number, steer: number, stats: VehicleStats, dt: number): void {
  const braking = throttle !== 0 && Math.sign(throttle) !== Math.sign(state.speed) && Math.abs(state.speed) > 0.5;
  state.speed += throttle * stats.acceleration * (braking ? BRAKE_FACTOR : 1) * dt;
  if (throttle === 0) state.speed *= Math.exp(-COAST_DRAG * dt);
  state.speed = Math.max(-stats.topSpeed * REVERSE_FACTOR, Math.min(stats.topSpeed, state.speed));

  const grip = Math.max(-1, Math.min(1, state.speed / FULL_STEER_SPEED));
  state.heading -= steer * stats.turnRate * grip * dt;
  state.x += Math.sin(state.heading) * state.speed * dt;
  state.z += Math.cos(state.heading) * state.speed * dt;
}
