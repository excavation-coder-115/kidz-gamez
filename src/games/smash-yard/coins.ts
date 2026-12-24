import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';

const CAPACITY = 24;
const HANG_SECONDS = 0.7;
const FLIGHT_SECONDS = 0.35;
const MAX_OFFSET = 5;

interface Coin {
  active: boolean;
  age: number;
  /** Relative to the vehicle, so a coin keeps up with it instead of being left behind by the camera. */
  offset: THREE.Vector3;
}

/** Coins pop out of golden blocks, spin for a moment, then fly to the vehicle. */
export class CoinShower {
  readonly mesh: THREE.InstancedMesh;
  private readonly coins: Coin[];
  private readonly dummy = new THREE.Object3D();
  private next = 0;

  constructor(private readonly onCollect: () => void) {
    const material = new THREE.MeshStandardMaterial({
      color: PALETTE.mustard,
      emissive: PALETTE.mustard,
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    const geometry = new THREE.CylinderGeometry(0.75, 0.75, 0.2, 16);
    geometry.rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    this.mesh.frustumCulled = false;
    this.coins = Array.from({ length: CAPACITY }, () => ({ active: false, age: 0, offset: new THREE.Vector3() }));
  }

  reset(): void {
    for (const coin of this.coins) coin.active = false;
  }

  /** Banks coins still in the air, so the end of the round never takes one away. */
  collectAll(): void {
    for (const coin of this.coins) {
      if (coin.active) this.onCollect();
      coin.active = false;
    }
  }

  drop(at: THREE.Vector3, target: THREE.Vector3): void {
    const coin = this.coins[this.next];
    this.next = (this.next + 1) % CAPACITY;
    if (coin.active) this.onCollect();
    coin.active = true;
    coin.age = 0;
    coin.offset.copy(at).sub(target).clampLength(0, MAX_OFFSET);
  }

  update(dt: number, target: THREE.Vector3): void {
    const { dummy } = this;
    this.coins.forEach((coin, i) => {
      dummy.scale.setScalar(0);
      if (coin.active) {
        coin.age += dt;
        const rise = Math.min(1, coin.age / HANG_SECONDS);
        const flight = Math.max(0, Math.min(1, (coin.age - HANG_SECONDS) / FLIGHT_SECONDS));
        dummy.position.copy(coin.offset);
        dummy.position.y += Math.sin(rise * Math.PI * 0.5) * 1.5;
        dummy.position.multiplyScalar(1 - flight * flight).add(target);
        dummy.rotation.y = coin.age * 9;
        dummy.scale.setScalar(Math.min(1, coin.age * 6));
        if (flight >= 1) {
          coin.active = false;
          this.onCollect();
        }
      }
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
