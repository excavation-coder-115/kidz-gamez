import * as THREE from 'three';
import type { VehicleGraphV1 } from '../contracts/arcade';
import { disposeObject } from '../engine/stage';
import { buildPartModel, buildVehicleModel } from '../vehicle-mesh';

const SIZE = 192;
const PADDING = 0.95;
/** Must match the picture background in style.css. */
const BACKGROUND = 0xffe7b3;
const VIEW_DIRECTION = new THREE.Vector3(0.75, 0.5, 1).normalize();
const WHEEL_DIRECTION = new THREE.Vector3(1, 0.25, 0.5).normalize();
const REAR_DIRECTION = new THREE.Vector3(0.8, 0.55, -1).normalize();

/** Takes photos of real models with the stage's renderer and keeps them, so menus always match the 3D view. */
export class PictureBooth {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(25, 1, 0.1, 100);
  private readonly shots = new Map<string, HTMLCanvasElement>();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color(BACKGROUND);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(2, 4, 3);
    const rim = new THREE.DirectionalLight(0xffffff, 1);
    rim.position.set(3, 1, -3);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9b98a, 2), sun, rim);
  }

  part(moduleId: string, paintId: string): HTMLCanvasElement {
    let direction = VIEW_DIRECTION;
    if (moduleId.startsWith('wheel')) direction = WHEEL_DIRECTION;
    if (moduleId.startsWith('engine')) direction = REAR_DIRECTION;
    return this.shoot(`${moduleId}/${paintId}`, direction, () => buildPartModel(moduleId, paintId));
  }

  vehicle(graph: VehicleGraphV1): HTMLCanvasElement {
    const parts = graph.nodes.map((node) => `${node.socketId}:${node.moduleId}`).join();
    const key = `${graph.classId}/${graph.cosmetics?.paintId}/${parts}`;
    return this.shoot(key, VIEW_DIRECTION, () => buildVehicleModel(graph).group);
  }

  private shoot(key: string, direction: THREE.Vector3, build: () => THREE.Object3D): HTMLCanvasElement {
    let shot = this.shots.get(key);
    if (!shot) {
      shot = this.develop(build(), direction);
      this.shots.set(key, shot);
    }
    // A canvas can only be in one place in the page, so every use gets a copy.
    return copyCanvas(shot, 0, 0);
  }

  private develop(model: THREE.Object3D, direction: THREE.Vector3): HTMLCanvasElement {
    this.scene.add(model);
    const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    const distance = (sphere.radius * PADDING) / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    this.camera.lookAt(sphere.center);

    // Drawing on the visible canvas is safe: the stage repaints it before the browser shows the next frame.
    const { renderer } = this;
    const ratio = renderer.getPixelRatio();
    const height = renderer.domElement.height;
    renderer.setViewport(0, 0, SIZE / ratio, SIZE / ratio);
    renderer.render(this.scene, this.camera);
    const shot = copyCanvas(renderer.domElement, 0, height - SIZE);
    renderer.setViewport(0, 0, renderer.domElement.width / ratio, height / ratio);

    this.scene.remove(model);
    disposeObject(model);
    return shot;
  }
}

function copyCanvas(source: HTMLCanvasElement, x: number, y: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.getContext('2d')?.drawImage(source, x, y, SIZE, SIZE, 0, 0, SIZE, SIZE);
  return canvas;
}
