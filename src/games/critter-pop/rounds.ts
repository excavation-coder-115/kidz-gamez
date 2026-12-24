import type { ChildProfile } from '../../contracts/arcade';

export const SPECIES = ['bunny', 'frog', 'mole', 'chick', 'hedgehog'] as const;
export const COLORS = ['red', 'blue', 'yellow', 'purple'] as const;
export type Species = (typeof SPECIES)[number];
export type ColorName = (typeof COLORS)[number];
export type ShapeName = 'heart' | 'star' | 'circle' | 'square';
export type Band = 'little' | 'big';
export type PromptKind = 'species' | 'color' | 'shape' | 'count' | 'pair' | 'not' | 'sum';
export type Rng = () => number;

/** Every colour always wears the same badge, so colour is never the only cue. */
export const BADGE: Record<ColorName, ShapeName> = {
  red: 'heart',
  blue: 'star',
  yellow: 'circle',
  purple: 'square',
};

export interface Critter {
  species: Species;
  color: ColorName;
}

export interface Rule {
  species?: Species;
  color?: ColorName;
  /** Match everyone the rest of the rule does not describe. */
  negate?: boolean;
}

export interface Prompt {
  kind: PromptKind;
  rule: Rule;
  /** Pops needed, split the way the sign shows them: [2, 1] is the sum 2 + 1. */
  groups: number[];
  need: number;
  /** Short words for the sign. The picture carries the same meaning. */
  text: string;
  speech: string;
}

export interface Tuning {
  distractors: number;
  /** Whether a distractor that leaves is replaced. */
  refillDistractors: boolean;
  maxMatchesUp: number;
  /** Seconds a critter waits before it wanders off. */
  stay: number;
  spawnGap: number;
  hintAfter: number;
  /** Chance that a distractor shares something with the target. */
  lookalikes: number;
}

export interface Tally {
  pops: number;
  misses: number;
  cleanRounds: number;
}

export const ROUND_COUNT = 8;
export const BURROW_COUNT = 9;
export const MIN_SKILL = -2;
export const MAX_SKILL = 2;

const PLURAL: Record<Species, string> = {
  bunny: 'bunnies',
  frog: 'frogs',
  mole: 'moles',
  chick: 'chicks',
  hedgehog: 'hedgehogs',
};
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

const SCHEDULE: Record<Band, PromptKind[][]> = {
  little: [
    ['species'],
    ['color'],
    ['species', 'color'],
    ['count'],
    ['shape'],
    ['count', 'species'],
    ['color', 'shape'],
    ['count'],
  ],
  big: [['species', 'color'], ['count'], ['pair'], ['shape', 'count'], ['pair', 'sum'], ['not'], ['sum'], ['pair', 'not']],
};
/** What a trickier prompt becomes for a child who is finding the game hard. */
const EASIER: Partial<Record<PromptKind, PromptKind>> = { pair: 'color', not: 'species', sum: 'count' };

const ALL_CRITTERS: Critter[] = SPECIES.flatMap((species) => COLORS.map((color) => ({ species, color })));

export function bandFor(profile: ChildProfile | null): Band {
  return profile && profile.ageBand.min >= 6 ? 'big' : 'little';
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(items: readonly T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)];
}

export function matches(rule: Rule, critter: Critter): boolean {
  const described =
    (rule.species === undefined || rule.species === critter.species) &&
    (rule.color === undefined || rule.color === critter.color);
  return rule.negate ? !described : described;
}

export function numberWord(value: number): string {
  return NUMBER_WORDS[value] ?? String(value);
}

export function createPrompt(band: Band, round: number, skill: number, rng: Rng, previous?: Prompt): Prompt {
  const schedule = SCHEDULE[band];
  const planned = pick(schedule[Math.min(round, schedule.length - 1)], rng);
  const kind = skill <= -1 ? (EASIER[planned] ?? planned) : planned;
  const rule = createRule(kind, band, rng, previous?.rule);
  const groups = createGroups(kind, band, round, skill, rng);
  const need = groups.reduce((sum, value) => sum + value, 0);
  return { kind, rule, groups, need, ...describePrompt(kind, rule, groups) };
}

export function tuningFor(band: Band, skill: number): Tuning {
  if (band === 'little') {
    return {
      distractors: Math.round(3 + skill * 0.75),
      refillDistractors: false,
      maxMatchesUp: BURROW_COUNT,
      stay: Infinity,
      spawnGap: 0.2,
      hintAfter: 4 + skill * 0.5,
      lookalikes: 0.3,
    };
  }
  return {
    distractors: Math.round(4 + skill * 0.75),
    refillDistractors: true,
    maxMatchesUp: 3,
    stay: 6 - skill * 1.2,
    spawnGap: 0.36 - skill * 0.06,
    hintAfter: 6 + skill * 0.75,
    lookalikes: 0.6 + skill * 0.15,
  };
}

