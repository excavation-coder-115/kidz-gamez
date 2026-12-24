import { describe, expect, test } from 'bun:test';

import type { VehicleGraphNodeV1, VehicleGraphV1, VehicleValidationResult } from '../src/contracts/arcade';
import { BuilderSceneModel } from '../src/builder-scene';
import { GarageStore } from '../src/garage-store';
import { ParentGateChallenge } from '../src/parent-gate';
import { InMemoryStorage, ProfileStore } from '../src/profile-store';
import { validateVehicleGraph } from '../src/vehicle-validator';

function withParentReady(storage = new InMemoryStorage()): ProfileStore {
  const gate = new ParentGateChallenge();
  const store = new ProfileStore(storage, gate);
  const challenge = gate.createChallenge();
  expect(gate.verifyAnswer(challenge, challenge.answer)).toBeTrue();
  return store;
}

function node(id: string, moduleId: string, parentId?: string, socketId?: string): VehicleGraphNodeV1 {
  const transform = { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
  return { id, moduleId, parentId, socketId, transform };
}

function build(...parts: VehicleGraphNodeV1[]): VehicleGraphV1 {
  return { schemaVersion: 1, classId: 'speedster', nodes: [node('root', 'chassis-core'), ...parts] };
}

function placements({ output }: VehicleValidationResult): Record<string, string> {
  return Object.fromEntries(output.nodes.slice(1).map((entry) => [entry.socketId, entry.moduleId]));
}

describe('T07 vehicle validator and repair pipeline', () => {
  test('missing required core module is auto-fixed', () => {
    const result = validateVehicleGraph({
      schemaVersion: 1,
      classId: 'speedster',
      nodes: [
        {
          id: 'wheel-1',
          moduleId: 'wheel-standard',
          transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
        },
      ],
    });

    expect(result.valid).toBeTrue();
    expect(result.repaired).toBeTrue();
    expect(result.warnings.some((entry) => entry.includes('Inserted required core module'))).toBeTrue();
    expect(result.output.nodes[0].moduleId).toBe('chassis-core');
  });

  test('invalid parent references are repaired predictably when possible', () => {
    const result = validateVehicleGraph({
      schemaVersion: 1,
      classId: 'speedster',
      nodes: [
        {
          id: 'root',
          moduleId: 'chassis-core',
          transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
        },
        {
          id: 'wheel-1',
          moduleId: 'wheel-standard',
          parentId: 'missing-parent',
          socketId: 'wheel-left',
          transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
        },
      ],
    });

    expect(result.valid).toBeTrue();
    expect(result.errors).toHaveLength(0);
    const repairedWheel = result.output.nodes.find((node) => node.id === 'wheel-1');
    expect(repairedWheel?.parentId).toBe('root');
    expect(repairedWheel?.socketId).toBe('wheel-left');
  });

  test('unrecoverable parent references fail with clear errors', () => {
    const result = validateVehicleGraph({
      schemaVersion: 1,
      classId: 'speedster',
      nodes: [
        {
          id: 'root',
          moduleId: 'chassis-core',
          transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
        },
        {
          id: 'wheel-1',
          moduleId: 'wheel-standard',
          parentId: 'missing-parent',
          socketId: 'not-a-socket',
          transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
        },
      ],
    });

    expect(result.valid).toBeFalse();
    expect(result.errors.some((entry) => entry.includes('could not be repaired'))).toBeTrue();
  });

  test('repair output is deterministic for same input', () => {
    const invalid = {
      schemaVersion: 1 as const,
      classId: 'glider',
      nodes: [
        {
          id: 'wing-1',
          moduleId: 'wing-mini',
          parentId: 'ghost',
          socketId: 'top-mount',
          transform: { tx: NaN, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 1, sz: 1 },
        },
      ],
    };

    const first = validateVehicleGraph(invalid);
    const second = validateVehicleGraph(invalid);

    expect(first.output).toEqual(second.output);
    expect(first.warnings).toEqual(second.warnings);
  });

  test('builder-exported graphs validate before garage save', () => {
    const storage = new InMemoryStorage();
    const profiles = withParentReady(storage);
    const create = profiles.createProfile({ name: 'Rio', ageBandId: 'age-9-12' });
    expect(create.ok).toBeTrue();

    const builder = new BuilderSceneModel({ classId: 'speedster' });
    const root = builder.addModule({ moduleId: 'chassis-core' });
    expect(root.ok).toBeTrue();
    if (!root.ok) {
      return;
    }

    const addWheel = builder.addModule({
      moduleId: 'wheel-standard',
      parentId: root.node.id,
      socketId: 'wheel-left',
    });
    expect(addWheel.ok).toBeTrue();

    const exported = builder.exportGraph();
    const validation = validateVehicleGraph(exported);
    expect(validation.valid).toBeTrue();

    const garage = new GarageStore(storage, profiles);
    const save = garage.saveVehicle({ name: 'Rio Rider', graph: exported });
    expect(save.ok).toBeTrue();
  });

  test('garage save rejects unrecoverable graph validation errors', () => {
    const storage = new InMemoryStorage();
    const profiles = withParentReady(storage);
    const create = profiles.createProfile({ name: 'Pax', ageBandId: 'age-9-12' });
    expect(create.ok).toBeTrue();

    const garage = new GarageStore(storage, profiles);
    const save = garage.saveVehicle({
      name: 'Broken Ride',
      graph: {
        schemaVersion: 1,
        classId: 'speedster',
        nodes: [
          {
            id: 'wheel-1',
            moduleId: 'wheel-standard',
            parentId: 'ghost',
            socketId: 'nope',
            transform: { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
          },
        ],
      },
    });

    expect(save.ok).toBeFalse();
    if (!save.ok) {
      expect(save.error).toContain('Validation failed');
    }
  });

  test('parts of unknown type are removed', () => {
    const result = validateVehicleGraph(build(node('jet', 'jetpack', 'root', 'top-mount')));
    expect(result.valid && result.repaired).toBeTrue();
    expect(placements(result)).toEqual({});
  });

  test('duplicate ids are renamed so no part is lost', () => {
    const result = validateVehicleGraph(
      build(node('w', 'wheel-standard', 'root', 'wheel-left'), node('w', 'wheel-star', 'root', 'wheel-right')),
    );
    expect(result.valid && result.repaired).toBeTrue();
    expect(placements(result)).toEqual({ 'wheel-left': 'wheel-standard', 'wheel-right': 'wheel-star' });
    expect(new Set(result.output.nodes.map((entry) => entry.id)).size).toBe(3);
  });

  test('parent loops are broken and the parts land on the chassis', () => {
    const result = validateVehicleGraph(
      build(
        node('a', 'wheel-standard', 'b', 'wheel-left'),
        node('b', 'wheel-standard', 'a', 'wheel-right'),
        node('self', 'topper-flag', 'self', 'top-mount'),
      ),
    );
    expect(result.valid && result.repaired).toBeTrue();
    expect(result.output.nodes.slice(1).every((entry) => entry.parentId === 'root')).toBeTrue();
    expect(placements(result)).toEqual({
      'wheel-left': 'wheel-standard',
      'wheel-right': 'wheel-standard',
      'top-mount': 'topper-flag',
    });
  });

  test('parts in a missing, taken or wrong socket move to one that fits', () => {
    const result = validateVehicleGraph(
      build(
        node('nowhere', 'bumper-plow', 'root', 'side-mount'),
        node('wrong', 'engine-v1', 'root', 'top-mount'),
        node('first', 'wheel-star', 'root', 'wheel-left'),
        node('second', 'wheel-star', 'root', 'wheel-left'),
      ),
    );
    expect(result.valid).toBeTrue();
    expect(result.warnings).toHaveLength(3);
    expect(placements(result)).toEqual({
      'front-mount': 'bumper-plow',
      'rear-mount': 'engine-v1',
      'wheel-left': 'wheel-star',
      'wheel-right': 'wheel-star',
    });
  });

  test('a part with no free socket is removed, and well-placed parts win over strays', () => {
    const result = validateVehicleGraph(
      build(node('stray', 'bumper-plow', 'root', 'side-mount'), node('good', 'bumper-horns', 'root', 'front-mount')),
    );
    expect(result.valid && result.repaired).toBeTrue();
    expect(placements(result)).toEqual({ 'front-mount': 'bumper-horns' });
  });

  test('a second chassis is removed', () => {
    const result = validateVehicleGraph(build(node('root-2', 'chassis-core')));
    expect(result.valid && result.repaired).toBeTrue();
    expect(result.output.nodes.map((entry) => entry.id)).toEqual(['root']);
  });

  test('unknown paint and malformed cosmetics are dropped', () => {
    const paint = (cosmetics: unknown) => validateVehicleGraph({ ...build(), cosmetics });
    expect(paint({ paintId: 'paint-teal' })).toMatchObject({ repaired: false, output: { cosmetics: { paintId: 'paint-teal' } } });
    expect(paint({ paintId: 'paint-invisible' })).toMatchObject({ valid: true, repaired: true });
    expect(paint({ paintId: 'paint-invisible' }).output.cosmetics?.paintId).toBeUndefined();
    expect(paint('red').output.cosmetics).toEqual({});
  });

  test('a repaired graph needs no second repair and the input is untouched', () => {
    const input = build(node('w', 'wheel-star', 'w', 'nope'), node('w', 'jetpack'), node('root', 'topper-flag', 'root', 'top-mount'));
    const before = structuredClone(input);
    const first = validateVehicleGraph(input);
    expect(validateVehicleGraph(first.output)).toMatchObject({ valid: true, repaired: false, output: first.output });
    expect(input).toEqual(before);
  });
});
