import { integrateSpin, resetOrientation, settleFlat, type Orientable } from './orientation';
import { structureRadius, type BlockKind, type BlockShape, type BlockSpec, type Rng } from './structures';

/**
 * Toy physics for the yard. Blocks in a structure are frozen until something disturbs them; then they fly,
 * tumble, come to rest on a face and are tidied away. Not a general physics engine: standing blocks are
 * axis-aligned boxes, and moving ones collide as spheres and rest on whatever their centre is above.
 */
export type BlockState = 'free' | 'dropping' | 'standing' | 'loose' | 'asleep';

export interface Block extends Orientable {
  state: BlockState;
  /** Changes each time the slot is reused, so stale references can be spotted. */
  serial: number;
  kind: BlockKind;
  shape: BlockShape;
  color: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  mass: number;
  toughness: number;
  /** Seconds before this block can be damaged again. */
  guard: number;
  /** Seconds since the block last changed state. */
  age: number;
  /** Counts down to the burst of a lit boom box; 0 when unlit. */
  fuse: number;
  /** 1 while solid, shrinking to 0 as debris is tidied away. */
  scale: number;
  structure: Structure | null;
  /** Standing: the blocks underneath. Asleep: the single block it rests on, if any. */
  supports: Block[];
  supportSerial: number;
  dependents: Block[];
}

export interface Structure {
  x: number;
  z: number;
  radius: number;
  total: number;
  standing: number;
  state: 'dropping' | 'standing' | 'down';
  dropY: number;
  dropSpeed: number;
}

/** A moving solid (the vehicle) that hits blocks. Reused every step. */
export interface Bumper {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  halfWidth: number;
  halfLength: number;
  height: number;
  smash: number;
}

export interface SimEvents {
  /** A block left a structure. `power` is its launch speed. */
  onKnock(block: Block, power: number): void;
  /** A heavy block was hit but held. */
  onThud(block: Block): void;
  onBoom(x: number, y: number, z: number): void;
  onFlattened(structure: Structure): void;
  onLanded(structure: Structure): void;
}

export interface SimOptions {
  /** The fence sits at ±halfSize on both axes. */
  halfSize: number;
  events: SimEvents;
  rng?: Rng;
  capacity?: number;
  groundHeight?: (x: number, z: number) => number;
}

export const BOOM_RADIUS = 7.5;
const GRAVITY = 24;
const FENCE_HEIGHT = 1.7;
const OUTSIDE_MARGIN = 16;
const CONTACT = 0.08;
const MAX_SPEED = 45;
const DEBRIS_SECONDS = 5;
const MAX_LOOSE_SECONDS = 7;
const FADE_SECONDS = 0.35;
const FLATTENED_SHARE = 0.35;
const BOOM_FUSE = 0.45;
const HEAVY_TOUGHNESS = 2.2;
const DROP_HEIGHT = 32;
const KNOCK_MOMENTUM: Record<BlockKind, number> = { plain: 3.2, gold: 3.2, boom: 3.2, heavy: 26 };
const WAKE_MOMENTUM = 1.4;
/** Blocks never slow the vehicle below this, so it cannot bog down inside a structure. */
const PLOUGH_SPEED = 6;

export class BlockSim {
  readonly blocks: Block[];
  readonly structures: Structure[] = [];
  private readonly half: number;
  private readonly events: SimEvents;
  private readonly rng: Rng;
  private readonly groundHeight: (x: number, z: number) => number;
  /** Standing blocks that lost something underneath and need a support check. */
  private readonly unsettled: Block[] = [];

  constructor({ halfSize, events, rng = Math.random, capacity = 320, groundHeight = () => 0 }: SimOptions) {
    this.half = halfSize;
    this.events = events;
    this.rng = rng;
    this.groundHeight = groundHeight;
    this.blocks = Array.from({ length: capacity }, createBlock);
  }

