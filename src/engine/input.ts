export type InputAction = 'action' | 'alt' | 'pause';

export interface TouchLayout {
  stick?: boolean;
  /** Button labels. Omit one to hide that button. */
  action?: string;
  alt?: string;
}

const AXIS_KEYS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
};

const ACTION_KEYS: Record<InputAction, string[]> = {
  action: ['Space', 'Enter', 'KeyE'],
  alt: ['ShiftLeft', 'ShiftRight', 'KeyQ'],
  pause: ['Escape', 'KeyP'],
};

const GAMEPAD_BUTTONS: Record<InputAction, number> = { action: 0, alt: 1, pause: 9 };
const GAME_KEYS = new Set([...Object.values(AXIS_KEYS).flat(), ...Object.values(ACTION_KEYS).flat()]);
const STICK_RADIUS = 48;
const GAMEPAD_DEADZONE = 0.18;

/** Merges keyboard, on-screen touch controls and the first gamepad into one stick and three buttons. */
export class GameInput {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<InputAction>();
  private readonly touchHeld = new Set<InputAction>();
  private readonly padHeld = new Set<InputAction>();
  private readonly stick = { x: 0, y: 0 };
  private readonly pad = { x: 0, y: 0 };
  private touchLayer: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
  }

  /** -1 (left) to 1 (right). */
  get x(): number {
    return clampUnit(this.keyAxis(AXIS_KEYS.right, AXIS_KEYS.left) + this.stick.x + this.pad.x);
  }

  /** -1 (down / backwards) to 1 (up / forwards). */
  get y(): number {
    return clampUnit(this.keyAxis(AXIS_KEYS.up, AXIS_KEYS.down) + this.stick.y + this.pad.y);
  }

  isDown(action: InputAction): boolean {
    return (
      this.touchHeld.has(action) || this.padHeld.has(action) || ACTION_KEYS[action].some((key) => this.keys.has(key))
    );
  }

  /** True once per press. Safe to call from a sub-stepped update. */
  consumePress(action: InputAction): boolean {
    return this.pressed.delete(action);
  }

  pollGamepad(): void {
    const pad = navigator.getGamepads?.().find((entry) => entry?.connected);
    this.pad.x = deadzone(pad?.axes[0] ?? 0);
    this.pad.y = -deadzone(pad?.axes[1] ?? 0);
    for (const action of Object.keys(GAMEPAD_BUTTONS) as InputAction[]) {
      const down = pad?.buttons[GAMEPAD_BUTTONS[action]]?.pressed ?? false;
      if (down && !this.padHeld.has(action)) this.pressed.add(action);
      if (down) this.padHeld.add(action);
      else this.padHeld.delete(action);
    }
  }

  endFrame(): void {
    this.pressed.clear();
  }

  /** On-screen controls; CSS shows them only on devices whose main pointer is a finger. */
  mountTouchControls(layout: TouchLayout): void {
    this.touchLayer?.remove();
    const layer = document.createElement('div');
    layer.className = 'touch-controls';
    if (layout.stick) layer.append(this.createStick());
    const buttons = document.createElement('div');
    buttons.className = 'touch-buttons';
    if (layout.alt) buttons.append(this.createButton('alt', layout.alt));
    if (layout.action) buttons.append(this.createButton('action', layout.action));
    layer.append(buttons);
    this.host.append(layer);
    this.touchLayer = layer;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.releaseAll);
    this.touchLayer?.remove();
  }

  private createStick(): HTMLElement {
    const base = document.createElement('div');
    base.className = 'touch-stick';
    const knob = document.createElement('div');
    knob.className = 'touch-knob';
    base.append(knob);

    const move = (event: PointerEvent) => {
      const rect = base.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const scale = Math.min(1, STICK_RADIUS / (Math.hypot(dx, dy) || 1));
      this.stick.x = (dx * scale) / STICK_RADIUS;
      this.stick.y = (-dy * scale) / STICK_RADIUS;
      knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    };
    const release = () => {
      this.stick.x = 0;
      this.stick.y = 0;
      knob.style.transform = '';
    };
    base.addEventListener('pointerdown', (event) => {
      base.setPointerCapture(event.pointerId);
      move(event);
    });
    base.addEventListener('pointermove', (event) => {
      if (base.hasPointerCapture(event.pointerId)) move(event);
    });
    base.addEventListener('pointerup', release);
    base.addEventListener('pointercancel', release);
    return base;
  }

  private createButton(action: InputAction, label: string): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    button.className = `touch-button touch-button--${action}`;
    button.textContent = label;
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      this.touchHeld.add(action);
      this.pressed.add(action);
    });
    const release = () => this.touchHeld.delete(action);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    return button;
  }

  private keyAxis(positive: string[], negative: string[]): number {
    const held = (codes: string[]) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
    return held(positive) - held(negative);
  }

  private readonly onKeyDown = (event: KeyboardEvent) => {
    // Leave typing and focused buttons alone so menus stay keyboard-accessible.
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, button')) {
      if (!ACTION_KEYS.pause.includes(event.code)) return;
    }
    if (!GAME_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat) return;
    this.keys.add(event.code);
    for (const action of Object.keys(ACTION_KEYS) as InputAction[]) {
      if (ACTION_KEYS[action].includes(event.code)) this.pressed.add(action);
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };

  private readonly releaseAll = () => {
    this.keys.clear();
    this.touchHeld.clear();
    this.stick.x = 0;
    this.stick.y = 0;
  };
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

function deadzone(value: number): number {
  return Math.abs(value) < GAMEPAD_DEADZONE ? 0 : value;
}
