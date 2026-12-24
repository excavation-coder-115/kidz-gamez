import { describe, expect, test } from 'bun:test';
import { Board, moveSelection } from '../src/games/critter-pop/board';
import {
  adaptSkill,
  BADGE,
  bandFor,
  BURROW_COUNT,
  coinsFor,
  COLORS,
  createDistractor,
  createMatch,
  createPrompt,
  createRng,
  describeMiss,
  distractorsWanted,
  matches,
  matchesWanted,
  MAX_SKILL,
  MIN_SKILL,
  ROUND_COUNT,
  scoreFor,
  SPECIES,
  starsFor,
  tuningFor,
  type Band,
  type Critter,
  type Prompt,
} from '../src/games/critter-pop/rounds';

const BANDS: Band[] = ['little', 'big'];
const SKILLS = [MIN_SKILL, -1, 0, 1, MAX_SKILL];
const EVERYONE: Critter[] = SPECIES.flatMap((species) => COLORS.map((color) => ({ species, color })));

function eachPrompt(check: (prompt: Prompt, band: Band, skill: number, seed: number) => void, seeds = 60): void {
  for (const band of BANDS) {
    for (const skill of SKILLS) {
      for (let seed = 0; seed < seeds; seed += 1) {
        const rng = createRng(seed);
        let previous: Prompt | undefined;
        for (let round = 0; round < ROUND_COUNT; round += 1) {
          const prompt = createPrompt(band, round, skill, rng, previous);
          check(prompt, band, skill, seed);
          previous = prompt;
        }
      }
    }
  }
}

function newBoard(seed: number) {
  const left: number[] = [];
  const board = new Board(createRng(seed), { appear: () => undefined, leave: (burrow) => left.push(burrow) });
  return { board, left };
}

function burrowsWith(board: Board, wanted: boolean): number[] {
  return Array.from({ length: BURROW_COUNT }, (_, i) => i).filter(
    (i) => board.critterAt(i) !== null && board.isMatch(i) === wanted,
  );
}

function wait(board: Board, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) board.update(0.05);
}

function promptOf(kind: Prompt['kind'], rule: Prompt['rule'], groups: number[]): Prompt {
  return { kind, rule, groups, need: groups.reduce((a, b) => a + b, 0), text: '', speech: '' };
}

describe('T16 critter pop prompts', () => {
  test('every prompt has critters that match and critters that do not', () => {
    eachPrompt((prompt) => {
      const matching = EVERYONE.filter((critter) => matches(prompt.rule, critter));
      expect(matching.length).toBeGreaterThan(0);
      expect(matching.length).toBeLessThan(EVERYONE.length);
      expect(prompt.need).toBe(prompt.groups.reduce((sum, value) => sum + value, 0));
      expect(prompt.need).toBeGreaterThanOrEqual(2);
      expect(prompt.need).toBeLessThanOrEqual(5);
      expect(prompt.text.length * prompt.speech.length).toBeGreaterThan(0);
      expect(prompt.speech).not.toContain('undefined');
    });
  });

  test('the same words never describe two different rules', () => {
    const seen = new Map<string, string>();
    eachPrompt((prompt) => {
      const rule = JSON.stringify([prompt.rule.species, prompt.rule.color, prompt.rule.negate ?? false, prompt.groups]);
      const known = seen.get(`${prompt.kind} ${prompt.text} ${prompt.need}`);
      if (known) expect(rule).toBe(known);
      seen.set(`${prompt.kind} ${prompt.text} ${prompt.need}`, rule);
    });
  });

  test('ages 3-5 only see single-idea prompts with small numbers', () => {
    const kinds = new Set<string>();
    eachPrompt((prompt, band) => {
      if (band !== 'little') return;
      kinds.add(prompt.kind);
      expect(prompt.need).toBeLessThanOrEqual(3);
    });
    expect([...kinds].sort()).toEqual(['color', 'count', 'shape', 'species']);
  });

  test('ages 6-8 meet every trickier kind, but not while struggling', () => {
    const kinds = new Set<string>();
    const struggling = new Set<string>();
    eachPrompt((prompt, band, skill) => {
      if (band === 'big') (skill <= -1 ? struggling : kinds).add(prompt.kind);
    });
    for (const kind of ['pair', 'not', 'sum']) {
      expect(kinds.has(kind)).toBe(true);
      expect(struggling.has(kind)).toBe(false);
    }
  });

  test('back-to-back prompts change the target', () => {
    for (let seed = 0; seed < 100; seed += 1) {
      const rng = createRng(seed);
      const first = createPrompt('big', 2, 0, rng);
      const second = createPrompt('big', 3, 0, rng, first);
      expect(second.rule).not.toEqual(first.rule);
    }
  });

  test('the same seed gives the same game', () => {
    const deal = () => createPrompt('big', 5, 0, createRng(42));
    expect(deal()).toEqual(deal());
  });

  test('every colour has its own badge', () => {
    expect(new Set(Object.values(BADGE)).size).toBe(COLORS.length);
  });

  test('age bands: 3-5 and unknown drivers get the gentle game', () => {
    const profile = (min: number, max: number) => ({ id: 'a', name: 'Ada', ageBand: { min, max } });
    expect(bandFor(null)).toBe('little');
    expect(bandFor(profile(3, 5))).toBe('little');
    expect(bandFor(profile(6, 8))).toBe('big');
  });
});

