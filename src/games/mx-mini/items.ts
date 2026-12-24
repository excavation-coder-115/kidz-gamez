import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { BALE_HALF, BALE_HEIGHT, HAY_BALES, PICKUPS } from './layout';
import { box, cylinder, mergeParts, part, toyMaterial } from './mesh-kit';
import type { Race } from './race';
import { createTrackPoint, sampleTrack, trackToWorld } from './track';

/** Coins, boost bolts and hay bales: everything on the track that comes and goes. */
export class TrackItems {
  readonly group = new THREE.Group();
  private readonly coins: THREE.InstancedMesh;
  private readonly bolts: THREE.InstancedMesh;
  private readonly bales: THREE.InstancedMesh;
  private readonly positions: THREE.Vector3[];
  private readonly slots: number[];
  private readonly dummy = new THREE.Object3D();
  private time = 0;

  constructor() {
    const count = { coin: 0, bolt: 0 };
    this.slots = PICKUPS.map(({ kind }) => count[kind]++);
    this.positions = PICKUPS.map(({ s, n, lift }) => trackToWorld(s, n, lift, new THREE.Vector3()));
    const shine = () => toyMaterial({ roughness: 0.35, emissive: 0xffa800, emissiveIntensity: 0.25 });
    this.coins = new THREE.InstancedMesh(coinGeometry(), shine(), count.coin);
    this.bolts = new THREE.InstancedMesh(boltGeometry(), shine(), count.bolt);
    this.bales = new THREE.InstancedMesh(baleGeometry(), toyMaterial(), HAY_BALES.length);
    for (const mesh of [this.coins, this.bolts, this.bales]) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  positionOf(pickup: number): THREE.Vector3 {
    return this.positions[pickup];
  }

  update(race: Race, dt: number): void {
    this.time += dt;
    const { dummy } = this;
    race.pickups.forEach((pickup, i) => {
      const { kind } = PICKUPS[i];
      dummy.position.copy(this.positions[i]);
      dummy.position.y += Math.sin(this.time * 3 + i) * 0.12;
      dummy.rotation.set(0, this.time * 3 + i * 0.5, 0);
      dummy.scale.setScalar(pickup.taken ? 0 : 1);
      dummy.updateMatrix();
      (kind === 'coin' ? this.coins : this.bolts).setMatrixAt(this.slots[i], dummy.matrix);
    });
    HAY_BALES.forEach(({ s, n }, i) => {
      const track = sampleTrack(s, trackPoint);
      const heading = Math.atan2(track.tx, track.tz);
      trackToWorld(s, n, 0, dummy.position);
      dummy.rotation.set(0, heading, 0);
      // Grows back over its last half second.
      dummy.scale.setScalar(Math.max(0, 1 - race.baleDownTime[i] * 2));
      dummy.updateMatrix();
      this.bales.setMatrixAt(i, dummy.matrix);
    });
    for (const mesh of [this.coins, this.bolts, this.bales]) mesh.instanceMatrix.needsUpdate = true;
  }
}

const trackPoint = createTrackPoint();

function coinGeometry(): THREE.BufferGeometry {
  return mergeParts([
    part(cylinder(0.62, 0.62, 0.16, 16), PALETTE.mustard, [0, 0, 0], [Math.PI / 2, 0, 0]),
    part(cylinder(0.42, 0.42, 0.22, 12), 0xffdc73, [0, 0, 0], [Math.PI / 2, 0, 0]),
  ]);
}

function boltGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const outline = [[0.25, 1], [-0.55, -0.15], [-0.05, -0.15], [-0.25, -1], [0.55, 0.2], [0.05, 0.2]];
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  const extrude = (depth: number) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  return mergeParts([
    part(extrude(0.3), PALETTE.mustard, [0, 0.3, -0.15]),
    part(cylinder(0.75, 0.75, 0.1, 16), PALETTE.teal, [0, -0.85, 0]),
  ]);
}

function baleGeometry(): THREE.BufferGeometry {
  const width = BALE_HALF.n * 2 - 0.5;
  return mergeParts([
    part(box(width, BALE_HEIGHT, 1.3), 0xf0c04f, [0, BALE_HEIGHT / 2, 0]),
    part(box(0.18, BALE_HEIGHT + 0.06, 1.36), PALETTE.tomato, [width * 0.28, BALE_HEIGHT / 2, 0]),
    part(box(0.18, BALE_HEIGHT + 0.06, 1.36), PALETTE.tomato, [width * -0.28, BALE_HEIGHT / 2, 0]),
  ]);
}
