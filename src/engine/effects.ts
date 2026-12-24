import * as THREE from 'three';
import { PALETTE } from './palette';

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
}

export interface BurstOptions {
  colors?: number[];
  count?: number;
  speed?: number;
  size?: number;
  life?: number;
  gravity?: number;
}

const CONFETTI = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum];

/** Fixed-size pool of tumbling cubes for dust, sparks and confetti. One draw call. */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly particles: Particle[];
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private next = 0;

  constructor(capacity = 300) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), capacity);
    this.mesh.frustumCulled = false;
    this.particles = Array.from({ length: capacity }, () => ({
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      spin: 0,
      age: 1,
      life: 1,
      size: 0,
      gravity: 0,
    }));
    this.particles.forEach((_, i) => this.mesh.setColorAt(i, this.color.set(0xffffff)));
    this.update(0);
  }

  burst(at: THREE.Vector3, options: BurstOptions = {}): void {
    const { colors = CONFETTI, count = 16, speed = 7, size = 0.22, life = 0.9, gravity = 16 } = options;
    for (let i = 0; i < count; i += 1) {
      const index = this.next;
      this.next = (this.next + 1) % this.particles.length;
      const particle = this.particles[index];
      particle.position.copy(at);
      particle.velocity
        .set(Math.random() * 2 - 1, Math.random() * 1.4 + 0.2, Math.random() * 2 - 1)
        .multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      Object.assign(particle, { spin: Math.random() * 8, age: 0, life: life * (0.6 + Math.random() * 0.4), size, gravity });
      this.mesh.setColorAt(index, this.color.set(colors[i % colors.length]));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    this.particles.forEach((particle, i) => {
      particle.age += dt;
      const remaining = Math.max(0, 1 - particle.age / particle.life);
      if (remaining > 0) {
        particle.velocity.y -= particle.gravity * dt;
        particle.position.addScaledVector(particle.velocity, dt);
      }
      this.dummy.position.copy(particle.position);
      this.dummy.rotation.set(particle.spin * particle.age, particle.spin * particle.age * 1.3, 0);
      this.dummy.scale.setScalar(particle.size * remaining);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
