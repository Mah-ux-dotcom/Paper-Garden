import { Group, Mesh } from "three";
import type { WebXRManager } from "three";
import { XRHandModelFactory } from "three/examples/jsm/webxr/XRHandModelFactory.js";

export class HandTracker {
  private leftHand: Group;
  private rightHand: Group;
  private factory: XRHandModelFactory;

  constructor(xr: WebXRManager) {
    this.factory = new XRHandModelFactory();
    this.leftHand = xr.getHand(0);
    this.rightHand = xr.getHand(1);

    this.leftHand.add(this.factory.createHandModel(this.leftHand, "mesh"));
    this.rightHand.add(this.factory.createHandModel(this.rightHand, "mesh"));
  }

  get meshes(): Group[] {
    return [this.leftHand, this.rightHand];
  }

  update(): void {
    // Hand positions are driven by the WebXRManager frame update.
    // This method exists for future per-frame hand logic (pinch detection, etc.)
  }

  dispose(): void {
    for (const hand of [this.leftHand, this.rightHand]) {
      hand.removeFromParent();
      hand.traverse((child) => {
        if (child instanceof Mesh) {
          child.geometry?.dispose();
          if (child.material) {
            const mat = child.material as { dispose?: () => void };
            mat.dispose?.();
          }
        }
      });
    }
  }
}
