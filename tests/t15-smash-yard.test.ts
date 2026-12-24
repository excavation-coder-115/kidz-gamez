import { describe, expect, test } from 'bun:test';
import { BlockSim, isSupported, type Block, type Bumper, type SimEvents } from '../src/games/smash-yard/blocks';
import { DASH_RECHARGE_SECONDS, Driver } from '../src/games/smash-yard/driver';
import {
  LITTLE,
  MAX_MULTIPLIER,
  STANDARD,
  ScoreKeeper,
  bearingTo,
  chooseTarget,
  difficultyFor,
  driveIntent,
  isInView,
  pickSpot,
  starsFor,
} from '../src/games/smash-yard/rules';
import {
  STRUCTURE_NAMES,
  buildStructure,
  structureRadius,
  type BlockSpec,
  type Rng,
} from '../src/games/smash-yard/structures';
import { RAMP, rampHeight } from '../src/games/smash-yard/toys';
import { YARD_HALF, YardWorld } from '../src/games/smash-yard/world';
import { vehicleStats, type VehicleStats } from '../src/vehicle-stats';
import { VEHICLE_CLASS_REGISTRY } from '../src/garage-store';

const DT = 1 / 60;
const STATS = vehicleStats(VEHICLE_CLASS_REGISTRY[0].defaultGraph);

function seeded(seed: number): Rng {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const noEvents: SimEvents = {
  onKnock: () => undefined,
  onThud: () => undefined,
  onBoom: () => undefined,
  onFlattened: () => undefined,
  onLanded: () => undefined,
};

function createSim(events: Partial<SimEvents> = {}, seed = 1): BlockSim {
  return new BlockSim({ halfSize: 30, rng: seeded(seed), events: { ...noEvents, ...events } });
}

const cube = (x: number, y: number, z = 0, extra: Partial<BlockSpec> = {}): BlockSpec => ({
  x, y, z, hx: 0.65, hy: 0.65, hz: 0.65, kind: 'plain', shape: 'box', color: 0, ...extra,
});

const active = (sim: BlockSim): Block[] => sim.blocks.filter((block) => block.state !== 'free');

function run(sim: BlockSim, seconds: number, each: () => void = () => undefined): void {
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT);
    each();
  }
}

function bumperAt(z: number, extra: Partial<Bumper> = {}): Bumper {
  return { x: 0, y: 0, z, heading: 0, speed: 18, halfWidth: 1.35, halfLength: 2, height: 1.9, smash: 1, ...extra };
}

/** Drives a bumper forwards through the sim, as the game loop would. */
function drive(sim: BlockSim, bumper: Bumper, seconds: number): void {
  run(sim, seconds, () => {
    bumper.x += Math.sin(bumper.heading) * bumper.speed * DT;
    bumper.z += Math.cos(bumper.heading) * bumper.speed * DT;
    sim.hitWith(bumper);
  });
}

