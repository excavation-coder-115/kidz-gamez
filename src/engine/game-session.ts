import type { GameResult, KernelContext } from '../contracts/arcade';
import type { Stage } from './stage';

export type SessionPhase = 'intro' | 'countdown' | 'playing' | 'finished';

export interface GameSessionOptions {
  gameId: string;
  title: string;
  /** One short sentence: what the player is trying to do. Also read aloud. */
  goal: string;
  controls: Array<{ keys: string[]; label: string }>;
  /** Put the world back to its starting state. Runs before the first round and before each replay. */
  onReset(): void;
  /** The countdown ended; play begins now. */
  onStart?(): void;
}

export interface FinishOptions extends GameResult {
  headline: string;
  /** Up to three lines for the results card, e.g. ['Place', '2nd']. */
  stats?: Array<[label: string, value: string]>;
}

const COUNTDOWN = ['3', '2', '1'];
const COUNTDOWN_STEP_MS = 650;
const TOAST_MS = 1300;
/** Results ignore input this long, so mashing a game button at the finish doesn't skip them. */
const RESULTS_GUARD_MS = 1200;

/** The frame every game shares: how-to card, countdown, HUD, pause menu and results. */
export class GameSession {
  phase: SessionPhase = 'intro';
  private readonly hud = el('div', 'hud');
  private readonly toasts = el('div', 'toasts');
  private readonly chips = new Map<string, HTMLElement>();
  private card: HTMLElement | null = null;
  private countdownTimer = 0;

  constructor(
    private readonly ctx: KernelContext,
    private readonly stage: Stage,
    private readonly options: GameSessionOptions,
  ) {
    this.toasts.setAttribute('aria-live', 'polite');
    stage.overlay.append(this.hud, this.createCorner(), this.toasts);
    stage.onDispose(() => window.clearTimeout(this.countdownTimer));

    const pauseWhenHidden = () => {
      if (document.hidden) this.pause();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) this.togglePause();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    window.addEventListener('keydown', onKeyDown);
    stage.onDispose(() => {
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      window.removeEventListener('keydown', onKeyDown);
    });

    options.onReset();
    this.showIntro();
  }

  get isPlaying(): boolean {
    return this.phase === 'playing';
  }

  /** Creates the HUD chip on first use, then updates it. Cheap to call every frame. */
  setHud(id: string, label: string, value: string | number): void {
    let output = this.chips.get(id);
    if (!output) {
      const chip = el('p', 'hud-chip');
      output = el('strong');
      chip.append(el('span', '', label), output);
      this.hud.append(chip);
      this.chips.set(id, output);
    }
    const text = String(value);
    if (output.textContent !== text) output.textContent = text;
  }

  /** Big, brief message in the middle of the screen. */
  toast(text: string): void {
    const node = el('p', 'toast', text);
    this.toasts.replaceChildren(node);
    window.setTimeout(() => node.remove(), TOAST_MS);
  }

  finish(result: FinishOptions): void {
    if (this.phase !== 'playing') return;
    this.phase = 'finished';
    const { audio } = this.ctx.services;
    const recorded = this.ctx.services.recordResult(this.options.gameId, result);
    audio.play('fanfare');

    const card = this.openCard(result.headline);
    const stars = el('div', 'stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', `${result.stars} of 3 stars`);
    for (let i = 0; i < 3; i += 1) {
      const star = el('span', i < result.stars ? 'star star--won' : 'star', '★');
      star.style.animationDelay = `${0.25 + i * 0.25}s`;
      stars.append(star);
    }
    const stats = el('dl', 'stats');
    const rows: Array<[string, string]> = [
      ['Score', recorded.isBestScore ? `${result.score} · new best!` : String(result.score)],
      ...(result.stats ?? []),
      ['Coins', `+${recorded.coinsAwarded}`],
    ];
    for (const [label, value] of rows) {
      const row = el('div');
      row.append(el('dt', '', label), el('dd', '', value));
      stats.append(row);
    }
    card.append(stars, stats);
    const actions = this.addActions(card, [
      ['Play again', () => this.replay()],
      ['Back to arcade', () => this.exit()],
    ]);
    const buttons = Array.from(actions.querySelectorAll('button'));
    buttons.forEach((button) => (button.disabled = true));
    window.setTimeout(() => {
      buttons.forEach((button) => (button.disabled = false));
      buttons[0].focus();
    }, RESULTS_GUARD_MS);
  }

