import {
  BufferGeometry,
  Group,
  Line,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from "three";
import {
  applyFold,
  creaseFor,
  currentPolygon,
  initialFaces,
  sideOf,
  split,
  type Crease,
  type Face,
  type SplitResult,
  type Vec2,
} from "./fold/engine";
import type { OrigamiModel } from "./fold/models";
import { FoldMesh, type PosedFace } from "./foldMesh";

/** Gap between stacked paper layers, in sheet units. */
const LAYER = 0.004;
/** How close (sheet units) a pinch must be to the grab dot. Generous on purpose: real hand tracking jitters. */
const GRAB_RADIUS = 0.32;

type Anim = { from: number; to: number; t: number; dur: number; done: () => void };

function easeOutBack(t: number): number {
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

/**
 * The interactive sheet of paper. All geometry lives in sheet units inside
 * `sheet`, which is scaled to the paper's real size in metres.
 */
export class PaperView extends Group {
  readonly sheet = new Group();
  readonly mesh: FoldMesh;
  model!: OrigamiModel;
  stepIndex = 0;
  faces: Face[] = initialFaces();
  interactive = true;

  /** Fires after a fold snaps shut. */
  onFold: ((stepIndex: number) => void) | null = null;

  private history: Face[][] = [];
  private split: SplitResult | null = null;
  private crease: Crease | null = null;
  private angle = 0;
  private targetAngle = 0;
  private dragging = false;
  private grabDistance = 1;
  private anim: Anim | null = null;
  private idle = 0;
  private dirty = true;

  private guideLine: Line;
  private grabDot: Mesh;
  private grabRing: Mesh;
  private targetRing: Mesh;
  private eyes = new Group();

  constructor(sizeMetres: number, color: number) {
    super();
    this.sheet.scale.setScalar(sizeMetres);
    this.add(this.sheet);
    this.mesh = new FoldMesh(color);
    this.sheet.add(this.mesh);

    this.guideLine = new Line(
      new BufferGeometry(),
      new LineDashedMaterial({ color: 0x2f8fe8, dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.9 }),
    );
    this.grabDot = new Mesh(
      new SphereGeometry(0.035, 20, 14),
      new MeshBasicMaterial({ color: 0x2f8fe8 }),
    );
    this.grabRing = new Mesh(
      new RingGeometry(0.05, 0.065, 32),
      new MeshBasicMaterial({ color: 0x2f8fe8, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.targetRing = new Mesh(
      new RingGeometry(0.03, 0.045, 32),
      new MeshBasicMaterial({ color: 0x2f8fe8, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.sheet.add(this.guideLine, this.grabDot, this.grabRing, this.targetRing, this.eyes);
  }

  get done(): boolean {
    return this.stepIndex >= this.model.steps.length;
  }

  get dragProgress(): number {
    return this.angle / Math.PI;
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  setModel(model: OrigamiModel, stepIndex = 0): void {
    this.model = model;
    this.faces = initialFaces();
    this.history = [];
    for (let i = 0; i < stepIndex && i < model.steps.length; i++) {
      this.history.push(this.faces);
      this.faces = applyFold(this.faces, model.steps[i]);
    }
    this.stepIndex = Math.min(stepIndex, model.steps.length);
    this.resetStep();
    this.setEyes(false);
  }

  setColor(color: number): void {
    this.mesh.setColor(color);
  }

  /** Shows a given step part-way folded, for the "Fold it for real" guide. */
  preview(stepIndex: number, angle: number): void {
    if (stepIndex !== this.stepIndex) this.setModel(this.model, stepIndex);
    this.angle = angle;
    this.dirty = true;
  }

  private resetStep(): void {
    this.angle = this.targetAngle = 0;
    this.dragging = false;
    this.anim = null;
    this.idle = 0;
    if (this.done) {
      this.split = null;
      this.crease = null;
    } else {
      const step = this.model.steps[this.stepIndex];
      this.crease = creaseFor(step);
      this.split = split(this.faces, this.crease);
    }
    this.updateGuides();
    this.dirty = true;
  }

  private topZ(): number {
    return (Math.max(...this.faces.map((f) => f.layer)) + 1) * LAYER;
  }

  private updateGuides(): void {
    const show = !!this.crease && !!this.split && this.interactive;
    this.guideLine.visible = this.grabDot.visible = this.grabRing.visible = this.targetRing.visible = show;
    if (!show || !this.crease || !this.split) return;
    const step = this.model.steps[this.stepIndex];
    const z = this.topZ() + 0.004;
    this.grabDot.position.set(step.from[0], step.from[1], z);
    this.grabRing.position.copy(this.grabDot.position);
    this.targetRing.position.set(step.to[0], step.to[1], z);

    // Dashed crease line across the part of the paper it cuts.
    const c = this.crease;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const f of [...this.split.moving, ...this.split.fixed]) {
      for (const p of currentPolygon(f)) {
        if (Math.abs(sideOf(c, p)) < 1e-5) {
          const t = (p[0] - c.origin[0]) * c.dir[0] + (p[1] - c.origin[1]) * c.dir[1];
          tMin = Math.min(tMin, t);
          tMax = Math.max(tMax, t);
        }
      }
    }
    if (!isFinite(tMin)) {
      tMin = -0.2;
      tMax = 0.2;
    }
    const a = new Vector3(c.origin[0] + c.dir[0] * tMin, c.origin[1] + c.dir[1] * tMin, z);
    const b = new Vector3(c.origin[0] + c.dir[0] * tMax, c.origin[1] + c.dir[1] * tMax, z);
    this.guideLine.geometry.setFromPoints([a, b]);
    this.guideLine.computeLineDistances();
  }

  setInteractive(on: boolean): void {
    this.interactive = on;
    this.updateGuides();
  }

  /** Converts a world point into sheet coordinates (x, y in the paper plane, z above it). */
  toSheet(world: Vector3): Vector3 {
    return this.sheet.worldToLocal(world.clone());
  }

  /** World position of the dot the player should grab. */
  grabWorldPosition(): Vector3 | null {
    if (!this.grabDot.visible) return null;
    return this.grabDot.getWorldPosition(new Vector3());
  }

  tryGrab(world: Vector3): boolean {
    if (!this.interactive || !this.crease || this.anim) return false;
    const step = this.model.steps[this.stepIndex];
    const p = this.toSheet(world);
    const dx = p.x - step.from[0];
    const dy = p.y - step.from[1];
    if (Math.hypot(dx, dy) > GRAB_RADIUS || Math.abs(p.z) > 0.6) return false;
    // Measure progress from where the hand actually is, so there's no jump.
    const d = sideOf(this.crease, [p.x, p.y]);
    this.grabDistance = d > 0.05 ? d : sideOf(this.crease, step.from);
    this.dragging = true;
    this.idle = 0;
    this.targetAngle = this.angle = 0;
    return true;
  }

  drag(world: Vector3): void {
    if (!this.dragging || !this.crease) return;
    const p = this.toSheet(world);
    // The tip of a folding flap projects onto the paper at d·cos(θ),
    // so the hand's distance from the crease gives the fold angle directly.
    const ratio = sideOf(this.crease, [p.x, p.y]) / this.grabDistance;
    this.targetAngle = Math.acos(Math.max(-1, Math.min(1, ratio)));
  }

  /** Ends a drag. With fold assist, a fold that is 40% done finishes itself. */
  release(assist: boolean): "folded" | "cancelled" | null {
    if (!this.dragging) return null;
    this.dragging = false;
    const progress = this.angle / Math.PI;
    if (progress >= (assist ? 0.4 : 0.85)) {
      this.animateTo(Math.PI, 0.22, () => this.commitFold());
      return "folded";
    }
    this.animateTo(0, 0.3, () => {});
    return "cancelled";
  }

  private animateTo(to: number, dur: number, done: () => void): void {
    this.anim = { from: this.angle, to, t: 0, dur, done };
  }

  private commitFold(): void {
    this.history.push(this.faces);
    this.faces = applyFold(this.faces, this.model.steps[this.stepIndex]);
    this.stepIndex++;
    const folded = this.stepIndex - 1;
    this.resetStep();
    this.onFold?.(folded);
  }

  undo(): boolean {
    if (this.history.length === 0 || this.dragging || this.anim) return false;
    this.faces = this.history.pop()!;
    this.stepIndex--;
    this.setEyes(false);
    this.resetStep();
    return true;
  }

  setEyes(on: boolean): void {
    this.eyes.clear();
    if (!on) return;
    const z = this.topZ() + 0.01;
    const eyeMat = new MeshBasicMaterial({ color: 0x2a2420 });
    const shine = new MeshBasicMaterial({ color: 0xffffff });
    for (const [x, y] of this.model.eyes) {
      const eye = new Mesh(new SphereGeometry(0.045, 16, 12), eyeMat);
      eye.scale.z = 0.5;
      eye.position.set(x, y, z);
      const glint = new Mesh(new SphereGeometry(0.014, 8, 6), shine);
      glint.position.set(x + 0.015, y + 0.018, z + 0.025);
      this.eyes.add(eye, glint);
    }
    if (this.model.nose) {
      const nose = new Mesh(new SphereGeometry(0.03, 12, 8), eyeMat);
      nose.scale.set(1.3, 0.9, 0.5);
      nose.position.set(this.model.nose[0], this.model.nose[1], z);
      this.eyes.add(nose);
    }
  }

  /** Blinks the eyes (scale y), 0 = open, 1 = closed. */
  setBlink(amount: number): void {
    for (const e of this.eyes.children) e.scale.y = 1 - amount * 0.9;
  }

  update(dt: number, time: number): void {
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = a.to > a.from ? easeOutBack(a.t) : 1 - Math.pow(1 - a.t, 3);
      this.angle = a.from + (a.to - a.from) * k;
      this.dirty = true;
      if (a.t >= 1) {
        this.anim = null;
        this.angle = a.to;
        a.done();
      }
    } else if (this.dragging) {
      const next = this.angle + (this.targetAngle - this.angle) * Math.min(1, dt * 18);
      if (Math.abs(next - this.angle) > 1e-4) {
        this.angle = next;
        this.dirty = true;
      }
    } else if (this.interactive && this.split) {
      // Idle hint: after a few seconds the flap breathes up a little, showing what to do.
      this.idle += dt;
      const t = this.idle - 3;
      const hint = t > 0 ? Math.pow(Math.max(0, Math.sin(t * 2.2)), 2) * 0.22 * Math.PI : 0;
      if (Math.abs(hint - this.angle) > 1e-4) {
        this.angle = hint;
        this.dirty = true;
      }
    }

    const pulse = 1 + Math.sin(time * 5) * 0.15;
    this.grabDot.scale.setScalar(this.dragging ? 0.6 : pulse);
    this.grabRing.scale.setScalar(1 + ((time * 0.9) % 1) * 0.8);
    (this.grabRing.material as MeshBasicMaterial).opacity = 0.5 * (1 - ((time * 0.9) % 1));

    if (this.dirty) {
      this.mesh.update(this.pose());
      this.dirty = false;
    }
  }

  /** Lays out every face in 3D for the current fold angle. */
  private pose(): PosedFace[] {
    const flat = (f: Face): PosedFace => ({
      orig: f.orig,
      pos: currentPolygon(f).map(([x, y]) => [x, y, f.layer * LAYER]),
    });
    if (!this.split || !this.crease || this.angle <= 1e-4) return this.faces.map(flat);

    const c = this.crease;
    const step = this.model.steps[this.stepIndex];
    const s = (step.type ?? "valley") === "valley" ? 1 : -1;
    const all = [...this.split.fixed, ...this.split.moving];
    const maxAll = Math.max(...all.map((f) => f.layer));
    const minAll = Math.min(...all.map((f) => f.layer));
    const maxMov = Math.max(...this.split.moving.map((f) => f.layer));
    const minMov = Math.min(...this.split.moving.map((f) => f.layer));
    const k = this.angle / Math.PI;
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);

    const moving = this.split.moving.map((f): PosedFace => {
      const finalLayer = s > 0 ? maxAll + 1 + (maxMov - f.layer) : minAll - 1 - (f.layer - minMov);
      const z = (f.layer + (finalLayer - f.layer) * k) * LAYER;
      return {
        orig: f.orig,
        pos: currentPolygon(f).map(([x, y]): [number, number, number] => {
          const r = sideOf(c, [x, y] as Vec2);
          const fx = x - c.normal[0] * r;
          const fy = y - c.normal[1] * r;
          return [fx + c.normal[0] * r * cos, fy + c.normal[1] * r * cos, z + s * r * sin];
        }),
      };
    });
    return [...this.split.fixed.map(flat), ...moving];
  }
}
