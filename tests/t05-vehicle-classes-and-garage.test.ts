import { describe, expect, test } from 'bun:test';

import type { VehicleGraphV1 } from '../src/contracts/arcade';
import { ParentGateChallenge } from '../src/parent-gate';
import { GarageStore, VEHICLE_CLASS_REGISTRY } from '../src/garage-store';
import { InMemoryStorage, ProfileStore } from '../src/profile-store';

function withParentReady(storage = new InMemoryStorage()): ProfileStore {
  const gate = new ParentGateChallenge();
  const store = new ProfileStore(storage, gate);
  const challenge = gate.createChallenge();
  expect(gate.verifyAnswer(challenge, challenge.answer)).toBeTrue();
  return store;
}

function makeGraph(classId = 'speedster'): VehicleGraphV1 {
  return {
    schemaVersion: 1,
    classId,
    nodes: [],
  };
}

function makeGarage() {
  const storage = new InMemoryStorage();
  const profileStore = withParentReady(storage);
  const created = profileStore.createProfile({ name: 'Remy', ageBandId: 'age-6-8' });
  const events: string[] = [];
  const garage = new GarageStore(storage, profileStore, { emit: (type) => void events.push(type) });
  return { garage, storage, profileStore, events, profileId: created.ok ? created.profile.id : '' };
}

