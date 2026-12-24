import { BUILDER_MODULES, BuilderSceneModel, type BuilderModuleDefinition } from '../builder-scene';
import type { VehicleGraphV1 } from '../contracts/arcade';
import { VEHICLE_CLASS_REGISTRY, WHEEL_SOCKETS } from '../garage-store';
import { VEHICLE_PAINTS } from '../vehicle-paints';
import type { VehicleStats } from '../vehicle-stats';

export type SlotId = 'wheels' | 'front' | 'back' | 'top';

export interface PartSlot {
  id: SlotId;
  name: string;
  /** Filled together, so wheels always change as a set. */
  socketIds: string[];
  canBeEmpty: boolean;
}

/** One thing a child can pick. Parts and paint may cost coins; vehicle types are free. */
export type Choice =
  | { kind: 'class'; classId: string }
  | { kind: 'paint'; paintId: string }
  | { kind: 'part'; slotId: SlotId; moduleId: string | null };

export const PART_SLOTS: PartSlot[] = [
  { id: 'wheels', name: 'Wheels', socketIds: WHEEL_SOCKETS, canBeEmpty: false },
  { id: 'front', name: 'Front', socketIds: ['front-mount'], canBeEmpty: true },
  { id: 'back', name: 'Back', socketIds: ['rear-mount'], canBeEmpty: true },
  { id: 'top', name: 'Top', socketIds: ['top-mount'], canBeEmpty: true },
];

export const MAX_VEHICLES = 8;
const SPARE_WHEEL = 'wheel-standard';

export function getSlot(slotId: SlotId): PartSlot {
  return PART_SLOTS.find((slot) => slot.id === slotId) ?? PART_SLOTS[0];
}

export function slotForSocket(socketId: string | undefined): PartSlot | undefined {
  return PART_SLOTS.find((slot) => socketId !== undefined && slot.socketIds.includes(socketId));
}

export function partsForSlot(slotId: SlotId): BuilderModuleDefinition[] {
  const [socketId] = getSlot(slotId).socketIds;
  const accepts = BUILDER_MODULES.flatMap((entry) => entry.sockets).find((socket) => socket.id === socketId)?.accepts;
  return BUILDER_MODULES.filter((entry) => accepts?.includes(entry.kind));
}

export function partInSlot(graph: VehicleGraphV1, slotId: SlotId): string | null {
  const { socketIds } = getSlot(slotId);
  return graph.nodes.find((node) => node.socketId && socketIds.includes(node.socketId))?.moduleId ?? null;
}

export function currentPaint(graph: VehicleGraphV1): string {
  return graph.cosmetics?.paintId ?? VEHICLE_PAINTS[0].id;
}

export function isFitted(graph: VehicleGraphV1, choice: Choice): boolean {
  if (choice.kind === 'class') return graph.classId === choice.classId;
  if (choice.kind === 'paint') return currentPaint(graph) === choice.paintId;
  return partInSlot(graph, choice.slotId) === choice.moduleId;
}

export function applyChoice(graph: VehicleGraphV1, choice: Choice): VehicleGraphV1 {
  return edit(graph, (builder, rootId) => {
    if (choice.kind === 'class') builder.setClass(choice.classId);
    else if (choice.kind === 'paint') builder.setPaint(choice.paintId);
    else fitSlot(builder, rootId, choice.slotId, choice.moduleId);
  });
}

interface CatalogItem {
  id: string;
  name: string;
  cost: number;
}

/** null for the "nothing" choice of an optional mount. */
export function itemOf(choice: Choice): CatalogItem | null {
  if (choice.kind === 'class') {
    const found = VEHICLE_CLASS_REGISTRY.find((entry) => entry.id === choice.classId);
    return found ? { id: found.id, name: found.name, cost: 0 } : null;
  }
  const items: CatalogItem[] = choice.kind === 'paint' ? VEHICLE_PAINTS : BUILDER_MODULES;
  const id = choice.kind === 'paint' ? choice.paintId : choice.moduleId;
  return items.find((item) => item.id === id) ?? null;
}

