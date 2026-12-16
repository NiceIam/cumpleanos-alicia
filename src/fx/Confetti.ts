import * as THREE from 'three';
import { PALETTE } from '../scenes/toon';

const COLORS = [PALETTE.pink, PALETTE.butter, PALETTE.sky, PALETTE.mint, PALETTE.lilac, PALETTE.rose, '#ffffff'];

interface Piece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  flutter: number;
  life: number;
}

/** Confeti con física: un solo InstancedMesh, cientos de papelitos en una draw call. */
export class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private readonly pieces: Piece[] = [];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();

  constructor(private readonly capacity = 600) {
    const geo = new THREE.PlaneGeometry(0.07, 0.11);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.frustumCulled = false;

    const color = new THREE.Color();
    for (let i = 0; i < capacity; i++) {
      this.pieces.push({
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        flutter: Math.random() * Math.PI * 2,
        life: 0,
      });
      this.mesh.setColorAt(i, color.set(COLORS[i % COLORS.length]));
      this.dummy.position.set(0, -100, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
  }

  /** Explosión desde un punto. `power` escala la velocidad inicial. */
  burst(origin: THREE.Vector3, count = 220, power = 1) {
    for (let n = 0; n < count; n++) {
      const p = this.pieces[this.cursor];
      this.cursor = (this.cursor + 1) % this.capacity;
      const a = Math.random() * Math.PI * 2;
      const up = 3.2 + Math.random() * 3.5;
      const out = 0.8 + Math.random() * 2.4;
      p.pos.copy(origin);
      p.vel.set(Math.cos(a) * out, up, Math.sin(a) * out).multiplyScalar(power);
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.spin.set(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5);
      p.life = 6 + Math.random() * 2;
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.pieces[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.flutter += dt * 6;
      p.vel.y -= 4.2 * dt; // gravedad suave: el papel "flota"
      p.vel.multiplyScalar(1 - 1.6 * dt); // resistencia del aire
      p.pos.addScaledVector(p.vel, dt);
      p.pos.x += Math.sin(p.flutter) * 0.25 * dt; // aleteo lateral
      p.rot.x += p.spin.x * dt;
      p.rot.y += p.spin.y * dt;
      p.rot.z += p.spin.z * dt;

      const s = p.life < 1 ? p.life : 1;
      this.dummy.position.copy(p.life > 0 ? p.pos : new THREE.Vector3(0, -100, 0));
      this.dummy.rotation.copy(p.rot);
      this.dummy.scale.setScalar(Math.max(s, 0.0001));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