  reset(): void {
    this.blocks.forEach(release);
    this.structures.length = 0;
    this.unsettled.length = 0;
  }

  /** Returns null when there are not enough free slots; debris clears within a few seconds, so try again. */
  addStructure(specs: BlockSpec[], x: number, z: number, fromSky = false): Structure | null {
    const slots = this.blocks.filter((block) => block.state === 'free').slice(0, specs.length);
    if (slots.length < specs.length) return null;
    const structure: Structure = {
      x,
      z,
      radius: structureRadius(specs),
      total: specs.length,
      standing: specs.length,
      state: fromSky ? 'dropping' : 'standing',
      dropY: fromSky ? DROP_HEIGHT : 0,
      dropSpeed: 0,
    };
    slots.forEach((block, i) => occupy(block, specs[i], structure));
    linkSupports(slots);
    this.structures.push(structure);
    return structure;
  }

  step(dt: number): void {
    for (const structure of this.structures) this.stepDrop(structure, dt);
    this.checkSupports();
    for (const block of this.blocks) {
      if (block.state === 'free') continue;
      block.age += dt;
      block.guard = Math.max(0, block.guard - dt);
      if (block.fuse > 0) this.burnFuse(block, dt);
      if (block.state === 'loose') this.stepLoose(block, dt);
      else if (block.state === 'asleep') this.stepAsleep(block, dt);
    }
    this.retireFlattened();
  }

  /** The closest block still standing in a structure: what is left may be nowhere near its centre. */
  nearestStanding(structure: Structure, x: number, z: number): Block | null {
    let nearest: Block | null = null;
    let best = Infinity;
    for (const b of this.blocks) {
      if (b.structure !== structure || b.state !== 'standing') continue;
      const distance = Math.hypot(b.x - x, b.z - z);
      if (distance < best) {
        best = distance;
        nearest = b;
      }
    }
    return nearest;
  }

  /** Knocks and shoves blocks out of the vehicle's way, and slows the vehicle accordingly. */
  hitWith(bumper: Bumper): void {
    const forwardX = Math.sin(bumper.heading);
    const forwardZ = Math.cos(bumper.heading);
    for (const b of this.blocks) {
      if (b.state === 'free' || b.state === 'dropping' || b.scale < 1) continue;
      const dx = b.x - bumper.x;
      const dz = b.z - bumper.z;
      const ahead = dx * forwardX + dz * forwardZ;
      const side = dx * forwardZ - dz * forwardX;
      const depthAhead = bumper.halfLength + Math.abs(forwardX) * b.ex + Math.abs(forwardZ) * b.ez - Math.abs(ahead);
      const depthSide = bumper.halfWidth + Math.abs(forwardZ) * b.ex + Math.abs(forwardX) * b.ez - Math.abs(side);
      if (depthAhead <= 0 || depthSide <= 0) continue;
      if (b.y - b.ey > bumper.y + bumper.height || b.y + b.ey < bumper.y + 0.1) continue;

      if (b.state === 'loose') {
        shove(b, bumper, forwardX, forwardZ, ahead, side, depthAhead, depthSide);
      } else if (b.state === 'standing' && b.kind === 'heavy' && !this.damageHeavy(b, bumper)) {
        const back = depthAhead < depthSide;
        const push = (back ? depthAhead : depthSide) + 0.01;
        const sign = -Math.sign(back ? ahead : side) || -1;
        bumper.x += (back ? forwardX : forwardZ) * push * sign;
        bumper.z += (back ? forwardZ : -forwardX) * push * sign;
        if (back && Math.sign(bumper.speed) === Math.sign(ahead)) bumper.speed *= -0.35;
      } else {
        this.launch(b, bumper, forwardX, forwardZ, side);
      }
    }
  }

