import { describe, expect, test } from 'bun:test';

import type { ChildProfile } from '../src/contracts/arcade';
import { driveStep, type DriverState } from '../src/engine/driving';
import { VEHICLE_CLASS_REGISTRY } from '../src/garage-store';
import { loadStaticManifestV1, type ManifestLoadIssue } from '../src/manifest-loader';
import { canLaunchForProfile } from '../src/age-policy';
import { InMemoryStorage, PROFILE_AGE_BANDS } from '../src/profile-store';
import { COINS_PER_STAR, ProgressStore } from '../src/progress-store';
import { vehicleStats } from '../src/vehicle-stats';
import { validateVehicleGraph } from '../src/vehicle-validator';

function makeProgress(storage = new InMemoryStorage()) {
  const active: { profile: ChildProfile | null } = { profile: child('kid-1') };
  const store = new ProgressStore(storage, { getActiveProfile: () => active.profile });
  return { store, storage, active };
}

function child(id: string): ChildProfile {
  return { id, name: id, ageBand: { min: 6, max: 8 } };
}

describe('T11 progress store', () => {
  test('awards pickups plus a star bonus and keeps the best result', () => {
    const { store } = makeProgress();

    const first = store.recordResult('mx-mini', { score: 500, stars: 3, coins: 7 });
    const second = store.recordResult('mx-mini', { score: 200, stars: 1, coins: 0 });

    expect(first).toEqual({ coinsAwarded: 7 + 3 * COINS_PER_STAR, totalCoins: 37, isBestScore: true });
    expect(second.isBestScore).toBeFalse();
    expect(store.getGameProgress('mx-mini')).toEqual({ bestScore: 500, bestStars: 3, plays: 2 });
  });

  test('purchases spend coins once and refuse when short', () => {
    const { store } = makeProgress();
    store.recordResult('mx-mini', { score: 1, stars: 3, coins: 0 });

    expect(store.purchase('topper-crown', 150)).toEqual({ ok: false, error: 'You need 120 more coins.' });
    expect(store.purchase('paint-plum', 30)).toEqual({ ok: true, coins: 0 });
    expect(store.purchase('paint-plum', 30)).toEqual({ ok: true, coins: 0 });
    expect(store.isUnlocked('paint-plum')).toBeTrue();
  });

  test('progress is separate per profile and survives a reload', () => {
    const { store, storage, active } = makeProgress();
    store.recordResult('critter-pop', { score: 10, stars: 2, coins: 0 });

    active.profile = child('kid-2');
    expect(store.getCoins()).toBe(0);

    const reloaded = makeProgress(storage).store;
    expect(reloaded.getCoins()).toBe(20);
    expect(reloaded.getTotalStars()).toBe(2);
  });

  test('corrupt saved progress starts fresh', () => {
    const storage = new InMemoryStorage();
    storage.setItem('kidz-gamez.progress.v1', '{"profiles":{"kid-1":{"coins":"lots","games":null}}}');
    expect(makeProgress(storage).store.getCoins()).toBe(0);

    storage.setItem('kidz-gamez.progress.v1', 'not json');
    expect(makeProgress(storage).store.getCoins()).toBe(0);
  });
});

describe('T11 catalog', () => {
  test('every shipped manifest is valid', () => {
    const issues: ManifestLoadIssue[] = [];
    const manifests = loadStaticManifestV1({ reportIssue: (issue) => issues.push(issue) });
    expect(issues).toEqual([]);
    expect(manifests).toHaveLength(3);
  });

  test('every age band has at least two games to play', () => {
    for (const ageBand of Object.values(PROFILE_AGE_BANDS)) {
      const open = loadStaticManifestV1().filter(
        (manifest) => canLaunchForProfile(manifest, { id: 'x', name: 'x', ageBand }).allowed,
      );
      expect(open.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('T11 vehicles', () => {
  test('starter vehicles are complete and need no repair', () => {
    for (const { defaultGraph } of VEHICLE_CLASS_REGISTRY) {
      const result = validateVehicleGraph(defaultGraph);
      expect(result.valid && !result.repaired).toBeTrue();
      expect(defaultGraph.nodes.filter((node) => node.moduleId === 'wheel-standard')).toHaveLength(4);
    }
  });

  test('parts change how a vehicle drives', () => {
    const base = VEHICLE_CLASS_REGISTRY[0].defaultGraph;
    const rocket = {
      ...base,
      nodes: base.nodes.map((node) => (node.moduleId === 'engine-v1' ? { ...node, moduleId: 'engine-rocket' } : node)),
    };
    expect(vehicleStats(rocket).topSpeed).toBeGreaterThan(vehicleStats(base).topSpeed);
  });

  test('driving reaches but never exceeds top speed, and right steer turns right', () => {
    const stats = vehicleStats(VEHICLE_CLASS_REGISTRY[0].defaultGraph);
    const state: DriverState = { x: 0, z: 0, heading: 0, speed: 0 };
    for (let i = 0; i < 180; i += 1) driveStep(state, 1, 0, stats, 1 / 60);
    expect(state.speed).toBeCloseTo(stats.topSpeed);
    expect(state.z).toBeGreaterThan(20);

    for (let i = 0; i < 20; i += 1) driveStep(state, 1, 1, stats, 1 / 60);
    // Facing +Z, the driver's right is -X.
    expect(state.x).toBeLessThan(0);
  });
});
