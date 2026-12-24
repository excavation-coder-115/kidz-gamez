import { driveStep } from '../../engine/driving';
import type { VehicleStats } from '../../vehicle-stats';
import type { Bumper } from './blocks';
import { rampHeight } from './toys';
import type { DriveIntent } from './rules';

const DASH_SECONDS = 0.6;
export const DASH_RECHARGE_SECONDS = 2.6;
const DASH_SPEED = 1.65;
const DASH_SMASH = 1.5;
const GRAVITY = 24;
const FENCE_CLEARANCE = 1.7;
const WHEELBASE = 1.4;

/** What happened to the vehicle this step, for sound and camera. */
export interface DriveEvents {
  landed: number;
  fenceBump: number;
}

/** The player's vehicle: driving, turbo dash, ramp jumps and the fence. */
export class Driver implements Bumper {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  speed = 0;
  readonly halfWidth = 1.35;
  readonly halfLength = 2;
  readonly height = 1.9;
  smash: number;
  pitch = 0;
  airborne = false;
  /** 0 (just used) to 1 (ready). */
  dashCharge = 1;
  readonly events: DriveEvents = { landed: 0, fenceBump: 0 };
  private vy = 0;
  private dashTime = 0;
  /** Eases the speed limit so the end of a dash or a slow-down is not a jolt. */
  private limit: number;
  private readonly tuned: VehicleStats;

  constructor(
    private readonly stats: VehicleStats,
    private readonly halfSize: number,
  ) {
    this.smash = stats.smash;
    this.limit = stats.topSpeed;
    this.tuned = { ...stats };
  }

  get dashing(): boolean {
    return this.dashTime > 0;
  }

  reset(x: number, z: number, heading: number): void {
    Object.assign(this, { x, y: 0, z, heading, speed: 0, pitch: 0, vy: 0, airborne: false });
    this.dashCharge = 1;
    this.dashTime = 0;
    this.limit = this.stats.topSpeed;
  }

  /** Returns false while the turbo is still recharging. */
  dash(): boolean {
    if (this.dashCharge < 1) return false;
    this.dashCharge = 0;
    this.dashTime = DASH_SECONDS;
    this.speed = Math.max(this.speed, this.stats.topSpeed);
    return true;
  }

  /** A friendly hop, used when a boom box goes off close by. */
  hop(speed: number): void {
    this.vy = Math.max(this.vy, speed);
    this.airborne = true;
  }

  step(intent: DriveIntent, dt: number): void {
    this.events.landed = 0;
    this.events.fenceBump = 0;
    const { topSpeed, acceleration } = this.stats;
    if (this.dashing) this.dashTime -= dt;
    else this.dashCharge = Math.min(1, this.dashCharge + dt / DASH_RECHARGE_SECONDS);

    const dashing = this.dashing;
    const wanted = topSpeed * (dashing ? DASH_SPEED : intent.pace);
    this.limit = dashing ? wanted : this.limit + (wanted - this.limit) * Math.min(1, 5 * dt);
    this.tuned.topSpeed = this.limit;
    this.tuned.acceleration = acceleration * (dashing ? 4 : 1);
    this.smash = this.stats.smash * (dashing ? DASH_SMASH : 1);
    // In the air the wheels do nothing, but a little steering keeps jumps from feeling helpless.
    const throttle = this.airborne ? 0.01 : dashing ? 1 : intent.throttle;
    driveStep(this, throttle, this.airborne ? intent.steer * 0.4 : intent.steer, this.tuned, dt);
  }

  /** Runs after blocks and the ball have pushed the vehicle about. */
  resolveWorld(throttle: number, dt: number): void {
    this.followGround(dt);
    this.stayInYard(throttle, dt);
  }

  private followGround(dt: number): void {
    const offsetX = Math.sin(this.heading) * WHEELBASE;
    const offsetZ = Math.cos(this.heading) * WHEELBASE;
    const front = rampHeight(this.x + offsetX, this.z + offsetZ);
    const rear = rampHeight(this.x - offsetX, this.z - offsetZ);
    const ground = Math.max(rampHeight(this.x, this.z), (front + rear) / 2);

    this.vy -= GRAVITY * dt;
    const next = this.y + this.vy * dt;
    if (next > ground + 0.001) {
      this.y = next;
      // A sliver of air is just suspension; stay airborne from take-off until the wheels touch.
      this.airborne ||= next > ground + 0.15;
      this.pitch += (-this.vy * 0.025 - this.pitch) * Math.min(1, 4 * dt);
      return;
    }
    if (this.airborne) this.events.landed = -this.vy;
    this.airborne = false;
    // Climbing a slope stores upward speed, which becomes the jump at the top.
    this.vy = Math.max(0, Math.min(9, (ground - this.y) / dt));
    this.y = ground;
    const slope = Math.atan2(rear - front, WHEELBASE * 2);
    this.pitch += (slope - this.pitch) * Math.min(1, 14 * dt);
  }

  private stayInYard(throttle: number, dt: number): void {
    const limit = this.halfSize - FENCE_CLEARANCE;
    let normalX = 0;
    let normalZ = 0;
    if (Math.abs(this.x) > limit) {
      normalX = -Math.sign(this.x);
      this.x = -normalX * limit;
    }
    if (Math.abs(this.z) > limit) {
      normalZ = -Math.sign(this.z);
      this.z = -normalZ * limit;
    }
    if (normalX === 0 && normalZ === 0) return;

    const direction = Math.sign(this.speed) || 1;
    const facingOut = -(Math.sin(this.heading) * normalX + Math.cos(this.heading) * normalZ) * direction;
    if (facingOut <= 0) return;
    const impact = Math.abs(this.speed) * facingOut;
    if (impact > 7) {
      this.events.fenceBump = impact;
      this.speed *= 1 - 0.55 * facingOut;
    } else {
      this.speed *= Math.exp(-2.5 * facingOut * dt);
    }
    if (throttle === 0) return;
    // Slide the nose back round into the yard so nobody has to know how to reverse.
    const inward = Math.atan2(normalX, normalZ) + (direction < 0 ? Math.PI : 0);
    const turn = Math.atan2(Math.sin(inward - this.heading), Math.cos(inward - this.heading));
    this.heading += (Math.sign(turn) || 1) * Math.min(Math.abs(turn), 2.6 * dt);
  }
}