  /** Throws everything within `radius` outwards. Heavy blocks only budge when `breakHeavy` is set. */
  blast(x: number, y: number, z: number, radius: number, power: number, breakHeavy = true): void {
    for (const b of this.blocks) {
      if (b.state === 'free' || b.state === 'dropping') continue;
      if (b.kind === 'heavy' && b.state === 'standing' && !breakHeavy) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const dz = b.z - z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance >= radius) continue;
      const push = (power * (1 - (distance / radius) * 0.6)) / Math.sqrt(b.mass);
      const flat = Math.hypot(dx, dz) || 1;
      this.loosen(b, (dx / flat) * push, push * (0.5 + this.rng() * 0.4), (dz / flat) * push);
    }
  }

  /** Rolls a ball through the blocks. Returns how many it hit so the caller can slow it down. */
  hitWithBall(x: number, y: number, z: number, radius: number, vx: number, vz: number): number {
    const speed = Math.hypot(vx, vz);
    let hits = 0;
    for (const b of this.blocks) {
      if (b.state === 'free' || b.state === 'dropping' || b.scale < 1) continue;
      const dx = b.x - x;
      const dz = b.z - z;
      const gapX = Math.max(0, Math.abs(dx) - b.ex);
      const gapY = Math.max(0, Math.abs(b.y - y) - b.ey);
      const gapZ = Math.max(0, Math.abs(dz) - b.ez);
      if (gapX * gapX + gapY * gapY + gapZ * gapZ >= radius * radius) continue;
      const flat = Math.hypot(dx, dz) || 1;
      const wasLoose = b.state === 'loose';
      this.loosen(b, vx * 0.7 + (dx / flat) * (2 + speed * 0.4), wasLoose ? 0 : 2 + speed * 0.25, vz * 0.7 + (dz / flat) * (2 + speed * 0.4));
      if (!wasLoose) hits += 1;
    }
    return hits;
  }

  /** Sets a block moving. Counts as a knock only if it was still part of a structure. */
  loosen(b: Block, vx: number, vy: number, vz: number): void {
    const wasStanding = b.state === 'standing';
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    limitSpeed(b);
    if (b.state === 'loose') return;
    b.state = 'loose';
    b.age = 0;
    b.scale = 1;
    const power = Math.hypot(b.vx, b.vy, b.vz);
    const spin = 0.6 + power * 0.25;
    b.wx = b.vz * 0.5 + (this.rng() - 0.5) * spin;
    b.wy = (this.rng() - 0.5) * spin;
    b.wz = -b.vx * 0.5 + (this.rng() - 0.5) * spin;
    if (!wasStanding) return;
    if (b.structure) b.structure.standing -= 1;
    for (const above of b.dependents) this.unsettled.push(above);
    if (b.kind === 'boom' && b.fuse === 0) b.fuse = BOOM_FUSE;
    this.events.onKnock(b, power);
  }

  private launch(b: Block, bumper: Bumper, forwardX: number, forwardZ: number, side: number): void {
    const punch = Math.max(2.5, Math.abs(bumper.speed)) * (0.35 + 0.55 * bumper.smash);
    const weight = Math.sqrt(Math.max(0.7, b.mass));
    const forward = (Math.sign(bumper.speed) || 1) * punch * (0.7 + this.rng() * 0.5);
    const sideways = (side / bumper.halfWidth) * punch * 0.35 + (this.rng() - 0.5) * 2;
    this.loosen(
      b,
      (forwardX * forward + forwardZ * sideways) / weight,
      (1.5 + punch * (0.18 + this.rng() * 0.3)) / weight,
      (forwardZ * forward - forwardX * sideways) / weight,
    );
    // Ploughing through costs speed, and hard hitters keep more of it.
    if (Math.abs(bumper.speed) > PLOUGH_SPEED) bumper.speed *= 1 - Math.min(0.2, (0.085 * b.mass) / bumper.smash ** 1.5);
  }

  /** Returns true once the block gives way. */
  private damageHeavy(b: Block, bumper: Bumper): boolean {
    if (b.guard > 0) return false;
    b.guard = 0.3;
    b.toughness -= bumper.smash * Math.max(0.5, Math.min(1.5, Math.abs(bumper.speed) / 15));
    if (b.toughness <= 0) return true;
    this.events.onThud(b);
    return false;
  }

  private stepDrop(structure: Structure, dt: number): void {
    if (structure.state !== 'dropping') return;
    structure.dropSpeed += GRAVITY * 1.6 * dt;
    structure.dropY -= structure.dropSpeed * dt;
    if (structure.dropY > 0) return;
    structure.dropY = 0;
    structure.state = 'standing';
    for (const b of this.blocks) {
      if (b.structure === structure && b.state === 'dropping') b.state = 'standing';
      else if (b.state === 'loose' || b.state === 'asleep') this.clearFootprint(b, structure);
    }
    this.events.onLanded(structure);
  }

  private clearFootprint(b: Block, structure: Structure): void {
    const dx = b.x - structure.x;
    const dz = b.z - structure.z;
    const distance = Math.hypot(dx, dz) || 1;
    if (distance > structure.radius + 0.5) return;
    // Pop debris out to the rim so nothing is left inside the new blocks.
    b.x = structure.x + (dx / distance) * (structure.radius + 0.6);
    b.z = structure.z + (dz / distance) * (structure.radius + 0.6);
    this.loosen(b, (dx / distance) * 7, 5, (dz / distance) * 7);
  }

  private checkSupports(): void {
    // Only what is queued now, so a collapse ripples up one layer per step.
    const count = this.unsettled.length;
    for (let i = 0; i < count; i += 1) {
      const b = this.unsettled[i];
      if (b.state !== 'standing') continue;
      const cause = b.supports.find((support) => support.state !== 'standing');
      // Forget lost supports now: their slots will be reused somewhere else in the yard.
      b.supports = b.supports.filter((support) => support.state === 'standing');
      if (isSupported(b)) continue;
      const leanX = (cause?.vx ?? 0) * 0.22 + (this.rng() - 0.5) * 1.6;
      const leanZ = (cause?.vz ?? 0) * 0.22 + (this.rng() - 0.5) * 1.6;
      this.loosen(b, leanX, 0, leanZ);
    }
    this.unsettled.splice(0, count);
  }

  private retireFlattened(): void {
    for (let i = this.structures.length - 1; i >= 0; i -= 1) {
      const structure = this.structures[i];
      if (structure.state !== 'standing' || structure.standing > structure.total * FLATTENED_SHARE) continue;
      structure.state = 'down';
      this.structures.splice(i, 1);
      // The last few stragglers topple by themselves so nobody has to hunt for them.
      for (const b of this.blocks) {
        if (b.structure !== structure || b.state !== 'standing') continue;
        this.loosen(b, (this.rng() - 0.5) * 5, 3 + this.rng() * 3, (this.rng() - 0.5) * 5);
      }
      this.events.onFlattened(structure);
    }
  }

  private burnFuse(b: Block, dt: number): void {
    b.fuse -= dt;
    if (b.fuse > 0) return;
    const { x, y, z } = b;
    release(b);
    this.blast(x, y - 0.6, z, BOOM_RADIUS, 17);
    this.events.onBoom(x, y, z);
  }

  private stepAsleep(b: Block, dt: number): void {
    const support = b.supports[0];
    if (support && (support.serial !== b.supportSerial || !isSolid(support))) {
      this.loosen(b, 0, 0, 0);
      return;
    }
    if (b.age < DEBRIS_SECONDS) return;
    b.scale -= dt / FADE_SECONDS;
    if (b.scale <= 0) release(b);
  }

  private stepLoose(b: Block, dt: number): void {
    const wasInside = Math.abs(b.x) <= this.half && Math.abs(b.z) <= this.half;
    b.vy -= GRAVITY * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    integrateSpin(b, dt);

    let floor = this.groundHeight(b.x, b.z);
    let support: Block | null = null;
    let squeezed = false;
    for (const other of this.blocks) {
      if (other === b || other.state === 'free' || other.state === 'dropping') continue;
      const dx = b.x - other.x;
      if (dx > 4 || dx < -4) continue;
      const dz = b.z - other.z;
      if (dz > 4 || dz < -4) continue;
      if (other.state === 'loose') {
        bounceApart(b, other, dx, dz);
        continue;
      }
      if (!isSolid(other)) continue;
      const top = other.y + other.ey;
      if (Math.abs(dx) < other.ex && Math.abs(dz) < other.ez && b.y >= top) {
        if (top > floor) {
          floor = top;
          support = other;
        }
      } else if (this.pushOut(b, other, dx, dz)) {
        squeezed = true;
      }
    }
    // A neighbour may have set off a chain that recycled this very block.
    if (b.state !== 'loose') return;

    this.keepInYard(b, wasInside);
    if (b.y - b.ey > floor + 0.01) return;
    b.y = floor + b.ey;
    if (this.touchDown(b, dt, support !== null) && (!squeezed || b.age > 3)) this.sleep(b, support);
    else if (b.age > MAX_LOOSE_SECONDS) this.sleep(b, support);
  }

  /** Ground contact: bounce, tumble while fast, lie flat when slow. Returns true when at rest. */
  private touchDown(b: Block, dt: number, onBlock: boolean): boolean {
    if (b.vy < -3) {
      b.vy *= -0.32;
      b.wx += (this.rng() - 0.5) * 3;
      b.wz += (this.rng() - 0.5) * 3;
    } else if (b.vy < 0) {
      b.vy = 0;
    }
    const slope = this.slideOffSlope(b, dt, onBlock);
    const speed = Math.hypot(b.vx, b.vz);
    const rolling = speed > 2.5;
    const grip = Math.exp(-(rolling ? 1.5 : slope ? 1 : 6) * dt);
    b.vx *= grip;
    b.vz *= grip;
    if (rolling) {
      const blend = Math.min(1, 8 * dt);
      b.wx += (b.vz / b.radius - b.wx) * blend;
      b.wz += (-b.vx / b.radius - b.wz) * blend;
      b.wy *= 1 - blend * 0.3;
      return false;
    }
    return settleFlat(b) && speed < 0.15 && b.vy < 0.5 && !slope;
  }

  private slideOffSlope(b: Block, dt: number, onBlock: boolean): boolean {
    if (onBlock) return false;
    const slopeX = this.groundHeight(b.x + 0.2, b.z) - this.groundHeight(b.x - 0.2, b.z);
    const slopeZ = this.groundHeight(b.x, b.z + 0.2) - this.groundHeight(b.x, b.z - 0.2);
    if (slopeX === 0 && slopeZ === 0) return false;
    const steepness = Math.hypot(slopeX, slopeZ);
    b.vx -= (slopeX / steepness) * 9 * dt;
    b.vz -= (slopeZ / steepness) * 9 * dt;
    return true;
  }

  private sleep(b: Block, support: Block | null): void {
    b.state = 'asleep';
    b.age = 0;
    b.vx = b.vy = b.vz = 0;
    b.wx = b.wy = b.wz = 0;
    b.supports.length = 0;
    if (support) {
      b.supports.push(support);
      b.supportSerial = support.serial;
    }
  }

  /** Pushes a loose block out of the side of a resting one, passing on the hit if it was hard enough. */
  private pushOut(b: Block, other: Block, dx: number, dz: number): boolean {
    const depthX = other.ex + b.radius - Math.abs(dx);
    const depthZ = other.ez + b.radius - Math.abs(dz);
    const depthY = other.ey + b.ey - Math.abs(b.y - other.y);
    if (depthX <= 0 || depthZ <= 0 || depthY <= CONTACT) return false;

    const alongX = depthX < depthZ;
    const direction = Math.sign(alongX ? dx : dz) || 1;
    const closing = -(alongX ? b.vx : b.vz) * direction;
    if (closing > 0) {
      const limit = other.state === 'standing' ? KNOCK_MOMENTUM[other.kind] : WAKE_MOMENTUM;
      if (closing * b.mass > limit) {
        const share = Math.min(0.85, (1.7 * b.mass) / (b.mass + other.mass));
        this.loosen(other, b.vx * share, Math.max(0.8, b.vy * share * 0.5), b.vz * share);
        b.vx *= 0.35;
        b.vz *= 0.35;
        return true;
      }
      if (alongX) b.vx *= -0.25;
      else b.vz *= -0.25;
    }
    const push = Math.min(0.12, alongX ? depthX : depthZ) * direction;
    if (alongX) b.x += push;
    else b.z += push;
    return true;
  }

  private keepInYard(b: Block, wasInside: boolean): void {
    if (wasInside && b.y - b.ey < FENCE_HEIGHT) {
      const limitX = this.half - Math.min(b.ex, this.half);
      const limitZ = this.half - Math.min(b.ez, this.half);
      if (Math.abs(b.x) > limitX) {
        b.x = Math.sign(b.x) * limitX;
        b.vx = -Math.sign(b.x) * Math.abs(b.vx) * 0.45;
      }
      if (Math.abs(b.z) > limitZ) {
        b.z = Math.sign(b.z) * limitZ;
        b.vz = -Math.sign(b.z) * Math.abs(b.vz) * 0.45;
      }
      return;
    }
    const outer = this.half + OUTSIDE_MARGIN;
    if (Math.abs(b.x) > outer) {
      b.x = Math.sign(b.x) * outer;
      b.vx = 0;
    }
    if (Math.abs(b.z) > outer) {
      b.z = Math.sign(b.z) * outer;
      b.vz = 0;
    }
  }
}

