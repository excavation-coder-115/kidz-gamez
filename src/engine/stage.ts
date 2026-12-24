import * as THREE from 'three';
import { GameInput } from './input';
import { PALETTE } from './palette';

const MAX_FRAME_SECONDS = 0.1;
const MAX_STEP_SECONDS = 1 / 60;

export interface StageOptions {
  sky?: number;
  fog?: { near: number; far: number };
  fov?: number;
  far?: number;
  /** Half-width of the area around `sunTarget` that receives shadows. */
  shadowRange?: number;
}

export interface Stage {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  /** DOM layer above the canvas for HUD and menus. Ignores pointers unless a child opts in. */
  readonly overlay: HTMLElement;
  readonly input: GameInput;
  /** Move this with the player so shadows stay sharp in large worlds. */
  readonly sunTarget: THREE.Vector3;
  readonly reducedMotion: boolean;
  paused: boolean;
  /**
   * `update` runs in steps of at most 1/60 s and is skipped while paused.
   * `render` runs once per frame, including while paused.
   */
  start(update: (dt: number) => void, render?: (dt: number) => void): void;
  onDispose(cleanup: () => void): void;
  dispose(): void;
}

export function createStage(mount: HTMLElement, options: StageOptions = {}): Stage {
  const root = document.createElement('section');
  root.className = 'stage';
  const overlay = document.createElement('div');
  overlay.className = 'stage-overlay';
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  root.append(renderer.domElement, overlay);
  mount.append(root);

  const sky = new THREE.Color(options.sky ?? PALETTE.sky);
  const scene = new THREE.Scene();
  scene.background = sky;
  if (options.fog) scene.fog = new THREE.Fog(sky, options.fog.near, options.fog.far);
  const camera = new THREE.PerspectiveCamera(options.fov ?? 55, 1, 0.1, options.far ?? 600);

  const sunTarget = new THREE.Vector3();
  const sun = createSun(options.shadowRange ?? 40);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9b98a, 1.7), sun, sun.target);

  const resize = () => {
    const width = Math.max(1, root.clientWidth);
    const height = Math.max(1, root.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(root);
  resize();

  const input = new GameInput(overlay);
  const cleanups: Array<() => void> = [];
  let frameHandle = 0;
  let disposed = false;

  const stage: Stage = {
    scene,
    camera,
    renderer,
    overlay,
    input,
    sunTarget,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    paused: false,
    start(update, render) {
      let last = performance.now();
      const frame = (now: number) => {
        const elapsed = Math.min(Math.max(0, now - last) / 1000, MAX_FRAME_SECONDS);
        last = now;
        input.pollGamepad();
        if (!stage.paused && elapsed > 0) {
          const steps = Math.ceil(elapsed / MAX_STEP_SECONDS);
          for (let i = 0; i < steps && !disposed; i += 1) update(elapsed / steps);
        }
        if (disposed) return;
        render?.(elapsed);
        input.endFrame();
        sun.target.position.copy(sunTarget);
        sun.position.copy(sunTarget).add(SUN_OFFSET);
        renderer.render(scene, camera);
        frameHandle = requestAnimationFrame(frame);
      };
      frameHandle = requestAnimationFrame(frame);
    },
    onDispose(cleanup) {
      cleanups.push(cleanup);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frameHandle);
      cleanups.forEach((cleanup) => cleanup());
      resizeObserver.disconnect();
      input.dispose();
      disposeObject(scene);
      renderer.dispose();
      // Browsers cap live WebGL contexts, so hand this one back instead of waiting for GC.
      renderer.forceContextLoss();
      root.remove();
    },
  };
  return stage;
}

/** Frees the geometries, materials and textures under `object`. */
export function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.InstancedMesh) child.dispose();
    const { geometry, material } = child as Partial<THREE.Mesh>;
    geometry?.dispose();
    for (const entry of [material ?? []].flat()) {
      for (const value of Object.values(entry)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      entry.dispose();
    }
  });
}

const SUN_OFFSET = new THREE.Vector3(24, 42, 18);

function createSun(range: number): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 140 });
  return sun;
}
