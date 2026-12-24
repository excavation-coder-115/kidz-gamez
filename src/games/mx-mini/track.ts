/**
 * Pure track geometry. Riders live in track space: `s` is metres along the centreline,
 * `n` is metres to the right of it, and `y` is world height.
 */

/** [x, z, height] control points of a closed uniform B-spline, driven in order. */
const CONTROL_POINTS: ReadonlyArray<readonly [number, number, number]> = [
  [-72, -62, 0], [-35, -64, 0], [5, -64, 0], [45, -64, 0], [84, -54, 2], [102, -24, 4], [98, 10, 6],
  [68, 26, 7], [34, 14, 7], [4, 2, 6], [-24, 20, 6], [-22, 54, 5], [8, 66, 4], [40, 60, 3], [74, 62, 2],
  [96, 86, 2], [78, 114, 3], [42, 116, 4], [4, 106, 2], [-34, 106, 0], [-76, 104, 0], [-100, 78, 1],
  [-98, 42, 2], [-78, 8, 2], [-102, -24, 1], [-102, -54, 0],
];
const SCALE = 0.92;
const START_OFFSET = 42;

/** Smooth, fast dirt inside this half-width; slow soft dirt from here to `RIDE_LIMIT`. */
export const FAST_HALF_WIDTH = 7;
export const RIDE_LIMIT = 10;
export const RIBBON_HALF_WIDTH = 10.8;

export interface TrackPoint {
  x: number;
  z: number;
  /** Unit direction of travel. */
  tx: number;
  tz: number;
  /** 1 / radius; positive bends right. */
  curvature: number;
  /** Height before jumps, rollers and banking. */
  base: number;
}

export function createTrackPoint(): TrackPoint {
  return { x: 0, z: 0, tx: 0, tz: 1, curvature: 0, base: 0 };
}

