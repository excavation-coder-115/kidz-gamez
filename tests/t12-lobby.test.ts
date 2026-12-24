import { describe, expect, test } from 'bun:test';

import { annotateCabinetLockStates } from '../src/age-policy';
import type { ChildProfile, GameManifestV1 } from '../src/contracts/arcade';
import { CAR_RADIUS, createCar, groundHeight, RAMPS, stepCar, TRAMPOLINE, type CarEvents } from '../src/lobby/car';
import { clearFraction, resolveCollisions, type BoxCollider, type Collider } from '../src/lobby/collision';
import {
  buildingColliders,
  buildPlaces,
  chooseSpawn,
  ENTRANCE_SPAWN,
  GARAGE_ID,
  lockLine,
  MUSHROOMS,
  PARK_RADIUS,
  solidColliders,
  toInteractionTarget,
} from '../src/lobby/layout';
import { createBalloons, createBalls, createCones, stepBall, stepBalloon, stepCone } from '../src/lobby/toy-rules';
import { LobbyLaunchController } from '../src/lobby-launch';
import { loadStaticManifestV1 } from '../src/manifest-loader';
import { vehicleStats } from '../src/vehicle-stats';

const DT = 1 / 60;
const STATS = vehicleStats({ schemaVersion: 1, classId: 'speedster', nodes: [] });
const little: ChildProfile = { id: 'a', name: 'Pip', ageBand: { min: 3, max: 5 } };
const middle: ChildProfile = { id: 'b', name: 'Mo', ageBand: { min: 6, max: 8 } };
const big: ChildProfile = { id: 'c', name: 'Ada', ageBand: { min: 9, max: 12 } };

const placesFor = (profile: ChildProfile | null, manifests = loadStaticManifestV1()) =>
  buildPlaces(annotateCabinetLockStates(manifests, profile), profile);

function silentEvents(overrides: Partial<CarEvents> = {}): CarEvents {
  const nothing = () => undefined;
  return { bounce: nothing, bump: nothing, trampoline: nothing, land: nothing, ...overrides };
}

function resolve(body: { x: number; z: number }, colliders: Collider[], parkRadius = 100): number {
  let hits = 0;
  resolveCollisions(body, 1, colliders, parkRadius, () => {
    hits += 1;
  });
  return hits;
}

describe('lobby collisions', () => {
  const box: BoxCollider = { kind: 'box', x: 0, z: 0, halfWidth: 4, halfDepth: 2, rotation: 0 };

  test('leaves a body alone when it touches nothing', () => {
    const body = { x: 10, z: 0 };
    expect(resolve(body, [box])).toBe(0);
    expect(body).toEqual({ x: 10, z: 0 });
  });

  test('pushes a body out of a circle, even from its exact centre', () => {
    const circle: Collider = { kind: 'circle', x: 5, z: 5, radius: 2 };
    for (const body of [{ x: 6, z: 5 }, { x: 5, z: 5 }]) {
      resolve(body, [circle]);
      expect(Math.hypot(body.x - 5, body.z - 5)).toBeCloseTo(3);
    }
  });

  test('pushes a body out of the nearest face of a box, from outside or inside', () => {
    const outside = { x: 1, z: 2.5 };
    resolve(outside, [box]);
    expect(outside).toEqual({ x: 1, z: 3 });
    const inside = { x: 3.5, z: 0 };
    resolve(inside, [box]);
    expect(inside).toEqual({ x: 5, z: 0 });
  });

  test('turns boxes the same way Three.js does', () => {
    const turned: BoxCollider = { ...box, rotation: Math.PI / 4 };
    // Local +X at 45 degrees points to (+x, -z).
    const alongLength = { x: 2.5, z: -2.5 };
    expect(resolve(alongLength, [turned])).toBeGreaterThan(0);
    const acrossWidth = { x: 2.5, z: 2.5 };
    expect(resolve(acrossWidth, [turned])).toBe(0);
  });

  test('keeps a body inside the park edge', () => {
    const body = { x: 30, z: 40 };
    resolve(body, [], 21);
    expect(body.x).toBeCloseTo(12);
    expect(body.z).toBeCloseTo(16);
  });

  test('finds where a wall blocks the camera line', () => {
    expect(clearFraction({ x: 0, z: 10 }, { x: 0, z: -10 }, [box], 0)).toBeCloseTo(0.4);
    expect(clearFraction({ x: 0, z: 10 }, { x: 0, z: 5 }, [box], 0)).toBe(1);
    expect(clearFraction({ x: 0, z: 10 }, { x: 0, z: 20 }, [box], 0)).toBe(1);
    expect(clearFraction({ x: 9, z: 10 }, { x: 9, z: -10 }, [box], 0)).toBe(1);
  });
});

