import { describe, expect, test } from 'bun:test';

import { BUILDER_MODULES } from '../src/builder-scene';
import type { VehicleGraphV1 } from '../src/contracts/arcade';
import { VEHICLE_CLASS_REGISTRY } from '../src/garage-store';
import {
  applyChoice,
  currentPaint,
  funName,
  isFitted,
  keepOwned,
  ownsChoice,
  PART_SLOTS,
  partInSlot,
  partsForSlot,
  priceOf,
  slotForSocket,
  statBars,
  type Choice,
} from '../src/garage/rules';
import { VEHICLE_PAINTS } from '../src/vehicle-paints';
import { vehicleStats } from '../src/vehicle-stats';
import { validateVehicleGraph } from '../src/vehicle-validator';

const starter = VEHICLE_CLASS_REGISTRY[0].defaultGraph;
const nothingUnlocked = () => false;
const unlocked = (...ids: string[]) => (id: string) => ids.includes(id);

function fit(graph: VehicleGraphV1, ...choices: Choice[]): VehicleGraphV1 {
  return choices.reduce(applyChoice, graph);
}

const crown: Choice = { kind: 'part', slotId: 'top', moduleId: 'topper-crown' };
const flag: Choice = { kind: 'part', slotId: 'top', moduleId: 'topper-flag' };
const monster: Choice = { kind: 'part', slotId: 'wheels', moduleId: 'wheel-monster' };
const star: Choice = { kind: 'part', slotId: 'wheels', moduleId: 'wheel-star' };
const plum: Choice = { kind: 'paint', paintId: 'paint-plum' };

describe('T13 garage catalogue', () => {
  test('every part fits one or more slots and every slot has a free or empty option', () => {
    const offered = new Set(PART_SLOTS.flatMap((slot) => partsForSlot(slot.id).map((part) => part.id)));
    const parts = BUILDER_MODULES.filter((module) => !module.rootAllowed).map((module) => module.id);
    expect([...offered].sort()).toEqual([...parts].sort());
    for (const slot of PART_SLOTS) {
      expect(slot.canBeEmpty || partsForSlot(slot.id).some((part) => part.cost === 0)).toBeTrue();
    }
  });

  test('every chassis socket belongs to exactly one slot', () => {
    for (const socket of BUILDER_MODULES[0].sockets) {
      expect(PART_SLOTS.filter((slot) => slot.socketIds.includes(socket.id))).toHaveLength(1);
    }
    expect(slotForSocket(undefined)).toBeUndefined();
  });
});

describe('T13 choices', () => {
  test('wheels change as a set of four and cannot be removed', () => {
    const graph = fit(starter, monster);
    expect(graph.nodes.filter((node) => node.moduleId === 'wheel-monster')).toHaveLength(4);
    expect(graph.nodes.some((node) => node.moduleId === 'wheel-standard')).toBeFalse();

    expect(applyChoice(graph, { kind: 'part', slotId: 'wheels', moduleId: null })).toEqual(graph);
  });

  test('optional mounts can be filled, swapped and emptied', () => {
    const swapped = fit(starter, flag, crown);
    expect(partInSlot(swapped, 'top')).toBe('topper-crown');
    expect(swapped.nodes).toHaveLength(starter.nodes.length + 1);

    const emptied = applyChoice(swapped, { kind: 'part', slotId: 'top', moduleId: null });
    expect(partInSlot(emptied, 'top')).toBeNull();
    expect(isFitted(emptied, { kind: 'part', slotId: 'top', moduleId: null })).toBeTrue();
  });

  test('changing the vehicle type keeps its parts and paint', () => {
    const graph = fit(starter, monster, plum, { kind: 'class', classId: 'hauler' });
    expect(graph.classId).toBe('hauler');
    expect(partInSlot(graph, 'wheels')).toBe('wheel-monster');
    expect(currentPaint(graph)).toBe('paint-plum');
  });

  test('choices never change the graph they start from and always give a valid build', () => {
    const before = structuredClone(starter);
    for (const slot of PART_SLOTS) {
      for (const part of partsForSlot(slot.id)) {
        const result = validateVehicleGraph(
          applyChoice(starter, { kind: 'part', slotId: slot.id, moduleId: part.id }),
        );
        expect(result.valid && !result.repaired).toBeTrue();
      }
    }
    expect(starter).toEqual(before);
  });

  test('a part that does not fit the slot is refused', () => {
    expect(applyChoice(starter, { kind: 'part', slotId: 'front', moduleId: 'topper-crown' })).toEqual(starter);
  });
});

