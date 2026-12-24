import * as THREE from 'three';
import { el } from '../../engine/game-session';
import type { GameInput } from '../../engine/input';
import { moveSelection } from './board';

const REACH = 1.55;
const CRITTER_MIDDLE = 0.85;
const REPEAT_SECONDS = 0.3;
const STICK_THRESHOLD = 0.5;

/**
 * Finds the burrow nearest to a tap. Measuring from the ray to each critter's middle, instead of
 * hitting its mesh, gives small fingers a target much bigger than the critter.
 */
export class TapFinder {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly middle = new THREE.Vector3();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
  ) {}

  /** `isOut` lets a visible critter win over an empty burrow that is a little closer. */
  find(event: PointerEvent, burrows: THREE.Vector3[], isOut: (index: number) => boolean): number {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    let best = -1;
    let bestDistance = REACH;
    burrows.forEach((burrow, i) => {
      this.middle.copy(burrow).setY(CRITTER_MIDDLE);
      const distance = this.raycaster.ray.distanceToPoint(this.middle) + (isOut(i) ? 0 : 0.6);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    });
    return best;
  }

  hits(object: THREE.Object3D): boolean {
    return this.raycaster.intersectObject(object, true).length > 0;
  }
}

/** Keyboard and gamepad highlight. It stays hidden until someone uses it. */
export class BurrowCursor {
  readonly root = new THREE.Group();
  index = 4;
  private repeatIn = 0;

  constructor() {
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const outline = new THREE.MeshBasicMaterial({ color: 0x26304f });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.09, 6, 32), material);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.17, 6, 32), outline);
    ring.rotation.x = rim.rotation.x = Math.PI / 2;
    ring.position.y = 0.2;
    rim.position.y = 0.08;
    this.root.add(rim, ring);
    this.root.visible = false;
  }

  /** Returns true when the highlight moved. */
  update(dt: number, input: GameInput): boolean {
    const dx = Math.abs(input.x) > STICK_THRESHOLD ? Math.sign(input.x) : 0;
    const dy = Math.abs(input.y) > STICK_THRESHOLD ? -Math.sign(input.y) : 0;
    if (dx === 0 && dy === 0) {
      this.repeatIn = 0;
      return false;
    }
    this.repeatIn -= dt;
    if (this.repeatIn > 0) return false;
    this.repeatIn = REPEAT_SECONDS;
    const wasHidden = !this.root.visible;
    this.root.visible = true;
    const next = wasHidden ? this.index : moveSelection(this.index, dx, dy);
    const moved = wasHidden || next !== this.index;
    this.index = next;
    return moved;
  }
}

export function createAgainButton(onClick: () => void): HTMLButtonElement {
  const button = el('button', 'icon-button critter-again');
  button.type = 'button';
  button.hidden = true;
  button.setAttribute('aria-label', 'Hear it again');
  button.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 9.5v5h3.5L12 19V5L6.5 9.5z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.5 6.2a8.2 8.2 0 0 1 0 11.6"/></svg>';
  button.addEventListener('click', () => {
    onClick();
    // Drop focus so Space goes back to the game instead of pressing this button again.
    button.blur();
  });
  return button;
}