  private showIntro(): void {
    const { title, goal, controls } = this.options;
    const card = this.openCard(title);
    const list = el('ul', 'how-to');
    for (const control of controls) {
      const item = el('li');
      const keys = el('span', 'keys');
      control.keys.forEach((key) => keys.append(el('kbd', '', key)));
      item.append(keys, el('span', '', control.label));
      list.append(item);
    }
    card.append(el('p', 'goal', goal), list);
    this.addActions(card, [
      ['Play', () => this.beginCountdown()],
      ['Back to arcade', () => this.exit()],
    ]);
    this.ctx.services.audio.say(goal);
  }

  private beginCountdown(): void {
    this.closeCard();
    this.phase = 'countdown';
    const { audio } = this.ctx.services;
    let index = 0;
    const tick = () => {
      if (this.stage.paused) {
        this.countdownTimer = window.setTimeout(tick, 100);
        return;
      }
      if (index < COUNTDOWN.length) {
        this.toast(COUNTDOWN[index]);
        audio.play('countdown');
        index += 1;
        this.countdownTimer = window.setTimeout(tick, COUNTDOWN_STEP_MS);
        return;
      }
      this.toast('Go!');
      audio.play('go');
      this.phase = 'playing';
      this.options.onStart?.();
    };
    tick();
  }

  private replay(): void {
    this.options.onReset();
    this.beginCountdown();
  }

  private togglePause(): void {
    if (this.stage.paused) this.resume();
    else this.pause();
  }

  private pause(): void {
    if (this.stage.paused || (this.phase !== 'playing' && this.phase !== 'countdown')) return;
    this.stage.paused = true;
    const card = this.openCard('Paused');
    this.addActions(card, [
      ['Keep playing', () => this.resume()],
      ['Start over', () => this.restart()],
      ['Back to arcade', () => this.exit()],
    ]);
  }

  private resume(): void {
    this.closeCard();
    this.stage.paused = false;
  }

  private restart(): void {
    window.clearTimeout(this.countdownTimer);
    this.stage.paused = false;
    this.replay();
  }

  private exit(): void {
    void this.ctx.services.exitToHub();
  }

  private createCorner(): HTMLElement {
    const corner = el('div', 'corner');
    corner.append(createMuteButton(this.ctx), createIconButton('Ⅱ', 'Pause', () => this.togglePause()));
    return corner;
  }

  private openCard(title: string): HTMLElement {
    this.closeCard();
    const card = el('section', 'card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    card.append(el('h1', '', title));
    this.stage.overlay.append(card);
    this.card = card;
    return card;
  }

  private closeCard(): void {
    this.card?.remove();
    this.card = null;
  }

  private addActions(card: HTMLElement, actions: Array<[string, () => void]>): HTMLElement {
    const row = el('div', 'actions');
    actions.forEach(([label, onClick], i) => {
      const button = el('button', i === 0 ? 'button' : 'button button--quiet', label);
      button.type = 'button';
      button.addEventListener('click', () => {
        this.ctx.services.audio.unlock();
        this.ctx.services.audio.play('tap');
        onClick();
      });
      row.append(button);
    });
    card.append(row);
    row.querySelector('button')?.focus();
    return row;
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createIconButton(icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', 'icon-button', icon);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => {
    onClick();
    // Drop focus so Space goes back to the game instead of pressing this button again.
    button.blur();
  });
  return button;
}

export function createMuteButton(ctx: KernelContext): HTMLButtonElement {
  const { audio } = ctx.services;
  const button = createIconButton('♪', 'Sound', () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    sync();
  });
  const sync = () => button.setAttribute('aria-pressed', String(!audio.muted));
  sync();
  return button;
}
