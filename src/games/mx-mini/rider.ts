import { FAST_HALF_WIDTH, groundHeight, RIDE_LIMIT, sampleTrack, createTrackPoint } from './track';
import { pickTrick, TRICK_FORGIVENESS, trickPoints, TRICKS, type TrickId } from './tricks';

export interface RiderControl {
  /** -1 (left) to 1 (right). */
  steer: number;
  /** -1 (down / brake) to 1. In the air it only picks the trick. */
  lean: number;
  /** One-shot presses. */
  action: boolean;
  boost: boolean;
}

export interface Rider {
  id: number;
  /** Metres ridden since the start line; negative on the grid. Never wraps, so reversing cannot earn a lap. */
  dist: number;
  n: number;
  y: number;
  vy: number;
  speed: number;
  /** Sideways speed, positive to the right. */
  lateral: number;
  grounded: boolean;
  airTime: number;
  trick: { id: TrickId; time: number } | null;
  tricksThisJump: number;
  pendingPoints: number;
  tricksLanded: number;
  trickScore: number;
  /** Boost bolts, 0 to `MAX_BOLTS`. Only whole bolts can be spent. */
  bolts: number;
  boostTime: number;
  padTime: number;
  wobble: number;
  /** Scales top speed; 1 for the player. */
  pace: number;
  coins: number;
  finishTime: number | null;
}

export type RiderEventType =
  | 'hop'
  | 'launch'
  | 'land'
  | 'clean'
  | 'trick'
  | 'wobble'
  | 'boost'
  | 'pad'
  | 'coin'
  | 'bolt'
  | 'mud'
  | 'splash'
  | 'bale'
  | 'bump'
  | 'lap'
  | 'finish';

export interface RiderEvent {
  type: RiderEventType;
  rider: number;
  /** Trick name for `trick`; item index for pickups and bales; impact speed for `land`. */
  text?: string;
  value?: number;
}

export type Emit = (type: RiderEventType, rider: Rider, value?: number, text?: string) => void;

export const PHYSICS = {
  gravity: 28,
  topSpeed: 25,
  boostSpeed: 33,
  padSpeed: 31,
  softSpeed: 15.5,
  mudSpeed: 15.5,
  waterSpeed: 11,
  reverseSpeed: 4,
  acceleration: 16,
  brake: 32,
  steerSpeed: 12,
  /** Share of the corner force that pushes bikes wide. */
  slip: 0.28,
  hop: 8,
  maxLaunch: 16.5,
  boostSeconds: 1.3,
  padSeconds: 0.7,
  wobbleSeconds: 0.6,
};
export const MAX_BOLTS = 3;
const CLEAN_AIR_SECONDS = 0.75;
const CLEAN_BOLT = 0.25;
/** Air this brief is just the bike skimming a bump. */
export const SKIM_SECONDS = 0.12;

export function createRider(id: number, dist: number, n: number): Rider {
  return {
    id,
    dist,
    n,
    y: groundHeight(dist, n),
    vy: 0,
    speed: 0,
    lateral: 0,
    grounded: true,
    airTime: 0,
    trick: null,
    tricksThisJump: 0,
    pendingPoints: 0,
    tricksLanded: 0,
    trickScore: 0,
    bolts: 1,
    boostTime: 0,
    padTime: 0,
    wobble: 0,
    pace: 1,
    coins: 0,
    finishTime: null,
  };
}

const point = createTrackPoint();

export function isOnSoftDirt(rider: Rider): boolean {
  return rider.grounded && Math.abs(rider.n) > FAST_HALF_WIDTH;
}

/** `surfaceSpeed` caps speed where the ground is slow (mud, water); Infinity elsewhere. */
export function stepRider(rider: Rider, control: RiderControl, surfaceSpeed: number, dt: number, emit: Emit): void {
  rider.boostTime = Math.max(0, rider.boostTime - dt);
  rider.padTime = Math.max(0, rider.padTime - dt);
  rider.wobble = Math.max(0, rider.wobble - dt);

  if (control.boost) startBoost(rider, emit);
  if (control.action) {
    if (rider.airTime < SKIM_SECONDS && rider.vy < PHYSICS.hop) hop(rider, emit);
    else startTrick(rider, control);
  }
  updateSpeed(rider, control, surfaceSpeed, dt);
  move(rider, control, dt, emit);
  if (rider.trick) advanceTrick(rider, dt, emit);
}

function startBoost(rider: Rider, emit: Emit): void {
  if (rider.bolts < 1 || rider.boostTime > 0) return;
  rider.bolts -= 1;
  rider.boostTime = PHYSICS.boostSeconds;
  emit('boost', rider);
}

function hop(rider: Rider, emit: Emit): void {
  // Combining rather than adding keeps a hop off a ramp lip big but not silly.
  rider.vy = Math.hypot(Math.max(0, rider.vy), PHYSICS.hop);
  rider.grounded = false;
  rider.airTime = SKIM_SECONDS;
  emit('hop', rider);
}

function startTrick(rider: Rider, control: RiderControl): void {
  if (rider.trick || rider.wobble > 0) return;
  const id = pickTrick(control.steer, control.lean);
  // Ignore presses that could only end in a wobble, so mashing the button is safe.
  if (timeToGround(rider) < TRICKS[id].seconds * 0.65) return;
  rider.trick = { id, time: 0 };
}

