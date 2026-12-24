import type { KernelContext } from '../contracts/arcade';
import { createMuteButton, el } from '../engine/game-session';
import type { CabinetInteractionTarget } from '../lobby-launch';
import { GARAGE_ID } from './layout';

const HINT_SECONDS = 9;

export interface LobbyHud {
  /** Shows the launch button or the lock sentence for the place in reach. */
  showTarget(target: CabinetInteractionTarget | null): void;
  update(dt: number, hasDriven: boolean): void;
}

export function createHud(overlay: HTMLElement, ctx: KernelContext, totalStars: number, onLaunch: () => void): LobbyHud {
  const hud = el('div', 'hud lobby-hud');
  hud.append(
    chip('Driver', ctx.profile?.name ?? 'Guest'),
    chip('Coins', String(ctx.services.getCoins())),
    chip('Stars', String(totalStars)),
  );

  const switchDriver = el('button', 'button button--quiet lobby-switch', 'Switch driver');
  switchDriver.type = 'button';
  switchDriver.addEventListener('click', () => {
    switchDriver.blur();
    ctx.services.openProfiles();
  });
  const corner = el('div', 'corner');
  corner.append(switchDriver, createMuteButton(ctx));

  const prompt = el('div', 'lobby-prompt');
  prompt.setAttribute('role', 'status');
  const hint = createDriveHint();
  overlay.append(hud, corner, prompt, hint);

  let shown: CabinetInteractionTarget | null = null;
  let hintAge = 0;
  let drivenFor = 0;
  return {
    showTarget(target) {
      if (target === shown) return;
      shown = target;
      prompt.replaceChildren(...(target ? [createPrompt(target, onLaunch)] : []));
    },
    update(dt, hasDriven) {
      if (!hint.isConnected) return;
      hintAge += dt;
      if (hasDriven) drivenFor += dt;
      hint.hidden = shown !== null;
      if (hintAge > HINT_SECONDS || drivenFor > 2) hint.remove();
    },
  };
}

function createPrompt(target: CabinetInteractionTarget, onLaunch: () => void): HTMLElement {
  if (target.lockedReason) return el('p', 'lobby-locked', target.lockedReason);
  const label = target.id === GARAGE_ID ? 'Open the garage' : `Play ${target.name}`;
  const button = el('button', 'button lobby-go', label);
  button.type = 'button';
  button.append(el('kbd', '', 'E'));
  button.addEventListener('click', () => {
    button.blur();
    onLaunch();
  });
  return button;
}

function createDriveHint(): HTMLElement {
  const hint = el('p', 'lobby-hint');
  const keys = el('span', 'keys');
  keys.append(...['W', 'A', 'S', 'D'].map((key) => el('kbd', '', key)));
  const arrows = el('span', 'keys');
  arrows.append(...['←', '↑', '↓', '→'].map((key) => el('kbd', '', key)));
  hint.append('Drive with', keys, 'or', arrows);
  return hint;
}

function chip(label: string, value: string): HTMLElement {
  const node = el('div', 'hud-chip');
  node.append(el('span', '', label), el('strong', '', value));
  return node;
}