describe('T15 block simulation', () => {
  test('thrown blocks settle flat, asleep and exactly on the ground', () => {
    const sim = createSim();
    sim.addStructure([cube(-6, 0.65), cube(0, 0.65), cube(6, 0.65, 0, { hx: 0.22, hy: 1.5, hz: 0.8 })], 0, 0);
    active(sim).forEach((block, i) => sim.loosen(block, 6 - i * 3, 9, 4 + i));
    run(sim, 4.5, () => {
      for (const block of active(sim)) expect(block.y - block.ey).toBeGreaterThan(-1e-6);
    });
    const blocks = active(sim);
    expect(blocks).toHaveLength(3);
    for (const block of blocks) {
      expect(block.state).toBe('asleep');
      expect(block.y - block.ey).toBeCloseTo(0, 5);
    }
    // The slab comes to rest on its broad side.
    expect(blocks.some((block) => block.hy === 1.5 && block.ey < 0.3)).toBe(true);
  });

  test('sleeping blocks do not move, then are tidied away', () => {
    const sim = createSim();
    sim.addStructure([cube(0, 0.65), cube(5, 0.65)], 0, 0);
    active(sim).forEach((block) => sim.loosen(block, 3, 4, 0));
    run(sim, 3);
    const [block] = active(sim);
    const before = [block.x, block.y, block.z, block.qx];
    run(sim, 1);
    expect([block.x, block.y, block.z, block.qx]).toEqual(before);
    run(sim, 6);
    expect(active(sim)).toHaveLength(0);
  });

  test('blocks fall when what is underneath them goes', () => {
    const sim = createSim();
    sim.addStructure([cube(0, 0.65), cube(0, 1.95), cube(0, 3.25), ...[5, 7, 9, 11, 13, 15].map((x) => cube(x, 0.65))], 0, 0);
    const [bottom, middle, top, neighbour] = active(sim);
    sim.loosen(bottom, 0, 0, 14);
    run(sim, 0.1);
    expect(middle.state).toBe('loose');
    expect(top.state).toBe('loose');
    expect(neighbour.state).toBe('standing');
    run(sim, 0.8);
    expect(top.y).toBeLessThan(3.25);
  });

  test('a block sleeping on another drops when that one is hit', () => {
    const sim = createSim();
    sim.addStructure([cube(0, 0.65), cube(0, 4), ...[5, 7, 9, 11].map((x) => cube(x, 0.65))], 0, 0);
    const [base, faller] = active(sim);
    sim.loosen(faller, 0, 0, 0);
    faller.wx = faller.wy = faller.wz = 0;
    run(sim, 2);
    expect(faller.state).toBe('asleep');
    expect(faller.y - faller.ey).toBeCloseTo(1.3, 5);
    sim.loosen(base, 0, 0, 14);
    run(sim, 1.5);
    expect(faller.y).toBeCloseTo(faller.ey, 1);
  });

  test('a hit launches blocks forwards and spreads into the next structure', () => {
    const knocked = new Set<Block>();
    const sim = createSim({ onKnock: (block) => knocked.add(block) });
    const row = [-1.3, 0, 1.3];
    sim.addStructure(row.map((x) => cube(x, 0.65)), 0, 0);
    const second = sim.addStructure(row.map((x) => cube(x, 0.65)), 0, 4);
    const bumper = bumperAt(-3);
    run(sim, 0.12, () => {
      bumper.z += bumper.speed * DT;
      sim.hitWith(bumper);
    });
    expect([...knocked].some((block) => block.vz > 5 && block.vy !== 0)).toBe(true);
    bumper.z = -30;
    run(sim, 1.5);
    expect([...knocked].some((block) => block.structure === second)).toBe(true);
  });

  test('smash power throws blocks further', () => {
    const throwDistance = (smash: number) => {
      const sim = new BlockSim({ halfSize: 200, rng: seeded(5), events: noEvents });
      sim.addStructure([cube(0, 0.65)], 0, 0);
      drive(sim, bumperAt(-3, { smash }), 0.1);
      run(sim, 3);
      return active(sim)[0].z;
    };
    expect(throwDistance(2.2)).toBeGreaterThan(throwDistance(1) * 1.3);
  });

  test('heavy blocks need fewer hits from a harder hitter', () => {
    const hitsNeeded = (smash: number) => {
      let thuds = 0;
      const sim = createSim({ onThud: () => (thuds += 1) });
      sim.addStructure([cube(0, 1, 0, { hx: 1, hy: 1, hz: 1, kind: 'heavy' })], 0, 0);
      const [heavy] = active(sim);
      for (let attempt = 0; attempt < 10 && heavy.state === 'standing'; attempt += 1) {
        const bumper = bumperAt(-4);
        bumper.smash = smash;
        drive(sim, bumper, 0.5);
        if (heavy.state === 'standing') expect(bumper.speed).toBeLessThan(0);
      }
      return thuds + 1;
    };
    expect(hitsNeeded(1)).toBe(2);
    expect(hitsNeeded(0.9)).toBeGreaterThan(hitsNeeded(2.4));
    expect(hitsNeeded(2.4)).toBe(1);
  });

  test('a boom box bursts, scatters its neighbours and sets off others', () => {
    let booms = 0;
    const sim = createSim({ onBoom: () => (booms += 1) });
    sim.addStructure([cube(0, 0.65, 0, { kind: 'boom' }), cube(3, 0.65), cube(-3, 0.65, 0, { kind: 'boom' })], 0, 0);
    sim.loosen(active(sim)[0], 0, 1, 0);
    run(sim, 1.5);
    expect(booms).toBe(2);
    expect(active(sim).every((block) => block.state !== 'standing')).toBe(true);
  });

  test('a structure from the sky lands and clears debris out of the way', () => {
    let landed = 0;
    const sim = createSim({ onLanded: () => (landed += 1) });
    sim.addStructure([cube(0, 0.65)], 0, 0);
    sim.loosen(active(sim)[0], 0, 2, 0);
    run(sim, 1);
    const structure = sim.addStructure(buildStructure('castle', seeded(3)), 0, 0, true);
    run(sim, 2);
    expect(landed).toBe(1);
    expect(structure?.state).toBe('standing');
    expect(structure?.standing).toBe(structure?.total);
  });

  test('adding a structure is refused when there are too few free blocks', () => {
    const sim = new BlockSim({ halfSize: 30, events: noEvents, capacity: 3 });
    expect(sim.addStructure([0, 2, 4, 6].map((x) => cube(x, 0.65)), 0, 0)).toBeNull();
    expect(active(sim)).toHaveLength(0);
  });
});

