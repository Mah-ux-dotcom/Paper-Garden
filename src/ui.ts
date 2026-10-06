import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";

const PX_PER_M = 2400;

interface LabelStyle {
  width: number;
  height: number;
  fontSize?: number;
  background?: string;
  color?: string;
  bold?: boolean;
  radius?: number;
  font?: string;
}

function roundRect(ctx: CanvasRenderingContext2D, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** A flat text panel floating in the world. Sizes are in metres. */
export class Label extends Mesh {
  readonly widthM: number;
  readonly heightM: number;
  private canvas: HTMLCanvasElement;
  private texture: CanvasTexture;
  private style: Required<LabelStyle>;
  private text = "";

  constructor(text: string, style: LabelStyle) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(style.width * PX_PER_M);
    canvas.height = Math.round(style.height * PX_PER_M);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    super(
      new PlaneGeometry(style.width, style.height),
      new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    this.canvas = canvas;
    this.texture = texture;
    this.widthM = style.width;
    this.heightM = style.height;
    this.style = {
      fontSize: 0.016,
      background: "rgba(255,255,255,0.88)",
      color: "#2b2a28",
      bold: false,
      radius: 0.01,
      font: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      ...style,
    };
    this.renderOrder = 10;
    this.setText(text);
  }

  setText(text: string, background?: string): void {
    if (text === this.text && !background) return;
    this.text = text;
    const ctx = this.canvas.getContext("2d")!;
    const { width, height } = this.canvas;
    const s = this.style;
    ctx.clearRect(0, 0, width, height);
    if (text) {
      ctx.fillStyle = background ?? s.background;
      roundRect(ctx, width, height, s.radius * PX_PER_M);
      ctx.fill();
      const fontPx = s.fontSize * PX_PER_M;
      ctx.font = `${s.bold ? "600" : "400"} ${fontPx}px ${s.font}`;
      ctx.fillStyle = s.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrap(ctx, text, width - fontPx * 1.2);
      const lh = fontPx * 1.25;
      const y0 = height / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => ctx.fillText(l, width / 2, y0 + i * lh));
    }
    this.texture.needsUpdate = true;
  }
}

/**
 * A button you can poke with a fingertip, pinch on, or click with a mouse.
 */
export class Button extends Label {
  enabled = true;
  private lastTrigger = 0;
  private press = 0;
  private bg: string;

  constructor(
    text: string,
    public onClick: () => void,
    width = 0.09,
    height = 0.036,
    bg = "rgba(47,143,232,0.95)",
  ) {
    super(text, { width, height, fontSize: 0.0135, background: bg, color: "#ffffff", bold: true, radius: 0.012 });
    this.bg = bg;
  }

  setLabel(text: string): void {
    this.setText(text, this.bg);
  }

  /** True if a world point is on (or just in front of) the button face. */
  contains(world: Vector3, depth = 0.015, pad = 0.006): boolean {
    if (!this.visible || !this.enabled) return false;
    const p = this.worldToLocal(world.clone());
    return (
      Math.abs(p.x) < this.widthM / 2 + pad &&
      Math.abs(p.y) < this.heightM / 2 + pad &&
      p.z > -depth &&
      p.z < depth
    );
  }

  /** Visible in the scene graph (button and all its parents). */
  isShown(): boolean {
    let o: typeof this.parent | this = this;
    while (o) {
      if (!o.visible) return false;
      o = o.parent;
    }
    return this.enabled;
  }

  /** Runs the click handler unless the button was just pressed. Returns true if it fired. */
  trigger(): boolean {
    // A short real-time guard against double clicks; fingertip pokes are
    // de-duplicated by the caller (one trigger per touch).
    const now = performance.now();
    if (now - this.lastTrigger < 180 || !this.isShown()) return false;
    this.lastTrigger = now;
    this.press = 1;
    this.onClick();
    return true;
  }

  tick(dt: number): void {
    this.press = Math.max(0, this.press - dt * 6);
    this.scale.setScalar(1 - this.press * 0.08);
  }
}
