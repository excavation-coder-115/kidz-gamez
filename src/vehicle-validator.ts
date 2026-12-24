import schema from './schemas/vehicle-graph.v1.schema.json';

import type { VehicleGraphNodeV1, VehicleGraphV1, VehicleValidationResult } from './contracts/arcade';
import { BUILDER_MODULES, type BuilderModuleDefinition } from './builder-scene';
import { VEHICLE_PAINTS } from './vehicle-paints';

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

const REQUIRED_CORE_MODULE_ID = 'chassis-core';

interface VehicleSchemaSubset {
  required: string[];
  properties: {
    nodes: {
      maxItems: number;
    };
  };
}

const typedSchema = schema as VehicleSchemaSubset;
const REQUIRED_GRAPH_KEYS = new Set(typedSchema.required);
const MAX_NODES = typedSchema.properties.nodes.maxItems;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function cloneGraph(graph: VehicleGraphV1): VehicleGraphV1 {
  const { cosmetics, ...rest } = graph;
  return {
    ...rest,
    nodes: graph.nodes.map((node) => ({
      ...node,
      transform: {
        ...node.transform,
      },
    })),
    ...(cosmetics === undefined ? {} : { cosmetics }),
  };
}

function findModule(moduleId: string): BuilderModuleDefinition | undefined {
  return BUILDER_MODULES.find((entry) => entry.id === moduleId);
}

function sanitizeTransform(node: VehicleGraphNodeV1, warnings: string[]): void {
  const raw = node.transform;
  node.transform = {
    tx: isFiniteNumber(raw.tx) ? raw.tx : DEFAULT_TRANSFORM.tx,
    ty: isFiniteNumber(raw.ty) ? raw.ty : DEFAULT_TRANSFORM.ty,
    tz: isFiniteNumber(raw.tz) ? raw.tz : DEFAULT_TRANSFORM.tz,
    rx: isFiniteNumber(raw.rx) ? raw.rx : DEFAULT_TRANSFORM.rx,
    ry: isFiniteNumber(raw.ry) ? raw.ry : DEFAULT_TRANSFORM.ry,
    rz: isFiniteNumber(raw.rz) ? raw.rz : DEFAULT_TRANSFORM.rz,
    sx: isFiniteNumber(raw.sx) && raw.sx > 0 ? raw.sx : DEFAULT_TRANSFORM.sx,
    sy: isFiniteNumber(raw.sy) && raw.sy > 0 ? raw.sy : DEFAULT_TRANSFORM.sy,
    sz: isFiniteNumber(raw.sz) && raw.sz > 0 ? raw.sz : DEFAULT_TRANSFORM.sz,
  };

  if (
    !isFiniteNumber(raw.tx) ||
    !isFiniteNumber(raw.ty) ||
    !isFiniteNumber(raw.tz) ||
    !isFiniteNumber(raw.rx) ||
    !isFiniteNumber(raw.ry) ||
    !isFiniteNumber(raw.rz) ||
    !isFiniteNumber(raw.sx) ||
    !isFiniteNumber(raw.sy) ||
    !isFiniteNumber(raw.sz) ||
    raw.sx <= 0 ||
    raw.sy <= 0 ||
    raw.sz <= 0
  ) {
    warnings.push(`Node ${node.id} had invalid transform values and was normalized.`);
  }
}

function validateSchemaShape(input: unknown): { graph: VehicleGraphV1 | null; errors: string[] } {
  const errors: string[] = [];

  if (!isObject(input)) {
    return { graph: null, errors: ['Vehicle graph must be an object.'] };
  }

  for (const required of REQUIRED_GRAPH_KEYS) {
    if (!(required in input)) {
      errors.push(`Vehicle graph is missing required field: ${required}.`);
    }
  }

  if (input.schemaVersion !== 1) {
    errors.push('schemaVersion must be 1.');
  }

  if (typeof input.classId !== 'string' || input.classId.length === 0) {
    errors.push('classId must be a non-empty string.');
  }

  if (!Array.isArray(input.nodes)) {
    errors.push('nodes must be an array.');
  }

  if (errors.length > 0) {
    return { graph: null, errors };
  }

  const graph = input as unknown as VehicleGraphV1;
  if (graph.nodes.length > MAX_NODES) {
    errors.push(`nodes must include no more than ${MAX_NODES} entries.`);
  }

  graph.nodes.forEach((node, index) => {
    if (!isObject(node)) {
      errors.push(`nodes[${index}] must be an object.`);
      return;
    }

    if (typeof node.id !== 'string' || node.id.length === 0) {
      errors.push(`nodes[${index}].id must be a non-empty string.`);
    }

    if (typeof node.moduleId !== 'string' || node.moduleId.length === 0) {
      errors.push(`nodes[${index}].moduleId must be a non-empty string.`);
    }

    if (!isObject(node.transform)) {
      errors.push(`nodes[${index}].transform must be an object.`);
      return;
    }

    const transformKeys: Array<keyof VehicleGraphNodeV1['transform']> = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'];
    for (const key of transformKeys) {
      if (typeof node.transform[key] !== 'number') {
        errors.push(`nodes[${index}].transform.${key} must be a number.`);
      }
    }
  });

  return { graph: errors.length === 0 ? graph : null, errors };
}