/** The item and its price, or null when the choice is free for everyone. */
export function priceOf(choice: Choice): CatalogItem | null {
  const item = itemOf(choice);
  return item && item.cost > 0 ? item : null;
}

export function ownsChoice(choice: Choice, isUnlocked: (id: string) => boolean): boolean {
  const price = priceOf(choice);
  return price === null || isUnlocked(price.id);
}

/**
 * The gate every save passes through: anything in `next` the child does not own goes back to what `saved` had there,
 * or to the free option if that is not owned either.
 */
export function keepOwned(
  next: VehicleGraphV1,
  saved: VehicleGraphV1,
  isUnlocked: (id: string) => boolean,
): VehicleGraphV1 {
  const owns = (choice: Choice) => ownsChoice(choice, isUnlocked);
  return edit(next, (builder, rootId) => {
    for (const node of next.nodes) {
      const slot = slotForSocket(node.socketId);
      if (!slot || !node.socketId || owns({ kind: 'part', slotId: slot.id, moduleId: node.moduleId })) continue;
      const before = partInSlot(saved, slot.id);
      const free = slot.canBeEmpty ? null : SPARE_WHEEL;
      const moduleId = before && owns({ kind: 'part', slotId: slot.id, moduleId: before }) ? before : free;
      builder.replaceModule({ parentId: rootId, socketId: node.socketId, moduleId });
    }
    const paintId = [currentPaint(next), currentPaint(saved)].find((id) => owns({ kind: 'paint', paintId: id }));
    if (paintId !== currentPaint(next)) builder.setPaint(paintId ?? VEHICLE_PAINTS[0].id);
  });
}

function fitSlot(builder: BuilderSceneModel, rootId: string, slotId: SlotId, moduleId: string | null): void {
  const slot = getSlot(slotId);
  if (moduleId === null && !slot.canBeEmpty) return;
  for (const socketId of slot.socketIds) builder.replaceModule({ parentId: rootId, socketId, moduleId });
}

function edit(graph: VehicleGraphV1, change: (builder: BuilderSceneModel, rootId: string) => void): VehicleGraphV1 {
  const opened = BuilderSceneModel.fromGraph(graph);
  const root = graph.nodes.find((node) => !node.parentId);
  if (!opened.ok || !root) return graph;
  change(opened.value, root.id);
  return opened.value.exportGraph();
}

export interface StatBar {
  id: 'speed' | 'turning' | 'smash';
  name: string;
  /** 0 to 1. */
  value: number;
}

/** Bars span everything the garage can build, with a little headroom, so each part visibly moves one. */
export function statBars(stats: VehicleStats): StatBar[] {
  return [
    { id: 'speed', name: 'Speed', value: fraction(stats.topSpeed, 13, 25) },
    { id: 'turning', name: 'Turning', value: fraction(stats.turnRate, 1.7, 3.7) },
    { id: 'smash', name: 'Smash', value: fraction(stats.smash, 0.5, 2.8) },
  ];
}

function fraction(value: number, min: number, max: number): number {
  return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

const FIRST_NAMES = ['Turbo', 'Zippy', 'Mighty', 'Bouncy', 'Super', 'Wobbly', 'Rocket', 'Happy', 'Thunder', 'Jolly'];
const LAST_NAMES = ['Taco', 'Pickle', 'Banana', 'Beetle', 'Noodle', 'Badger', 'Muffin', 'Comet', 'Dino', 'Waffle'];

export function funName(random: () => number = Math.random, taken: string[] = []): string {
  const total = FIRST_NAMES.length * LAST_NAMES.length;
  const start = Math.floor(random() * total);
  // Walk from a random start so there is always a fresh name while any is left.
  for (let i = 0; i < total; i += 1) {
    const index = (start + i * 7) % total;
    const name = `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length)]}`;
    if (!taken.includes(name)) return name;
  }
  return `${FIRST_NAMES[0]} ${LAST_NAMES[0]}`;
}