describe('T15 structures', () => {
  test.each(STRUCTURE_NAMES)('%s is fully supported and stands still until touched', (name) => {
    for (const seed of [1, 2, 3, 4]) {
      const sim = createSim();
      const specs = buildStructure(name, seeded(seed * 7919));
      const structure = sim.addStructure(specs, 0, 0);
      expect(active(sim).every(isSupported)).toBe(true);
      run(sim, 0.5);
      expect(structure?.standing).toBe(specs.length);
      active(sim).forEach((block, i) => expect(block.y).toBe(specs[i].y));
    }
  });

  test.each(STRUCTURE_NAMES)('%s has no overlapping blocks', (name) => {
    const specs = buildStructure(name, seeded(1));
    specs.forEach((a, i) => {
      specs.slice(i + 1).forEach((b) => {
        const depth = Math.min(
          a.hx + b.hx - Math.abs(a.x - b.x),
          a.hy + b.hy - Math.abs(a.y - b.y),
          a.hz + b.hz - Math.abs(a.z - b.z),
        );
        expect(depth).toBeLessThan(0.08);
      });
    });
  });
});

describe('T15 scoring', () => {
  test('combos raise the multiplier up to a cap and end after a quiet spell', () => {
    const keeper = new ScoreKeeper(STANDARD);
    keeper.smash('plain');
    expect(keeper.score).toBe(10);
    for (let i = 0; i < 300; i += 1) keeper.smash('plain');
    expect(keeper.multiplier).toBe(MAX_MULTIPLIER);
    keeper.tick(STANDARD.comboSeconds - 0.1);
    expect(keeper.combo).toBe(301);
    keeper.tick(0.2);
    expect(keeper.combo).toBe(0);
    expect(keeper.multiplier).toBe(1);
    expect(keeper.bestCombo).toBe(301);
  });

  test('special blocks are worth more, milestones cheer and bonuses scale', () => {
    const keeper = new ScoreKeeper(STANDARD);
    const cheers = Array.from({ length: 20 }, () => keeper.smash('plain'));
    expect(cheers.filter(Boolean)).toEqual(['Smashing!']);
    const before = keeper.score;
    keeper.smash('gold', 2);
    expect(keeper.score - before).toBe(100);
    keeper.reset();
    expect([keeper.score, keeper.blocks, keeper.combo, keeper.bestCombo]).toEqual([0, 0, 0, 0]);
  });

  test('everyone gets a star and young drivers get kinder two-star scores', () => {
    expect(starsFor(0, STANDARD)).toBe(1);
    expect(starsFor(STANDARD.starScores[0], STANDARD)).toBe(2);
    expect(starsFor(STANDARD.starScores[1], STANDARD)).toBe(3);
    expect(difficultyFor({ max: 5 })).toBe(LITTLE);
    expect(difficultyFor({ max: 8 })).toBe(STANDARD);
    expect(difficultyFor(undefined)).toBe(STANDARD);
    expect(LITTLE.starScores[0]).toBeLessThan(STANDARD.starScores[0]);
    expect(LITTLE.comboSeconds).toBeGreaterThan(STANDARD.comboSeconds);
  });
});