export function validateVehicleGraph(input: unknown): VehicleValidationResult {
  const schema = validateSchemaShape(input);
  if (!schema.graph) {
    return {
      valid: false,
      repaired: false,
      errors: schema.errors,
      warnings: [],
      output: {
        schemaVersion: 1,
        classId: 'speedster',
        nodes: [],
      },
    };
  }

  const working = cloneGraph(schema.graph);
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const node of working.nodes) {
    sanitizeTransform(node, warnings);
  }

  sanitizeCosmetics(working, warnings);
  const knownIds = new Set(working.nodes.map((node) => node.id));
  working.nodes = dropUnknownModules(working.nodes, warnings);
  renameDuplicateIds(working.nodes, knownIds, warnings);
  const root = ensureSingleRoot(working, knownIds, warnings);
  working.nodes = seatNodes(working.nodes, root, knownIds, warnings, errors);

  return {
    valid: errors.length === 0,
    repaired: warnings.length > 0,
    errors,
    warnings,
    output: working,
  };
}

function sanitizeCosmetics(graph: VehicleGraphV1, warnings: string[]): void {
  const cosmetics: unknown = graph.cosmetics;
  if (cosmetics === undefined) return;

  const source = isObject(cosmetics) ? cosmetics : {};
  const paint = VEHICLE_PAINTS.find((entry) => entry.id === source.paintId);
  const decalIds = Array.isArray(source.decalIds)
    ? source.decalIds.filter((id): id is string => typeof id === 'string')
    : undefined;
  if (!isObject(cosmetics) || (source.paintId !== undefined && !paint)) {
    warnings.push('Removed unknown paint.');
  }
  graph.cosmetics = { ...(paint ? { paintId: paint.id } : {}), ...(decalIds ? { decalIds } : {}) };
}

function dropUnknownModules(nodes: VehicleGraphNodeV1[], warnings: string[]): VehicleGraphNodeV1[] {
  return nodes.filter((node) => {
    if (findModule(node.moduleId)) return true;
    warnings.push(`Removed node ${node.id} with unknown module ${node.moduleId}.`);
    return false;
  });
}

/** The first node keeps the id, so children stay with it. */
function renameDuplicateIds(nodes: VehicleGraphNodeV1[], knownIds: Set<string>, warnings: string[]): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (seen.has(node.id)) {
      const id = uniqueId(node.id, knownIds);
      warnings.push(`Renamed duplicate node ${node.id} to ${id}.`);
      node.id = id;
    }
    seen.add(node.id);
  }
}

function uniqueId(base: string, knownIds: Set<string>): string {
  let id = base;
  for (let suffix = 2; knownIds.has(id); suffix += 1) id = `${base}_${suffix}`;
  knownIds.add(id);
  return id;
}

function ensureSingleRoot(graph: VehicleGraphV1, knownIds: Set<string>, warnings: string[]): VehicleGraphNodeV1 {
  const isRoot = (node: VehicleGraphNodeV1) =>
    node.moduleId === REQUIRED_CORE_MODULE_ID && !node.parentId && !node.socketId;
  const existing = graph.nodes.find(isRoot);
  if (existing) {
    graph.nodes = graph.nodes.filter((node) => {
      if (node === existing || !isRoot(node)) return true;
      warnings.push(`Removed extra chassis ${node.id}.`);
      return false;
    });
    return existing;
  }

  const root: VehicleGraphNodeV1 = {
    id: uniqueId('auto_core_root', knownIds),
    moduleId: REQUIRED_CORE_MODULE_ID,
    transform: { ...DEFAULT_TRANSFORM },
  };
  graph.nodes.unshift(root);
  warnings.push('Inserted required core module chassis-core at root.');
  return root;
}

/**
 * Correctly placed parts keep their sockets. Everything else (loops, wrong or taken sockets, lost parents) moves to
 * a free socket on the root, or is removed when none fits. `knownIds` holds every id in the original graph.
 */
function seatNodes(
  nodes: VehicleGraphNodeV1[],
  root: VehicleGraphNodeV1,
  knownIds: Set<string>,
  warnings: string[],
  errors: string[],
): VehicleGraphNodeV1[] {
  const seated = new Map([[root.id, root]]);
  const taken = new Set<string>();

  const fits = (node: VehicleGraphNodeV1, parentId?: string, socketId?: string): boolean => {
    const parent = parentId === undefined ? undefined : seated.get(parentId);
    const kind = findModule(node.moduleId)?.kind;
    const socket = parent && findModule(parent.moduleId)?.sockets.find((entry) => entry.id === socketId);
    return Boolean(socket && kind && socket.accepts.includes(kind) && !taken.has(`${parentId}:${socketId}`));
  };
  const seat = (node: VehicleGraphNodeV1, parentId?: string, socketId?: string): void => {
    node.parentId = parentId;
    node.socketId = socketId;
    seated.set(node.id, node);
    taken.add(`${parentId}:${socketId}`);
  };
  const seatWellPlaced = (): void => {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const node of nodes) {
        if (seated.has(node.id) || !fits(node, node.parentId, node.socketId)) continue;
        seat(node, node.parentId, node.socketId);
        progressed = true;
      }
    }
  };

  seatWellPlaced();
  for (const node of nodes) {
    if (seated.has(node.id)) continue;

    const parentIsLost = Boolean(node.parentId || node.socketId) && !knownIds.has(node.parentId ?? '');
    const requested = fits(node, root.id, node.socketId) ? node.socketId : undefined;
    if (parentIsLost && !requested) {
      errors.push(`Node ${node.id} references missing parent ${String(node.parentId)} and could not be repaired.`);
      continue;
    }

    const free = requested ?? findModule(root.moduleId)?.sockets.find((socket) => fits(node, root.id, socket.id))?.id;
    if (!free) {
      warnings.push(`Removed node ${node.id} because no free socket fits it.`);
      continue;
    }
    seat(node, root.id, free);
    warnings.push(`Repaired placement of node ${node.id} by attaching to ${root.id}:${free}.`);
    seatWellPlaced();
  }

  return nodes.filter((node) => seated.has(node.id));
}