describe('T16 critter pop matching', () => {
  const blueBunny: Critter = { species: 'bunny', color: 'blue' };

  test('two attributes must both match', () => {
    const rule = { species: 'bunny', color: 'blue' } as const;
    expect(matches(rule, blueBunny)).toBe(true);
    expect(matches(rule, { species: 'bunny', color: 'red' })).toBe(false);
    expect(matches(rule, { species: 'frog', color: 'blue' })).toBe(false);
  });

  test('"not" flips the rule', () => {
    expect(matches({ species: 'bunny', negate: true }, blueBunny)).toBe(false);
    expect(matches({ species: 'frog', negate: true }, blueBunny)).toBe(true);
    expect(matches({ color: 'blue', negate: true }, blueBunny)).toBe(false);
  });

  test('dealt matches match and distractors do not', () => {
    eachPrompt(({ rule }, band, skill, seed) => {
      const rng = createRng(seed);
      expect(matches(rule, createMatch(rule, rng))).toBe(true);
      expect(matches(rule, createDistractor(rule, tuningFor(band, skill).lookalikes, rng))).toBe(false);
    }, 20);
  });

  test('a wrong tap explains what the critter is', () => {
    const pair = promptOf('pair', { species: 'bunny', color: 'red' }, [3]);
    expect(describeMiss(pair, blueBunny)).toBe('That one is blue!');
    expect(describeMiss(pair, { species: 'mole', color: 'red' })).toBe("That's a mole!");
    expect(describeMiss(promptOf('shape', { color: 'red' }, [2]), blueBunny)).toBe("That's a star!");
    expect(describeMiss(promptOf('not', { species: 'bunny', negate: true }, [4]), blueBunny)).toBe('Everyone except the bunnies!');
  });
});

describe('T16 critter pop difficulty and rewards', () => {
  test('misses or a hint ease off, clean rounds pick up slowly, both within limits', () => {
    expect(adaptSkill(0, { misses: 0, hinted: false })).toBe(0.5);
    expect(adaptSkill(0, { misses: 1, hinted: false })).toBe(0);
    expect(adaptSkill(0, { misses: 2, hinted: false })).toBe(-1);
    expect(adaptSkill(0, { misses: 0, hinted: true })).toBe(-1);
    expect(adaptSkill(MIN_SKILL, { misses: 9, hinted: true })).toBe(MIN_SKILL);
    expect(adaptSkill(MAX_SKILL, { misses: 0, hinted: false })).toBe(MAX_SKILL);
  });

  test('a struggling child gets fewer distractors, more time and earlier hints', () => {
    for (const band of BANDS) {
      const [easy, hard] = [tuningFor(band, MIN_SKILL), tuningFor(band, MAX_SKILL)];
      expect(easy.distractors).toBeLessThan(hard.distractors);
      expect(easy.stay).toBeGreaterThanOrEqual(hard.stay);
      expect(easy.hintAfter).toBeLessThan(hard.hintAfter);
    }
  });

  test('there is always room for the matches and at least one distractor', () => {
    eachPrompt((prompt, band, skill) => {
      const tuning = tuningFor(band, skill);
      const others = distractorsWanted(prompt, tuning);
      expect(others).toBeGreaterThanOrEqual(1);
      expect(matchesWanted(prompt, prompt.need, tuning) + others).toBeLessThan(BURROW_COUNT);
    });
  });

  test('stars follow accuracy and never drop below one', () => {
    const tally = (pops: number, misses: number) => ({ pops, misses, cleanRounds: 0 });
    expect(starsFor(tally(20, 0), 'big')).toBe(3);
    expect(starsFor(tally(20, 5), 'big')).toBe(2);
    expect(starsFor(tally(20, 5), 'little')).toBe(3);
    expect(starsFor(tally(20, 60), 'little')).toBe(1);
    expect(starsFor(tally(0, 0), 'big')).toBe(1);
  });

  test('score grows with pops and clean rounds, coins stay modest', () => {
    expect(scoreFor({ pops: 3, misses: 1, cleanRounds: 1 })).toBe(50);
    expect(coinsFor({ pops: 0, misses: 0, cleanRounds: 0 })).toBe(0);
    expect(coinsFor({ pops: 400, misses: 0, cleanRounds: 8 })).toBe(20);
  });
});

