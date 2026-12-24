import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { buildBadge, buildSpecies, CRITTER_COLORS, type SpeciesParts } from './critter-parts';
import { COLORS, SPECIES, type ColorName, type Critter, type Species } from './rounds';
import { paintedMaterial } from './shapes';

type Mood = 'hidden' | 'rising' | 'idle' | 'happy' | 'nope' | 'leaving' | 'cheer';

const RISE_SECONDS = 0.5;
const HAPPY_SECONDS = 1.35;
const NOPE_SECONDS = 1.15;
const LEAVE_SECONDS = 0.35;
const DEPTH = 2.9;
const LEAN_BACK = -0.22;

/** Geometries and materials that every critter shares. */
export class CritterKit {
  readonly species: Record<Species, SpeciesParts>;
  readonly badges: Record<ColorName, THREE.BufferGeometry>;
  readonly coats: Record<ColorName | 'plain', THREE.MeshLambertMaterial>;
  /** The coat colour multiplied by an arm's own vertex colours. */
  readonly sleeves: Record<ColorName | 'plain', THREE.MeshLambertMaterial>;
  readonly painted = paintedMaterial();

  constructor() {
    this.species = mapKeys(SPECIES, buildSpecies);
    this.badges = mapKeys(COLORS, buildBadge);
    const coatColor = (name: ColorName | 'plain') => (name === 'plain' ? 0xe9dcc3 : CRITTER_COLORS[name]);
    const names = [...COLORS, 'plain'] as const;
    this.coats = mapKeys(names, (name) => new THREE.MeshLambertMaterial({ color: coatColor(name), flatShading: true }));
    this.sleeves = mapKeys(
      names,
      (name) => new THREE.MeshLambertMaterial({ color: coatColor(name), flatShading: true, vertexColors: true }),
    );
  }

  dispose(): void {
    for (const { tinted, details, eyes, happyEyes, arm } of Object.values(this.species)) {
      [tinted, details, eyes, happyEyes, arm].forEach((geometry) => geometry.dispose());
    }
    Object.values(this.badges).forEach((badge) => badge.dispose());
    [...Object.values(this.coats), ...Object.values(this.sleeves), this.painted].forEach((material) => material.dispose());
  }
}

/** The meshes of one critter. `dress` swaps parts, so views are reused and never rebuilt. */
export class CritterModel {
  readonly group = new THREE.Group();
  readonly armL = new THREE.Mesh();
  readonly armR = new THREE.Mesh();
  private readonly coat = new THREE.Mesh();
  private readonly details = new THREE.Mesh();
  private readonly eyes = new THREE.Mesh();
  private readonly badge = new THREE.Mesh();
  private parts: SpeciesParts;

  constructor(private readonly kit: CritterKit) {
    this.parts = kit.species.bunny;
    this.coat.castShadow = true;
    this.badge.position.set(0, 0.62, 0.55);
    this.group.add(this.coat, this.details, this.eyes, this.badge, this.armL, this.armR);
    this.dress('bunny', null);
  }

  /** `null` leaves the critter plain, for signs that are only about the species. */
  dress(species: Species, color: ColorName | null): void {
    this.parts = this.kit.species[species];
    this.coat.geometry = this.parts.tinted;
    this.coat.material = this.kit.coats[color ?? 'plain'];
    this.details.geometry = this.parts.details;
    this.details.material = this.eyes.material = this.badge.material = this.kit.painted;
    this.badge.visible = color !== null;
    if (color) this.badge.geometry = this.kit.badges[color];
    this.eyes.position.y = this.parts.eyeHeight;
    this.setHappy(false);
    const pinkPaws = species === 'mole';
    [this.armL, this.armR].forEach((arm, i) => {
      arm.geometry = this.parts.arm;
      arm.material = pinkPaws ? this.kit.painted : this.kit.sleeves[color ?? 'plain'];
      arm.position.set((i === 0 ? -1 : 1) * this.parts.shoulder.x, this.parts.shoulder.y, 0.12);
    });
    this.poseArms(0, 0);
  }

  setHappy(happy: boolean): void {
    this.eyes.geometry = happy ? this.parts.happyEyes : this.parts.eyes;
    this.eyes.scale.y = 1;
  }

  blink(openness: number): void {
    this.eyes.scale.y = openness;
  }

  /** 0 is resting by the side, 1 is straight up. */
  poseArms(left: number, right: number): void {
    this.armL.rotation.z = 2.5 - left * 2.2;
    this.armR.rotation.z = -2.5 + right * 2.2;
  }
}

/** One burrow's critter and its little performances. Animation only; the board owns the rules. */
export class CritterView {
  readonly root = new THREE.Group();
  private readonly model: CritterModel;
  private mood: Mood = 'hidden';
  private age = 0;
  private startY = -DEPTH;
  private blinkIn = 1 + Math.random() * 3;
  private readonly offset = Math.random() * 10;

  constructor(
    kit: CritterKit,
    private readonly calm: boolean,
  ) {
    this.model = new CritterModel(kit);
    this.model.group.rotation.x = LEAN_BACK;
    this.root.add(this.model.group);
    this.root.visible = false;
  }

  get isOut(): boolean {
    return this.mood === 'rising' || this.mood === 'idle' || this.mood === 'cheer';
  }

