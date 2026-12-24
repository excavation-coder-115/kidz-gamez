import { describe, expect, test } from 'bun:test';
import { racingLine, steerTo } from '../src/games/mx-mini/bots';
import { COINS_PER_LAP, HAY_BALES, MUD_PATCHES, PICKUPS, SPEED_PADS } from '../src/games/mx-mini/layout';
import {
  formatTime,
  lapOf,
  LAPS,
  ordinal,
  PLAYER,
  Race,
  RACE_DISTANCE,
  raceScore,
  rivalPace,
  starsForPlace,
} from '../src/games/mx-mini/race';
import {
  createRider,
  MAX_BOLTS,
  PHYSICS,
  stepRider,
  type Rider,
  type RiderControl,
  type RiderEventType,
} from '../src/games/mx-mini/rider';
import {
  CREEK_LIP,
  createTrackPoint,
  groundHeight,
  RIBBON_HALF_WIDTH,
  RIDE_LIMIT,
  sampleTrack,
  TABLETOPS,
  TRACK_LENGTH,
  trackToWorld,
  wrapDistance,
} from '../src/games/mx-mini/track';
import { pickTrick, trickPoints, TRICKS } from '../src/games/mx-mini/tricks';

const DT = 1 / 60;
const IDLE: RiderControl = { steer: 0, lean: 0, action: false, boost: false };

type Driver = (race: Race) => RiderControl;

const idle: Driver = () => IDLE;
const steerer: Driver = ({ player }) => ({ ...IDLE, steer: steerTo(player, racingLine(player.dist)) });
/** Holds the line, flips off jumps and spends boosts: what a confident nine-year-old does. */
const skilled: Driver = (race) => {
  const { player } = race;
  const flip = player.airTime > 0.15 && !player.trick;
  return { ...steerer(race), action: flip, boost: player.bolts >= 1 && player.grounded };
};

function runRace(seed: number, drive: Driver, onStep?: (race: Race) => void): Race {
  const race = new Race(seed);
  while (race.player.finishTime === null && race.time < 240) {
    race.step(DT, drive(race));
    onStep?.(race);
  }
  return race;
}

function stepAlone(rider: Rider, control: RiderControl, seconds: number): RiderEventType[] {
  const events: RiderEventType[] = [];
  for (let t = 0; t < seconds; t += DT) {
    stepRider(rider, control, Infinity, DT, (type) => events.push(type));
  }
  return events;
}

/** A rider already flying, high above flat ground on the start straight. */
function airborneRider(height: number): Rider {
  const rider = createRider(0, 5, 0);
  Object.assign(rider, { y: rider.y + height, speed: 20, grounded: false, airTime: 0.3, bolts: 0 });
  return rider;
}

