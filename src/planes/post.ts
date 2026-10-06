import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Ray,
} from "three";
import type { Plane } from "./mail";

/** A folded paper dart: nose points along -z, wings spread along x. */
export function makePlaneMesh(color: number): Group {
  const N = [0, 0, -0.08];
  const T = [0, 0, 0.07];
  const L = [-0.06, 0.012, 0.075];
  const R = [0.06, 0.012, 0.075];
  const K = [0, -0.028, 0.07];
  const wing = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c];
  const wings = new BufferGeometry();
  wings.setAttribute("position", new Float32BufferAttribute([...wing(N, T, L), ...wing(N, R, T)], 3));
  wings.computeVertexNormals();
  const keel = new BufferGeometry();
  keel.setAttribute("position", new Float32BufferAttribute(wing(N, K, T), 3));
  keel.computeVertexNormals();
  const g = new Group();
  g.add(
    new Mesh(wings, new MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.9, side: DoubleSide })),
    new Mesh(keel, new MeshStandardMaterial({ color, roughness: 0.9, side: DoubleSide })),
  );
  return g;
}

interface Flight {
  obj: Group;
  vel: Vector3;
  t: number;
}

interface Incoming {
  obj: Group;
  plane: Plane;
  t: number;
  from: Vector3;
  to: Vector3;
}

/**
 * The paper plane post office on the table: a mailbox, planes flying out,
 * and planes arriving and waiting to be opened.
 */
export class PlanePost extends Group {
  readonly mailbox = new Group();
  private flag: Mesh;
  private flights: Flight[] = [];
  private incoming: Incoming | null = null;
  /** Where arriving planes land, in rig coordinates. */
  readonly landing = new Vector3(-0.27, 0.79, -0.33);

  constructor() {
    super();
    const wood = new MeshStandardMaterial({ color: 0x8a6446, roughness: 0.9, flatShading: true });
    const post = new Mesh(new CylinderGeometry(0.004, 0.005, 0.07, 6), wood);
    post.position.y = 0.035;
    const box = new Mesh(new BoxGeometry(0.035, 0.026, 0.05), new MeshStandardMaterial({ color: 0x4f7cac, roughness: 0.6, flatShading: true }));
    box.position.y = 0.083;
    this.flag = new Mesh(new BoxGeometry(0.003, 0.022, 0.012), new MeshStandardMaterial({ color: 0xe8536f }));
    this.flag.geometry.translate(0, 0.011, 0);
    this.flag.position.set(0.02, 0.078, 0.01);
    this.mailbox.add(post, box, this.flag);
    this.add(this.mailbox);
    this.setFlag(false);
  }

  /** Raises the little red flag when there's mail waiting. */
  setFlag(up: boolean): void {
    this.flag.rotation.z = up ? 0 : -Math.PI / 2;
  }

  /** Sends a thrown plane on its way. The plane must sit directly in the scene; `vel` is in world space. */
  launch(obj: Group, vel: Vector3): void {
    this.flights.push({ obj, vel: vel.clone(), t: 0 });
  }

  get flying(): boolean {
    return this.flights.length > 0;
  }

  get waiting(): Plane | null {
    return this.incoming && this.incoming.t >= 1 ? this.incoming.plane : null;
  }

  get busy(): boolean {
    return this.incoming !== null;
  }

  /** A plane flies in from far away and lands on the table next to the paper. */
  receive(plane: Plane, obj: Group): void {
    const to = this.landing.clone();
    const from = to.clone().add(new Vector3(-0.8, 0.9, -2.5));
    obj.position.copy(from);
    this.add(obj);
    this.incoming = { obj, plane, t: 0, from, to };
    this.setFlag(true);
  }

  /** True if a world point (a pinch) or a ray (a mouse click) touches the waiting plane. */
  touchesWaiting(point: Vector3 | null, ray: Ray | null): boolean {
    if (!this.incoming || this.incoming.t < 1) return false;
    const p = this.incoming.obj.getWorldPosition(new Vector3());
    if (point) return point.distanceTo(p) < 0.08;
    if (ray) return ray.distanceToPoint(p) < 0.05;
    return false;
  }

  /** Removes the waiting plane once it's been opened. */
  takeWaiting(): Plane | null {
    const inc = this.incoming;
    if (!inc || inc.t < 1) return null;
    this.remove(inc.obj);
    this.incoming = null;
    this.setFlag(false);
    return inc.plane;
  }

  update(dt: number, time: number): void {
    // Planes gliding away, slowly losing height, then shrinking out of sight.
    this.flights = this.flights.filter((f) => {
      f.t += dt;
      f.vel.y -= 0.6 * dt;
      f.vel.multiplyScalar(1 - 0.15 * dt);
      f.obj.position.addScaledVector(f.vel, dt);
      f.obj.lookAt(f.obj.position.clone().add(f.vel));
      f.obj.rotateY(Math.PI); // the mesh's nose points along -z
      f.obj.rotateZ(Math.sin(f.t * 3) * 0.25);
      if (f.t > 1.8) f.obj.scale.setScalar(Math.max(0, 1 - (f.t - 1.8) / 0.6));
      if (f.t > 2.4) {
        f.obj.removeFromParent();
        return false;
      }
      return true;
    });

    const inc = this.incoming;
    if (inc) {
      if (inc.t < 1) {
        inc.t = Math.min(1, inc.t + dt / 2.2);
        const k = 1 - Math.pow(1 - inc.t, 3);
        const prev = inc.obj.position.clone();
        inc.obj.position.lerpVectors(inc.from, inc.to, k);
        inc.obj.position.y += Math.sin(k * Math.PI) * 0.15;
        if (inc.t < 1) {
          const dir = inc.obj.position.clone().sub(prev);
          if (dir.lengthSq() > 1e-10) {
            inc.obj.lookAt(this.localToWorld(inc.obj.position.clone().add(dir)));
            inc.obj.rotateY(Math.PI);
          }
        }
      } else {
        // Landed: rest on the table and wiggle now and then to say "open me".
        inc.obj.position.copy(inc.to);
        inc.obj.rotation.set(0, 0.6, Math.sin(time * 6) * 0.08 * Math.max(0, Math.sin(time * 1.3)));
      }
    }
  }
}