/** Eases off quickly when a round was hard and picks up slowly when rounds go well. */
export function adaptSkill(skill: number, round: { misses: number; hinted: boolean }): number {
  const step = round.misses >= 2 || round.hinted ? -1 : round.misses === 0 ? 0.5 : 0;
  return Math.max(MIN_SKILL, Math.min(MAX_SKILL, skill + step));
}

export function createMatch(rule: Rule, rng: Rng): Critter {
  return pick(ALL_CRITTERS.filter((critter) => matches(rule, critter)), rng);
}

export function createDistractor(rule: Rule, lookalikes: number, rng: Rng): Critter {
  const others = ALL_CRITTERS.filter((critter) => !matches(rule, critter));
  const similar = others.filter((critter) => critter.species === rule.species || critter.color === rule.color);
  return pick(similar.length > 0 && rng() < lookalikes ? similar : others, rng);
}

/** Matching critters that should be out while `remaining` pops are still needed. */
export function matchesWanted(prompt: Prompt, remaining: number, tuning: Tuning): number {
  // Counting only means something when there are more critters than the number asked for.
  const spare = prompt.kind === 'count' || prompt.kind === 'sum' ? 1 : 0;
  return remaining > 0 ? Math.min(remaining + spare, tuning.maxMatchesUp) : 0;
}

export function distractorsWanted(prompt: Prompt, tuning: Tuning): number {
  const room = BURROW_COUNT - 1 - matchesWanted(prompt, prompt.need, tuning);
  return Math.max(1, Math.min(tuning.distractors, room));
}

/** What to say about a critter that does not match, so a wrong tap still teaches something. */
export function describeMiss(prompt: Prompt, critter: Critter): string {
  const { kind, rule } = prompt;
  if (rule.negate) return `Everyone except the ${ruleName(rule)}!`;
  if (rule.species && rule.species !== critter.species) return `That's a ${critter.species}!`;
  return kind === 'shape' ? `That's a ${BADGE[critter.color]}!` : `That one is ${critter.color}!`;
}

export function starsFor(tally: Tally, band: Band): 1 | 2 | 3 {
  const taps = tally.pops + tally.misses;
  const accuracy = taps === 0 ? 0 : tally.pops / taps;
  const [three, two] = band === 'little' ? [0.75, 0.5] : [0.85, 0.65];
  if (accuracy >= three) return 3;
  return accuracy >= two ? 2 : 1;
}

export function scoreFor(tally: Tally): number {
  return tally.pops * 10 + tally.cleanRounds * 20;
}

export function coinsFor(tally: Tally): number {
  return Math.min(20, Math.floor(tally.pops / 3) + tally.cleanRounds);
}

function createRule(kind: PromptKind, band: Band, rng: Rng, previous?: Rule): Rule {
  const species = pick(SPECIES.filter((entry) => entry !== previous?.species), rng);
  const color = pick(COLORS.filter((entry) => entry !== previous?.color), rng);
  switch (kind) {
    case 'species':
    case 'sum':
      return { species };
    case 'color':
    case 'shape':
      return { color };
    case 'pair':
      return { species, color };
    case 'count':
      return band === 'big' && rng() < 0.4 ? { color } : { species };
    case 'not':
      return rng() < 0.6 ? { species, negate: true } : { color, negate: true };
  }
}

function createGroups(kind: PromptKind, band: Band, round: number, skill: number, rng: Rng): number[] {
  const between = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  if (kind === 'sum') return skill >= 1 ? [between(2, 3), between(1, 2)] : [between(1, 2), between(1, 2)];
  if (band === 'little') return [skill < 0 || round < 2 ? 2 : between(2, 3)];
  if (kind === 'count') return [skill < 0 ? between(2, 3) : between(3, 5)];
  return [kind === 'not' ? 4 : 3];
}

function ruleName({ species, color }: Rule): string {
  if (species) return color ? `${color} ${PLURAL[species]}` : PLURAL[species];
  return `${color} ones`;
}

function describePrompt(kind: PromptKind, rule: Rule, groups: number[]): { text: string; speech: string } {
  const name = kind === 'shape' && rule.color ? `${BADGE[rule.color]}s` : ruleName(rule);
  if (rule.negate) return { text: `Not the ${name}`, speech: `Pop everyone except the ${name}!` };
  if (kind === 'count' || kind === 'sum') {
    return { text: `${groups.join(' + ')} ${name}`, speech: `Pop ${groups.map(numberWord).join(' plus ')} ${name}!` };
  }
  return { text: `Find the ${name}`, speech: `Find the ${name}!` };
}