/** True when the middle of the block is still above what remains underneath it. */
export function isSupported(b: Block): boolean {
  if (b.y - b.hy < CONTACT) return true;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const support of b.supports) {
    if (support.state !== b.state) continue;
    minX = Math.min(minX, support.x - support.hx);
    maxX = Math.max(maxX, support.x + support.hx);
    minZ = Math.min(minZ, support.z - support.hz);
    maxZ = Math.max(maxZ, support.z + support.hz);
  }
  return b.x >= minX - 0.05 && b.x <= maxX + 0.05 && b.z >= minZ - 0.05 && b.z <= maxZ + 0.05;
}

function isSolid(b: Block): boolean {
  return (b.state === 'standing' || b.state === 'asleep') && b.scale >= 1;
}

function createBlock(): Block {
  return {
    state: 'free', serial: 0, kind: 'plain', shape: 'box', color: 0xffffff,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    hx: 1, hy: 1, hz: 1, ex: 1, ey: 1, ez: 1,
    qx: 0, qy: 0, qz: 0, qw: 1, wx: 0, wy: 0, wz: 0,
    radius: 1, mass: 1, toughness: 0, guard: 0, age: 0, fuse: 0, scale: 1,
    structure: null, supports: [], supportSerial: 0, dependents: [],
  };
}