describe('T16 critter pop board', () => {
  test('every round can be finished, even when each tap is slow', () => {
    eachPrompt((prompt, band, skill, seed) => {
      const { board } = newBoard(seed);
      board.begin(prompt, tuningFor(band, skill));
      for (let taps = 0; taps < prompt.need; taps += 1) {
        wait(board, 9);
        const ready = burrowsWith(board, true);
        expect(ready.length).toBeGreaterThan(0);
        expect(board.tap(ready[0])).toBe('pop');
      }
      expect(board.remaining).toBe(0);
    }, 3);
  });

  test('tapping everything still finishes the round', () => {
    for (const band of BANDS) {
      const { board } = newBoard(5);
      board.begin(createPrompt(band, 3, 0, createRng(5)), tuningFor(band, 0));
      let steps = 0;
      while (board.remaining > 0 && steps < 2000) {
        board.update(0.05);
        for (let i = 0; i < BURROW_COUNT; i += 1) board.tap(i);
        steps += 1;
      }
      expect(board.remaining).toBe(0);
    }
  });

  test('critters wait for ages 3-5 and wander off for ages 6-8', () => {
    const prompt = promptOf('species', { species: 'frog' }, [2]);
    const patient = newBoard(1);
    patient.board.begin(prompt, tuningFor('little', 0));
    wait(patient.board, 60);
    expect(patient.left).toEqual([]);
    expect(burrowsWith(patient.board, true)).toHaveLength(2);

    const lively = newBoard(1);
    lively.board.begin(prompt, { ...tuningFor('big', 0), stay: 2 });
    wait(lively.board, 5);
    expect(lively.left.length).toBeGreaterThan(0);
  });

  test('a hint starts after a quiet spell and stops at the next correct tap', () => {
    const { board } = newBoard(2);
    board.begin(promptOf('color', { color: 'red' }, [2]), tuningFor('little', 0));
    wait(board, 2);
    expect(board.hinting).toBe(false);
    wait(board, 3);
    expect(board.hinting).toBe(true);
    board.tap(burrowsWith(board, false)[0]);
    expect(board.hinting).toBe(true);
    board.tap(burrowsWith(board, true)[0]);
    expect(board.hinting).toBe(false);
    expect(board.hinted).toBe(true);
  });

  test('one critter cannot be tapped twice, and empty burrows are free', () => {
    const { board } = newBoard(3);
    expect(board.tap(0)).toBe('none');
    board.begin(promptOf('color', { color: 'red' }, [3]), tuningFor('little', 0));
    wait(board, 3);
    const wrong = burrowsWith(board, false)[0];
    expect(board.tap(wrong)).toBe('nope');
    expect(board.tap(wrong)).toBe('none');
    const right = burrowsWith(board, true)[0];
    expect(board.tap(right)).toBe('pop');
    expect(board.tap(right)).toBe('none');
    expect(board.misses).toBe(1);
    expect(board.remaining).toBe(2);
  });

  test('clearing sends everyone home and a new round starts fresh', () => {
    const { board } = newBoard(4);
    const prompt = promptOf('count', { species: 'chick' }, [3]);
    board.begin(prompt, tuningFor('little', 0));
    wait(board, 3);
    board.tap(burrowsWith(board, false)[0]);
    board.clear();
    expect(burrowsWith(board, false)).toEqual([]);
    expect(board.hinting).toBe(false);
    board.begin(prompt, tuningFor('little', 0));
    expect(board.misses).toBe(0);
    wait(board, 3);
    expect(burrowsWith(board, true)).toHaveLength(4);
  });

  test('the highlight moves between burrows and stops at the edges', () => {
    expect(moveSelection(4, 1, 0)).toBe(5);
    expect(moveSelection(5, 1, 0)).toBe(5);
    expect(moveSelection(4, 0, -1)).toBe(1);
    expect(moveSelection(8, 0, 1)).toBe(8);
    expect(moveSelection(0, -1, -1)).toBe(0);
  });
});
