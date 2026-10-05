import { Camera, Raycaster, Vector2, type Object3D, type Ray } from "three";

export interface MouseHandlers {
  down: (ray: Ray) => void;
  move: (ray: Ray) => void;
  up: (ray: Ray) => void;
}

/**
 * Mouse support for desktop play (outside a headset). It mirrors pinching:
 * press = pinch, drag = move, release = let go.
 */
export class MousePointer {
  private raycaster = new Raycaster();
  private ndc = new Vector2();
  active = true;

  constructor(
    private dom: HTMLElement,
    private camera: Camera,
    private handlers: MouseHandlers,
  ) {
    dom.addEventListener("pointerdown", (e) => this.handle(e, "down"));
    window.addEventListener("pointermove", (e) => this.handle(e, "move"));
    window.addEventListener("pointerup", (e) => this.handle(e, "up"));
  }

  private handle(e: PointerEvent, kind: keyof MouseHandlers): void {
    if (!this.active) return;
    const rect = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.handlers[kind](this.raycaster.ray);
  }

  intersect(objects: Object3D[]): Object3D | null {
    const hit = this.raycaster.intersectObjects(objects, false)[0];
    return hit ? hit.object : null;
  }
}
