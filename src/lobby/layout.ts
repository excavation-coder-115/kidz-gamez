import type { CabinetLockState } from '../age-policy';
import type { ChildProfile, GameManifestV1 } from '../contracts/arcade';
import type { CabinetInteractionTarget } from '../lobby-launch';
import type { BoxCollider, CircleCollider, Collider } from './collision';

export const PARK_RADIUS = 60;
export const GARAGE_ID = 'garage';
const GARAGE_ROUTE = '/garage';

/** Landmarks stand on an arc this far from the centre, facing in. */
const PLACE_RADIUS = 53;
const PLACE_SPACING = (50 * Math.PI) / 180;
/** Leaves the arrival side of the park open however many games there are. */
const MAX_ARC = (270 * Math.PI) / 180;
const RETURN_RADIUS = 34;

export interface Spawn {
  x: number;
  z: number;
  heading: number;
}

/** Somewhere to go: a game landmark or the garage. Its model's front is local +Z. */
export interface Place {
  id: string;
  name: string;
  route: string;
  x: number;
  z: number;
  rotation: number;
  /** Present on games, absent on the garage. */
  manifest?: GameManifestV1;
  /** One short sentence. Present only when the place is locked. */
  lockLine?: string;
}

export const ENTRANCE_SPAWN: Spawn = { x: 0, z: 42, heading: Math.PI };

/** Games in manifest order from left to right, then the garage, all in view from the entrance. */
export function buildPlaces(cabinets: CabinetLockState[], profile: ChildProfile | null): Place[] {
  const count = cabinets.length + 1;
  const spacing = Math.min(PLACE_SPACING, MAX_ARC / Math.max(1, count - 1));
  const stand = (index: number) => {
    const angle = (index - (count - 1) / 2) * spacing;
    return { x: Math.sin(angle) * PLACE_RADIUS, z: -Math.cos(angle) * PLACE_RADIUS, rotation: -angle };
  };
  return [
    ...cabinets.map(({ manifest, locked }, i) => ({
      id: manifest.id,
      name: manifest.name,
      route: manifest.route,
      manifest,
      ...(locked ? { lockLine: lockLine(manifest, profile) } : {}),
      ...stand(i),
    })),
    { id: GARAGE_ID, name: 'Garage', route: GARAGE_ROUTE, ...stand(count - 1) },
  ];
}

export function lockLine(manifest: GameManifestV1, profile: ChildProfile | null): string {
  if (!profile) return `Pick a driver to play ${manifest.name}.`;
  if (profile.ageBand.min < manifest.ageBand.min) return `${manifest.name} opens when you’re ${manifest.ageBand.min}!`;
  return `${manifest.name} is for drivers ${manifest.ageBand.max} and under.`;
}

export function toInteractionTarget(place: Place): CabinetInteractionTarget {
  // The garage can be driven into, so its zone reaches further in.
  const [forward, interactionRadius] = place.manifest ? [13, 8.5] : [9, 11];
  return {
    id: place.id,
    route: place.route,
    name: place.name,
    position: { ...inFrontOf(place, forward), y: 0 },
    interactionRadius,
    ...(place.lockLine ? { lockedReason: place.lockLine } : {}),
  };
}

/** Back in front of the place last visited, looking out over the park; otherwise the entrance. */
export function chooseSpawn(places: Place[], lastPlaceId: string | null): Spawn {
  const place = places.find((entry) => entry.id === lastPlaceId && !entry.lockLine);
  if (!place) return ENTRANCE_SPAWN;
  return { ...inFrontOf(place, PLACE_RADIUS - RETURN_RADIUS), heading: place.rotation };
}

export function inFrontOf(place: Place, distance: number, sideways = 0): { x: number; z: number } {
  const sin = Math.sin(place.rotation);
  const cos = Math.cos(place.rotation);
  return { x: place.x + sin * distance + cos * sideways, z: place.z + cos * distance - sin * sideways };
}

function placeBox(place: Place, forward: number, sideways: number, halfWidth: number, halfDepth: number): BoxCollider {
  return { kind: 'box', ...inFrontOf(place, forward, sideways), halfWidth, halfDepth, rotation: place.rotation };
}

/** Walls tall enough to hide the camera's view as well as stop the vehicle. */
export function buildingColliders(places: Place[]): BoxCollider[] {
  return places.flatMap((place) =>
    place.manifest
      ? [placeBox(place, 0, 0, 8, 7)]
      : [placeBox(place, -5, 0, 8, 2.5), placeBox(place, 1, 6.2, 1.8, 6), placeBox(place, 1, -6.2, 1.8, 6)],
  );
}

export function barrierColliders(places: Place[]): BoxCollider[] {
  return places.filter((place) => place.lockLine).map((place) => placeBox(place, 9, 0, 7, 0.6));
}

export const POND: CircleCollider = { kind: 'circle', x: -20, z: 18, radius: 7 };
export const RING_TOY: CircleCollider = { kind: 'circle', x: 36, z: 33, radius: 4.2 };

export const MUSHROOMS: CircleCollider[] = [
  [-25, 1],
  [21, 12],
  [-23, -21],
  [23, -21],
  [-9, -30],
  [9, -30],
].map(([x, z]) => ({ kind: 'circle', x, z, radius: 1.5, bounce: 15 }));

/** Trees fill the gaps between landmarks and line the entrance side. */
export function treePositions(places: Place[]): CircleCollider[] {
  const trees: CircleCollider[] = [];
  for (let i = 0; i < 26; i += 1) {
    const angle = ((i + 0.5) / 26) * Math.PI * 2;
    const distance = PARK_RADIUS - 3 - (i % 3) * 2.4;
    const x = Math.sin(angle) * distance;
    const z = Math.cos(angle) * distance;
    if (places.some((place) => Math.hypot(place.x - x, place.z - z) < 15)) continue;
    if (Math.hypot(RING_TOY.x - x, RING_TOY.z - z) < 10) continue;
    trees.push({ kind: 'circle', x, z, radius: 0.9 });
  }
  return trees;
}

export function solidColliders(places: Place[]): Collider[] {
  return [
    ...buildingColliders(places),
    ...barrierColliders(places),
    ...treePositions(places),
    ...MUSHROOMS,
    POND,
    RING_TOY,
  ];
}
