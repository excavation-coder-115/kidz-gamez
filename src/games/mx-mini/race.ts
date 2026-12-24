import { createBrain, createRandom, currentSkill, thinkBot, type BotBrain, type Random } from './bots';
import {
  BALE_HALF,
  BALE_HEIGHT,
  HAY_BALES,
  MUD_HALF,
  MUD_PATCHES,
  PAD_HALF,
  PICKUPS,
  SPEED_PADS,
  type TrackSpot,
} from './layout';
import {
  addBolts,
  createRider,
  PHYSICS,
  stepRider,
  type Emit,
  type Rider,
  type RiderControl,
  type RiderEvent,
  wobble,
} from './rider';
import { CREEK_WATER, groundHeight, RIDE_LIMIT, TRACK_LENGTH, wrapDistance } from './track';

export const LAPS = 3;
export const RACE_DISTANCE = LAPS * TRACK_LENGTH;
export const PLAYER = 0;

/** [share of top speed, trick daring] for each rival, quickest first. */
const RIVALS: ReadonlyArray<readonly [number, number]> = [
  [0.985, 0.7],
  [0.965, 0.45],
  [0.945, 0.8],
  [0.92, 0.3],
  [0.89, 0.5],
];
/** Grid slot per rider id: the player starts near the back, with people to pass. */
const GRID_SLOTS = [4, 0, 2, 1, 3, 5];
const BALE_RESET_SECONDS = 6;
const RESPAWN_BEHIND = 30;
const BIKE_LENGTH = 2.6;
const BIKE_WIDTH = 1.5;

export interface PickupState {
  /** Where the player meets this pickup next, in race distance. */
  dist: number;
  taken: boolean;
}

/** A complete race with no rendering: step it, then read `riders` and drain `events`. */
export class Race {
  readonly riders: Rider[];
  readonly pickups: PickupState[];
  readonly baleDownTime: number[];
  events: RiderEvent[] = [];
  time = 0;
  private readonly brains: BotBrain[];
  private readonly random: Random;
  private readonly inMud: boolean[];
  private readonly inWater: boolean[];
  private finishers = 0;

  constructor(seed: number) {
    this.random = createRandom(seed);
    this.riders = GRID_SLOTS.map((slot, id) => createRider(id, -5 - slot * 3.4, slot % 2 === 0 ? -2.6 : 2.6));
    this.brains = RIVALS.map(([skill, daring]) => createBrain(skill, daring, this.random));
    this.pickups = PICKUPS.map((spot) => ({ dist: spot.s, taken: false }));
    this.baleDownTime = HAY_BALES.map(() => 0);
    this.inMud = this.riders.map(() => false);
    this.inWater = this.riders.map(() => false);
  }

  get player(): Rider {
    return this.riders[PLAYER];
  }

  /** Riders from first to last. */
  standings(): Rider[] {
    return [...this.riders].sort(compareRiders);
  }

  placeOf(rider: Rider): number {
    let place = 1;
    for (const other of this.riders) if (other !== rider && compareRiders(other, rider) < 0) place += 1;
    return place;
  }

  step(dt: number, playerControl: RiderControl): void {
    this.time += dt;
    for (const rider of this.riders) this.stepOne(rider, playerControl, dt);
    this.separate();
    this.collectPickups();
    for (let i = 0; i < this.baleDownTime.length; i += 1) {
      this.baleDownTime[i] = Math.max(0, this.baleDownTime[i] - dt);
    }
  }

  private stepOne(rider: Rider, playerControl: RiderControl, dt: number): void {
    let control = playerControl;
    if (rider.id !== PLAYER) {
      const brain = this.brains[rider.id - 1];
      rider.pace = rivalPace(currentSkill(brain, rider.dist), rider.dist - this.player.dist);
      control = thinkBot(rider, brain, this.riders, this.random);
    }
    const lapBefore = lapOf(rider);
    stepRider(rider, control, this.surfaceSpeed(rider), dt, this.emit);
    this.touchPads(rider);
    this.touchBales(rider);
    if (rider.finishTime !== null) return;
    if (rider.dist >= RACE_DISTANCE) {
      // Tiny per-finisher offset so two bikes crossing in one step still have an order.
      rider.finishTime = this.time + this.finishers * 1e-6;
      this.finishers += 1;
      this.emit('finish', rider, this.placeOf(rider));
    } else if (lapOf(rider) > lapBefore) {
      this.emit('lap', rider, lapOf(rider));
    }
  }

  private surfaceSpeed(rider: Rider): number {
    const s = wrapDistance(rider.dist);
    const water = rider.grounded && s > CREEK_WATER.from && s < CREEK_WATER.to;
    if (water && !this.inWater[rider.id]) {
      rider.speed *= 0.6;
      this.emit('splash', rider);
    }
    this.inWater[rider.id] = water;
    const mud = rider.grounded && MUD_PATCHES.some((spot) => isOver(rider, spot, MUD_HALF));
    if (mud && !this.inMud[rider.id]) this.emit('mud', rider);
    this.inMud[rider.id] = mud;
    if (water) return PHYSICS.waterSpeed;
    return mud ? PHYSICS.mudSpeed : Infinity;
  }

