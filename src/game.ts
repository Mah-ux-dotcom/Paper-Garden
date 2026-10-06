import { Group, Plane, Quaternion, Vector3, type Object3D, type Ray, type Scene } from "three";
import { MODELS, PLANE_MODEL, modelById, type OrigamiModel } from "./fold/models";
import { Garden, buildCreature } from "./garden";
import type { HandTracker, Handedness } from "./hands";
import { PaperView } from "./paperView";
import {
  MESSAGES,
  WELCOME_TEXT,
  catchRandomPlane,
  fetchFriendPlanes,
  online,
  sendPlane,
  type Plane as PaperPlane,
} from "./planes/mail";
import { PlanePost, makePlaneMesh } from "./planes/post";
import { loadSave, writeSave, type FoldMode, type SaveData } from "./save";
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

type State =
  | "fold"
  | "alive"
  | "flying"
  | "real"
  // Paper plane post:
  | "planeTo"
  | "planeCode"
  | "planeMsg"
  | "planeFold"
  | "planeThrow"
  | "mail";

/** How often to check the post for new planes (real time, so slow frames don't delay it). */
const POLL_EVERY_MS = 15_000;
/** At most one plane from a stranger every few minutes keeps them special. */
const RANDOM_PLANE_GAP_MS = 3 * 60 * 1000;