function buildTable(): { length: number; points: TrackPoint[] } {
  const perSegment = 160;
  const raw: Array<[number, number, number]> = [];
  const count = CONTROL_POINTS.length;
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < perSegment; k += 1) raw.push(splinePoint(i, k / perSegment));
  }
  const cumulative = [0];
  for (let i = 1; i <= raw.length; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cumulative.push(cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cumulative[raw.length];
  const samples = Math.round(length);
  const points: TrackPoint[] = [];
  let cursor = 0;
  for (let i = 0; i < samples; i += 1) {
    const target = (i / samples) * length;
    while (cumulative[cursor + 1] <= target) cursor += 1;
    const t = (target - cumulative[cursor]) / (cumulative[cursor + 1] - cumulative[cursor]);
    const a = raw[cursor];
    const b = raw[(cursor + 1) % raw.length];
    const at = (axis: 0 | 1 | 2) => a[axis] + (b[axis] - a[axis]) * t;
    points.push({ ...createTrackPoint(), x: at(0), z: at(1), base: at(2) });
  }
  const shift = Math.round((START_OFFSET / length) * samples);
  const shifted = points.map((_, i) => points[(i + shift) % samples]);
  addDirections(shifted, length / samples);
  return { length, points: shifted };
}

function splinePoint(i: number, t: number): [number, number, number] {
  const count = CONTROL_POINTS.length;
  const weights = [(1 - t) ** 3, 3 * t ** 3 - 6 * t * t + 4, -3 * t ** 3 + 3 * t * t + 3 * t + 1, t ** 3];
  const result: [number, number, number] = [0, 0, 0];
  weights.forEach((weight, k) => {
    const point = CONTROL_POINTS[(i + k - 1 + count) % count];
    result[0] += (point[0] * weight * SCALE) / 6;
    result[1] += (point[1] * weight * SCALE) / 6;
    result[2] += (point[2] * weight) / 6;
  });
  return result;
}

function addDirections(points: TrackPoint[], step: number): void {
  const count = points.length;
  points.forEach((point, i) => {
    const before = points[(i - 1 + count) % count];
    const after = points[(i + 1) % count];
    const length = Math.hypot(after.x - before.x, after.z - before.z);
    point.tx = (after.x - before.x) / length;
    point.tz = (after.z - before.z) / length;
  });
  points.forEach((point, i) => {
    const before = points[(i - 3 + count) % count];
    const after = points[(i + 3) % count];
    point.curvature = Math.asin(before.tx * after.tz - before.tz * after.tx) / (6 * step);
  });
}

const TABLE = buildTable();
export const TRACK_LENGTH = TABLE.length;

export function wrapDistance(s: number): number {
  return ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
}

export function sampleTrack(s: number, out: TrackPoint): TrackPoint {
  const { points } = TABLE;
  const position = (wrapDistance(s) / TRACK_LENGTH) * points.length;
  const index = Math.floor(position) % points.length;
  const t = position - Math.floor(position);
  const a = points[index];
  const b = points[(index + 1) % points.length];
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.tx = a.tx + (b.tx - a.tx) * t;
  out.tz = a.tz + (b.tz - a.tz) * t;
  out.curvature = a.curvature + (b.curvature - a.curvature) * t;
  out.base = a.base + (b.base - a.base) * t;
  return out;
}

export interface Jump {
  name: string;
  /** Where the ramp starts, its length to the lip, and lip height. */
  start: number;
  up: number;
  height: number;
  /** Flat top after the lip, then the landing slope. */
  flat: number;
  down: number;
}

const RAMP_POWER = 1.8;

/** Tabletops. The creek jump below is the signature one and has a gap instead of a top. */
export const TABLETOPS: Jump[] = [
  { name: 'starter', start: 40, up: 11, height: 2.5, flat: 8, down: 14 },
  { name: 'hilltop', start: 205, up: 9, height: 2.1, flat: 6, down: 13 },
  { name: 'kicker', start: 656, up: 11, height: 2.6, flat: 6, down: 13 },
];

export const CREEK = { start: 498, up: 14, height: 4.4, depth: 2.2, gapEnd: 536, landing: 1.4, down: 24 };
export const CREEK_LIP = CREEK.start + CREEK.up;
/** Bikes rolling through this stretch are in the water. */
export const CREEK_WATER = { from: CREEK_LIP + 4, to: CREEK.gapEnd - 6 };

export const ROLLERS = { start: 330, count: 4, spacing: 12, height: 1.1 };

function tabletopHeight(d: number, jump: Jump): number {
  if (d <= 0) return 0;
  if (d < jump.up) return jump.height * (d / jump.up) ** RAMP_POWER;
  if (d < jump.up + jump.flat) return jump.height;
  return jump.height * (1 - smoothstep(0, jump.down, d - jump.up - jump.flat));
}

function creekHeight(s: number): number {
  const d = s - CREEK.start;
  if (d <= 0) return 0;
  if (d < CREEK.up) return CREEK.height * (d / CREEK.up) ** RAMP_POWER;
  if (s < CREEK_WATER.from) {
    return CREEK.height - (CREEK.height + CREEK.depth) * smoothstep(CREEK_LIP, CREEK_WATER.from, s);
  }
  if (s < CREEK.gapEnd) {
    return -CREEK.depth + (CREEK.depth + CREEK.landing) * smoothstep(CREEK_WATER.to - 1, CREEK.gapEnd, s);
  }
  return CREEK.landing * (1 - smoothstep(0, CREEK.down, s - CREEK.gapEnd));
}

function rollerHeight(s: number): number {
  const d = (s - ROLLERS.start) / ROLLERS.spacing;
  if (d <= 0 || d >= ROLLERS.count) return 0;
  return (ROLLERS.height * (1 - Math.cos(d * Math.PI * 2))) / 2;
}

/** Height added by jumps, the creek and rollers. */
export function featureHeight(s: number): number {
  const d = wrapDistance(s);
  let height = creekHeight(d) + rollerHeight(d);
  for (const jump of TABLETOPS) height += tabletopHeight(d - jump.start, jump);
  return height;
}

const MAX_BERM = 0.26;

/** Corners are bowls: flat on the inside, curling up into a berm on the outside. */
function bermHeight(curvature: number, n: number): number {
  const outward = curvature > 0 ? -n : n;
  const strength = MAX_BERM * smoothstep(0.012, 0.05, Math.abs(curvature));
  return (strength * Math.max(0, outward + 3) ** 2) / 13;
}

const scratch = createTrackPoint();

export function groundHeight(s: number, n: number): number {
  const point = sampleTrack(s, scratch);
  return point.base + featureHeight(s) + bermHeight(point.curvature, n);
}

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

/** `lift` is height above the ground at that spot. */
export function trackToWorld<T extends WorldPoint>(s: number, n: number, lift: number, out: T): T {
  out.y = groundHeight(s, n) + lift;
  out.x = scratch.x - scratch.tz * n;
  out.z = scratch.z + scratch.tx * n;
  return out;
}

const creekPoint = sampleTrack((CREEK_WATER.from + CREEK_WATER.to) / 2, createTrackPoint());
/** The stream runs away from the infield, under the signature jump. */
export const STREAM = {
  x: creekPoint.x,
  fromZ: creekPoint.z - 20,
  toZ: creekPoint.z + 70,
  halfWidth: 8,
  waterY: creekPoint.base - 1.6,
};

/** A flat clearing beside the start line for the prize-giving. */
export const PODIUM = { x: -22, y: 0.4, z: -31, radius: 13 };
export const SKIRT_HALF_WIDTH = 15;

/** Ground height just beside the track, where the ribbon slopes down to the grass. */
export function roadsideHeight(s: number, n: number): number {
  if (Math.abs(n) <= RIBBON_HALF_WIDTH) return groundHeight(s, n);
  const edge = groundHeight(s, Math.sign(n) * RIBBON_HALF_WIDTH);
  const land = terrainAt(scratch.x - scratch.tz * n, scratch.z + scratch.tx * n).height;
  const t = Math.min(1, (Math.abs(n) - RIBBON_HALF_WIDTH) / (SKIRT_HALF_WIDTH - RIBBON_HALF_WIDTH));
  return edge + (land - edge) * t;
}

const TERRAIN_STRIDE = 4;

/** Distance from the centreline and the height of the land there. */
export function terrainAt(x: number, z: number): { height: number; distance: number } {
  let nearest = Infinity;
  let weightSum = 0;
  let heightSum = 0;
  for (let i = 0; i < TABLE.points.length; i += TERRAIN_STRIDE) {
    const point = TABLE.points[i];
    const squared = (point.x - x) ** 2 + (point.z - z) ** 2;
    nearest = Math.min(nearest, squared);
    const weight = 1 / (squared + 4) ** 2;
    weightSum += weight;
    heightSum += point.base * weight;
  }
  const distance = Math.sqrt(nearest);
  const hills = 3.2 + 2.6 * Math.sin(x * 0.045 + 1) * Math.cos(z * 0.05) + 1.6 * Math.sin(x * 0.09 - z * 0.07);
  let height = heightSum / weightSum - 0.9 + Math.max(0, hills) * smoothstep(16, 44, distance);
  height -= streamDepth(x, z) * (height - (STREAM.waterY - 1.2));
  const clearing = 1 - smoothstep(PODIUM.radius, PODIUM.radius + 14, Math.hypot(x - PODIUM.x, z - PODIUM.z));
  height += clearing * smoothstep(16, 22, distance) * (PODIUM.y - height);
  return { height, distance };
}

function streamDepth(x: number, z: number): number {
  const across = 1 - smoothstep(STREAM.halfWidth - 1, STREAM.halfWidth + 6, Math.abs(x - STREAM.x));
  return across * smoothstep(STREAM.fromZ - 6, STREAM.fromZ + 2, z);
}

export function smoothstep(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
