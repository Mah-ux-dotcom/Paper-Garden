import {
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from "three";
import { currentPolygon, foldAll } from "./fold/engine";
import { modelById, type OrigamiModel } from "./fold/models";
import { FoldMesh } from "./foldMesh";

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
}

/**
 * A little low-poly garden on the table. Creatures stand in it as paper
 * cut-outs and potter about.
 */
export class Garden extends Group {
  private residents: Resident[] = [];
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
    pond.position.set(0.07, 0.001, 0.03);
    this.add(pond);

    const tree = new Group();
    const trunk = new Mesh(new CylinderGeometry(0.006, 0.009, 0.06, 6), flat(0x8a6446));
    trunk.position.y = 0.03;
    const crown = new Mesh(new ConeGeometry(0.035, 0.08, 7), flat(0x4f8a4b));
    crown.position.y = 0.09;
    const crown2 = new Mesh(new ConeGeometry(0.028, 0.06, 7), flat(0x5e9e57));
    crown2.position.y = 0.12;
    tree.add(trunk, crown, crown2);
    tree.position.set(-0.09, 0, -0.07);
    this.add(tree);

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
    const pond = new Vector3(0.07, 0, 0.03);
    const tree = new Vector3(-0.09, 0, -0.07);
    const out: Vector3[] = [];
    for (const r of [0.065, 0.12, 0.0]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + r * 7;
        const p = new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
        if (p.distanceTo(pond) > 0.07 && p.distanceTo(tree) > 0.06 && !out.some((q) => q.distanceTo(p) < 0.06)) out.push(p);
      }
    }
    return out.sort((a, b) => a.z - b.z);
  })();

  /** Where the next creature will live, in garden-local coordinates. */
  nextHome(): Vector3 {
    const i = this.residents.length;
    const slot = Garden.slots[i % Garden.slots.length].clone();
    // Once every spot is taken, newcomers squeeze in slightly to the side.
    const round = Math.floor(i / Garden.slots.length);
    return slot.add(new Vector3(round * 0.018, 0, round * 0.012));
  }

  /** Adds a creature (already built). It keeps its world transform while moving into the garden. */
  addResident(obj: Object3D, model: string): void {
    const home = this.nextHome();
    this.attach(obj);
    obj.position.copy(home);
    obj.rotation.set(0, 0, 0);
    this.residents.push({ obj, idle: modelById(model).idle, home, phase: Math.random() * 10, arrive: 0 });
  }

  update(dt: number, time: number): void {
    for (const r of this.residents) {
      r.arrive = Math.min(1, r.arrive + dt * 2);
      const t = time + r.phase;
      const p = r.obj.position;
      p.copy(r.home);
      // Small wander loop around home.
      p.x += Math.sin(t * 0.35) * 0.012;
      p.z += Math.cos(t * 0.27) * 0.01;
      r.obj.rotation.set(0, Math.sin(t * 0.3) * 0.5, 0);
      if (r.idle === "hop") {
        p.y = Math.max(0, Math.sin(t * 3.2)) * 0.012;
      } else if (r.idle === "tilt") {
        r.obj.rotation.z = Math.sin(t * 1.3) * 0.15;
      } else {
        p.y = 0.01 + Math.sin(t * 1.5) * 0.006;
        r.obj.rotation.z = Math.sin(t * 1.5 + 1) * 0.12;
      }
      const s = 0.6 + 0.4 * r.arrive + (r.arrive < 1 ? Math.sin(r.arrive * Math.PI) * 0.2 : 0);
      r.obj.scale.setScalar(s);
    }
  }
}