describe('track', () => {
  test('is a closed loop with no gaps or kinks', () => {
    const a = createTrackPoint();
    const b = createTrackPoint();
    for (let s = 0; s < TRACK_LENGTH; s += 1) {
      sampleTrack(s, a);
      sampleTrack(s + 1, b);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(1, 1);
      expect(a.tx * b.tx + a.tz * b.tz).toBeGreaterThan(0.99);
      expect(Math.abs(b.base - a.base)).toBeLessThan(0.15);
    }
    expect(sampleTrack(TRACK_LENGTH, b)).toEqual(sampleTrack(0, a));
    expect(sampleTrack(-10, b).x).toBeCloseTo(sampleTrack(TRACK_LENGTH - 10, a).x, 5);
  });

  test('never crosses or touches itself', () => {
    const a = createTrackPoint();
    const b = createTrackPoint();
    for (let s = 0; s < TRACK_LENGTH; s += 5) {
      sampleTrack(s, a);
      for (let u = s + 60; u < s + TRACK_LENGTH - 60; u += 5) {
        sampleTrack(u, b);
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(RIBBON_HALF_WIDTH * 2 + 4);
      }
    }
  });

  test('has left and right corners, a hairpin and real elevation', () => {
    const points = Array.from({ length: 400 }, (_, i) => sampleTrack(i * 2, createTrackPoint()));
    expect(Math.max(...points.map((p) => p.curvature))).toBeGreaterThan(1 / 20);
    expect(Math.min(...points.map((p) => p.curvature))).toBeLessThan(-1 / 30);
    // Even the inside edge of the tightest corner keeps going forwards.
    expect(Math.max(...points.map((p) => Math.abs(p.curvature)))).toBeLessThan(1 / RIBBON_HALF_WIDTH);
    const heights = points.map((p) => p.base);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(5);
  });

  test('banks up on the outside of corners only', () => {
    const point = createTrackPoint();
    let tightest = 0;
    for (let s = 0; s < TRACK_LENGTH; s += 1) {
      if (Math.abs(sampleTrack(s, point).curvature) > Math.abs(sampleTrack(tightest, createTrackPoint()).curvature)) tightest = s;
    }
    const outside = sampleTrack(tightest, point).curvature > 0 ? -8 : 8;
    expect(groundHeight(tightest, outside)).toBeGreaterThan(groundHeight(tightest, -outside) + 1);
  });

  test('positive n is to the rider’s right', () => {
    const center = trackToWorld(0, 0, 0, { x: 0, y: 0, z: 0 });
    const right = trackToWorld(0, 5, 0, { x: 0, y: 0, z: 0 });
    const { tx, tz } = sampleTrack(0, createTrackPoint());
    expect((right.x - center.x) * -tz + (right.z - center.z) * tx).toBeCloseTo(5, 5);
  });

  test('everything on the track is inside the rideable width', () => {
    for (const { s, n } of [...PICKUPS, ...SPEED_PADS, ...MUD_PATCHES, ...HAY_BALES]) {
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(TRACK_LENGTH);
      expect(Math.abs(n)).toBeLessThan(RIDE_LIMIT);
    }
    // Pickup coins are capped at 50 per game when they are banked.
    expect(COINS_PER_LAP * LAPS).toBeLessThanOrEqual(50);
  });
});

describe('riding', () => {
  test('rolls forward without any input', () => {
    const rider = createRider(0, 0, 0);
    stepAlone(rider, IDLE, 1.5);
    expect(rider.speed).toBeGreaterThan(15);
    expect(rider.dist).toBeGreaterThan(10);
  });

  test('steers right for positive input and stays on the track', () => {
    const rider = createRider(0, 0, 0);
    stepAlone(rider, { ...IDLE, steer: 1 }, 0.8);
    expect(rider.n).toBeGreaterThan(1);
    stepAlone(rider, { ...IDLE, steer: 1 }, 5);
    expect(rider.n).toBeLessThanOrEqual(RIDE_LIMIT);
  });

  test('soft dirt is much slower than the racing line', () => {
    const fast = createRider(0, 0, 0);
    const soft = createRider(0, 0, 9);
    fast.speed = soft.speed = PHYSICS.topSpeed;
    stepAlone(fast, IDLE, 0.5);
    stepAlone(soft, { ...IDLE, steer: 0.5 }, 0.5);
    expect(soft.speed).toBeLessThan(fast.speed - 4);
  });

  test('corners push a bike wide unless it steers in', () => {
    const drift = (steer: number) => {
      const rider = createRider(0, 408, 0);
      rider.speed = PHYSICS.topSpeed;
      stepAlone(rider, { ...IDLE, steer }, 0.8);
      return rider.n;
    };
    expect(drift(0)).toBeLessThan(-3);
    expect(drift(1)).toBeGreaterThan(drift(0) + 4);
  });

  test('every jump throws a rider into the air at cruising speed', () => {
    const lips = [CREEK_LIP, ...TABLETOPS.map((jump) => jump.start + jump.up)];
    for (const lip of lips) {
      const rider = createRider(0, lip - 13, 0);
      rider.speed = PHYSICS.topSpeed;
      let longest = 0;
      for (let t = 0; t < 2; t += DT) {
        stepRider(rider, IDLE, Infinity, DT, () => undefined);
        longest = Math.max(longest, rider.airTime);
      }
      expect(longest).toBeGreaterThan(lip === CREEK_LIP ? 0.95 : 0.55);
    }
  });

  test('a hop leaves the ground once and lands again', () => {
    const rider = createRider(0, 2, 0);
    rider.speed = 20;
    const events = [...stepAlone(rider, { ...IDLE, action: true }, DT), ...stepAlone(rider, IDLE, 0.9)];
    expect(events.filter((type) => type === 'hop')).toHaveLength(1);
    expect(events).toContain('land');
    expect(events).not.toContain('wobble');
  });
});