function release(b: Block): void {
  b.state = 'free';
  b.serial += 1;
  b.structure = null;
  b.fuse = 0;
  b.supports.length = 0;
  b.dependents.length = 0;
}

function occupy(b: Block, spec: BlockSpec, structure: Structure): void {
  const { x, y, z, hx, hy, hz, kind, shape, color } = spec;
  const reference = 0.65 ** 3;
  const mass = Math.max(0.5, Math.min(5, (hx * hy * hz) / reference)) * (kind === 'heavy' ? 1.3 : 1);
  Object.assign(b, {
    state: structure.state === 'dropping' ? 'dropping' : 'standing',
    x: structure.x + x, y, z: structure.z + z, hx, hy, hz, kind, shape, color, mass, structure,
    vx: 0, vy: 0, vz: 0, guard: 0, age: 0, fuse: 0, scale: 1,
    radius: ((hx + hy + hz) / 3) * 0.9,
    toughness: kind === 'heavy' ? HEAVY_TOUGHNESS : 0,
  });
  resetOrientation(b);
}

function linkSupports(blocks: Block[]): void {
  for (const upper of blocks) {
    for (const lower of blocks) {
      const touching = Math.abs(upper.y - upper.hy - (lower.y + lower.hy)) < CONTACT;
      const overlapX = upper.hx + lower.hx - Math.abs(upper.x - lower.x) > CONTACT;
      const overlapZ = upper.hz + lower.hz - Math.abs(upper.z - lower.z) > CONTACT;
      if (upper === lower || !touching || !overlapX || !overlapZ) continue;
      upper.supports.push(lower);
      lower.dependents.push(upper);
    }
  }
}