describe('lobby driving', () => {
  const places = placesFor(little);
  const world = { colliders: solidColliders(places), parkRadius: PARK_RADIUS };

  test('holding forwards never leaves the vehicle stuck, whatever it runs into', () => {
    for (let i = 0; i < 72; i += 1) {
      const car = createCar({ x: 0, z: 40, heading: (i / 72) * Math.PI * 2 });
      let travelled = 0;
      for (let step = 0; step < 60 * 20; step += 1) {
        const { x, z } = car;
        stepCar(car, 1, 0, STATS, world, silentEvents(), DT);
        if (step >= 60 * 14) travelled += Math.hypot(car.x - x, car.z - z);
        expect(Math.hypot(car.x, car.z)).toBeLessThanOrEqual(PARK_RADIUS - CAR_RADIUS + 0.01);
      }
      expect(travelled).toBeGreaterThan(10);
    }
  });

  test('a ramp throws a fast vehicle into the air and it lands again', () => {
    const [ramp] = RAMPS;
    const back = 14;
    const car = createCar({
      x: ramp.x - Math.sin(ramp.rotation) * back,
      z: ramp.z - Math.cos(ramp.rotation) * back,
      heading: ramp.rotation,
    });
    car.speed = STATS.topSpeed;
    let highest = 0;
    let landings = 0;
    for (let step = 0; step < 150; step += 1) {
      stepCar(car, 1, 0, STATS, { colliders: [], parkRadius: 500 }, silentEvents({ land: () => (landings += 1) }), DT);
      highest = Math.max(highest, car.y - groundHeight(car.x, car.z));
    }
    expect(highest).toBeGreaterThan(1);
    expect(landings).toBeGreaterThan(0);
    expect(car.y).toBe(0);
  });

  test('the trampoline bounces even a parked vehicle, and it can still drive off', () => {
    const car = createCar({ ...TRAMPOLINE, heading: 0 });
    let bounces = 0;
    const events = silentEvents({ trampoline: () => (bounces += 1) });
    for (let step = 0; step < 180; step += 1) stepCar(car, 0, 0, STATS, world, events, DT);
    expect(bounces).toBeGreaterThan(1);
    for (let step = 0; step < 180; step += 1) stepCar(car, 1, 0, STATS, world, events, DT);
    expect(Math.hypot(car.x - TRAMPOLINE.x, car.z - TRAMPOLINE.z)).toBeGreaterThan(TRAMPOLINE.radius);
  });

  test('mushrooms fling the vehicle back', () => {
    const [mushroom] = MUSHROOMS;
    const car = createCar({ x: mushroom.x, z: mushroom.z + 4, heading: Math.PI });
    car.speed = 12;
    let bounced: unknown = null;
    const events = silentEvents({ bounce: (from) => (bounced = from) });
    for (let step = 0; step < 40; step += 1) stepCar(car, 0, 0, STATS, world, events, DT);
    expect(bounced).toBe(mushroom);
    expect(car.z).toBeGreaterThan(mushroom.z + 3);
  });
});

describe('lobby places', () => {
  test('every game and the garage gets its own spot with room between them', () => {
    const base = loadStaticManifestV1();
    const many: GameManifestV1[] = Array.from({ length: 8 }, (_, i) => ({ ...base[0], id: `g${i}`, route: `/g${i}` }));
    for (const manifests of [base, many, []]) {
      const places = placesFor(middle, manifests);
      expect(places.map(({ id }) => id)).toEqual([...manifests.map(({ id }) => id), GARAGE_ID]);
      for (const a of places) {
        for (const b of places) {
          if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(18);
        }
      }
    }
  });

  test('locks follow the driver’s age and explain themselves in one short sentence', () => {
    const locks = (profile: ChildProfile | null) =>
      Object.fromEntries(placesFor(profile).map(({ id, lockLine: line }) => [id, line]));
    expect(locks(little)['mx-mini']).toBe('MX Mini opens when you’re 6!');
    expect(locks(little)['smash-yard']).toBeUndefined();
    expect(Object.values(locks(middle)).filter(Boolean)).toEqual([]);
    expect(locks(big)['critter-pop']).toBe('Critter Pop is for drivers 8 and under.');
    expect(locks(null)['mx-mini']).toBe('Pick a driver to play MX Mini.');
    expect(locks(null)[GARAGE_ID]).toBeUndefined();
    expect(lockLine(loadStaticManifestV1()[0], big).length).toBeLessThan(60);
  });

  test('the launch controller launches open places and refuses locked ones', async () => {
    const visited: string[] = [];
    const controller = new LobbyLaunchController({
      kernel: {
        navigateTo: async (route) => {
          visited.push(route);
          return { ok: true, route };
        },
      },
      hubRoute: '/lobby',
      hubSpawn: { x: 0, y: 0, z: 0 },
    });
    const targets = placesFor(little).map(toInteractionTarget);
    controller.setCabinets(targets);
    expect(controller.getActiveCabinet()).toBeNull();

    for (const target of targets) {
      controller.updatePlayerPosition(target.position);
      expect(controller.getActiveCabinet()?.id).toBe(target.id);
      expect((await controller.interact()).ok).toBe(!target.lockedReason);
    }
    expect(visited).toEqual(['/games/critter-pop', '/games/smash-yard', '/garage']);
  });

  test('the prompt is in reach when nosed right up to a landmark or lock', () => {
    for (const profile of [little, middle]) {
      const places = placesFor(profile);
      const world = { colliders: solidColliders(places), parkRadius: PARK_RADIUS };
      for (const place of places) {
        const car = createCar({ ...toInteractionTarget(place).position, heading: place.rotation + Math.PI });
        for (let step = 0; step < 50; step += 1) stepCar(car, 0.7, 0, STATS, world, silentEvents(), DT);
        const { position, interactionRadius } = toInteractionTarget(place);
        expect(Math.hypot(car.x - position.x, car.z - position.z)).toBeLessThan(interactionRadius);
      }
    }
  });
});