describe('T15 placement and guidance', () => {
  test('new structures land inside the fence, clear of the player and of everything else', () => {
    const rng = seeded(11);
    for (let i = 0; i < 300; i += 1) {
      const player = { x: (rng() * 2 - 1) * 31, z: (rng() * 2 - 1) * 31 };
      const taken = [{ x: -13, z: 1, radius: 6 }, { x: 10, z: 10, radius: 4 }];
      const spot = pickSpot(rng, 5, YARD_HALF, player, taken, 18);
      if (!spot) continue;
      expect(Math.max(Math.abs(spot.x), Math.abs(spot.z)) + 5).toBeLessThan(YARD_HALF);
      expect(Math.hypot(spot.x - player.x, spot.z - player.z)).toBeGreaterThanOrEqual(23);
      for (const other of taken) {
        expect(Math.hypot(spot.x - other.x, spot.z - other.z)).toBeGreaterThanOrEqual(other.radius + 5);
      }
    }
  });

  test('returns null rather than a bad spot, and every layout has room somewhere', () => {
    expect(pickSpot(seeded(1), 5, YARD_HALF, { x: 0, z: 0 }, [{ x: 0, z: 0, radius: 80 }], 18)).toBeNull();
    expect(pickSpot(seeded(1), 40, YARD_HALF, { x: 0, z: 0 }, [], 1)).toBeNull();
    for (const name of STRUCTURE_NAMES) {
      const radius = structureRadius(buildStructure(name, seeded(2)));
      expect(pickSpot(seeded(4), radius, YARD_HALF, { x: 0, z: 0 }, [], 14)).not.toBeNull();
    }
  });

  test('bearing, target choice and visibility agree on directions', () => {
    const from = { x: 0, z: 0, heading: 0 };
    expect(bearingTo(from, { x: 5, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(bearingTo({ ...from, heading: Math.PI * 4 }, { x: 0, z: 9 })).toBeCloseTo(0);
    const ahead = { x: 0, z: 11 };
    expect(chooseTarget(from, [{ x: 0, z: -10 }, ahead])).toBe(ahead);
    expect(chooseTarget(from, [])).toBeNull();
    expect(isInView(0.2, 20, 0.8)).toBe(true);
    expect(isInView(1.5, 20, 0.8)).toBe(false);
    expect(isInView(0, 90, 0.8)).toBe(false);
  });

  test('assisted steering drives on any direction and leans towards the target', () => {
    expect(driveIntent(0, 0, 1, 20, true).throttle).toBe(0);
    const sideways = driveIntent(-1, 0, -0.5, 30, true);
    expect(sideways.throttle).toBe(1);
    // Target to the right wins over a held left key.
    expect(sideways.steer).toBeGreaterThan(0);
    expect(driveIntent(0, 1, 0.5, 20, true).steer).toBeLessThan(0);
    expect(driveIntent(0, -1, 0.5, 20, true).throttle).toBe(-1);
    expect(driveIntent(0, 1, 0.5, 20, false).steer).toBe(0);
  });
});

describe('T15 driving', () => {
  test('the turbo needs to recharge', () => {
    const driver = new Driver(STATS, YARD_HALF);
    const forward = { throttle: 1, steer: 0, pace: 1 };
    expect(driver.dash()).toBe(true);
    expect(driver.dash()).toBe(false);
    driver.step(forward, DT);
    expect(driver.smash).toBeGreaterThan(STATS.smash);
    for (let t = 0; t < DASH_RECHARGE_SECONDS + 1; t += DT) driver.step(forward, DT);
    expect(driver.smash).toBe(STATS.smash);
    expect(driver.dash()).toBe(true);
  });

  test('holding forwards into the fence turns the vehicle back into the yard', () => {
    const driver = new Driver(STATS, YARD_HALF);
    driver.reset(0, YARD_HALF - 6, 0);
    let facingIn = false;
    for (let t = 0; t < 4; t += DT) {
      driver.step({ throttle: 1, steer: 0, pace: 1 }, DT);
      driver.resolveWorld(1, DT);
      expect(Math.abs(driver.z)).toBeLessThan(YARD_HALF);
      facingIn ||= Math.cos(driver.heading) < 0.05 && Math.abs(driver.speed) > 3;
    }
    expect(facingIn).toBe(true);
  });

  test('the ramp launches the vehicle and it comes back down', () => {
    const driver = new Driver(STATS, YARD_HALF);
    driver.reset(RAMP.x, RAMP.z - 16, 0);
    let peak = 0;
    let landed = 0;
    for (let t = 0; t < 2.5; t += DT) {
      driver.step({ throttle: 1, steer: 0, pace: 1 }, DT);
      driver.resolveWorld(1, DT);
      peak = Math.max(peak, driver.y);
      landed = Math.max(landed, driver.events.landed);
    }
    expect(peak).toBeGreaterThan(rampHeight(RAMP.x, RAMP.z) + 0.8);
    expect(landed).toBeGreaterThan(3);
    expect(driver.y).toBe(0);
  });
});

describe('T15 whole rounds', () => {
  const quiet = {
    ...noEvents,
    onKick: () => undefined,
    onVehicleLanded: () => undefined,
    onFenceBump: () => undefined,
  };

  function playRound(seed: number, stats: VehicleStats, assisted: boolean, steer: (t: number, rng: Rng) => [number, number]) {
    const rng = seeded(seed);
    let blocks = 0;
    const world = new YardWorld(stats, { ...quiet, onKnock: () => (blocks += 1) }, rng);
    world.reset();
    const outer = YARD_HALF + 17;
    for (let t = 0; t < 75; t += DT) {
      const [x, y] = steer(t, rng);
      if (rng() < 0.01) world.driver.dash();
      world.step(x, y, assisted, true, DT);
      const { driver, ball } = world;
      const sum = driver.x + driver.y + driver.z + driver.heading + driver.speed + ball.x + ball.y + ball.z;
      if (!Number.isFinite(sum)) throw new Error(`Vehicle or ball left the numbers at ${t}`);
      if (Math.max(Math.abs(driver.x), Math.abs(driver.z), Math.abs(ball.x), Math.abs(ball.z)) > YARD_HALF) {
        throw new Error(`Escaped the yard at ${t}`);
      }
      for (const b of world.sim.blocks) {
        if (b.state === 'free' || b.state === 'dropping') continue;
        const finite = Number.isFinite(b.x + b.y + b.z + b.vx + b.vy + b.vz + b.qx + b.qy + b.qz + b.qw + b.wx + b.wy + b.wz);
        const contained = Math.abs(b.x) <= outer && Math.abs(b.z) <= outer && b.y < 60 && b.y - b.ey > -0.5;
        if (!finite || !contained) throw new Error(`Block misbehaved at ${t}: ${JSON.stringify([b.x, b.y, b.z])}`);
      }
    }
    return { world, blocks };
  }

  test('wild driving never breaks the simulation, and the yard never runs dry', () => {
    let x = 0;
    let y = 1;
    for (const seed of [3, 8, 21]) {
      const { world, blocks } = playRound(seed, { ...STATS, smash: 3 }, false, (_t, rng) => {
        if (rng() < 0.04) x = Math.floor(rng() * 3) - 1;
        if (rng() < 0.01) y = rng() < 0.85 ? 1 : -1;
        return [x, y];
      });
      expect(blocks).toBeGreaterThan(100);
      expect(world.sim.structures.length).toBeGreaterThan(0);
    }
  });

  test.each([
    ['up', 0, 1],
    ['left', -1, 0],
    ['right', 1, 0],
  ] as const)('a small child holding only %s still smashes plenty', (_name, x, y) => {
    for (const seed of [2, 5]) {
      expect(playRound(seed, STATS, true, () => [x, y]).blocks).toBeGreaterThan(150);
    }
  });

  test('reset puts the yard back for a replay', () => {
    const { world } = playRound(4, STATS, true, () => [0, 1]);
    world.reset();
    expect(world.sim.structures).toHaveLength(6);
    expect(world.sim.structures.every((structure) => structure.standing === structure.total)).toBe(true);
    expect([world.driver.x, world.driver.z, world.driver.speed, world.ball.vx]).toEqual([0, -24, 0, 0]);
  });
});