function limitSpeed(b: Block): void {
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  if (speed <= MAX_SPEED) return;
  const scale = MAX_SPEED / speed;
  b.vx *= scale;
  b.vy *= scale;
  b.vz *= scale;
}

/** Two flying blocks bump like balls. Each pair is seen from both sides, so each side moves only itself. */
function bounceApart(b: Block, other: Block, dx: number, dz: number): void {
  const dy = b.y - other.y;
  const reach = (b.radius + other.radius) * 0.95;
  const squared = dx * dx + dy * dy + dz * dz;
  if (squared >= reach * reach || squared < 1e-6) return;
  const distance = Math.sqrt(squared);
  const nx = dx / distance;
  const ny = dy / distance;
  const nz = dz / distance;
  const push = Math.min(0.06, (reach - distance) / 2);
  b.x += nx * push;
  b.y += ny * push;
  b.z += nz * push;
  const closing = (b.vx - other.vx) * nx + (b.vy - other.vy) * ny + (b.vz - other.vz) * nz;
  if (closing >= 0) return;
  const total = b.mass + other.mass;
  const impulse = -1.25 * closing;
  const mine = (impulse * other.mass) / total;
  const theirs = (impulse * b.mass) / total;
  b.vx += nx * mine;
  b.vy += ny * mine;
  b.vz += nz * mine;
  other.vx -= nx * theirs;
  other.vy -= ny * theirs;
  other.vz -= nz * theirs;
}

