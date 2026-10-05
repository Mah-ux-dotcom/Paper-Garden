import {
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  BufferAttribute,
  FrontSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import type { Vec2 } from "./fold/engine";

/** One face ready to draw: its original sheet polygon and 3D positions (sheet units). */
export interface PosedFace {
  orig: Vec2[];
  pos: [number, number, number][];
}

const MAX_TRIS = 1024;
const MAX_SEGMENTS = 1024;
const A = Math.SQRT1_2;

let grainTexture: CanvasTexture | null = null;

/** Subtle paper fibre texture, generated once. */
function paperGrain(): CanvasTexture {
  if (grainTexture) return grainTexture;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 246 + Math.random() * 9;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = "#8a7f6a";
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * Math.PI;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18);
    ctx.stroke();
  }
  grainTexture = new CanvasTexture(canvas);
  grainTexture.colorSpace = SRGBColorSpace;
  return grainTexture;
}

/**
 * A sheet of folded paper drawn from posed faces. The white side faces the
 * player at the start; the coloured side shows wherever the paper has been
 * folded over, like real origami paper.
 */
export class FoldMesh extends Group {
  private geometry = new BufferGeometry();
  private edgeGeometry = new BufferGeometry();
  private positions = new Float32Array(MAX_TRIS * 9);
  private uvs = new Float32Array(MAX_TRIS * 6);
  private edgePositions = new Float32Array(MAX_SEGMENTS * 6);
  readonly front: MeshStandardMaterial;
  readonly back: MeshStandardMaterial;

  constructor(color: number) {
    super();
    const grain = paperGrain();
    const common = {
      map: grain,
      roughness: 0.92,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    };
    this.front = new MeshStandardMaterial({ ...common, color: 0xfffdf8, side: FrontSide });
    this.back = new MeshStandardMaterial({ ...common, color, side: BackSide });

    const posAttr = new BufferAttribute(this.positions, 3);
    posAttr.setUsage(DynamicDrawUsage);
    const uvAttr = new BufferAttribute(this.uvs, 2);
    uvAttr.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("position", posAttr);
    this.geometry.setAttribute("uv", uvAttr);

    const edgeAttr = new BufferAttribute(this.edgePositions, 3);
    edgeAttr.setUsage(DynamicDrawUsage);
    this.edgeGeometry.setAttribute("position", edgeAttr);

    const frontMesh = new Mesh(this.geometry, this.front);
    const backMesh = new Mesh(this.geometry, this.back);
    frontMesh.frustumCulled = backMesh.frustumCulled = false;
    const edges = new LineSegments(
      this.edgeGeometry,
      new LineBasicMaterial({ color: 0x6b6253, transparent: true, opacity: 0.55 }),
    );
    edges.frustumCulled = false;
    this.add(frontMesh, backMesh, edges);
  }

  setColor(color: number): void {
    this.back.color = new Color(color);
  }

  /** Brightens the paper briefly (used for the "comes alive" glow). */
  setGlow(amount: number): void {
    const glow = new Color(0xfff2c0).multiplyScalar(amount);
    this.front.emissive = glow;
    this.back.emissive = glow;
  }

  update(faces: PosedFace[]): void {
    let t = 0;
    let s = 0;
    for (const face of faces) {
      const n = face.pos.length;
      for (let i = 1; i < n - 1 && t < MAX_TRIS; i++, t++) {
        const idx = [0, i, i + 1];
        for (let k = 0; k < 3; k++) {
          const p = face.pos[idx[k]];
          const o = face.orig[idx[k]];
          this.positions.set(p, t * 9 + k * 3);
          this.uvs[t * 6 + k * 2] = (o[0] / A + 1) / 2;
          this.uvs[t * 6 + k * 2 + 1] = (o[1] / A + 1) / 2;
        }
      }
      for (let i = 0; i < n && s < MAX_SEGMENTS; i++, s++) {
        this.edgePositions.set(face.pos[i], s * 6);
        this.edgePositions.set(face.pos[(i + 1) % n], s * 6 + 3);
      }
    }
    this.geometry.setDrawRange(0, t * 3);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.uv.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.edgeGeometry.setDrawRange(0, s * 2);
    this.edgeGeometry.attributes.position.needsUpdate = true;
  }
}
