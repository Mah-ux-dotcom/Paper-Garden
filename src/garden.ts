import {
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
  Vector3,
} from "three";
import { currentPolygon, foldAll } from "./fold/engine";
import { modelById, type OrigamiModel } from "./fold/models";
import { FoldMesh } from "./foldMesh";
import { Label } from "./ui";

const LAYER = 0.004;

/** A finished, folded creature: the exact paper you folded, with eyes. */
export function buildCreature(model: OrigamiModel, color: number, sizeMetres: number, realFold: boolean): Group {
  const faces = foldAll(model.steps);
  const mesh = new FoldMesh(color);
  mesh.update(
    faces.map((f) => ({
      orig: f.orig,
      pos: currentPolygon(f).map(([x, y]): [number, number, number] => [x, y, f.layer * LAYER]),
    })),
  );
  const sheet = new Group();
  sheet.scale.setScalar(sizeMetres);
  sheet.rotation.z = model.creatureRotation;
  sheet.add(mesh);
  // Stand the creature on the ground: lift it by its lowest point once rotated.
  const sin = Math.sin(model.creatureRotation);
  const cos = Math.cos(model.creatureRotation);
  let minY = Infinity;
  for (const f of faces) for (const [x, y] of currentPolygon(f)) minY = Math.min(minY, x * sin + y * cos);
  sheet.position.y = -minY * sizeMetres;

  const top = (Math.max(...faces.map((f) => f.layer)) + 1) * LAYER + 0.01;
  const dark = new MeshBasicMaterial({ color: 0x2a2420 });
  const white = new MeshBasicMaterial({ color: 0xffffff });
  for (const [x, y] of model.eyes) {
    const eye = new Mesh(new DodecahedronGeometry(0.045, 1), dark);
    eye.scale.z = 0.5;
    eye.position.set(x, y, top);
    eye.name = "eye";
    const glint = new Mesh(new DodecahedronGeometry(0.014, 0), white);
    glint.position.set(x + 0.015, y + 0.018, top + 0.025);
    sheet.add(eye, glint);
  }
  if (model.nose) {
    const nose = new Mesh(new DodecahedronGeometry(0.03, 1), dark);
    nose.scale.set(1.3, 0.9, 0.5);
    nose.position.set(model.nose[0], model.nose[1], top);
    sheet.add(nose);
  }
  if (realFold) {
    // Gold star: this creature was also folded with real paper.
    const star = new Mesh(new ConeGeometry(0.05, 0.02, 5), new MeshStandardMaterial({ color: 0xf2c14e, emissive: 0x6b4a00, metalness: 0.3, roughness: 0.4 }));
    star.rotation.x = Math.PI / 2;
    star.position.set(0, 0.55, top);
    star.name = "star";
    sheet.add(star);
  }
  const root = new Group();
  root.add(sheet);
  return root;
}

interface Resident {
  obj: Object3D;
  idle: OrigamiModel["idle"];
  home: Vector3;
  phase: number;
  arrive: number;
  onWater: boolean;
}

const POND = new Vector3(0.07, 0, 0.03);
const TREE = new Vector3(-0.09, 0, -0.07);

const HEART = (() => {
  const s = new Shape();
  s.moveTo(0, -0.008);
  s.bezierCurveTo(-0.012, 0.0, -0.008, 0.01, 0, 0.005);
  s.bezierCurveTo(0.008, 0.01, 0.012, 0.0, 0, -0.008);
  return new ShapeGeometry(s, 8);
})();

/**
 * A little low-poly garden on the table. Creatures stand in it as paper
 * cut-outs and potter about.
 */
export class Garden extends Group {
  private residents: Resident[] = [];
  private hearts: { mesh: Mesh; age: number; drift: number }[] = [];
  private bubble = new Label("", { width: 0.11, height: 0.032, fontSize: 0.0105, bold: true, background: "rgba(255,255,255,0.95)", radius: 0.016 });
  private wishIndex: number | null = null;
  readonly radius = 0.18;

