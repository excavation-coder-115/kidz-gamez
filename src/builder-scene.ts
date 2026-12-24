import type { VehicleGraphNodeV1, VehicleGraphV1 } from './contracts/arcade';

export type ModuleKind = 'chassis' | 'wheel' | 'engine' | 'wing' | 'bumper' | 'topper';

export interface ModuleSocket {
  id: string;
  accepts: ModuleKind[];
}

export interface BuilderModuleDefinition {
  id: string;
  name: string;
  kind: ModuleKind;
  /** Coins to unlock in the garage. 0 means every child starts with it. */
  cost: number;
  sockets: ModuleSocket[];
  rootAllowed?: boolean;
}

function part(id: string, name: string, kind: ModuleKind, cost: number): BuilderModuleDefinition {
  return { id, name, kind, cost, sockets: [] };
}

export const BUILDER_MODULES: BuilderModuleDefinition[] = [
  {
    id: 'chassis-core',
    name: 'Core Chassis',
    kind: 'chassis',
    cost: 0,
    rootAllowed: true,
    sockets: [
      // wheel-left and wheel-right are the front pair; the names predate four-wheelers and are in saved builds.
      { id: 'wheel-left', accepts: ['wheel'] },
      { id: 'wheel-right', accepts: ['wheel'] },
      { id: 'wheel-rear-left', accepts: ['wheel'] },
      { id: 'wheel-rear-right', accepts: ['wheel'] },
      { id: 'front-mount', accepts: ['bumper'] },
      { id: 'rear-mount', accepts: ['engine', 'wing'] },
      { id: 'top-mount', accepts: ['wing', 'topper'] },
    ],
  },
  part('wheel-standard', 'Standard Wheel', 'wheel', 0),
  part('wheel-monster', 'Monster Wheel', 'wheel', 60),
  part('wheel-star', 'Star Wheel', 'wheel', 90),
  part('engine-v1', 'Engine V1', 'engine', 0),
  part('engine-rocket', 'Rocket', 'engine', 120),
  part('wing-mini', 'Mini Wing', 'wing', 0),
  part('wing-mega', 'Mega Wing', 'wing', 80),
  part('bumper-plow', 'Plow', 'bumper', 50),
  part('bumper-horns', 'Bull Horns', 'bumper', 70),
  part('topper-flag', 'Flag', 'topper', 0),
  part('topper-siren', 'Siren', 'topper', 40),
  part('topper-crown', 'Crown', 'topper', 150),
];

interface BuilderNode {
  graphNode: VehicleGraphNodeV1;
  module: BuilderModuleDefinition;
}

export type BuilderResult<T> = { ok: true; value: T } | { ok: false; error: string };
export type AddModuleResult = { ok: true; node: VehicleGraphNodeV1 } | { ok: false; error: string };

interface ReplaceModuleInput {
  parentId: string;
  socketId: string;
  /** null empties the socket. */
  moduleId: string | null;
}

interface AddModuleInput {
  moduleId: string;
  parentId?: string;
  socketId?: string;
  transform?: Partial<VehicleGraphNodeV1['transform']>;
}

interface BuilderSceneModelOptions {
  classId: string;
  maxParts?: number;
}

const DEFAULT_TRANSFORM: VehicleGraphNodeV1['transform'] = {
  tx: 0,
  ty: 0,
  tz: 0,
  rx: 0,
  ry: 0,
  rz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
};

export class BuilderSceneModel {
  private readonly maxParts: number;
  private classId: string;
  private cosmetics: VehicleGraphV1['cosmetics'];
  private readonly nodesById = new Map<string, BuilderNode>();
  private readonly nodeOrder: string[] = [];
  private nextId = 1;

  constructor(options: BuilderSceneModelOptions) {
    this.classId = options.classId;
    this.maxParts = options.maxParts ?? 60;
  }

  /** Opens a saved build for editing. Rejects graphs the validator would have to repair. */
  static fromGraph(graph: VehicleGraphV1): BuilderResult<BuilderSceneModel> {
    const builder = new BuilderSceneModel({ classId: graph.classId });
    if (graph.nodes.length > builder.maxParts) {
      return { ok: false, error: `Part cap exceeded. Maximum allowed is ${builder.maxParts}.` };
    }

    for (const node of graph.nodes) {
      const module = builder.findModule(node.moduleId);
      if (!module) {
        return { ok: false, error: `Unknown module: ${node.moduleId}` };
      }
      if (builder.nodesById.has(node.id)) {
        return { ok: false, error: `Duplicate node id: ${node.id}` };
      }
      const error = builder.checkPlacement(module, node.parentId, node.socketId);
      if (error) {
        return { ok: false, error };
      }
      builder.insertNode(builder.cloneNode(node), module);
    }

    builder.cosmetics = cloneCosmetics(graph.cosmetics);
    return { ok: true, value: builder };
  }

  addModule(input: AddModuleInput): AddModuleResult {
    if (this.nodeOrder.length >= this.maxParts) {
      return { ok: false, error: `Part cap exceeded. Maximum allowed is ${this.maxParts}.` };
    }

    const module = this.findModule(input.moduleId);
    if (!module) {
      return { ok: false, error: `Unknown module: ${input.moduleId}` };
    }

    const error = this.checkPlacement(module, input.parentId, input.socketId);
    if (error) {
      return { ok: false, error };
    }

    const node = this.makeNode({
      module,
      parentId: input.parentId,
      socketId: input.socketId,
      transform: input.transform,
    });
    this.insertNode(node, module);

    return { ok: true, node: this.cloneNode(node) };
  }