describe('tricks', () => {
  test('the held direction picks the trick', () => {
    expect(pickTrick(0, 0)).toBe('backflip');
    expect(pickTrick(-1, 0)).toBe('barrel-left');
    expect(pickTrick(1, 0)).toBe('barrel-right');
    expect(pickTrick(0, 1)).toBe('superman');
    expect(pickTrick(0, -1)).toBe('star');
  });

  test('later tricks in one jump are worth more', () => {
    expect(trickPoints('backflip', 2)).toBe(TRICKS.backflip.points * 2);
  });

  test('a landed trick scores and fills a boost bolt', () => {
    const rider = airborneRider(8);
    stepAlone(rider, { ...IDLE, action: true }, DT);
    expect(rider.trick?.id).toBe('backflip');
    const events = stepAlone(rider, IDLE, 1.5);
    expect(events).toContain('trick');
    expect(events).not.toContain('wobble');
    expect(rider.tricksLanded).toBe(1);
    expect(rider.trickScore).toBe(TRICKS.backflip.points);
    expect(rider.bolts).toBeGreaterThanOrEqual(1);
  });

  test('landing mid-trick is a short wobble and the rider is soon back at speed', () => {
    const rider = airborneRider(2.6);
    rider.trick = { id: 'backflip', time: 0 };
    const events: RiderEventType[] = [];
    while (!rider.grounded) events.push(...stepAlone(rider, IDLE, DT));
    expect(events).toContain('wobble');
    expect(rider.trickScore).toBe(0);
    expect(rider.speed).toBeGreaterThan(10);
    stepAlone(rider, IDLE, 1);
    expect(rider.wobble).toBe(0);
    expect(rider.speed).toBeGreaterThan(PHYSICS.topSpeed * 0.9);
  });

  test('ignores a trick press when there is no time left to land it', () => {
    const rider = airborneRider(0.6);
    stepAlone(rider, { ...IDLE, action: true }, DT);
    expect(rider.trick).toBeNull();
  });
});

describe('boost', () => {
  test('spends one bolt and goes faster than normal top speed', () => {
    const rider = createRider(0, 0, 0);
    rider.speed = PHYSICS.topSpeed;
    rider.bolts = 2;
    stepAlone(rider, { ...IDLE, boost: true }, DT);
    expect(rider.bolts).toBe(1);
    // Pressing again mid-boost does not waste a bolt.
    stepAlone(rider, { ...IDLE, boost: true }, 0.5);
    expect(rider.bolts).toBe(1);
    expect(rider.speed).toBeGreaterThan(PHYSICS.topSpeed + 5);
  });

  test('needs a whole bolt', () => {
    const rider = createRider(0, 0, 0);
    rider.bolts = 0.9;
    stepAlone(rider, { ...IDLE, boost: true }, DT);
    expect(rider.boostTime).toBe(0);
    expect(rider.bolts).toBe(0.9);
  });

  test('never stores more than the meter shows', () => {
    runRace(3, (race) => ({ ...skilled(race), boost: false }), ({ player }) => {
      expect(player.bolts).toBeLessThanOrEqual(MAX_BOLTS);
    });
  });
});