describe('T05 vehicle classes and garage persistence', () => {
  test('persistence keying isolates vehicles across child profiles', () => {
    const storage = new InMemoryStorage();

    const profileStore = withParentReady(storage);
    const aria = profileStore.createProfile({ name: 'Aria', ageBandId: 'age-6-8' });
    expect(aria.ok).toBeTrue();

    const garage = new GarageStore(storage, profileStore);
    const firstSave = garage.saveVehicle({ name: 'Aria Racer', graph: makeGraph('speedster') });
    expect(firstSave.ok).toBeTrue();

    const zeke = profileStore.createProfile({ name: 'Zeke', ageBandId: 'age-9-12' });
    expect(zeke.ok).toBeTrue();

    const secondSave = garage.saveVehicle({ name: 'Zeke Tank', graph: makeGraph('hauler') });
    expect(secondSave.ok).toBeTrue();

    const zekeGarage = garage.getGarageEntries();
    expect(zekeGarage).toHaveLength(1);
    expect(zekeGarage[0].name).toBe('Zeke Tank');

    const ariaId = aria.ok ? aria.profile.id : '';
    expect(profileStore.selectProfile(ariaId).ok).toBeTrue();

    const ariaGarage = garage.getGarageEntries();
    expect(ariaGarage).toHaveLength(1);
    expect(ariaGarage[0].name).toBe('Aria Racer');
  });

  test('fallback logic recovers when active vehicle is missing or corrupted', () => {
    const storage = new InMemoryStorage();
    const profileStore = withParentReady(storage);
    const create = profileStore.createProfile({ name: 'Luna', ageBandId: 'age-9-12' });
    expect(create.ok).toBeTrue();

    const lunaId = create.ok ? create.profile.id : '';

    storage.setItem(
      'kidz-gamez.garage.v1',
      JSON.stringify({
        profiles: {
          [lunaId]: {
            entries: [{ id: 'build-1', name: 'Luna Custom', graph: makeGraph('speedster') }],
            activeVehicleId: 'missing-build',
          },
        },
      }),
    );

    const garageFromCorruptActive = new GarageStore(storage, profileStore);
    expect(garageFromCorruptActive.getActiveVehicle()?.id).toBe('build-1');

    storage.setItem(
      'kidz-gamez.garage.v1',
      JSON.stringify({
        profiles: {
          [lunaId]: {
            entries: [],
            activeVehicleId: 'still-missing',
          },
        },
      }),
    );

    const garageFromMissingData = new GarageStore(storage, profileStore);
    const fallback = garageFromMissingData.getActiveVehicle();
    expect(fallback).not.toBeNull();
    expect(fallback?.classId).toBe(VEHICLE_CLASS_REGISTRY[0].id);
  });

  test('save two vehicles, switch active, reload, and restore active vehicle', () => {
    const storage = new InMemoryStorage();
    const profileStore1 = withParentReady(storage);
    const create = profileStore1.createProfile({ name: 'Nova', ageBandId: 'age-6-8' });
    expect(create.ok).toBeTrue();

    const garage1 = new GarageStore(storage, profileStore1);

    const saveA = garage1.saveVehicle({ name: 'Nova Drift', graph: makeGraph('speedster') });
    expect(saveA.ok).toBeTrue();

    const saveB = garage1.saveVehicle({ name: 'Nova Cargo', graph: makeGraph('hauler') });
    expect(saveB.ok).toBeTrue();

    const activeTargetId = saveA.ok ? saveA.vehicle.id : '';
    expect(garage1.selectVehicle(activeTargetId).ok).toBeTrue();

    const profileStore2 = withParentReady(storage);
    const garage2 = new GarageStore(storage, profileStore2);

    expect(garage2.getGarageEntries()).toHaveLength(2);
    expect(garage2.getActiveVehicle()?.id).toBe(activeTargetId);
  });

  test('profile swap updates available garage entries correctly', () => {
    const storage = new InMemoryStorage();
    const profileStore = withParentReady(storage);

    const milo = profileStore.createProfile({ name: 'Milo', ageBandId: 'age-3-5' });
    const ivy = profileStore.createProfile({ name: 'Ivy', ageBandId: 'age-6-8' });
    expect(milo.ok).toBeTrue();
    expect(ivy.ok).toBeTrue();

    const garage = new GarageStore(storage, profileStore);

    expect(garage.saveVehicle({ name: 'Ivy Wing', graph: makeGraph('glider') }).ok).toBeTrue();

    const miloId = milo.ok ? milo.profile.id : '';
    expect(profileStore.selectProfile(miloId).ok).toBeTrue();

    expect(garage.getGarageEntries()).toEqual([]);

    expect(garage.saveVehicle({ name: 'Milo Mini', graph: makeGraph('speedster') }).ok).toBeTrue();
    expect(garage.getGarageEntries().map((entry) => entry.name)).toEqual(['Milo Mini']);

    const ivyId = ivy.ok ? ivy.profile.id : '';
    expect(profileStore.selectProfile(ivyId).ok).toBeTrue();

    expect(garage.getGarageEntries().map((entry) => entry.name)).toEqual(['Ivy Wing']);
  });

  test('updating a vehicle changes only what was given and survives a reload', () => {
    const { garage, storage, profileStore, events } = makeGarage();
    const saved = garage.saveVehicle({ name: 'First', graph: makeGraph('speedster') });
    const other = garage.saveVehicle({ name: 'Second', graph: makeGraph('glider') });
    const id = saved.ok ? saved.vehicle.id : '';
    events.length = 0;

    expect(garage.updateVehicle(id, { name: '  Turbo Taco ' }).ok).toBeTrue();
    expect(events).toEqual([]);
    const painted = { ...VEHICLE_CLASS_REGISTRY[1].defaultGraph, cosmetics: { paintId: 'paint-teal' } };
    expect(garage.updateVehicle(id, { graph: painted }).ok).toBeTrue();
    expect(events).toEqual(['vehicle_saved']);

    const [first, second] = new GarageStore(storage, profileStore).getGarageEntries();
    expect(first).toEqual({ id, name: 'Turbo Taco', classId: 'hauler', graph: painted });
    expect(second.name).toBe('Second');
    expect(garage.getActiveVehicle()?.id).toBe(other.ok ? other.vehicle.id : '');
  });

  test('a refused update leaves the saved vehicle alone', () => {
    const { garage } = makeGarage();
    const saved = garage.saveVehicle({ name: 'Keeper', graph: makeGraph() });
    const id = saved.ok ? saved.vehicle.id : '';
    const before = structuredClone(garage.getGarageEntries());

    expect(garage.updateVehicle(id, { name: ' x ' }).ok).toBeFalse();
    const wheel = VEHICLE_CLASS_REGISTRY[0].defaultGraph.nodes[1];
    const broken = { ...makeGraph(), nodes: [{ ...wheel, parentId: 'ghost', socketId: 'nope' }] };
    expect(garage.updateVehicle(id, { name: 'Fine', graph: broken }).ok).toBeFalse();
    expect(garage.updateVehicle('nobody', { name: 'Fine' }).ok).toBeFalse();
    expect(garage.getGarageEntries()).toEqual(before);
  });

  test('older and damaged saves come back with wheels', () => {
    const { storage, profileStore, profileId } = makeGarage();
    const [root, wheel, , , , engine] = VEHICLE_CLASS_REGISTRY[0].defaultGraph.nodes;
    const cosmetics = { paintId: 'paint-teal' };
    const entries = [
      { id: 'empty', name: 'Empty', classId: 'hauler', graph: { ...makeGraph('hauler'), cosmetics } },
      { id: 'bare', name: 'Bare', classId: 'glider', graph: { ...makeGraph('glider'), nodes: [root] } },
      { id: 'one-wheel', graph: { ...makeGraph(), nodes: [root, { ...wheel, moduleId: 'wheel-star' }] } },
      { id: 'lost-part', name: 'Lost', graph: { ...makeGraph(), nodes: [root, engine, { ...wheel, parentId: 'x', socketId: 'y' }] } },
      { id: 'no-graph', name: 'Gone' },
    ];
    const state = { profiles: { [profileId]: { entries, activeVehicleId: 'bare' } } };
    storage.setItem('kidz-gamez.garage.v1', JSON.stringify(state));

    const garage = new GarageStore(storage, profileStore);
    const loaded = garage.getGarageEntries();

    expect(loaded.map((entry) => entry.id)).toEqual(entries.map((entry) => entry.id));
    for (const { graph } of loaded) {
      expect(graph.nodes.filter((node) => node.moduleId.startsWith('wheel-'))).toHaveLength(4);
    }
    expect(loaded[0].graph).toMatchObject({ classId: 'hauler', cosmetics });
    expect(loaded[2].graph.nodes.filter((node) => node.moduleId === 'wheel-star')).toHaveLength(4);
    expect(loaded[2].name.length).toBeGreaterThan(1);
    expect(loaded[3].graph.nodes.some((node) => node.moduleId === 'engine-v1')).toBeTrue();
    expect(garage.getActiveVehicle()?.id).toBe('bare');
  });

  test('editing a starter vehicle never touches the shared class default', () => {
    const { garage } = makeGarage();
    const starter = garage.getActiveVehicle();
    expect(starter?.graph).toEqual(VEHICLE_CLASS_REGISTRY[0].defaultGraph);
    expect(starter?.graph.nodes[0]).not.toBe(VEHICLE_CLASS_REGISTRY[0].defaultGraph.nodes[0]);
  });
});
