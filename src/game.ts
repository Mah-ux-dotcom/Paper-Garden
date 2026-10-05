import { Group, Plane, Quaternion, Vector3, type Object3D, type Ray, type Scene } from "three";
import { MODELS, modelById, type OrigamiModel } from "./fold/models";
import { Garden, buildCreature } from "./garden";
import type { HandTracker, Handedness } from "./hands";
import { PaperView } from "./paperView";
import { loadSave, writeSave, type SaveData } from "./save";
import { sfx } from "./sound";
import { Button, Label } from "./ui";

const PAPER_SIZE = 0.2; // metres along each side
const CREATURE_SCALE = 0.5;
const PAPER_COLORS = [
  { name: "Coral", color: 0xf08a5d },
  { name: "Teal", color: 0x3fb0ac },
  { name: "Indigo", color: 0x6c6cd9 },
  { name: "Rose", color: 0xe0719a },
  { name: "Gold", color: 0xe2b33c },
];
const UNLOCK_EVERY = 3;
/** Eye height the layout is designed around (seated, in metres). */
const DESIGN_EYE_HEIGHT = 1.22;

type State = "fold" | "alive" | "flying" | "real";

function todaysModelIndex(): number {
  const day = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 86_400_000);
  return ((day % MODELS.length) + MODELS.length) % MODELS.length;
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class Game {
  readonly rig = new Group();
  /** Holds the buttons; follows the paper's pose but stays visible when the paper hides. */
  private controls = new Group();
  private paper: PaperView;
  private guide: PaperView;
  private garden = new Garden();
  private title: Label;
  private instructions: Label;
  private toast: Label;
  private buttons: Button[] = [];
  private undoBtn: Button;
  private assistBtn: Button;
  private reachBtn: Button;
  private gardenBtn: Button;
  private realBtn: Button;
  private backBtn: Button;
  private nextBtn: Button;

  private save: SaveData;
  private model: OrigamiModel;
  private state: State = "fold";
  private stateTime = 0;
  private activeHand: Handedness | "mouse" | null = null;
  private lastRustle = 0;
  private realStep = 0;
  private realDone = false;
  private toastTime = 0;
  private flight: { obj: Object3D; from: Vector3; to: Vector3; qFrom: Quaternion; qTo: Quaternion; s0: number; t: number } | null = null;
  private firstFold: boolean;
  /** Offset that lines the layout up with the player's head. */
  private base = new Vector3();
  desktop = true;

  constructor(scene: Scene, private hands: HandTracker) {
    this.save = loadSave();
    this.firstFold = !this.save.seenTutorial;
    scene.add(this.rig);

    this.paper = new PaperView(PAPER_SIZE, this.paperColor());
    this.paper.position.set(0, 0.98, -0.34);
    this.paper.rotation.x = -0.55;
    this.paper.onFold = (i) => this.onFold(i);
    this.rig.add(this.paper);

    this.guide = new PaperView(PAPER_SIZE * 1.15, this.paperColor());
    this.guide.position.copy(this.paper.position);
    this.guide.rotation.copy(this.paper.rotation);
    this.guide.setInteractive(false);
    this.guide.visible = false;
    this.rig.add(this.guide);

    this.garden.position.set(0.3, 0.812, -0.4);
    this.garden.rotation.y = -0.65;
    this.rig.add(this.garden);

    this.title = new Label("", { width: 0.3, height: 0.04, fontSize: 0.018, bold: true });
    this.title.position.set(0, 1.2, -0.47);
    this.instructions = new Label("", { width: 0.3, height: 0.07, fontSize: 0.0125 });
    this.instructions.position.set(0, 1.143, -0.457);
    this.toast = new Label("", { width: 0.22, height: 0.05, fontSize: 0.013, background: "rgba(255,244,214,0.95)", bold: true });
    this.toast.position.set(0.3, 1.0, -0.42);
    this.toast.rotation.y = -0.65;
    for (const l of [this.title, this.instructions]) l.rotation.x = -0.28;
    this.rig.add(this.title, this.instructions, this.toast);
    this.controls.position.copy(this.paper.position);
    this.controls.rotation.copy(this.paper.rotation);
    this.rig.add(this.controls);

    // Buttons under the paper, tilted with it so they're easy to poke.
    const row = (x: number, y: number, b: Button) => {
      b.position.set(x, y, 0.004);
      this.controls.add(b);
      this.buttons.push(b);
      return b;
    };
    this.undoBtn = row(-0.1, -0.18, new Button("Undo", () => this.undo(), 0.085, 0.034, "rgba(110,104,96,0.92)"));
    this.assistBtn = row(0, -0.18, new Button("", () => this.toggleAssist(), 0.1, 0.034, "rgba(110,104,96,0.92)"));
    this.reachBtn = row(0.1, -0.18, new Button("", () => this.toggleReach(), 0.085, 0.034, "rgba(110,104,96,0.92)"));
    this.gardenBtn = row(-0.065, -0.18, new Button("Add to garden", () => this.sendToGarden(), 0.12, 0.038));
    this.realBtn = row(0.075, -0.18, new Button("Fold it for real", () => this.startReal(), 0.14, 0.038, "rgba(226,140,60,0.95)"));
    this.backBtn = row(-0.07, -0.2, new Button("Back", () => this.realNav(-1), 0.09, 0.038, "rgba(110,104,96,0.92)"));
    this.nextBtn = row(0.07, -0.2, new Button("Next", () => this.realNav(1), 0.11, 0.038));
    this.updateSettingButtons();

    // Rebuild the garden from the save.
    for (const c of this.save.garden) {
      const m = modelById(c.model);
      this.garden.addResident(buildCreature(m, c.color, PAPER_SIZE * CREATURE_SCALE, c.realFold), m.id);
    }

    const start = this.save.current;
    this.model = start ? modelById(start.model) : MODELS[todaysModelIndex()];
    this.paper.setModel(this.model, start?.step ?? 0);
    this.applyReach();
    this.enterFold();

    hands.on("pinchStart", (e) => this.pinchStart(e.hand, e.point));
    hands.on("pinchMove", (e) => this.pinchMove(e.hand, e.point));
    hands.on("pinchEnd", (e) => this.pinchEnd(e.hand));
  }

  private paperColor(): number {
    const unlocked = Math.min(PAPER_COLORS.length - 1, Math.floor(this.save.garden.length / UNLOCK_EVERY));
    return PAPER_COLORS[unlocked].color;
  }

  private persist(): void {
    this.save.current = { model: this.model.id, step: this.paper.stepIndex };
    writeSave(this.save);
  }

  private setVisibleButtons(...shown: Button[]): void {
    for (const b of this.buttons) b.visible = shown.includes(b);
  }

  // ---------- Folding ----------

  private enterFold(): void {
    this.state = "fold";
    this.stateTime = 0;
    this.paper.visible = true;
    this.guide.visible = false;
    this.paper.setInteractive(true);
    this.paper.sheet.position.set(0, 0, 0);
    this.paper.sheet.rotation.set(0, 0, 0);
    this.paper.mesh.setGlow(0);
    this.setVisibleButtons(this.undoBtn, this.assistBtn, this.reachBtn);
    const today = this.model === MODELS[todaysModelIndex()];
    this.title.setText(`${today ? "Today's fold" : "Next fold"}: ${this.model.name}`);
    this.updateInstructions();
    if (this.paper.done) this.becomeAlive();
  }

  private updateInstructions(): void {
    const n = this.model.steps.length;
    const i = this.paper.stepIndex;
    if (i >= n) return;
    let text = `Step ${i + 1} of ${n}: ${this.model.steps[i].text}`;
    if (this.firstFold && i === 0) {
      text += this.desktop
        ? "\nClick and drag the blue dot across the dashed line."
        : "\nPinch the blue dot and fold it over the dashed line.";
    }
    this.instructions.setText(text);
  }

  private onFold(i: number): void {
    sfx.snap();
    if (i === 0 && this.firstFold) {
      this.firstFold = false;
      this.save.seenTutorial = true;
    }
    this.persist();
    if (this.paper.done) this.becomeAlive();
    else this.updateInstructions();
  }

  private undo(): void {
    if (this.state === "fold" && this.paper.undo()) {
      sfx.swish();
      this.persist();
      this.updateInstructions();
    }
  }

  private toggleAssist(): void {
    this.save.assist = !this.save.assist;
    this.updateSettingButtons();
    writeSave(this.save);
  }

  private toggleReach(): void {
    this.save.near = !this.save.near;
    this.applyReach();
    this.updateSettingButtons();
    writeSave(this.save);
  }

  private applyReach(): void {
    // "Near" brings everything 8 cm closer and a little lower.
    this.rig.position.set(this.base.x, this.base.y + (this.save.near ? -0.03 : 0), this.base.z + (this.save.near ? 0.08 : 0));
  }

  /**
   * Places the table layout in front of the player's head, so it works the
   * same seated or standing. Pass null to go back to the desktop layout.
   */
  recenter(head: Vector3 | null): void {
    if (head) this.base.set(head.x, head.y - DESIGN_EYE_HEIGHT, head.z);
    else this.base.set(0, 0, 0);
    this.applyReach();
  }

  private updateSettingButtons(): void {
    this.assistBtn.setLabel(this.save.assist ? "Assist: On" : "Assist: Off");
    this.reachBtn.setLabel(this.save.near ? "Reach: Near" : "Reach: Far");
  }

  // ---------- Coming alive ----------

  private becomeAlive(): void {
    this.state = "alive";
    this.stateTime = 0;
    this.paper.setInteractive(false);
    this.paper.setEyes(true);
    this.save.current = { model: this.model.id, step: this.model.steps.length };
    writeSave(this.save);
    sfx.alive();
    this.title.setText(`Your ${this.model.name} is alive!`);
    this.instructions.setText("Add it to your garden, or learn to fold it with real paper.");
    this.setVisibleButtons(this.gardenBtn, this.realBtn);
  }

  private animateAlive(time: number): void {
    const t = this.stateTime;
    const sheet = this.paper.sheet;
    this.paper.mesh.setGlow(Math.max(0, 1 - t * 1.5) * 0.6);
    const pop = t < 0.5 ? 1 + Math.sin((t / 0.5) * Math.PI) * 0.18 : 1;
    sheet.scale.setScalar(PAPER_SIZE * pop);
    const idle = this.model.idle;
    if (idle === "hop") {
      sheet.position.z = Math.abs(Math.sin(time * 4)) * 0.025;
      sheet.rotation.z = Math.sin(time * 4) * 0.06;
    } else if (idle === "tilt") {
      sheet.rotation.z = Math.sin(time * 1.6) * 0.18;
      sheet.position.z = 0.01;
    } else {
      sheet.position.z = 0.012 + Math.sin(time * 2) * 0.008;
      sheet.position.x = Math.sin(time * 1.2) * 0.012;
      sheet.rotation.z = Math.sin(time * 2 + 1) * 0.1;
    }
    const blinkPhase = (time % 3.2) / 3.2;
    this.paper.setBlink(blinkPhase > 0.96 ? 1 : 0);
  }

  // ---------- Fold it for real ----------

  private startReal(): void {
    this.state = "real";
    this.stateTime = 0;
    this.realStep = 0;
    this.realDone = false;
    this.paper.visible = false;
    this.guide.visible = true;
    this.guide.setColor(this.paperColor());
    this.guide.setModel(this.model, 0);
    this.title.setText("Fold it for real");
    this.setVisibleButtons(this.backBtn, this.nextBtn);
    this.updateRealText();
  }

  private updateRealText(): void {
    const n = this.model.steps.length;
    const intro = this.realStep === 0 ? "Grab a square of real paper and put it on your desk, turned like a diamond.\n" : "";
    this.instructions.setText(`${intro}Step ${this.realStep + 1} of ${n}: ${this.model.steps[this.realStep].text}`);
    this.nextBtn.setLabel(this.realStep === n - 1 ? "I did it!" : "Next");
    this.backBtn.enabled = this.realStep > 0;
  }

  private realNav(dir: number): void {
    if (this.state !== "real" || this.realDone) return;
    const n = this.model.steps.length;
    if (dir > 0 && this.realStep === n - 1) {
      this.realDone = true;
      this.stateTime = 0;
      sfx.fanfare();
      this.title.setText("You folded a real one!");
      this.instructions.setText(`Your ${this.model.name} earns a gold Real Fold star in the garden.`);
      this.setVisibleButtons();
      this.guide.preview(n - 1, Math.PI);
      return;
    }
    this.realStep = Math.max(0, Math.min(n - 1, this.realStep + dir));
    this.stateTime = 0;
    sfx.step();
    this.updateRealText();
  }

  private animateReal(): void {
    if (this.realDone) {
      if (this.stateTime > 2.5) this.sendToGarden(true);
      return;
    }
    // Loop the current step: rest, fold, hold.
    const cycle = this.stateTime % 2.8;
    const k = cycle < 0.5 ? 0 : cycle < 1.7 ? ease((cycle - 0.5) / 1.2) : 1;
    this.guide.preview(this.realStep, k * Math.PI);
  }

  // ---------- Into the garden ----------

  private sendToGarden(realFold = false): void {
    if (this.state !== "alive" && this.state !== "real") return;
    const color = this.paperColor();
    const creature = buildCreature(this.model, color, PAPER_SIZE * CREATURE_SCALE, realFold);
    const from = (this.paper.visible ? this.paper : this.guide).getWorldPosition(new Vector3());
    const qFrom = this.paper.getWorldQuaternion(new Quaternion());
    const to = this.garden.localToWorld(this.garden.nextHome());
    const qTo = this.garden.getWorldQuaternion(new Quaternion());
    this.rig.parent!.add(creature);
    creature.position.copy(from);
    creature.quaternion.copy(qFrom);
    this.flight = { obj: creature, from, to, qFrom, qTo, s0: 1 / CREATURE_SCALE, t: 0 };
    this.paper.visible = false;
    this.guide.visible = false;
    this.state = "flying";
    this.setVisibleButtons();
    this.instructions.setText("");
    this.title.setText("Off to the garden!");

    this.save.garden.push({ model: this.model.id, color, realFold });
    this.model = MODELS[(MODELS.indexOf(this.model) + 1) % MODELS.length];
    this.save.current = { model: this.model.id, step: 0 };
    writeSave(this.save);
    sfx.swish();
  }

  private animateFlight(dt: number): void {
    const f = this.flight;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / 1.2);
    const k = ease(f.t);
    f.obj.position.lerpVectors(f.from, f.to, k);
    f.obj.position.y += Math.sin(k * Math.PI) * 0.12;
    f.obj.quaternion.slerpQuaternions(f.qFrom, f.qTo, k);
    f.obj.scale.setScalar(f.s0 + (1 - f.s0) * k);
    f.obj.rotation.y += Math.sin(k * Math.PI) * 1.5;
    if (f.t >= 1) {
      this.garden.addResident(f.obj, this.save.garden[this.save.garden.length - 1].model);
      this.flight = null;
      sfx.pop();
      const count = this.save.garden.length;
      if (count % UNLOCK_EVERY === 0 && count / UNLOCK_EVERY < PAPER_COLORS.length) {
        const unlocked = PAPER_COLORS[count / UNLOCK_EVERY];
        this.showToast(`New paper unlocked: ${unlocked.name}!`);
        setTimeout(() => sfx.fanfare(), 250);
      } else {
        this.showToast(`${count} creature${count === 1 ? "" : "s"} in your garden`);
      }
      this.paper.setColor(this.paperColor());
      this.paper.setModel(this.model, 0);
      this.paper.sheet.scale.setScalar(PAPER_SIZE);
      this.enterFold();
    }
  }

  private showToast(text: string): void {
    this.toast.setText(text);
    this.toast.visible = true;
    this.toastTime = 3.5;
  }

  // ---------- Input ----------

  private pressButtonAt(point: Vector3, depth: number): boolean {
    for (const b of this.buttons) {
      if (b.isShown() && b.contains(point, depth, 0.01)) {
        if (b.trigger()) sfx.click();
        return true;
      }
    }
    return false;
  }

  private pinchStart(hand: Handedness, point: Vector3): void {
    if (this.activeHand) return;
    if (this.pressButtonAt(point, 0.04)) return;
    if (this.state === "fold" && this.paper.tryGrab(point)) {
      this.activeHand = hand;
      sfx.crinkle();
    } else if (this.state === "real") {
      this.realNav(1);
    }
  }

  private pinchMove(hand: Handedness, point: Vector3): void {
    if (this.activeHand !== hand) return;
    this.dragTo(point);
  }

  private pinchEnd(hand: Handedness): void {
    if (this.activeHand !== hand) return;
    this.activeHand = null;
    if (this.paper.release(this.save.assist) === "cancelled") sfx.swish();
  }

  private dragTo(point: Vector3): void {
    const before = this.paper.dragProgress;
    this.paper.drag(point);
    const now = performance.now();
    if (now - this.lastRustle > 90 && Math.abs(this.paper.dragProgress - before) > 0.002) {
      this.lastRustle = now;
      sfx.rustle(this.paper.dragProgress);
    }
  }

  private paperPlanePoint(ray: Ray): Vector3 | null {
    const normal = new Vector3(0, 0, 1).applyQuaternion(this.paper.sheet.getWorldQuaternion(new Quaternion()));
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, this.paper.sheet.getWorldPosition(new Vector3()));
    return ray.intersectPlane(plane, new Vector3());
  }

  mouseDown(ray: Ray, pick: (objs: Object3D[]) => Object3D | null): void {
    const hit = pick(this.buttons.filter((b) => b.isShown()));
    if (hit) {
      if ((hit as Button).trigger()) sfx.click();
      return;
    }
    if (this.state === "fold") {
      const p = this.paperPlanePoint(ray);
      if (p && this.paper.tryGrab(p)) {
        this.activeHand = "mouse";
        sfx.crinkle();
      }
    }
  }

  mouseMove(ray: Ray): void {
    if (this.activeHand !== "mouse") return;
    const p = this.paperPlanePoint(ray);
    if (p) this.dragTo(p);
  }

  mouseUp(): void {
    if (this.activeHand !== "mouse") return;
    this.activeHand = null;
    if (this.paper.release(this.save.assist) === "cancelled") sfx.swish();
  }

  /** Switches hint text between mouse and hand instructions. */
  setDesktop(desktop: boolean): void {
    this.desktop = desktop;
    if (this.state === "fold") this.updateInstructions();
  }

  // ---------- Frame ----------

  update(dt: number, time: number): void {
    this.stateTime += dt;
    this.paper.update(dt, time);
    if (this.guide.visible) this.guide.update(dt, time);
    this.garden.update(dt, time);
    for (const b of this.buttons) b.tick(dt);

    // Poke buttons with an index fingertip.
    for (const hand of ["left", "right"] as const) {
      if (this.hands.isPinching(hand)) continue;
      const tip = this.hands.indexTip(hand);
      if (!tip) continue;
      for (const b of this.buttons) {
        if (b.isShown() && b.contains(tip, 0.012, 0.003) && b.trigger()) sfx.click();
      }
    }

    if (this.state === "alive") this.animateAlive(time);
    else if (this.state === "real") this.animateReal();
    else if (this.state === "flying") this.animateFlight(dt);

    if (this.toastTime > 0) {
      this.toastTime -= dt;
      if (this.toastTime <= 0) this.toast.visible = false;
    } else {
      this.toast.visible = false;
    }
  }
}