  appear({ species, color }: Critter): void {
    this.model.dress(species, color);
    this.setMood('rising');
    this.model.group.position.y = -DEPTH;
  }

  happy(): void {
    this.model.setHappy(true);
    this.setMood('happy');
  }

  nope(): void {
    this.setMood('nope');
  }

  /** Joins in when a round is won. */
  cheer(): void {
    if (!this.isOut) return;
    this.model.setHappy(true);
    this.setMood('cheer');
  }

  leave(): void {
    if (this.isOut) this.setMood('leaving');
  }

  hide(): void {
    this.setMood('hidden');
  }

  update(dt: number, time: number, waving: boolean): void {
    this.root.visible = this.mood !== 'hidden';
    if (!this.root.visible) return;
    this.age += dt;
    const { group } = this.model;
    group.rotation.set(LEAN_BACK, 0, 0);
    switch (this.mood) {
      case 'rising':
        this.animateRise();
        break;
      case 'idle':
        this.animateIdle(dt, time, waving);
        break;
      case 'cheer':
        this.animateHops(time);
        break;
      case 'happy':
        this.animateHappy();
        break;
      case 'nope':
        this.animateNope();
        break;
      default:
        this.sink(this.age / LEAVE_SECONDS);
    }
  }

  private setMood(mood: Mood): void {
    this.mood = mood;
    this.age = 0;
    this.startY = this.model.group.position.y;
  }

  private animateRise(): void {
    const t = Math.min(1, this.age / RISE_SECONDS);
    // Overshoots, then settles: the "boing" of a spring toy.
    const spring = 1 - Math.exp(-7 * t) * Math.cos(t * 9.5);
    this.model.group.position.y = -DEPTH * (1 - spring);
    this.stretch(1 + 0.35 * Math.sin(t * Math.PI * 2) * (1 - t));
    this.model.poseArms(1 - t, 1 - t);
    if (t === 1) this.setMood('idle');
  }

  private animateIdle(dt: number, time: number, waving: boolean): void {
    const phase = time * 2.4 + this.offset;
    const hop = waving && !this.calm ? Math.abs(Math.sin(time * 5)) : 0;
    this.model.group.position.y = hop * 0.4;
    this.model.group.rotation.z = Math.sin(phase) * 0.05;
    this.model.group.rotation.y = Math.sin(phase * 0.37) * 0.22;
    this.stretch(1 + Math.sin(phase * 1.6) * 0.03 + hop * 0.08);
    const wave = 0.75 + Math.sin(time * 11) * 0.25;
    this.model.poseArms(waving ? wave : 0.05, waving ? wave : 0.05);
    this.blinkIn -= dt;
    if (this.blinkIn < -0.14) this.blinkIn = 1.5 + Math.random() * 3;
    this.model.blink(this.blinkIn < 0 ? 0.12 : 1);
  }

  private animateHops(time: number): void {
    const hop = Math.abs(Math.sin(time * 6 + this.offset));
    this.model.group.position.y = this.calm ? 0 : hop * 0.7;
    this.stretch(0.92 + hop * 0.16);
    this.model.poseArms(0.7 + hop * 0.3, 0.7 + hop * 0.3);
  }

  private animateHappy(): void {
    const t = Math.min(1, this.age / HAPPY_SECONDS);
    const squash = 0.14;
    if (t < squash) {
      this.stretch(1 - 0.35 * Math.sin((t / squash) * Math.PI));
      return;
    }
    const jump = (t - squash) / (1 - squash);
    const { group } = this.model;
    group.position.y = Math.sin(jump * Math.PI) * 2.1 - DEPTH * jump ** 5;
    group.rotation.y = easeOut(Math.min(1, jump * 1.3)) * Math.PI * (this.calm ? 0 : 4);
    this.stretch(1 + 0.18 * Math.cos(jump * Math.PI * 2));
    this.model.poseArms(1, 1);
    if (t === 1) this.hide();
  }

  private animateNope(): void {
    const { group } = this.model;
    const shake = Math.min(1, this.age / (NOPE_SECONDS - LEAVE_SECONDS));
    group.position.y = 0;
    group.rotation.y = Math.sin(shake * Math.PI * 6) * 0.6 * (1 - shake * 0.4);
    this.stretch(0.9);
    // Paws over the eyes: a silly "not me", never a telling-off.
    this.model.poseArms(0.72, 0.72);
    this.model.blink(0.14);
    if (shake === 1) this.sink((this.age - NOPE_SECONDS + LEAVE_SECONDS) / LEAVE_SECONDS, 0);
  }

  private sink(progress: number, from = this.startY): void {
    const t = Math.min(1, progress);
    this.model.group.position.y = from + (-DEPTH - from) * t * t;
    this.stretch(1 + 0.15 * Math.sin(t * Math.PI));
    if (t === 1) this.hide();
  }

  /** Keeps volume roughly constant, like squeezing a rubber toy. */
  private stretch(tall: number): void {
    const wide = 1 / Math.sqrt(tall);
    this.model.group.scale.set(wide, tall, wide);
  }
}

export const HINT_COLOR = PALETTE.mustard;

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

function mapKeys<K extends string, V>(keys: readonly K[], create: (key: K) => V): Record<K, V> {
  return Object.fromEntries(keys.map((key) => [key, create(key)])) as Record<K, V>;
}