describe('T13 ownership', () => {
  test('free items are owned by everyone and paid ones need unlocking', () => {
    expect(ownsChoice(flag, nothingUnlocked)).toBeTrue();
    expect(ownsChoice({ kind: 'part', slotId: 'top', moduleId: null }, nothingUnlocked)).toBeTrue();
    expect(ownsChoice(crown, nothingUnlocked)).toBeFalse();
    expect(ownsChoice(crown, unlocked('topper-crown'))).toBeTrue();
    expect(priceOf(crown)).toMatchObject({ id: 'topper-crown', cost: 150 });
    expect(priceOf({ kind: 'class', classId: 'glider' })).toBeNull();
  });

  test('unowned parts and paint go back to the saved ones', () => {
    const isUnlocked = unlocked('wheel-star');
    const saved = fit(starter, flag, star, { kind: 'paint', paintId: 'paint-teal' });

    const kept = keepOwned(fit(saved, crown, monster, plum), saved, isUnlocked);

    expect(partInSlot(kept, 'top')).toBe('topper-flag');
    expect(kept.nodes.filter((node) => node.moduleId === 'wheel-star')).toHaveLength(4);
    expect(currentPaint(kept)).toBe('paint-teal');
  });

  test('when even the saved vehicle holds unowned parts, free ones take over', () => {
    const cheated = fit(starter, crown, monster, plum);

    const kept = keepOwned(cheated, cheated, nothingUnlocked);

    expect(partInSlot(kept, 'top')).toBeNull();
    expect(kept.nodes.filter((node) => node.moduleId === 'wheel-standard')).toHaveLength(4);
    expect(currentPaint(kept)).toBe(VEHICLE_PAINTS[0].id);
  });

  test('owned changes pass through untouched', () => {
    const next = fit(starter, crown, plum);
    expect(keepOwned(next, starter, unlocked('topper-crown', 'paint-plum'))).toEqual(next);
  });
});

describe('T13 stat bars and names', () => {
  test('bars stay inside their track for the weakest and strongest builds', () => {
    for (const { defaultGraph } of VEHICLE_CLASS_REGISTRY) {
      for (const wheels of partsForSlot('wheels')) {
        for (const back of partsForSlot('back')) {
          for (const top of partsForSlot('top')) {
            const graph = fit(
              defaultGraph,
              { kind: 'part', slotId: 'wheels', moduleId: wheels.id },
              { kind: 'part', slotId: 'back', moduleId: back.id },
              { kind: 'part', slotId: 'top', moduleId: top.id },
              { kind: 'part', slotId: 'front', moduleId: 'bumper-horns' },
            );
            for (const bar of statBars(vehicleStats(graph))) {
              expect(bar.value).toBeGreaterThan(0);
              expect(bar.value).toBeLessThan(1);
            }
          }
        }
      }
    }
  });

  test('the rocket fills the speed bar and monster wheels fill the smash bar', () => {
    const value = (graph: VehicleGraphV1, id: string) =>
      statBars(vehicleStats(graph)).find((bar) => bar.id === id)?.value ?? 0;
    const rocket = fit(starter, { kind: 'part', slotId: 'back', moduleId: 'engine-rocket' });
    expect(value(rocket, 'speed') - value(starter, 'speed')).toBeGreaterThan(0.1);
    expect(value(fit(starter, monster), 'smash') - value(starter, 'smash')).toBeGreaterThan(0.1);
  });

  test('generated names are fresh, and still work when every one is taken', () => {
    const taken: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      const name = funName(() => 0.42, taken);
      expect(taken).not.toContain(name);
      taken.push(name);
    }
    expect(funName(() => 0.999, taken).length).toBeGreaterThan(2);
  });
});