export function timeToGround(rider: Rider): number {
  const step = 0.05;
  let time = 0;
  while (time < 3) {
    time += step;
    const y = rider.y + rider.vy * time - (PHYSICS.gravity * time * time) / 2;
    if (y <= groundHeight(rider.dist + rider.speed * time, rider.n)) return time;
  }
  return time;
}

function advanceTrick(rider: Rider, dt: number, emit: Emit): void {
  if (!rider.trick) return;
  rider.trick.time += dt;
  if (rider.trick.time >= TRICKS[rider.trick.id].seconds) bankTrick(rider, rider.trick.id, emit);
}

function bankTrick(rider: Rider, id: TrickId, emit: Emit): void {
  rider.tricksThisJump += 1;
  const points = trickPoints(id, rider.tricksThisJump);
  rider.pendingPoints += points;
  rider.trick = null;
  emit('trick', rider, points, TRICKS[id].name);
}

function updateSpeed(rider: Rider, control: RiderControl, surfaceSpeed: number, dt: number): void {
  const boosting = rider.boostTime > 0;
  let target = PHYSICS.topSpeed * rider.pace;
  if (rider.padTime > 0) target = PHYSICS.padSpeed;
  if (boosting) target = PHYSICS.boostSpeed;
  if (isOnSoftDirt(rider)) target *= PHYSICS.softSpeed / PHYSICS.topSpeed;
  target = Math.min(target, surfaceSpeed);

  if (!rider.grounded) {
    if (boosting && rider.speed < target) rider.speed += PHYSICS.acceleration * dt;
    return;
  }
  if (control.lean < -0.5) {
    const strength = rider.speed > 0 ? PHYSICS.brake : PHYSICS.acceleration / 2;
    rider.speed = Math.max(-PHYSICS.reverseSpeed, rider.speed - strength * dt);
  } else if (rider.speed < target) {
    const push = PHYSICS.acceleration * (boosting || rider.padTime > 0 ? 2.5 : 1);
    rider.speed = Math.min(target, rider.speed + push * dt);
  } else {
    // Ease down to a lower limit instead of hitting a wall.
    rider.speed += (target - rider.speed) * (1 - Math.exp(-3.2 * dt));
  }
}

function move(rider: Rider, control: RiderControl, dt: number, emit: Emit): void {
  const { curvature } = sampleTrack(rider.dist, point);
  const before = groundHeight(rider.dist, rider.n);
  const steering = control.steer * PHYSICS.steerSpeed * Math.min(1, Math.abs(rider.speed) / 9);
  const grip = rider.grounded ? (rider.wobble > 0 ? 5 : 9) : 3;
  let target = steering;
  if (rider.grounded) target -= curvature * rider.speed * rider.speed * PHYSICS.slip;
  // With no steering, soft dirt funnels the bike back towards the good line.
  if (Math.abs(rider.n) > FAST_HALF_WIDTH - 0.5 && Math.abs(control.steer) < 0.2) target -= Math.sign(rider.n) * 2.5;
  rider.lateral += (target - rider.lateral) * (1 - Math.exp(-grip * dt));

  // The inside line really is shorter.
  const shortcut = Math.max(0.8, Math.min(1.25, 1 / (1 - curvature * rider.n)));
  rider.dist += rider.speed * shortcut * dt;
  rider.n += rider.lateral * dt;
  if (Math.abs(rider.n) > RIDE_LIMIT) {
    rider.n = Math.sign(rider.n) * RIDE_LIMIT;
    rider.lateral = 0;
  }
  settleHeight(rider, before, dt, emit);
}

function settleHeight(rider: Rider, groundBefore: number, dt: number, emit: Emit): void {
  const ground = groundHeight(rider.dist, rider.n);
  const wasAirborne = rider.airTime > SKIM_SECONDS;
  rider.vy -= PHYSICS.gravity * dt;
  rider.y += rider.vy * dt;
  if (rider.y > ground + 0.02) {
    rider.airTime += dt;
    rider.grounded = rider.airTime <= SKIM_SECONDS;
    if (!wasAirborne && !rider.grounded) emit('launch', rider);
    return;
  }
  const climb = Math.max(-20, Math.min(PHYSICS.maxLaunch, (ground - groundBefore) / dt));
  const impact = Math.max(0, climb - rider.vy);
  rider.y = ground;
  rider.vy = climb;
  rider.grounded = true;
  if (wasAirborne) land(rider, impact, emit);
  rider.airTime = 0;
}

function land(rider: Rider, impact: number, emit: Emit): void {
  emit('land', rider, impact);
  if (rider.trick) {
    const progress = rider.trick.time / TRICKS[rider.trick.id].seconds;
    if (progress >= TRICK_FORGIVENESS) bankTrick(rider, rider.trick.id, emit);
    else wobble(rider, emit);
  } else if (rider.airTime > CLEAN_AIR_SECONDS) {
    addBolts(rider, CLEAN_BOLT);
    emit('clean', rider);
  }
  rider.tricksLanded += rider.tricksThisJump;
  rider.trickScore += rider.pendingPoints;
  addBolts(rider, rider.tricksThisJump);
  rider.trick = null;
  rider.tricksThisJump = 0;
  rider.pendingPoints = 0;
}

export function wobble(rider: Rider, emit: Emit): void {
  rider.trick = null;
  rider.wobble = PHYSICS.wobbleSeconds;
  rider.speed *= 0.7;
  emit('wobble', rider);
}

export function addBolts(rider: Rider, amount: number): void {
  rider.bolts = Math.min(MAX_BOLTS, rider.bolts + amount);
}
