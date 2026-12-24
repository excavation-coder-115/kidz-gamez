import {
  BURROW_COUNT,
  createDistractor,
  createMatch,
  distractorsWanted,
  matches,
  matchesWanted,
  type Critter,
  type Prompt,
  type Rng,
  type Tuning,
} from './rounds';

export type TapResult = 'pop' | 'nope' | 'none';

interface Burrow {
  /** The critter that is out, or null while the burrow is empty or its critter is on the way down. */
  critter: Critter | null;
  /** Seconds until the critter leaves, or until an empty burrow is free again. */
  timer: number;
}

export interface BoardEvents {
  appear(burrow: number, critter: Critter): void;
  leave(burrow: number): void;
}

export const COLUMNS = 3;
const POP_SECONDS = 1.5;
const NOPE_SECONDS = 1.3;
const LEAVE_SECONDS = 0.6;

/** Who is out of which burrow in the current round. Knows nothing about how it looks. */
export class Board {
  remaining = 0;
  misses = 0;
  /** True once the child has needed help in this round. */
  hinted = false;
  private readonly burrows: Burrow[] = Array.from({ length: BURROW_COUNT }, () => ({ critter: null, timer: 0 }));
  private prompt: Prompt | null = null;
  private tuning: Tuning | null = null;
  private spawnTimer = 0;
  private sincePop = 0;
  private distractorsSent = 0;
  private lastBurrow = -1;

  constructor(
    private readonly rng: Rng,
    private readonly events: BoardEvents,
  ) {}

  /** True while matching critters should wave. */
  get hinting(): boolean {
    return this.tuning !== null && this.remaining > 0 && this.sincePop >= this.tuning.hintAfter;
  }

  begin(prompt: Prompt, tuning: Tuning): void {
    this.prompt = prompt;
    this.tuning = tuning;
    this.remaining = prompt.need;
    this.misses = 0;
    this.hinted = false;
    this.spawnTimer = 0;
    this.sincePop = 0;
    this.distractorsSent = 0;
  }

  /** Sends everyone home and stops the round. */
  clear(): void {
    this.prompt = null;
    this.tuning = null;
    this.remaining = 0;
    this.burrows.forEach((burrow, i) => {
      if (burrow.critter) this.sendHome(i, LEAVE_SECONDS);
    });
  }

  critterAt(burrow: number): Critter | null {
    return this.burrows[burrow].critter;
  }

  isMatch(burrow: number): boolean {
    const { critter } = this.burrows[burrow];
    return critter !== null && this.prompt !== null && matches(this.prompt.rule, critter);
  }

  update(dt: number): void {
    if (!this.prompt || !this.tuning) {
      this.burrows.forEach((burrow) => (burrow.timer = Math.max(0, burrow.timer - dt)));
      return;
    }
    if (this.remaining === 0) return;
    this.sincePop += dt;
    if (this.hinting) this.hinted = true;
    for (let i = 0; i < this.burrows.length; i += 1) this.updateBurrow(i, dt);
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = this.tuning.spawnGap;
      this.spawn(this.prompt, this.tuning);
    }
  }

  tap(index: number): TapResult {
    const burrow = this.burrows[index];
    if (!burrow.critter || !this.prompt || this.remaining === 0) return 'none';
    const isMatch = matches(this.prompt.rule, burrow.critter);
    burrow.critter = null;
    burrow.timer = isMatch ? POP_SECONDS : NOPE_SECONDS;
    if (!isMatch) {
      this.misses += 1;
      return 'nope';
    }
    this.remaining -= 1;
    this.sincePop = 0;
    return 'pop';
  }

  private updateBurrow(index: number, dt: number): void {
    const burrow = this.burrows[index];
    if (!burrow.critter) {
      burrow.timer = Math.max(0, burrow.timer - dt);
      return;
    }
    // Nobody wanders off while a child is being shown where to tap.
    if (this.hinting) return;
    burrow.timer -= dt;
    if (burrow.timer <= 0) {
      this.sendHome(index, LEAVE_SECONDS);
      this.events.leave(index);
    }
  }

  private sendHome(index: number, seconds: number): void {
    this.burrows[index].critter = null;
    this.burrows[index].timer = seconds;
  }

  private spawn(prompt: Prompt, tuning: Tuning): void {
    let matching = 0;
    let others = 0;
    const free: number[] = [];
    this.burrows.forEach(({ critter, timer }, i) => {
      if (critter && matches(prompt.rule, critter)) matching += 1;
      else if (critter) others += 1;
      else if (timer === 0) free.push(i);
    });
    const missingMatches = matchesWanted(prompt, this.remaining, tuning) - matching;
    const sent = tuning.refillDistractors ? others : this.distractorsSent;
    const missingOthers = distractorsWanted(prompt, tuning) - sent;
    const missing = Math.max(0, missingMatches) + Math.max(0, missingOthers);
    if (missing === 0 || free.length === 0) return;

    const isMatch = this.rng() * missing < Math.max(0, missingMatches);
    const critter = isMatch ? createMatch(prompt.rule, this.rng) : createDistractor(prompt.rule, tuning.lookalikes, this.rng);
    if (!isMatch) this.distractorsSent += 1;
    const choices = free.length > 1 ? free.filter((i) => i !== this.lastBurrow) : free;
    const index = choices[Math.floor(this.rng() * choices.length)];
    this.lastBurrow = index;
    this.burrows[index].critter = critter;
    this.burrows[index].timer = tuning.stay * (0.85 + this.rng() * 0.3);
    this.events.appear(index, critter);
  }
}

/** Steps the keyboard highlight one burrow, stopping at the edges. */
export function moveSelection(index: number, dx: number, dy: number): number {
  const rows = BURROW_COUNT / COLUMNS;
  const column = Math.max(0, Math.min(COLUMNS - 1, (index % COLUMNS) + dx));
  const row = Math.max(0, Math.min(rows - 1, Math.floor(index / COLUMNS) + dy));
  return row * COLUMNS + column;
}
