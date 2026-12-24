import { HAY_BALES, MUD_PATCHES, type TrackSpot } from './layout';
import { PHYSICS, type Rider, type RiderControl } from './rider';
import { createTrackPoint, sampleTrack, TRACK_LENGTH, wrapDistance } from './track';

export type Random = () => number;

/** Small seeded generator, so a race can be replayed exactly in tests. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BotBrain {
  /** Share of the player's top speed. */
  skill: number;
  /** Where this rider is in their fast and slow spells. */
  rhythm: number;
  /** Chance of trying a trick on each jump. */
  daring: number;
  laneOffset: number;
  nextLaneChange: number;
  trickedThisJump: boolean;
  nextBoost: number;
}

export function createBrain(skill: number, daring: number, random: Random): BotBrain {
  return {
    skill,
    daring,
    rhythm: random() * Math.PI * 2,
    laneOffset: (random() - 0.5) * 6,
    nextLaneChange: 40 + random() * 40,
    trickedThisJump: false,
    nextBoost: 60 + random() * 200,
  };
}

const FORM_SWING = 0.035;

/** Riders have good and bad stretches, so the order keeps changing. */
export function currentSkill(brain: BotBrain, dist: number): number {
  return brain.skill + FORM_SWING * Math.sin(dist * 0.009 + brain.rhythm);
}

const RACING_LINE_LIMIT = 4.6;
const LOOK_AHEAD = 16;
const point = createTrackPoint();

/** Inside of the coming corner; middle of the track on a straight. */
export function racingLine(dist: number): number {
  const ahead = sampleTrack(dist + LOOK_AHEAD, point).curvature;
  return Math.max(-RACING_LINE_LIMIT, Math.min(RACING_LINE_LIMIT, ahead * 150));
}

/** Steer towards lane `lane`, already leaning against the corner force. */
export function steerTo(rider: Rider, lane: number): number {
  const drift = sampleTrack(rider.dist, point).curvature * rider.speed * rider.speed * PHYSICS.slip;
  const wanted = (lane - rider.n) * 2.2 + drift;
  return Math.max(-1, Math.min(1, wanted / PHYSICS.steerSpeed));
}

export function thinkBot(rider: Rider, brain: BotBrain, riders: Rider[], random: Random): RiderControl {
  if (rider.dist > brain.nextLaneChange) {
    brain.laneOffset = (random() - 0.5) * 7;
    brain.nextLaneChange = rider.dist + 40 + random() * 60;
  }
  let lane = racingLine(rider.dist) + brain.laneOffset;
  lane = avoidSpots(rider, lane, HAY_BALES);
  lane = avoidSpots(rider, lane, MUD_PATCHES);
  lane = avoidRiders(rider, lane, riders);
  lane = Math.max(-6.2, Math.min(6.2, lane));

  const boost = rider.dist > brain.nextBoost && rider.grounded;
  if (boost) brain.nextBoost = rider.dist + 220 + random() * 260;
  return { steer: steerTo(rider, lane), lean: 0, action: wantsTrick(rider, brain, random), boost };
}

function wantsTrick(rider: Rider, brain: BotBrain, random: Random): boolean {
  if (rider.grounded) {
    brain.trickedThisJump = false;
    return false;
  }
  if (brain.trickedThisJump || rider.airTime < 0.18) return false;
  brain.trickedThisJump = true;
  return random() < brain.daring;
}

function avoidSpots(rider: Rider, lane: number, spots: TrackSpot[]): number {
  const s = wrapDistance(rider.dist);
  for (const spot of spots) {
    const ahead = (spot.s - s + TRACK_LENGTH) % TRACK_LENGTH;
    if (ahead < 30 && Math.abs(lane - spot.n) < 3.4) return spot.n + (lane >= spot.n ? 3.6 : -3.6);
  }
  return lane;
}

function avoidRiders(rider: Rider, lane: number, riders: Rider[]): number {
  for (const other of riders) {
    const ahead = other.dist - rider.dist;
    if (other === rider || ahead < 0.5 || ahead > 9 || other.speed > rider.speed + 1) continue;
    if (Math.abs(other.n - lane) < 2) return other.n + (other.n > 0 ? -2.8 : 2.8);
  }
  return lane;
}
