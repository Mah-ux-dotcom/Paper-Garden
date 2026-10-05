import type { FoldStep, Vec2 } from "./engine";

export interface OrigamiModel {
  id: string;
  name: string;
  steps: FoldStep[];
  /** Eye positions in the final folded state (sheet units). */
  eyes: Vec2[];
  /** Nose position, optional. */
  nose?: Vec2;
  /** How the finished creature behaves when it comes alive. */
  idle: "hop" | "tilt" | "swim";
  /** Rotation (radians) of the finished creature so it faces the right way. */
  creatureRotation: number;
}

const A = Math.SQRT1_2; // half-diagonal of the unit square

export const MODELS: OrigamiModel[] = [
  {
    id: "puppy",
    name: "Puppy",
    steps: [
      { from: [0, A], to: [0, -A], text: "Fold the top corner down to the bottom corner." },
      { from: [A, 0], to: [0.25, -0.45], text: "Fold the right corner down to make a floppy ear." },
      { from: [-A, 0], to: [-0.25, -0.45], text: "Fold the left corner down to make the other ear." },
      { from: [0, -A], to: [0, -0.43], text: "Fold the bottom tip up a little for the nose." },
    ],
    eyes: [[-0.11, -0.2], [0.11, -0.2]],
    nose: [0, -0.4],
    idle: "hop",
    creatureRotation: 0,
  },
  {
    id: "cat",
    name: "Cat",
    steps: [
      { from: [0, A], to: [0, -A], text: "Fold the top corner down to the bottom corner." },
      { from: [A, 0], to: [0.381, 0.163], text: "Fold the right corner up to make a pointy ear." },
      { from: [-A, 0], to: [-0.381, 0.163], text: "Fold the left corner up for the other ear." },
      { from: [0, -A], to: [0, -0.5], text: "Fold the bottom tip up to make the chin." },
    ],
    eyes: [[-0.13, -0.17], [0.13, -0.17]],
    nose: [0, -0.33],
    idle: "tilt",
    creatureRotation: 0,
  },
  {
    id: "whale",
    name: "Whale",
    steps: [
      { from: [-A, 0], to: [0, 1 - A], text: "Fold the left corner to the middle line." },
      { from: [A, 0], to: [0, 1 - A], text: "Fold the right corner to the middle line." },
      { from: [0, A], to: [0, 0.05], text: "Fold the top point down." },
      { from: [0, -A], to: [0.2, -0.32], text: "Fold the thin tail tip up and to the side to make the tail." },
    ],
    eyes: [[-0.12, 0.2]],
    idle: "swim",
    creatureRotation: Math.PI / 2,
  },
];

export function modelById(id: string): OrigamiModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}