  /** Swaps whatever sits in a socket. Leaves the build untouched if the new part does not fit. */
  replaceModule(input: ReplaceModuleInput): BuilderResult<{ node: VehicleGraphNodeV1 | null }> {
    const { parentId, socketId, moduleId } = input;
    const occupant = this.findInSocket(parentId, socketId);

    if (moduleId === null) {
      if (occupant) this.removeModule(occupant.id);
      return { ok: true, value: { node: null } };
    }

    const module = this.findModule(moduleId);
    if (!module) {
      return { ok: false, error: `Unknown module: ${moduleId}` };
    }
    const error = this.checkSocketFit(module, parentId, socketId);
    if (error) {
      return { ok: false, error };
    }

    if (occupant) this.removeModule(occupant.id);
    const added = this.addModule({ moduleId, parentId, socketId });
    return added.ok ? { ok: true, value: { node: added.node } } : added;
  }

  setClass(classId: string): void {
    this.classId = classId;
  }

  setPaint(paintId: string): void {
    this.cosmetics = { ...this.cosmetics, paintId };
  }

  removeModule(nodeId: string): BuilderResult<{ removedCount: number }> {
    if (!this.nodesById.has(nodeId)) {
      return { ok: false, error: `Node not found: ${nodeId}` };
    }

    const toRemove = new Set<string>();
    toRemove.add(nodeId);

    let changed = true;
    while (changed) {
      changed = false;
      for (const id of this.nodeOrder) {
        const node = this.nodesById.get(id)?.graphNode;
        if (node?.parentId && toRemove.has(node.parentId) && !toRemove.has(id)) {
          toRemove.add(id);
          changed = true;
        }
      }
    }

    for (const id of toRemove) {
      this.nodesById.delete(id);
    }

    const kept = this.nodeOrder.filter((id) => !toRemove.has(id));
    this.nodeOrder.length = 0;
    this.nodeOrder.push(...kept);

    return { ok: true, value: { removedCount: toRemove.size } };
  }

  rotateModule(nodeId: string, rotation: Partial<Pick<VehicleGraphNodeV1['transform'], 'rx' | 'ry' | 'rz'>>): BuilderResult<VehicleGraphNodeV1> {
    const node = this.nodesById.get(nodeId);
    if (!node) {
      return { ok: false, error: `Node not found: ${nodeId}` };
    }

    const next = {
      ...node.graphNode.transform,
      ...rotation,
    };

    node.graphNode.transform = next;
    return { ok: true, value: this.cloneNode(node.graphNode) };
  }

  exportGraph(): VehicleGraphV1 {
    return {
      schemaVersion: 1,
      classId: this.classId,
      nodes: this.nodeOrder
        .map((id) => this.nodesById.get(id)?.graphNode)
        .filter((node): node is VehicleGraphNodeV1 => Boolean(node))
        .map((node) => this.cloneNode(node)),
      ...(this.cosmetics ? { cosmetics: cloneCosmetics(this.cosmetics) } : {}),
    };
  }

  /** Returns why the module cannot go there, or null if it can. */
  private checkPlacement(module: BuilderModuleDefinition, parentId?: string, socketId?: string): string | null {
    if (!parentId && !socketId) {
      return module.rootAllowed ? null : `Module ${module.id} is not allowed as a root module.`;
    }
    if (!parentId || !socketId) {
      return 'Both parentId and socketId are required for non-root placement.';
    }
    const misfit = this.checkSocketFit(module, parentId, socketId);
    if (misfit) return misfit;
    return this.findInSocket(parentId, socketId) ? `Socket ${socketId} is already occupied.` : null;
  }

  private checkSocketFit(module: BuilderModuleDefinition, parentId: string, socketId: string): string | null {
    const parent = this.nodesById.get(parentId);
    if (!parent) {
      return `Parent node not found: ${parentId}`;
    }
    const socket = parent.module.sockets.find((entry) => entry.id === socketId);
    if (!socket) {
      return `Socket not found: ${socketId}`;
    }
    return socket.accepts.includes(module.kind)
      ? null
      : `Socket ${socketId} is incompatible with module ${module.id}.`;
  }

  private findInSocket(parentId: string, socketId: string): VehicleGraphNodeV1 | undefined {
    for (const { graphNode } of this.nodesById.values()) {
      if (graphNode.parentId === parentId && graphNode.socketId === socketId) return graphNode;
    }
    return undefined;
  }

  private cloneNode(node: VehicleGraphNodeV1): VehicleGraphNodeV1 {
    return {
      ...node,
      transform: {
        ...node.transform,
      },
    };
  }

  private findModule(moduleId: string): BuilderModuleDefinition | undefined {
    return BUILDER_MODULES.find((entry) => entry.id === moduleId);
  }

  private makeNode(input: {
    module: BuilderModuleDefinition;
    parentId?: string;
    socketId?: string;
    transform?: Partial<VehicleGraphNodeV1['transform']>;
  }): VehicleGraphNodeV1 {
    // Loaded builds keep their ids, so skip any that are taken.
    while (this.nodesById.has(`node_${this.nextId}`)) this.nextId += 1;
    return {
      id: `node_${this.nextId++}`,
      moduleId: input.module.id,
      parentId: input.parentId,
      socketId: input.socketId,
      transform: {
        ...DEFAULT_TRANSFORM,
        ...input.transform,
      },
    };
  }

  private insertNode(node: VehicleGraphNodeV1, module: BuilderModuleDefinition): void {
    this.nodesById.set(node.id, { graphNode: node, module });
    this.nodeOrder.push(node.id);
  }
}

function cloneCosmetics(cosmetics: VehicleGraphV1['cosmetics']): VehicleGraphV1['cosmetics'] {
  return cosmetics && { ...cosmetics, ...(cosmetics.decalIds ? { decalIds: [...cosmetics.decalIds] } : {}) };
}
