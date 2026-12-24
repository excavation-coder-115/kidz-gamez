import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../engine/palette';

export type Triple = [number, number, number];

/** Collects coloured shapes and bakes them into one mesh, so a whole building costs one draw call. */
export class ModelKit {
  private readonly shapes: THREE.BufferGeometry[] = [];
  private readonly placement = new THREE.Object3D();

  add(shape: THREE.BufferGeometry, color: number, position: Triple = [0, 0, 0], rotation: Triple = [0, 0, 0], scale: Triple = [1, 1, 1]): this {
    this.placement.position.set(...position);
    this.placement.rotation.set(...rotation);
    this.placement.scale.set(...scale);
    this.placement.updateMatrix();
    const baked = shape.index ? shape.toNonIndexed() : shape;
    baked.deleteAttribute('uv');
    baked.applyMatrix4(this.placement.matrix);

    const { r, g, b } = new THREE.Color(color);
    const colors = new Float32Array(baked.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
    baked.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.shapes.push(baked);
    return this;
  }

  box(width: number, height: number, depth: number, color: number, position?: Triple, rotation?: Triple): this {
    return this.add(new THREE.BoxGeometry(width, height, depth), color, position, rotation);
  }

  tube(top: number, bottom: number, height: number, color: number, position?: Triple, rotation?: Triple, sides = 12): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), color, position, rotation);
  }

  ball(radius: number, color: number, position?: Triple, scale?: Triple): this {
    return this.add(new THREE.SphereGeometry(radius, 14, 10), color, position, [0, 0, 0], scale);
  }

  geometry(): THREE.BufferGeometry {
    return mergeGeometries(this.shapes);
  }

  build(): THREE.Mesh {
    return withShadow(new THREE.Mesh(this.geometry(), toyMaterial()));
  }

  buildInstanced(count: number): THREE.InstancedMesh {
    const mesh = withShadow(new THREE.InstancedMesh(this.geometry(), toyMaterial(), count));
    // Instances are spread over the whole park.
    mesh.frustumCulled = false;
    return mesh;
  }
}

export function toyMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
}

function withShadow<T extends THREE.Mesh>(mesh: T): T {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const SIGN_WIDTH = 1024;
const SIGN_HEIGHT = 256;

/** A name board that reads from across the park. `width` is in world units; the height is a quarter of it. */
export function createSign(text: string, background: number, width: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_WIDTH;
  canvas.height = SIGN_HEIGHT;
  const context = canvas.getContext('2d')!;
  context.fillStyle = cssColor(PALETTE.cream);
  context.fillRect(0, 0, SIGN_WIDTH, SIGN_HEIGHT);
  context.fillStyle = cssColor(background);
  context.beginPath();
  context.roundRect(20, 20, SIGN_WIDTH - 40, SIGN_HEIGHT - 40, 36);
  context.fill();

  let size = 176;
  const font = () => `${size}px "Lilita One", "Arial Rounded MT Bold", sans-serif`;
  context.font = font();
  while (context.measureText(text).width > SIGN_WIDTH - 130 && size > 40) {
    size -= 6;
    context.font = font();
  }
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 22;
  context.strokeStyle = cssColor(PALETTE.ink);
  context.strokeText(text, SIGN_WIDTH / 2, SIGN_HEIGHT / 2 + 8);
  context.fillStyle = '#fff';
  context.fillText(text, SIGN_WIDTH / 2, SIGN_HEIGHT / 2 + 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), new THREE.MeshBasicMaterial({ map: texture }));
}

export function cssColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function starGeometry(radius: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2;
    const reach = i % 2 === 0 ? radius : radius * 0.52;
    const x = Math.sin(angle) * reach;
    const y = Math.cos(angle) * reach;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
}