function todayString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayNumber(): number {
  return Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 86_400_000);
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
  private mode: FoldMode = "daily";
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

  // Paper plane post
  private post = new PlanePost();
  private mailBtn: Button;
  private codeSign: Label;
  private codeDisplay: Label;
  private mailNote: Label;
  private anyoneBtn: Button;
  private friendBtn: Button;
  private cancelBtn: Button;
  private okBtn: Button;
  private throwBtn: Button;
  private replyBtn: Button;
  private doneBtn: Button;
  private keypad: Button[] = [];
  private messageBtns: Button[] = [];
  /** The creature fold that the plane post interrupted, to resume afterwards. */
  private stash: { model: OrigamiModel; mode: FoldMode; step: number } | null = null;
  private planeTo: string | null = null;
  private planeMessage = 0;
  private codeEntry = "";
  private heldPlane: Group | null = null;
  private holdOffset = new Vector3();
  private holdSamples: { p: Vector3; t: number }[] = [];
  private thrown = false;
  private openedPlane: PaperPlane | null = null;
  /** When the post was last checked; starts so the first check happens ~3 s after loading. */
  private lastPoll = performance.now() - POLL_EVERY_MS + 3000;
  private polling = false;
  /** Buttons each fingertip is touching, so a poke fires once per touch. */
  private poked = { left: new Set<Button>(), right: new Set<Button>() };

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
    this.toast = new Label("", { width: 0.24, height: 0.075, fontSize: 0.0115, background: "rgba(255,244,214,0.95)", bold: true });
    this.toast.position.set(0.3, 1.03, -0.42);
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

    // Paper plane post: a mailbox on the left of the table.
    this.rig.add(this.post);
    this.post.mailbox.position.set(-0.22, 0.76, -0.38);
    this.mailBtn = new Button("Paper planes", () => this.openPost(null), 0.12, 0.034, "rgba(79,124,172,0.95)");
    this.mailBtn.position.set(-0.24, 0.9, -0.37);
    this.mailBtn.rotation.set(-0.3, 0.45, 0);
    // The online/offline tag shows at a glance whether planes can reach other gardens.
    this.codeSign = new Label(`Your garden code: ${this.save.code} · ${online ? "online" : "offline"}`, {
      width: 0.15,
      height: 0.02,
      fontSize: 0.0085,
      radius: 0.008,
    });
    this.codeSign.position.set(-0.24, 0.872, -0.375);
    this.codeSign.rotation.copy(this.mailBtn.rotation);
    this.rig.add(this.mailBtn, this.codeSign);
    this.buttons.push(this.mailBtn);

    const gray = "rgba(110,104,96,0.92)";
    this.anyoneBtn = row(0, 0.045, new Button("Anyone in the world", () => this.chooseDestination(null), 0.2, 0.042));
    this.friendBtn = row(0, -0.015, new Button("A friend's garden", () => this.showKeypad(), 0.2, 0.042, "rgba(79,124,172,0.95)"));
    this.cancelBtn = row(0, -0.18, new Button("Cancel", () => this.closePost(), 0.09, 0.034, gray));
    this.codeDisplay = new Label("", { width: 0.2, height: 0.034, fontSize: 0.014, bold: true });
    this.codeDisplay.position.set(0, 0.1, 0.004);
    this.controls.add(this.codeDisplay);
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "Del", "0"];
    keys.forEach((k, i) => {
      const b = new Button(k, () => this.pressKey(k), 0.048, 0.034, k === "Del" ? gray : "rgba(79,124,172,0.95)");
      this.keypad.push(row(-0.055 + (i % 3) * 0.055, 0.055 - Math.floor(i / 3) * 0.042, b));
    });
    this.okBtn = row(0.055, 0.055 - 3 * 0.042, new Button("OK", () => this.pressKey("OK"), 0.048, 0.034));
    MESSAGES.forEach((m, i) => {
      this.messageBtns.push(row(i % 2 === 0 ? -0.075 : 0.075, 0.07 - Math.floor(i / 2) * 0.047, new Button(m, () => this.chooseMessage(i), 0.14, 0.04)));
    });
    this.throwBtn = row(-0.065, -0.18, new Button("Throw it!", () => this.throwPlane(null), 0.11, 0.04, "rgba(226,140,60,0.95)"));
    this.replyBtn = row(-0.065, -0.18, new Button("Reply with a plane", () => this.reply(), 0.14, 0.038));
    this.doneBtn = row(0.075, -0.18, new Button("Done", () => this.closePost(), 0.09, 0.038, gray));
    this.mailNote = new Label("", {
      width: 0.17,
      height: 0.1,
      fontSize: 0.0135,
      background: "rgba(255,255,255,0)",
      color: "#3a3530",
      bold: true,
      font: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive',
    });
    this.mailNote.position.set(0, 0, 0.012);
    this.controls.add(this.mailNote);

    // Rebuild the garden from the save.
    for (const c of this.save.garden) {
      const m = modelById(c.model);
      this.garden.addResident(buildCreature(m, c.color, PAPER_SIZE * CREATURE_SCALE, c.realFold), m.id);
    }

    const start = this.save.current;
    if (start) {
      this.model = modelById(start.model);
      this.mode = start.mode ?? "free";
    } else {
      [this.model, this.mode] = this.chooseNext();
    }
    this.paper.setModel(this.model, start?.step ?? 0);
    this.garden.setWish(this.save.wish?.by ?? null, this.wishBubbleText());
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
    // While the plane post borrows the paper, keep saving the creature fold it interrupted.
    this.save.current = this.stash
      ? { model: this.stash.model.id, step: this.stash.step, mode: this.stash.mode }
      : { model: this.model.id, step: this.paper.stepIndex, mode: this.mode };
    writeSave(this.save);
  }

  /** Daily fold first, then whatever a garden creature is wishing for, then the next unlocked model. */
  private chooseNext(): [OrigamiModel, FoldMode] {
    const unlocked = MODELS.filter((m) => this.save.unlocked.includes(m.id));
    if (this.save.lastDaily !== todayString()) return [unlocked[dayNumber() % unlocked.length], "daily"];
    if (this.save.wish) return [modelById(this.save.wish.model), "wish"];
    const i = unlocked.findIndex((m) => m.id === this.model?.id);
    return [unlocked[(i + 1) % unlocked.length], "free"];
  }

  private wisherName(): string {
    const by = this.save.wish ? this.save.garden[this.save.wish.by] : undefined;
    return by ? modelById(by.model).name : "";
  }

  private wishBubbleText(): string {
    return this.save.wish ? `Wish: a ${modelById(this.save.wish.model).name}` : "";
  }

  /**
   * A random resident wishes for a friend. Wishes bring in models the player
   * hasn't unlocked yet; once everything is unlocked they ask for any other.
   */
  private makeWish(): string | null {
    const n = this.save.garden.length;
    if (n === 0) return null;
    const by = Math.floor(Math.random() * n);
    const wisher = this.save.garden[by].model;
    const locked = MODELS.filter((m) => !this.save.unlocked.includes(m.id));
    const others = MODELS.filter((m) => m.id !== wisher);
    const pick = locked[0] ?? others[Math.floor(Math.random() * others.length)];
    const isNew = !this.save.unlocked.includes(pick.id);
    if (isNew) this.save.unlocked.push(pick.id);
    this.save.wish = { by, model: pick.id };
    this.garden.setWish(by, this.wishBubbleText());
    const name = modelById(wisher).name;
    return isNew ? `Your ${name} wishes for a ${pick.name} friend! New fold unlocked.` : `Your ${name} wishes for a ${pick.name} friend!`;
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
    this.setVisibleButtons(this.undoBtn, this.assistBtn, this.reachBtn, this.mailBtn);
    this.codeDisplay.visible = false;
    this.mailNote.visible = false;
    const title =
      this.mode === "daily" ? "Today's fold" : this.mode === "wish" ? `${this.wisherName()}'s wish` : "Next fold";
    this.title.setText(`${title}: ${this.model.name}`);
    this.updateInstructions();
    if (this.paper.done) this.becomeAlive();
  }

  private updateInstructions(): void {
    const model = this.paper.model;
    const n = model.steps.length;
    const i = this.paper.stepIndex;
    if (i >= n) return;
    let text = `Step ${i + 1} of ${n}: ${model.steps[i].text}`;
    if (this.firstFold && i === 0) {
      text += this.desktop
        ? "\nClick and drag the blue dot across the dashed line."
        : "\nPinch the blue dot and fold it over the dashed line.";
    }
    this.instructions.setText(text);
  }

  private onFold(i: number): void {
    sfx.snap();
    if (this.state === "planeFold") {
      if (this.paper.done) this.enterThrow();
      else this.updateInstructions();
      return;
    }
    if (i === 0 && this.firstFold) {
      this.firstFold = false;
      this.save.seenTutorial = true;
    }
    this.persist();
    if (this.paper.done) this.becomeAlive();
    else this.updateInstructions();
  }

  private undo(): void {
    if ((this.state === "fold" || this.state === "planeFold") && this.paper.undo()) {
      sfx.swish();
      if (this.state === "fold") this.persist();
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
    this.persist();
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
    } else if (idle === "waddle") {
      sheet.rotation.z = Math.sin(time * 6) * 0.12;
      sheet.position.z = 0.008 + Math.abs(Math.sin(time * 6)) * 0.008;
    } else if (idle === "sway") {
      sheet.rotation.z = Math.sin(time * 1.4) * 0.12;
      sheet.position.z = 0.012 + Math.sin(time * 2.8) * 0.006;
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
    // This mode is for real paper: the sheet here only demonstrates, it can't be grabbed.
    const next = this.desktop ? "click Next" : "pinch or tap Next";
    const intro =
      this.realStep === 0 ? `Use a real square of paper, turned like a diamond. Watch, copy each fold, then ${next}.\n` : "";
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
    const to = this.garden.localToWorld(this.garden.nextHome(this.model.id));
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
    if (this.mode === "daily") this.save.lastDaily = todayString();
    this.save.current = null;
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
      const arrived = this.save.garden[this.save.garden.length - 1].model;
      this.garden.addResident(f.obj, arrived);
      this.flight = null;
      sfx.pop();
      const messages: string[] = [];

      // Did this creature grant someone's wish?
      const wish = this.save.wish;
      if (wish && wish.model === arrived) {
        messages.push(`${this.wisherName()}'s wish came true!`);
        this.garden.celebrate(wish.by);
        this.save.wishesGranted++;
        this.save.wish = null;
        this.garden.setWish(null);
        setTimeout(() => sfx.fanfare(), 200);
      }
      if (!this.save.wish) {
        const wishText = this.makeWish();
        if (wishText) messages.push(wishText);
      }

      const count = this.save.garden.length;
      if (count % UNLOCK_EVERY === 0 && count / UNLOCK_EVERY < PAPER_COLORS.length) {
        messages.push(`New paper colour: ${PAPER_COLORS[count / UNLOCK_EVERY].name}!`);
        setTimeout(() => sfx.fanfare(), 250);
      }
      if (!this.save.welcomed) {
        // Every new gardener gets a plane, so the post makes sense even when playing alone.
        this.save.welcomed = true;
        this.save.inbox.push({ id: 0, from: "team", message: -1, creature: "puppy", color: PAPER_COLORS[0].color });
      }
      if (messages.length === 0) messages.push(`${count} creatures in your garden`);
      this.showToast(messages.join("\n"));

      [this.model, this.mode] = this.chooseNext();
      this.paper.setColor(this.paperColor());
      this.paper.setModel(this.model, 0);
      this.persist();
      this.paper.sheet.scale.setScalar(PAPER_SIZE);
      this.enterFold();
    }
  }

  private showToast(text: string): void {
    this.toast.setText(text);
    this.toast.visible = true;
    this.toastTime = 3 + text.length * 0.03;
  }

  // ---------- Paper plane post ----------

  /** Opens the post. With `replyTo`, skips straight to choosing a note for that garden. */
  private openPost(replyTo: string | null): void {
    this.checkMail();
    if (this.state === "fold") {
      this.stash = { model: this.model, mode: this.mode, step: this.paper.stepIndex };
    }
    this.paper.visible = false;
    this.guide.visible = false;
    this.mailNote.visible = false;
    if (replyTo) {
      this.chooseDestination(replyTo);
      return;
    }
    this.state = "planeTo";
    this.title.setText("Send a paper plane");
    this.instructions.setText(
      online
        ? "Who should it fly to? Anyone in the world, or a friend's garden code."
        : "You're offline, so your plane will fly off into the sky.",
    );
    this.cancelBtn.position.set(0, -0.18, 0.004);
    this.setVisibleButtons(this.anyoneBtn, ...(online ? [this.friendBtn] : []), this.cancelBtn);
  }

  private showKeypad(): void {
    this.state = "planeCode";
    this.codeEntry = "";
    this.title.setText("A friend's garden");
    this.instructions.setText("Type their 6-digit garden code. They can see it next to their mailbox.");
    this.updateCodeDisplay();
    this.codeDisplay.visible = true;
    this.cancelBtn.position.set(0, -0.18, 0.004);
    this.setVisibleButtons(...this.keypad, this.okBtn, this.cancelBtn);
  }

  private updateCodeDisplay(): void {
    this.codeDisplay.setText(`Code: ${this.codeEntry.padEnd(6, "_").split("").join(" ")}`);
    this.okBtn.enabled = this.codeEntry.length === 6;
  }

  private pressKey(k: string): void {
    if (k === "Del") this.codeEntry = this.codeEntry.slice(0, -1);
    else if (k === "OK") {
      if (this.codeEntry.length === 6) this.chooseDestination(this.codeEntry);
      return;
    } else if (this.codeEntry.length < 6) this.codeEntry += k;
    this.updateCodeDisplay();
  }

  private chooseDestination(to: string | null): void {
    this.planeTo = to;
    this.state = "planeMsg";
    this.codeDisplay.visible = false;
    this.title.setText("Pick a note");
    this.instructions.setText(`It will fly to ${to ? `garden ${to}` : "anyone in the world"}.`);
    this.cancelBtn.position.set(0, -0.18, 0.004);
    this.setVisibleButtons(...this.messageBtns, this.cancelBtn);
  }

  private chooseMessage(i: number): void {
    this.planeMessage = i;
    this.state = "planeFold";
    this.stateTime = 0;
    this.paper.setModel(PLANE_MODEL, 0);
    this.paper.setColor(this.paperColor());
    this.paper.visible = true;
    this.paper.setInteractive(true);
    this.title.setText("Fold your paper plane");
    this.updateInstructions();
    this.cancelBtn.position.set(0.06, -0.18, 0.004);
    this.setVisibleButtons(this.undoBtn, this.cancelBtn);
  }

  private planeRestPosition(): Vector3 {
    return this.paper.position.clone().add(new Vector3(0, 0.04, 0.02));
  }

  private enterThrow(): void {
    this.state = "planeThrow";
    this.stateTime = 0;
    this.thrown = false;
    this.paper.visible = false;
    this.heldPlane = makePlaneMesh(this.paperColor());
    this.heldPlane.position.copy(this.planeRestPosition());
    this.rig.add(this.heldPlane);
    this.title.setText("Throw it!");
    this.instructions.setText(
      this.desktop
        ? "Click the plane (or drag it up and let go) to send it. Or click Throw it!"
        : "Pinch the plane, toss it forward and let go. Or tap Throw.",
    );
    this.cancelBtn.position.set(0.07, -0.18, 0.004);
    this.setVisibleButtons(this.throwBtn, this.cancelBtn);
  }

  /** Picks up the plane if the pinch is close to it, or the mouse ray passes near it. */
  private tryHoldPlane(point: Vector3, ray: Ray | null = null): boolean {
    if (this.state !== "planeThrow" || !this.heldPlane || this.thrown) return false;
    const p = this.heldPlane.getWorldPosition(new Vector3());
    const near = ray ? ray.distanceToPoint(p) < 0.06 : p.distanceTo(point) < 0.1;
    if (!near) return false;
    this.holdOffset.copy(p).sub(point);
    this.holdSamples = [{ p: point.clone(), t: performance.now() }];
    return true;
  }

  private movePlane(point: Vector3): void {
    if (!this.heldPlane) return;
    const world = point.clone().add(this.holdOffset);
    this.heldPlane.position.copy(this.rig.worldToLocal(world));
    this.holdSamples.push({ p: point.clone(), t: performance.now() });
    if (this.holdSamples.length > 12) this.holdSamples.shift();
  }

  /** Hand speed over the last ~150 ms, in m/s, world space. */
  private releaseVelocity(): Vector3 {
    const s = this.holdSamples;
    if (s.length < 2) return new Vector3();
    const last = s[s.length - 1];
    // Earliest sample in the window, but always at least one step back, so slow
    // devices that report rarely still get a speed.
    let first = s[s.length - 2];
    for (const x of s) {
      if (last.t - x.t <= 150) {
        if (x !== last) first = x;
        break;
      }
    }
    const dt = Math.max(0.016, (last.t - first.t) / 1000);
    return last.p.clone().sub(first.p).divideScalar(dt);
  }

  /**
   * Hands throw by speed. With a mouse, dragging the plane forward a few
   * centimetres and letting go is enough: a desk mouse can't flick like an arm.
   */
  private releasePlane(mouse: boolean): void {
    const v = this.releaseVelocity();
    const s = this.holdSamples;
    const drag = s.length > 1 ? s[s.length - 1].p.clone().sub(s[0].p) : new Vector3();
    if (mouse) {
      // Any drag sends it on its way (throwPlane always aims it forward), and a
      // plain click on the plane counts as "send" too.
      this.throwPlane(drag.length() > 0.02 ? v.multiplyScalar(2.5).add(drag.normalize().multiplyScalar(2)) : null);
      return;
    }
    if (v.length() > 0.5 && v.z < 0.3) {
      this.throwPlane(v);
      return;
    }
    if (this.heldPlane) this.heldPlane.position.copy(this.planeRestPosition());
    this.showToast("Toss it a bit faster, forward and away from you. Or tap Throw.");
  }

  /** Launches the plane. Without a velocity (the Throw button), it gets a gentle forward toss. */
  private throwPlane(vel: Vector3 | null): void {
    if (this.state !== "planeThrow" || !this.heldPlane || this.thrown) return;
    const v = vel ? vel.clone() : new Vector3(0, 0.5, -2.2);
    // Planes always head away from the player, however the hand moved.
    v.z = Math.min(v.z, -0.8);
    const speed = Math.min(4.5, Math.max(1.8, v.length() * 1.4));
    v.normalize().multiplyScalar(speed).add(new Vector3(0, 0.5, 0));
    this.rig.parent!.attach(this.heldPlane);
    this.post.launch(this.heldPlane, v);
    this.heldPlane = null;
    this.thrown = true;
    this.stateTime = 0;
    this.activeHand = null;
    sfx.whoosh();
    this.setVisibleButtons();
    this.title.setText("Whoosh!");
    this.instructions.setText("");

    const to = this.planeTo;
    const creature = this.save.garden[this.save.garden.length - 1]?.model ?? "puppy";
    this.save.planesSent++;
    writeSave(this.save);
    void sendPlane(this.save.code, to, this.planeMessage, creature, this.paperColor()).then((ok) => {
      if (!online) this.showToast("Your plane flew off! (This version isn't connected to the online post, so nobody will receive it.)");
      else if (ok) this.showToast(to ? `Your plane is flying to garden ${to}!` : "Your plane is flying to a gardener somewhere in the world!");
      else this.showToast("Your plane got caught in the wind. Check your connection.");
    });
  }

  /** Returns to the creature fold the post interrupted. */
  private closePost(): void {
    if (this.heldPlane) {
      this.heldPlane.removeFromParent();
      this.heldPlane = null;
    }
    this.openedPlane = null;
    this.codeDisplay.visible = false;
    this.mailNote.visible = false;
    const stash = this.stash;
    this.stash = null;
    if (stash) {
      this.model = stash.model;
      this.mode = stash.mode;
      this.paper.setColor(this.paperColor());
      this.paper.setModel(stash.model, stash.step);
    }
    this.enterFold();
  }

  // Receiving planes

  /** Checks the post now (also called when the tab comes back into view). */
  checkMail(): void {
    this.lastPoll = performance.now();
    void this.pollMail();
  }

  private async pollMail(): Promise<void> {
    if (this.polling || !online) return;
    this.polling = true;
    try {
      const friends = await fetchFriendPlanes(this.save.code, this.save.lastFriendPlane);
      for (const p of friends) {
        this.save.inbox.push(p);
        this.save.lastFriendPlane = Math.max(this.save.lastFriendPlane, p.id);
      }
      if (Date.now() - this.save.lastRandomCatch > RANDOM_PLANE_GAP_MS) {
        const caught = await catchRandomPlane(this.save.code);
        if (caught) {
          this.save.inbox.push(caught);
          this.save.lastRandomCatch = Date.now();
        }
      }
      writeSave(this.save);
    } finally {
      this.polling = false;
    }
  }

  private deliverMail(): void {
    const calm = this.state === "fold" || this.state === "alive";
    if (this.post.busy || this.save.inbox.length === 0 || !calm || this.stateTime < 1.5) return;
    const plane = this.save.inbox[0];
    this.post.receive(plane, makePlaneMesh(plane.color));
    this.showToast("A paper plane landed by your mailbox! Pinch it to open.");
  }

  private openMail(): void {
    const plane = this.post.takeWaiting();
    if (!plane) return;
    this.save.inbox.shift();
    this.stash = { model: this.model, mode: this.mode, step: this.paper.stepIndex };
    writeSave(this.save);
    this.openedPlane = plane;
    this.state = "mail";
    this.stateTime = 0;
    this.paper.visible = false;
    this.guide.visible = true;
    this.guide.setColor(plane.color);
    this.guide.setModel(PLANE_MODEL, PLANE_MODEL.steps.length);
    this.title.setText("A paper plane!");
    this.instructions.setText("Unfolding...");
    this.setVisibleButtons();
    sfx.crinkle();
  }

  private animateMail(): void {
    const plane = this.openedPlane;
    if (!plane || this.mailNote.visible) return;
    // Unfold the plane one crease at a time, last fold first.
    const per = 0.55;
    const n = PLANE_MODEL.steps.length;
    const t = this.stateTime - 0.3;
    if (t < 0) return;
    const k = Math.floor(t / per);
    if (k < n) {
      const f = (t % per) / per;
      if (f < 0.1 && this.guide.stepIndex !== n - 1 - k) sfx.crinkle();
      this.guide.preview(n - 1 - k, Math.PI * (1 - ease(f)));
      return;
    }
    this.guide.preview(0, 0);
    const text = plane.message < 0 ? WELCOME_TEXT : MESSAGES[plane.message] ?? MESSAGES[0];
    this.mailNote.setText(text);
    this.mailNote.visible = true;
    const fromTeam = plane.from === "team";
    this.title.setText(fromTeam ? "A note from the team" : `From garden ${plane.from}`);
    this.instructions.setText(fromTeam ? "Welcome!" : `Their ${modelById(plane.creature).name} helped fold it.`);
    this.setVisibleButtons(...(fromTeam || !online ? [] : [this.replyBtn]), this.doneBtn);
    sfx.alive();
  }

  private reply(): void {
    const to = this.openedPlane?.from;
    this.openedPlane = null;
    this.mailNote.visible = false;
    if (to) this.openPost(to);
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
    if ((this.state === "fold" || this.state === "alive") && this.post.touchesWaiting(point, null)) {
      this.openMail();
    } else if (this.state === "planeThrow" && this.tryHoldPlane(point)) {
      this.activeHand = hand;
      sfx.crinkle();
    } else if ((this.state === "fold" || this.state === "planeFold") && this.paper.tryGrab(point)) {
      this.activeHand = hand;
      sfx.crinkle();
    } else if (this.state === "real") {
      this.realNav(1);
    }
  }

  private pinchMove(hand: Handedness, point: Vector3): void {
    if (this.activeHand !== hand) return;
    if (this.state === "planeThrow") this.movePlane(point);
    else this.dragTo(point);
  }

  private pinchEnd(hand: Handedness): void {
    if (this.activeHand !== hand) return;
    this.activeHand = null;
    if (this.state === "planeThrow") this.releasePlane(false);
    else if (this.paper.release(this.save.assist) === "cancelled") sfx.swish();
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
    if ((this.state === "fold" || this.state === "alive") && this.post.touchesWaiting(null, ray)) {
      this.openMail();
      return;
    }
    const p = this.paperPlanePoint(ray);
    if (!p) return;
    if (this.state === "planeThrow" && this.tryHoldPlane(p, ray)) {
      this.activeHand = "mouse";
      sfx.crinkle();
    } else if ((this.state === "fold" || this.state === "planeFold") && this.paper.tryGrab(p)) {
      this.activeHand = "mouse";
      sfx.crinkle();
    }
  }

  mouseMove(ray: Ray): void {
    if (this.activeHand !== "mouse") return;
    const p = this.paperPlanePoint(ray);
    if (!p) return;
    if (this.state === "planeThrow") this.movePlane(p);
    else this.dragTo(p);
  }

  mouseUp(): void {
    if (this.activeHand !== "mouse") return;
    this.activeHand = null;
    if (this.state === "planeThrow") this.releasePlane(true);
    else if (this.paper.release(this.save.assist) === "cancelled") sfx.swish();
  }

  /** Switches hint text between mouse and hand instructions. */
  setDesktop(desktop: boolean): void {
    this.desktop = desktop;
    if (this.state === "fold" || this.state === "planeFold") this.updateInstructions();
  }

  // ---------- Frame ----------

  update(dt: number, time: number): void {
    this.stateTime += dt;
    this.paper.update(dt, time);
    if (this.guide.visible) this.guide.update(dt, time);
    this.garden.update(dt, time);
    for (const b of this.buttons) b.tick(dt);

    // Poke buttons with an index fingertip: one press each time the finger goes in.
    for (const hand of ["left", "right"] as const) {
      const touching = this.poked[hand];
      const tip = this.hands.isPinching(hand) ? null : this.hands.indexTip(hand);
      for (const b of this.buttons) {
        const inside = !!tip && b.isShown() && b.contains(tip, 0.012, 0.003);
        if (inside && !touching.has(b)) {
          touching.add(b);
          if (b.trigger()) sfx.click();
        } else if (!inside) {
          touching.delete(b);
        }
      }
    }

    if (this.state === "alive") this.animateAlive(time);
    else if (this.state === "real") this.animateReal();
    else if (this.state === "flying") this.animateFlight(dt);
    else if (this.state === "mail") this.animateMail();
    else if (this.state === "planeThrow" && this.thrown && this.stateTime > 1.6) this.closePost();

    this.post.update(dt, time);
    if (performance.now() - this.lastPoll > POLL_EVERY_MS) this.checkMail();
    this.deliverMail();

    if (this.toastTime > 0) {
      this.toastTime -= dt;
      if (this.toastTime <= 0) this.toast.visible = false;
    } else {
      this.toast.visible = false;
    }
  }
}
