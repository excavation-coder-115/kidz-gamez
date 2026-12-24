import type { BlockKind, Rng } from './structures';

export const ROUND_SECONDS = 75;
export const FINAL_SECONDS = 10;
export const FLATTENED_BONUS = 100;
export const MAX_MULTIPLIER = 5;

const POINTS: Record<BlockKind, number> = { plain: 10, boom: 30, heavy: 40, gold: 50 };
const BLOCKS_PER_MULTIPLIER = 25;
const MILESTONES: Array<[combo: number, message: string]> = [
  [20, 'Smashing!'],
  [40, 'Super smash!'],
  [70, 'Mega smash!'],
  [110, 'Yard hero!'],
  [160, 'Unstoppable!'],
];

export interface Difficulty {
  /** Seconds without a hit before the combo ends. */
  comboSeconds: number;
  starScores: [two: number, three: number];
  /** Young drivers get auto-throttle and steering that helps them hit things. */
  assisted: boolean;
}

export const STANDARD: Difficulty = { comboSeconds: 1.6, starScores: [7000, 22000], assisted: false };
export const LITTLE: Difficulty = { comboSeconds: 2.6, starScores: [4000, 25000], assisted: true };

export function difficultyFor(ageBand: { max: number } | undefined): Difficulty {
  return ageBand && ageBand.max <= 5 ? LITTLE : STANDARD;
}

export function starsFor(score: number, { starScores: [two, three] }: Difficulty): 1 | 2 | 3 {
  if (score >= three) return 3;
  return score >= two ? 2 : 1;
}

export function multiplierFor(combo: number): number {
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(combo / BLOCKS_PER_MULTIPLIER));
}

export class ScoreKeeper {
  score = 0;
  blocks = 0;
  combo = 0;
  bestCombo = 0;
  flattened = 0;
  private quiet = 0;

  constructor(private readonly difficulty: Difficulty) {}

  get multiplier(): number {
    return multiplierFor(this.combo);
  }

  reset(): void {
    this.score = this.blocks = this.combo = this.bestCombo = this.flattened = this.quiet = 0;
  }

  /** Returns a cheer when this block reaches a combo milestone. */
  smash(kind: BlockKind, bonusFactor = 1): string | null {
    this.combo += 1;
    this.blocks += 1;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.quiet = 0;
    this.score += POINTS[kind] * this.multiplier * bonusFactor;
    return MILESTONES.find(([combo]) => combo === this.combo)?.[1] ?? null;
  }

  flatten(bonusFactor = 1): void {
    this.flattened += 1;
    this.score += FLATTENED_BONUS * bonusFactor;
  }

  tick(dt: number): void {
    this.quiet += dt;
    if (this.quiet > this.difficulty.comboSeconds) this.combo = 0;
  }
}

export interface Spot {
  x: number;
  z: number;
  radius: number;
}

const FENCE_GAP = 2.5;
const SPOT_GAP = 2;
const SPOT_ATTEMPTS = 60;

/** A clear place inside the fence, away from the player and everything in `taken`, or null if there is none. */
export function pickSpot(
  rng: Rng,
  radius: number,
  halfSize: number,
  player: { x: number; z: number },
  taken: Spot[],
  minPlayerDistance: number,
): Spot | null {
  const limit = halfSize - radius - FENCE_GAP;
  if (limit < 0) return null;
  for (let attempt = 0; attempt < SPOT_ATTEMPTS; attempt += 1) {
    const x = (rng() * 2 - 1) * limit;
    const z = (rng() * 2 - 1) * limit;
    const farEnough = Math.hypot(x - player.x, z - player.z) >= minPlayerDistance + radius;
    const clear = taken.every((spot) => Math.hypot(x - spot.x, z - spot.z) >= spot.radius + radius + SPOT_GAP);
    if (farEnough && clear) return { x, z, radius };
  }
  return null;
}

/** Signed angle from `heading` to the target: positive is to the left, matching heading growth. */
export function bearingTo(from: { x: number; z: number; heading: number }, target: { x: number; z: number }): number {
  const turn = Math.atan2(target.x - from.x, target.z - from.z) - from.heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn));
}

/** The next thing to smash: the nearest, with a preference for what is already ahead. */
export function chooseTarget<T extends { x: number; z: number }>(
  from: { x: number; z: number; heading: number },
  candidates: readonly T[],
): T | null {
  let best: T | null = null;
  let bestCost = Infinity;
  for (const candidate of candidates) {
    const distance = Math.hypot(candidate.x - from.x, candidate.z - from.z);
    const cost = distance * (1 + Math.abs(bearingTo(from, candidate)) * 0.4);
    if (cost < bestCost) {
      best = candidate;
      bestCost = cost;
    }
  }
  return best;
}

export interface DriveIntent {
  throttle: number;
  steer: number;
  /** 0-1: how much of the top speed to allow, so tight turns stay possible. */
  pace: number;
}

/**
 * Pressing any direction drives an assisted vehicle; the wheel follows the child but leans towards the target,
 * so holding one key still ends in a crash of blocks.
 */
export function driveIntent(x: number, y: number, bearing: number | null, distance: number, assisted: boolean): DriveIntent {
  if (!assisted) {
    // Easing off in hard turns tightens the circle; steering alone still rolls gently forward.
    return { throttle: y === 0 && x !== 0 ? 0.5 : y, steer: x, pace: 1 - Math.abs(x) * 0.4 };
  }
  if (x === 0 && y === 0) return { throttle: 0, steer: 0, pace: 0.9 };
  if (y < -0.4) return { throttle: y, steer: x, pace: 0.9 };
  if (bearing === null) return { throttle: 1, steer: x, pace: 0.9 };
  const aim = clamp(-bearing * 2.2) * 0.85;
  const circling = Math.abs(bearing) > 0.7 && distance < 16;
  return { throttle: 1, steer: clamp(x * 0.4 + aim), pace: circling ? 0.4 : 0.9 };
}

/** Whether a target sits inside the camera's horizontal view and close enough to notice. */
export function isInView(bearingFromCamera: number, distance: number, halfFov: number): boolean {
  return distance < 48 && Math.abs(bearingFromCamera) < halfFov * 0.85;
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}