  constructor() {
    super();
    const flat = (color: number) => new MeshStandardMaterial({ color, flatShading: true, roughness: 0.95 });

    const ground = new Mesh(new CylinderGeometry(this.radius, this.radius * 1.06, 0.022, 9), flat(0x7fb069));
    ground.position.y = -0.011;
    const soil = new Mesh(new CylinderGeometry(this.radius * 1.06, this.radius * 0.95, 0.03, 9), flat(0x9c7b5b));
    soil.position.y = -0.037;
    this.add(ground, soil);

    const pond = new Mesh(new CircleGeometry(0.045, 10), new MeshStandardMaterial({ color: 0x6cb4d8, roughness: 0.3, metalness: 0.1 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(POND.x, 0.001, POND.z);
    this.add(pond);

    const tree = new Group();
    const trunk = new Mesh(new CylinderGeometry(0.006, 0.009, 0.06, 6), flat(0x8a6446));
    trunk.position.y = 0.03;
    const crown = new Mesh(new ConeGeometry(0.035, 0.08, 7), flat(0x4f8a4b));
    crown.position.y = 0.09;
    const crown2 = new Mesh(new ConeGeometry(0.028, 0.06, 7), flat(0x5e9e57));
    crown2.position.y = 0.12;
    tree.add(trunk, crown, crown2);
    tree.position.copy(TREE);
    this.add(tree);
    this.bubble.visible = false;
    this.add(this.bubble);

    for (let i = 0; i < 6; i++) {
      const rock = new Mesh(new DodecahedronGeometry(0.006 + Math.random() * 0.006, 0), flat(0xb8b2a6));
      const a = Math.random() * Math.PI * 2;
      const r = 0.06 + Math.random() * 0.08;
      rock.position.set(Math.cos(a) * r, 0.003, Math.sin(a) * r);
      this.add(rock);
    }
    for (let i = 0; i < 10; i++) {
      const flower = new Mesh(new DodecahedronGeometry(0.004, 0), new MeshStandardMaterial({ color: [0xf6d55c, 0xf28fad, 0xffffff][i % 3] }));
      const a = Math.random() * Math.PI * 2;
      const r = 0.03 + Math.random() * 0.11;
      flower.position.set(Math.cos(a) * r, 0.006, Math.sin(a) * r);
      this.add(flower);
    }
  }

  get count(): number {
    return this.residents.length;
  }

  /** Spots on the grass, back row first, keeping clear of the pond and tree. */
  private static slots: Vector3[] = (() => {
    const out: Vector3[] = [];
    for (const r of [0.065, 0.12, 0.0]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + r * 7;
        const p = new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
        if (p.distanceTo(POND) > 0.07 && p.distanceTo(TREE) > 0.06 && !out.some((q) => q.distanceTo(p) < 0.06)) out.push(p);
      }
    }
    return out.sort((a, b) => a.z - b.z);
  })();

  /** Boats float on the pond instead of standing on the grass. */
  private static pondSlots: Vector3[] = [
    new Vector3(POND.x, 0, POND.z),
    new Vector3(POND.x - 0.02, 0, POND.z + 0.02),
    new Vector3(POND.x + 0.02, 0, POND.z - 0.015),
  ];

  /** Where the next creature of this model will live, in garden-local coordinates. */
  nextHome(model: string): Vector3 {
    const onWater = modelById(model).idle === "swim";
    const list = onWater ? Garden.pondSlots : Garden.slots;
    const i = this.residents.filter((r) => r.onWater === onWater).length;
    const slot = list[i % list.length].clone();
    // Once every spot is taken, newcomers squeeze in slightly to the side.
    const round = Math.floor(i / list.length);
    return slot.add(new Vector3(round * 0.018, 0, round * 0.012));
  }

  /** Adds a creature (already built). It keeps its world transform while moving into the garden. */
  addResident(obj: Object3D, model: string): void {
    const home = this.nextHome(model);
    const idle = modelById(model).idle;
    this.attach(obj);
    obj.position.copy(home);
    obj.rotation.set(0, 0, 0);
    this.residents.push({ obj, idle, home, phase: Math.random() * 10, arrive: 0, onWater: idle === "swim" });
  }

  /** Shows a thought bubble over one resident (or hides it with null). */
  setWish(index: number | null, text = ""): void {
    this.wishIndex = index;
    this.bubble.visible = index !== null && index < this.residents.length;
    if (this.bubble.visible) this.bubble.setText(text);
  }

  /** Hearts float up from a resident whose wish came true. */
  celebrate(index: number): void {
    const r = this.residents[index];
    if (!r) return;
    for (let i = 0; i < 7; i++) {
      const heart = new Mesh(HEART, new MeshBasicMaterial({ color: 0xe8536f, transparent: true, side: DoubleSide, depthWrite: false }));
      heart.position.copy(r.obj.position).add(new Vector3((Math.random() - 0.5) * 0.05, 0.06, (Math.random() - 0.5) * 0.03));
      heart.scale.setScalar(0.6 + Math.random() * 0.6);
      this.add(heart);
      this.hearts.push({ mesh: heart, age: -i * 0.12, drift: (Math.random() - 0.5) * 0.03 });
    }
  }

  update(dt: number, time: number): void {
    for (const r of this.residents) {
      r.arrive = Math.min(1, r.arrive + dt * 2);
      const t = time + r.phase;
      const p = r.obj.position;
      p.copy(r.home);
      r.obj.rotation.set(0, Math.sin(t * 0.3) * 0.5, 0);
      if (r.onWater) {
        // Bob gently on the pond.
        p.x += Math.sin(t * 0.4) * 0.006;
        p.y = Math.sin(t * 1.5) * 0.003;
        r.obj.rotation.z = Math.sin(t * 1.5 + 1) * 0.1;
      } else {
        // Small wander loop around home.
        p.x += Math.sin(t * 0.35) * 0.012;
        p.z += Math.cos(t * 0.27) * 0.01;
        if (r.idle === "hop") {
          p.y = Math.max(0, Math.sin(t * 3.2)) * 0.012;
        } else if (r.idle === "tilt") {
          r.obj.rotation.z = Math.sin(t * 1.3) * 0.15;
        } else if (r.idle === "waddle") {
          r.obj.rotation.z = Math.sin(t * 5) * 0.12;
          p.y = Math.abs(Math.sin(t * 5)) * 0.004;
        } else {
          r.obj.rotation.z = Math.sin(t * 1.1) * 0.08;
        }
      }
      const s = 0.6 + 0.4 * r.arrive + (r.arrive < 1 ? Math.sin(r.arrive * Math.PI) * 0.2 : 0);
      r.obj.scale.setScalar(s);
    }

    const wisher = this.wishIndex === null ? null : this.residents[this.wishIndex];
    if (wisher) {
      this.bubble.position.copy(wisher.obj.position);
      this.bubble.position.y += 0.135 + Math.sin(time * 2) * 0.004;
    }

    this.hearts = this.hearts.filter((h) => {
      h.age += dt;
      const k = Math.max(0, h.age);
      h.mesh.visible = h.age >= 0;
      h.mesh.position.y += dt * 0.06;
      h.mesh.position.x += Math.sin(k * 4) * h.drift * dt * 4;
      (h.mesh.material as MeshBasicMaterial).opacity = Math.max(0, 1 - k / 1.6);
      if (k > 1.6) {
        this.remove(h.mesh);
        return false;
      }
      return true;
    });
  }
}
