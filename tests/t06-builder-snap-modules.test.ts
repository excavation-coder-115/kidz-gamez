import { describe, expect, test } from 'bun:test';

import { ParentGateChallenge } from '../src/parent-gate';
import { GarageStore, VEHICLE_CLASS_REGISTRY } from '../src/garage-store';
import { BuilderSceneModel, BUILDER_MODULES } from '../src/builder-scene';
import { InMemoryStorage, ProfileStore } from '../src/profile-store';

function withParentReady(storage = new InMemoryStorage()): ProfileStore {
  const gate = new ParentGateChallenge();
  const store = new ProfileStore(storage, gate);
  const challenge = gate.createChallenge();
  expect(gate.verifyAnswer(challenge, challenge.answer)).toBeTrue();
  return store;
}

describe('T06 builder scene with snap modules', () => {
  test('socket placement rejects incompatible module/socket pairs', () => {
    const builder = new BuilderSceneModel({ classId: 'speedster' });
    const root = builder.addModule({ moduleId: 'chassis-core' });
    expect(root.ok).toBeTrue();

    const rootId = root.ok ? root.node.id : '';
    const badPlacement = builder.addModule({
      moduleId: 'engine-v1',
      parentId: rootId,
      socketId: 'wheel-left',
    });

    expect(badPlacement.ok).toBeFalse();
    if (!badPlacement.ok) {
      expect(badPlacement.error).toContain('incompatible');
    }

    const goodPlacement = builder.addModule({
      moduleId: 'wheel-standard',
      parentId: rootId,
      socketId: 'wheel-left',
    });
    expect(goodPlacement.ok).toBeTrue();
  });

  test('part cap enforcement blocks placement at 61st node', () => {
    const builder = new BuilderSceneModel({ classId: 'hauler' });

    for (let i = 0; i < 60; i += 1) {
      const add = builder.addModule({ moduleId: 'chassis-core' });
      expect(add.ok).toBeTrue();
    }

    const blocked = builder.addModule({ moduleId: 'chassis-core' });
    expect(blocked.ok).toBeFalse();
    if (!blocked.ok) {
      expect(blocked.error).toContain('60');
    }
  });

  test('edit flow (add/remove/rotate) produces stable graph output', () => {
    const builder = new BuilderSceneModel({ classId: 'glider' });

    const root = builder.addModule({ moduleId: 'chassis-core' });
    expect(root.ok).toBeTrue();
    const rootId = root.ok ? root.node.id : '';

    const wheel = builder.addModule({
      moduleId: 'wheel-standard',
      parentId: rootId,
      socketId: 'wheel-left',
      transform: { tx: -1.2, ty: -0.6, tz: 0.8 },
    });
    expect(wheel.ok).toBeTrue();

    const engine = builder.addModule({
      moduleId: 'engine-v1',
      parentId: rootId,
      socketId: 'rear-mount',
      transform: { tx: 0, ty: 0.4, tz: -1 },
    });
    expect(engine.ok).toBeTrue();

    const wheelId = wheel.ok ? wheel.node.id : '';
    const rotate = builder.rotateModule(wheelId, { rz: 90 });
    expect(rotate.ok).toBeTrue();

    const engineId = engine.ok ? engine.node.id : '';
    const remove = builder.removeModule(engineId);
    expect(remove.ok).toBeTrue();

    const exported = builder.exportGraph();
    expect(exported.classId).toBe('glider');
    expect(exported.nodes).toHaveLength(2);
    expect(exported.nodes.map((node) => node.id)).toEqual(['node_1', 'node_2']);
    expect(exported.nodes[1].transform.rz).toBe(90);

    for (const node of exported.nodes) {
      expect(typeof node.transform.tx).toBe('number');
      expect(typeof node.transform.ty).toBe('number');
      expect(typeof node.transform.tz).toBe('number');
      expect(typeof node.transform.rx).toBe('number');
      expect(typeof node.transform.ry).toBe('number');
      expect(typeof node.transform.rz).toBe('number');
      expect(typeof node.transform.sx).toBe('number');
      expect(typeof node.transform.sy).toBe('number');
      expect(typeof node.transform.sz).toBe('number');
    }
  });

  test('user can export and save vehicle to garage', () => {
    const storage = new InMemoryStorage();
    const profiles = withParentReady(storage);
    const create = profiles.createProfile({ name: 'Rae', ageBandId: 'age-6-8' });
    expect(create.ok).toBeTrue();

    const builder = new BuilderSceneModel({ classId: 'speedster' });
    const root = builder.addModule({ moduleId: 'chassis-core' });
    expect(root.ok).toBeTrue();

    const rootId = root.ok ? root.node.id : '';
    expect(
      builder.addModule({
        moduleId: 'wheel-standard',
        parentId: rootId,
        socketId: 'wheel-right',
      }).ok,
    ).toBeTrue();

    const garage = new GarageStore(storage, profiles);
    const save = garage.saveVehicle({
      name: 'Rae Rocket',
      graph: builder.exportGraph(),
    });

    expect(save.ok).toBeTrue();
    expect(garage.getGarageEntries()).toHaveLength(1);
  });

  test('module palette exposes constrained registry', () => {
    const ids = BUILDER_MODULES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Saved builds reference these ids, so they must never be renamed or removed.
    expect(ids).toEqual(expect.arrayContaining(['chassis-core', 'wheel-standard', 'engine-v1', 'wing-mini']));

    const accepted = new Set(BUILDER_MODULES.flatMap((entry) => entry.sockets.flatMap((socket) => socket.accepts)));
    for (const entry of BUILDER_MODULES) {
      expect(entry.rootAllowed || accepted.has(entry.kind)).toBeTrue();
    }
  });

  test('addModule returns cloned nodes so external mutation does not alter scene state', () => {
    const builder = new BuilderSceneModel({ classId: 'speedster' });
    const root = builder.addModule({ moduleId: 'chassis-core' });
    expect(root.ok).toBeTrue();
    if (!root.ok) {
      return;
    }

    root.node.moduleId = 'engine-v1';
    root.node.socketId = 'rear-mount';
    root.node.transform.tx = 99;

    const exported = builder.exportGraph();
    expect(exported.nodes).toHaveLength(1);
    expect(exported.nodes[0].moduleId).toBe('chassis-core');
    expect(exported.nodes[0].socketId).toBeUndefined();
    expect(exported.nodes[0].transform.tx).toBe(0);
  });

  test('a saved build can be opened, edited and exported again', () => {
    const graph = { ...VEHICLE_CLASS_REGISTRY[2].defaultGraph, cosmetics: { paintId: 'paint-teal', decalIds: ['a'] } };
    const opened = BuilderSceneModel.fromGraph(graph);
    expect(opened.ok).toBeTrue();
    if (!opened.ok) return;

    expect(opened.value.exportGraph()).toEqual(graph);

    opened.value.setPaint('paint-plum');
    opened.value.setClass('hauler');
    const added = opened.value.addModule({ moduleId: 'topper-flag', parentId: graph.nodes[0].id, socketId: 'top-mount' });
    const edited = opened.value.exportGraph();

    expect(edited.classId).toBe('hauler');
    expect(edited.cosmetics).toEqual({ paintId: 'paint-plum', decalIds: ['a'] });
    expect(added.ok && graph.nodes.every((node) => node.id !== added.node.id)).toBeTrue();
    expect(graph.cosmetics.paintId).toBe('paint-teal');
  });

  test('opening a broken build fails instead of guessing', () => {
    const { defaultGraph } = VEHICLE_CLASS_REGISTRY[0];
    const [root, wheel] = defaultGraph.nodes;
    const open = (...nodes: typeof defaultGraph.nodes) => BuilderSceneModel.fromGraph({ ...defaultGraph, nodes }).ok;

    expect(open(root, wheel)).toBeTrue();
    expect(open(root, { ...wheel, moduleId: 'jetpack' })).toBeFalse();
    expect(open(root, { ...wheel, id: root.id })).toBeFalse();
    expect(open(root, wheel, { ...wheel, id: 'twin' })).toBeFalse();
    expect(open(wheel)).toBeFalse();
  });

  test('replacing a part swaps, fills or empties one socket', () => {
    const { defaultGraph } = VEHICLE_CLASS_REGISTRY[0];
    const opened = BuilderSceneModel.fromGraph(defaultGraph);
    if (!opened.ok) throw new Error(opened.error);
    const builder = opened.value;
    const parentId = defaultGraph.nodes[0].id;
    const inSocket = (socketId: string) =>
      builder.exportGraph().nodes.filter((node) => node.socketId === socketId).map((node) => node.moduleId);

    expect(builder.replaceModule({ parentId, socketId: 'rear-mount', moduleId: 'engine-rocket' }).ok).toBeTrue();
    expect(inSocket('rear-mount')).toEqual(['engine-rocket']);

    expect(builder.replaceModule({ parentId, socketId: 'rear-mount', moduleId: 'topper-crown' }).ok).toBeFalse();
    expect(builder.replaceModule({ parentId, socketId: 'rear-mount', moduleId: 'jetpack' }).ok).toBeFalse();
    expect(builder.replaceModule({ parentId, socketId: 'side-mount', moduleId: 'wing-mini' }).ok).toBeFalse();
    expect(inSocket('rear-mount')).toEqual(['engine-rocket']);

    expect(builder.replaceModule({ parentId, socketId: 'rear-mount', moduleId: null }).ok).toBeTrue();
    expect(inSocket('rear-mount')).toEqual([]);
    expect(builder.replaceModule({ parentId, socketId: 'rear-mount', moduleId: 'wing-mini' }).ok).toBeTrue();
    expect(inSocket('rear-mount')).toEqual(['wing-mini']);
  });

  test('a full build can still swap parts', () => {
    const builder = new BuilderSceneModel({ classId: 'speedster', maxParts: 2 });
    const root = builder.addModule({ moduleId: 'chassis-core' });
    const parentId = root.ok ? root.node.id : '';
    builder.addModule({ moduleId: 'topper-flag', parentId, socketId: 'top-mount' });
    expect(builder.replaceModule({ parentId, socketId: 'top-mount', moduleId: 'topper-siren' }).ok).toBeTrue();
  });
});