describe('laps and places', () => {
  test('counts laps by distance ridden', () => {
    const rider = createRider(0, -5, 0);
    expect(lapOf(rider)).toBe(1);
    rider.dist = TRACK_LENGTH + 1;
    expect(lapOf(rider)).toBe(2);
    rider.dist = RACE_DISTANCE + 50;
    expect(lapOf(rider)).toBe(LAPS);
  });

  test('reversing back and forth over the line earns nothing', () => {
    const race = new Race(1);
    const laps: number[] = [];
    // Roll over the line, then alternate reversing and rolling for a while.
    for (let t = 0; t < 24; t += DT) {
      const reversing = t > 2.5 && Math.floor(t / 4) % 2 === 0;
      race.step(DT, { ...IDLE, lean: reversing || race.player.dist > 3 ? -1 : 0 });
      for (const event of race.events) if (event.type === 'lap' && event.rider === PLAYER) laps.push(event.value ?? 0);
      race.events.length = 0;
    }
    expect(wrapDistance(race.player.dist)).toBeGreaterThanOrEqual(0);
    expect(laps).toEqual([]);
    expect(lapOf(race.player)).toBe(1);
  });

  test('places follow distance, and a finisher stays ahead of anyone still riding', () => {
    const race = new Race(1);
    const [player, first, second] = race.riders;
    player.dist = 300;
    first.dist = 200;
    second.dist = 100;
    expect(race.placeOf(player)).toBe(1);
    first.finishTime = 80;
    player.dist = RACE_DISTANCE - 1;
    expect(race.placeOf(player)).toBe(2);
    player.finishTime = 79;
    expect(race.placeOf(player)).toBe(1);
    expect(race.standings()[1]).toBe(first);
  });

  test('stars, places and times read correctly', () => {
    expect([1, 2, 3, 4, 5, 6].map(starsForPlace)).toEqual([3, 2, 2, 1, 1, 1]);
    expect([1, 2, 3, 4].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th']);
    expect(formatTime(83.46)).toBe('1:23.4');
    expect(formatTime(59.99)).toBe('0:59.9');
    const rider = createRider(0, 0, 0);
    expect(raceScore(1, rider)).toBeGreaterThan(raceScore(2, rider));
  });

  test('rubber-banding is gentle and helps whoever is behind', () => {
    expect(rivalPace(0.95, 0)).toBe(0.95);
    expect(rivalPace(0.95, 500)).toBeGreaterThan(0.75);
    expect(rivalPace(0.95, -500)).toBeLessThan(1.06);
    expect(rivalPace(0.95, 20)).toBeLessThan(rivalPace(0.95, -20));
  });
});

describe('whole races', () => {
  test('a skilled rider wins clearly in 75 to 100 seconds', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const race = runRace(seed, skilled);
      expect(race.player.finishTime).toBeGreaterThan(75);
      expect(race.player.finishTime).toBeLessThan(100);
      expect(race.placeOf(race.player)).toBe(1);
      expect(race.player.tricksLanded).toBeGreaterThan(6);
    }
  });

  test('steering alone makes a close race', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const race = runRace(seed, steerer);
      expect(race.player.finishTime).toBeLessThan(100);
      const nearest = Math.min(...race.riders.slice(1).map((rival) => Math.abs(rival.dist - race.player.dist)));
      expect(nearest).toBeLessThan(40);
    }
  });

  test('a player who never steers still finishes, and so do all the rivals', () => {
    const race = runRace(1, idle);
    expect(race.player.finishTime).toBeLessThan(140);
    for (const rival of race.riders.slice(1)) {
      expect(rival.finishTime).toBeGreaterThan(75);
      expect(rival.finishTime).toBeLessThan(125);
    }
  });

  test('bikes never sit inside each other, and rivals swap places', () => {
    const leaders = new Set<number>();
    runRace(2, steerer, (race) => {
      if (race.time > 5) leaders.add(race.standings()[0].id);
      for (const a of race.riders) {
        for (const b of race.riders) {
          if (a.id >= b.id || Math.abs(a.y - b.y) > 1.5 || Math.abs(a.dist - b.dist) > 2) continue;
          expect(Math.abs(a.n - b.n)).toBeGreaterThan(0.7);
        }
      }
    });
    expect(leaders.size).toBeGreaterThan(1);
  });

  test('coins come back each lap and are only counted once per pass', () => {
    const race = runRace(1, steerer);
    expect(race.player.coins).toBeGreaterThan(COINS_PER_LAP);
    expect(race.player.coins).toBeLessThanOrEqual(COINS_PER_LAP * LAPS);
  });

  test('the same seed replays the same race', () => {
    expect(runRace(9, skilled).player.finishTime).toBe(runRace(9, skilled).player.finishTime);
  });
});