describe('lobby spawn', () => {
  const places = placesFor(middle);

  test('starts at the entrance without a valid last place', () => {
    expect(chooseSpawn(places, null)).toEqual(ENTRANCE_SPAWN);
    expect(chooseSpawn(places, 'gone')).toEqual(ENTRANCE_SPAWN);
    expect(chooseSpawn(placesFor(little), 'mx-mini')).toEqual(ENTRANCE_SPAWN);
  });

  test('returns in front of the last place, in reach, facing the park, with a clear view', () => {
    for (const place of places) {
      const spawn = chooseSpawn(places, place.id);
      const { position, interactionRadius } = toInteractionTarget(place);
      expect(Math.hypot(spawn.x - position.x, spawn.z - position.z)).toBeLessThan(interactionRadius);
      const ahead = { x: spawn.x + Math.sin(spawn.heading), z: spawn.z + Math.cos(spawn.heading) };
      expect(Math.hypot(ahead.x, ahead.z)).toBeLessThan(Math.hypot(spawn.x, spawn.z));
      const camera = { x: spawn.x - Math.sin(spawn.heading) * 11.5, z: spawn.z - Math.cos(spawn.heading) * 11.5 };
      expect(clearFraction(spawn, camera, buildingColliders(places), 0)).toBe(1);
      expect(resolve({ x: spawn.x, z: spawn.z }, solidColliders(places))).toBe(0);
    }
  });
});

describe('lobby toys', () => {
  const parked = () => createCar({ x: 50, z: 50, heading: 0 });

  test('a cone flies when hit, then stands up again once the vehicle has left', () => {
    const [cone] = createCones();
    const car = createCar({ x: cone.homeX, z: cone.homeZ, heading: 0 });
    expect(stepCone(cone, car, PARK_RADIUS, DT)).toBe(false);
    car.speed = 12;
    expect(stepCone(cone, car, PARK_RADIUS, DT)).toBe(true);
    for (let step = 0; step < 600; step += 1) expect(stepCone(cone, car, PARK_RADIUS, DT)).toBe(false);
    expect(cone.knocked).toBe(true);
    stepCone(cone, parked(), PARK_RADIUS, DT);
    expect(cone).toMatchObject({ knocked: false, x: cone.homeX, z: cone.homeZ, tilt: 0 });
  });

  test('balls roll away from a hit, stay in the park and come to rest', () => {
    for (const ball of createBalls()) {
      const car = createCar({ x: ball.x, z: ball.z - ball.radius - 1, heading: 0 });
      car.speed = 18;
      expect(stepBall(ball, car, [], PARK_RADIUS, DT)).toBe(true);
      expect(ball.vz).toBeGreaterThan(10);
      for (let step = 0; step < 900; step += 1) stepBall(ball, parked(), [], PARK_RADIUS, DT);
      expect(Math.hypot(ball.x, ball.z)).toBeLessThanOrEqual(PARK_RADIUS);
      expect(Math.hypot(ball.vx, ball.vz)).toBeLessThan(0.1);
    }
  });

  test('a balloon pops once and refills later, but never on top of the vehicle', () => {
    const balloon = createBalloons()[0];
    const car = createCar({ x: balloon.x, z: balloon.z, heading: 0 });
    expect(stepBalloon(balloon, car, DT)).toBe(true);
    for (let step = 0; step < 60 * 20; step += 1) expect(stepBalloon(balloon, car, DT)).toBe(false);
    stepBalloon(balloon, parked(), DT);
    expect(balloon.popped).toBe(false);
  });

  test('high balloons need a jump', () => {
    const balloon = createBalloons().find(({ y }) => y > 4)!;
    const car = createCar({ x: balloon.x, z: balloon.z, heading: 0 });
    expect(stepBalloon(balloon, car, DT)).toBe(false);
    car.y = 3;
    expect(stepBalloon(balloon, car, DT)).toBe(true);
  });
});