/** Slides a loose block off the vehicle: up and over from the roof, otherwise out of the nearest side. */
function shove(
  b: Block,
  bumper: Bumper,
  forwardX: number,
  forwardZ: number,
  ahead: number,
  side: number,
  depthAhead: number,
  depthSide: number,
): void {
  const sideSign = Math.sign(side) || 1;
  if (b.y > bumper.y + bumper.height * 0.8) {
    b.y += 0.08;
    b.vy = Math.max(b.vy, 3.5);
    b.vx += forwardZ * sideSign * 1.2;
    b.vz -= forwardX * sideSign * 1.2;
    return;
  }
  const outOfFront = depthAhead < depthSide;
  const sign = outOfFront ? Math.sign(ahead) || 1 : sideSign;
  const axisX = outOfFront ? forwardX : forwardZ;
  const axisZ = outOfFront ? forwardZ : -forwardX;
  const push = Math.min(0.35, outOfFront ? depthAhead : depthSide) * sign;
  b.x += axisX * push;
  b.z += axisZ * push;
  const wanted = outOfFront ? Math.abs(bumper.speed) * 1.05 + 1 : 3;
  const along = (b.vx * axisX + b.vz * axisZ) * sign;
  if (along >= wanted) return;
  b.vx += axisX * sign * (wanted - along);
  b.vz += axisZ * sign * (wanted - along);
  b.vy = Math.max(b.vy, 1.5);
}
