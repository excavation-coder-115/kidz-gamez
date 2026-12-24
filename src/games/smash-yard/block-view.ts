import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../../engine/palette';
import type { Block } from './blocks';

type MeshKey = 'plain' | 'heavy' | 'gold' | 'boom' | 'pillar' | 'cone' | 'flag';

const FACE_PIXELS = 128;
const NEAR_HIDDEN = 2.5;
const NEAR_FADE = 3;

/** Draws every block in seven instanced draw calls. */
export class BlockView {
  readonly group = new THREE.Group();
  private readonly meshes: Record<MeshKey, THREE.InstancedMesh>;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(private readonly blocks: readonly Block[]) {
    const cube = new THREE.BoxGeometry(2, 2, 2);
    const painted = (map: THREE.Texture | null, extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ map, roughness: 0.6, flatShading: true, ...extra });
    const create = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, blocks.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Instances roam the whole yard, so per-mesh culling would only ever be wrong.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.meshes = {
      plain: create(cube, painted(toyFace())),
      heavy: create(cube.clone(), painted(stoneFace(), { roughness: 0.95 })),
      gold: create(cube.clone(), painted(goldFace(), { roughness: 0.3, emissive: PALETTE.mustard, emissiveIntensity: 0.35 })),
      boom: create(cube.clone(), painted(boomFace())),
      pillar: create(new THREE.CylinderGeometry(1, 1, 2, 12), painted(null)),
      cone: create(new THREE.ConeGeometry(1, 2, 8), painted(null)),
      flag: create(flagGeometry(), painted(null, { side: THREE.DoubleSide })),
    };
  }

  update(time: number, eye: THREE.Vector3): void {
    const { meshes, position, rotation, size, matrix, color } = this;
    for (const key in meshes) meshes[key as MeshKey].count = 0;
    for (const b of this.blocks) {
      if (b.state === 'free') continue;
      const mesh = meshes[b.shape === 'box' ? b.kind : b.shape];
      const lit = b.fuse > 0 ? 1.12 + Math.sin(time * 45) * 0.12 : 1;
      const wobble = b.guard > 0 ? Math.sin(time * 60) * b.guard * 0.25 : 0;
      position.set(b.x + wobble, b.y + (b.state === 'dropping' ? (b.structure?.dropY ?? 0) : 0), b.z);
      // Blocks tumbling right past the camera shrink away instead of filling the screen.
      const near = Math.max(0, Math.min(1, (position.distanceTo(eye) - NEAR_HIDDEN) / NEAR_FADE));
      const scale = b.scale * lit * near;
      rotation.set(b.qx, b.qy, b.qz, b.qw);
      size.set(b.hx * scale, b.hy * scale, b.hz * scale);
      mesh.setMatrixAt(mesh.count, matrix.compose(position, rotation, size));
      mesh.setColorAt(mesh.count, color.set(b.color));
      mesh.count += 1;
    }
    for (const key in meshes) {
      const mesh = meshes[key as MeshKey];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

function flagGeometry(): THREE.BufferGeometry {
  const pole = new THREE.BoxGeometry(0.16, 2, 0.16);
  const banner = new THREE.ConeGeometry(0.42, 1.5, 3);
  banner.scale(1, 1, 0.12);
  banner.rotateZ(-Math.PI / 2);
  banner.translate(0.8, 0.55, 0);
  const merged = mergeGeometries([pole, banner]);
  pole.dispose();
  banner.dispose();
  return merged;
}

/** Block faces are drawn on a canvas in greys, so each instance colour tints them. */
function faceTexture(draw: (g: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FACE_PIXELS;
  const g = canvas.getContext('2d');
  if (g) draw(g, FACE_PIXELS);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function frame(g: CanvasRenderingContext2D, size: number, border: string, inner: string): void {
  g.fillStyle = border;
  g.fillRect(0, 0, size, size);
  g.fillStyle = inner;
  g.beginPath();
  g.roundRect(size * 0.11, size * 0.11, size * 0.78, size * 0.78, size * 0.1);
  g.fill();
}

const toyFace = () => faceTexture((g, size) => frame(g, size, '#ffffff', '#dcdcdc'));

const stoneFace = () =>
  faceTexture((g, size) => {
    frame(g, size, '#d5d5d5', '#ffffff');
    g.fillStyle = '#a9a9a9';
    // Four rivets say "this one is heavy".
    for (const x of [0.24, 0.76]) {
      for (const y of [0.24, 0.76]) {
        g.beginPath();
        g.arc(size * x, size * y, size * 0.06, 0, Math.PI * 2);
        g.fill();
      }
    }
  });

function star(g: CanvasRenderingContext2D, size: number, radius: number, points: number, depth: number): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const angle = (i / points) * Math.PI - Math.PI / 2;
    const reach = size * (i % 2 ? radius * depth : radius);
    g.lineTo(size / 2 + Math.cos(angle) * reach, size / 2 + Math.sin(angle) * reach);
  }
  g.closePath();
  g.fill();
}

const goldFace = () =>
  faceTexture((g, size) => {
    frame(g, size, '#ffd34d', '#ffb81f');
    g.fillStyle = '#fff3d9';
    star(g, size, 0.32, 5, 0.45);
  });

const boomFace = () =>
  faceTexture((g, size) => {
    frame(g, size, '#26304f', '#ff5fa0');
    g.fillStyle = '#ffd34d';
    star(g, size, 0.36, 9, 0.6);
    g.fillStyle = '#26304f';
    g.font = `400 ${size * 0.2}px "Lilita One", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BOOM', size / 2, size / 2);
  });
