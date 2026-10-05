import {
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  type WebXRManager,
} from "three";
import { XRHandModelFactory } from "three/examples/jsm/webxr/XRHandModelFactory.js";

export type Handedness = "left" | "right";

export interface PinchEvent {
  hand: Handedness;
  point: Vector3;
}

type PinchListener = (e: PinchEvent) => void;

const PINCH_START_THRESHOLD = 0.018; // 1.8 cm
const PINCH_END_THRESHOLD = 0.030; // 3.0 cm
const SMOOTH_ALPHA = 0.35;

const LOG_PINCH_MOVE = false;

function createIndicatorMesh(): Mesh {
  const geo = new SphereGeometry(0.008, 16, 16);
  const mat = new MeshBasicMaterial({
    color: 0x88ddff,
    transparent: true,
    opacity: 0.85,
  });
  const mesh = new Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 999;
  return mesh;
}

interface HandState {
  pinching: boolean;
  smoothedPoint: Vector3;
  hasSmoothed: boolean;
}

function createHandState(): HandState {
  return {
    pinching: false,
    smoothedPoint: new Vector3(),
    hasSmoothed: false,
  };
}

export class HandTracker {
  private leftHand: Group;
  private rightHand: Group;
  private factory: XRHandModelFactory;

  private leftIndicator: Mesh;
  private rightIndicator: Mesh;

  private leftState: HandState = createHandState();
  private rightState: HandState = createHandState();

  private listeners: { pinchStart: PinchListener[]; pinchMove: PinchListener[]; pinchEnd: PinchListener[] } = {
    pinchStart: [],
    pinchMove: [],
    pinchEnd: [],
  };

  constructor(xr: WebXRManager) {
    this.factory = new XRHandModelFactory();
    this.leftHand = xr.getHand(0);
    this.rightHand = xr.getHand(1);

    this.leftHand.add(this.factory.createHandModel(this.leftHand, "mesh"));
    this.rightHand.add(this.factory.createHandModel(this.rightHand, "mesh"));

    this.leftIndicator = createIndicatorMesh();
    this.rightIndicator = createIndicatorMesh();
  }

  get meshes(): Group[] {
    return [this.leftHand, this.rightHand];
  }

  get indicators(): Mesh[] {
    return [this.leftIndicator, this.rightIndicator];
  }

  on(event: "pinchStart" | "pinchMove" | "pinchEnd", listener: PinchListener): void {
    this.listeners[event].push(listener);
  }

  private emit(event: "pinchStart" | "pinchMove" | "pinchEnd", e: PinchEvent): void {
    for (const listener of this.listeners[event]) {
      listener(e);
    }
  }

  private getJoints(hand: Group): { thumbTip: Group | null; indexTip: Group | null } {
    const joints = (hand as unknown as { joints: Record<string, Group> }).joints;
    if (!joints) return { thumbTip: null, indexTip: null };
    return {
      thumbTip: joints["thumb-tip"] ?? null,
      indexTip: joints["index-finger-tip"] ?? null,
    };
  }

  private processHand(
    hand: Group,
    handedness: Handedness,
    state: HandState,
    indicator: Mesh,
  ): void {
    const { thumbTip, indexTip } = this.getJoints(hand);

    if (!thumbTip || !indexTip) {
      // Joints unavailable — if we were pinching, cleanly end
      if (state.pinching) {
        this.finishPinch(handedness, state, indicator);
      }
      state.hasSmoothed = false;
      return;
    }

    // Ensure world matrices are current so getWorldPosition returns accurate data
    thumbTip.updateWorldMatrix(true, false);
    indexTip.updateWorldMatrix(true, false);

    const thumbPos = thumbTip.getWorldPosition(new Vector3());
    const indexPos = indexTip.getWorldPosition(new Vector3());

    const distance = thumbPos.distanceTo(indexPos);

    // Hysteresis state machine
    if (!state.pinching) {
      if (distance < PINCH_START_THRESHOLD) {
        state.pinching = true;
        // Initialize smoothed point at the raw midpoint so the first event doesn't jump
        const rawMid = new Vector3().addVectors(thumbPos, indexPos).multiplyScalar(0.5);
        state.smoothedPoint.copy(rawMid);
        state.hasSmoothed = true;

        indicator.position.copy(state.smoothedPoint);
        indicator.visible = true;

        this.emit("pinchStart", { hand: handedness, point: state.smoothedPoint.clone() });
        console.log(
          `[Paper Garden] ${handedness.toUpperCase()} pinchStart`,
          state.smoothedPoint,
        );

        // Also emit pinchMove for the initial frame
        this.emit("pinchMove", { hand: handedness, point: state.smoothedPoint.clone() });
        if (LOG_PINCH_MOVE) {
          console.log(`[Paper Garden] ${handedness.toUpperCase()} pinchMove`);
        }
      }
    } else {
      if (distance > PINCH_END_THRESHOLD) {
        this.finishPinch(handedness, state, indicator);
        return;
      }

      // Still pinching — compute raw midpoint and smooth it
      const rawMid = new Vector3().addVectors(thumbPos, indexPos).multiplyScalar(0.5);
      this.smoothPoint(state, rawMid);

      indicator.position.copy(state.smoothedPoint);

      this.emit("pinchMove", { hand: handedness, point: state.smoothedPoint.clone() });
      if (LOG_PINCH_MOVE) {
        console.log(`[Paper Garden] ${handedness.toUpperCase()} pinchMove`);
      }
    }
  }

  private smoothPoint(state: HandState, raw: Vector3): void {
    if (!state.hasSmoothed) {
      state.smoothedPoint.copy(raw);
      state.hasSmoothed = true;
    } else {
      state.smoothedPoint.lerp(raw, SMOOTH_ALPHA);
    }
  }

  private finishPinch(handedness: Handedness, state: HandState, indicator: Mesh): void {
    state.pinching = false;
    indicator.visible = false;

    this.emit("pinchEnd", { hand: handedness, point: state.smoothedPoint.clone() });
    console.log(
      `[Paper Garden] ${handedness.toUpperCase()} pinchEnd`,
      state.smoothedPoint,
    );

    state.hasSmoothed = false;
  }

  update(): void {
    this.processHand(this.leftHand, "left", this.leftState, this.leftIndicator);
    this.processHand(this.rightHand, "right", this.rightState, this.rightIndicator);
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
    for (const indicator of [this.leftIndicator, this.rightIndicator]) {
      indicator.geometry?.dispose();
      if (indicator.material) {
        (indicator.material as { dispose?: () => void }).dispose?.();
      }
    }
  }
}