  private touchPads(rider: Rider): void {
    if (rider.y - groundHeight(rider.dist, rider.n) > 0.7) return;
    if (!SPEED_PADS.some((spot) => isOver(rider, spot, PAD_HALF))) return;
    if (rider.padTime < PHYSICS.padSeconds - 0.25) this.emit('pad', rider);
    rider.padTime = PHYSICS.padSeconds;
  }

  private touchBales(rider: Rider): void {
    if (rider.y - groundHeight(rider.dist, rider.n) > BALE_HEIGHT) return;
    for (let i = 0; i < HAY_BALES.length; i += 1) {
      if (this.baleDownTime[i] > 0 || !isOver(rider, HAY_BALES[i], BALE_HALF)) continue;
      this.baleDownTime[i] = BALE_RESET_SECONDS;
      this.emit('bale', rider, i);
      wobble(rider, this.emit);
    }
  }

  /** Bikes share the track without overlapping: the overlap is split sideways, with a little bounce. */
  private separate(): void {
    const { riders } = this;
    for (let i = 0; i < riders.length; i += 1) {
      for (let j = i + 1; j < riders.length; j += 1) this.separatePair(riders[i], riders[j]);
    }
  }

  private separatePair(a: Rider, b: Rider): void {
    const along = b.dist - a.dist;
    const across = b.n - a.n;
    if (Math.abs(along) >= BIKE_LENGTH || Math.abs(across) >= BIKE_WIDTH || Math.abs(a.y - b.y) > 1.6) return;
    const side = across === 0 ? 1 : Math.sign(across);
    const push = (BIKE_WIDTH - Math.abs(across)) / 2;
    const closing = (a.lateral - b.lateral) * side;
    if (closing > 3 && (a.id === PLAYER || b.id === PLAYER)) this.emit('bump', this.player);
    a.n -= side * push;
    b.n += side * push;
    if (closing > 0) {
      a.lateral -= side * closing * 0.7;
      b.lateral += side * closing * 0.7;
    }
    // At the edge one bike has nowhere to go, so the other takes the whole push.
    const overA = Math.max(0, Math.abs(a.n) - RIDE_LIMIT);
    const overB = Math.max(0, Math.abs(b.n) - RIDE_LIMIT);
    a.n += side * (overA - overB);
    b.n += side * (overA - overB);
  }

  private collectPickups(): void {
    const { player } = this;
    if (player.finishTime !== null) return;
    this.pickups.forEach((pickup, i) => {
      if (player.dist > pickup.dist + RESPAWN_BEHIND) {
        pickup.dist += TRACK_LENGTH;
        pickup.taken = false;
      }
      if (pickup.taken || Math.abs(player.dist - pickup.dist) > 1.6) return;
      const spot = PICKUPS[i];
      const lift = player.y - groundHeight(player.dist, player.n);
      if (Math.abs(player.n - spot.n) > 1.9 || Math.abs(lift + 0.9 - spot.lift) > 2.6) return;
      pickup.taken = true;
      if (spot.kind === 'coin') player.coins += 1;
      else addBolts(player, 1);
      this.emit(spot.kind, player, i);
    });
  }

  private readonly emit: Emit = (type, rider, value, text) => {
    this.events.push({ type, rider: rider.id, value, text });
  };
}

function isOver(rider: Rider, spot: TrackSpot, half: { s: number; n: number }): boolean {
  const along = Math.abs(wrapDistance(rider.dist) - spot.s);
  return Math.min(along, TRACK_LENGTH - along) < half.s && Math.abs(rider.n - spot.n) < half.n;
}

function compareRiders(a: Rider, b: Rider): number {
  if (a.finishTime !== null && b.finishTime !== null) return a.finishTime - b.finishTime;
  if (a.finishTime !== null) return -1;
  if (b.finishTime !== null) return 1;
  return b.dist - a.dist || a.id - b.id;
}

/** 1-based and clamped, so the grid counts as lap 1 and the run-off after the flag as the last lap. */
export function lapOf(rider: Rider): number {
  return Math.max(1, Math.min(LAPS, Math.floor(rider.dist / TRACK_LENGTH) + 1));
}

/** Gentle rubber-banding: rivals ahead of the player ease off, rivals behind find a little more. */
export function rivalPace(skill: number, lead: number): number {
  const adjust = lead > 0 ? -Math.min(0.18, lead * 0.003) : Math.min(0.09, -lead * 0.0014);
  return skill + adjust;
}

export function starsForPlace(place: number): 1 | 2 | 3 {
  if (place === 1) return 3;
  return place <= 3 ? 2 : 1;
}

const PLACE_POINTS = [1000, 800, 650, 500, 400, 300];

export function raceScore(place: number, rider: Rider): number {
  return (PLACE_POINTS[place - 1] ?? 300) + rider.trickScore + rider.coins * 10;
}

export function ordinal(place: number): string {
  return `${place}${['st', 'nd', 'rd'][place - 1] ?? 'th'}`;
}

export function formatTime(seconds: number): string {
  const tenths = Math.floor(seconds * 10);
  const whole = Math.floor(tenths / 10);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}.${tenths % 10}`;
}
