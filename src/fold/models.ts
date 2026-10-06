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
  idle: "hop" | "tilt" | "swim" | "sway" | "waddle";
  /** Rotation (radians) of the finished creature so it faces the right way. */
  creatureRotation: number;
}

const A = Math.SQRT1_2; // half-diagonal of the unit square

/** The first three are unlocked from the start; the rest are unlocked by garden wishes. */
export const STARTER_MODELS = ["puppy", "cat", "whale"];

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
  {
    id: "penguin",
    name: "Penguin",
    steps: [
      { from: [-A, 0], to: [0, 0], text: "Fold the left corner to the centre." },
      { from: [A, 0], to: [0, 0], text: "Fold the right corner to the centre." },
      { from: [0, A], to: [0, 0.12], text: "Fold the top point down to make the head." },
      { from: [0, -A], to: [0, -0.42], text: "Fold the bottom point up to make the feet." },
    ],
    eyes: [[-0.07, 0.3], [0.07, 0.3]],
    nose: [0, 0.22],
    idle: "waddle",
    creatureRotation: 0,
  },
  {
    id: "frog",
    name: "Frog",
    steps: [
      { from: [0, A], to: [0, -A], text: "Fold the top corner down to the bottom corner." },
      { from: [A, 0], to: [0.33, 0.12], text: "Fold the right corner up a little to make an eye bump." },
      { from: [-A, 0], to: [-0.33, 0.12], text: "Fold the left corner up for the other eye bump." },
      { from: [0, -A], to: [0, -0.18], text: "Fold the bottom point up to make a big smile." },
    ],
    eyes: [[-0.3, 0.02], [0.3, 0.02]],
    idle: "hop",
    creatureRotation: 0,
  },
  {
    id: "tulip",
    name: "Tulip",
    steps: [
      { from: [0, -A], to: [0, A], text: "Fold the bottom corner up to the top corner." },
      { from: [A, 0], to: [0.24, 0.6], text: "Fold the right corner up at a slant to make a petal." },
      { from: [-A, 0], to: [-0.24, 0.6], text: "Fold the left corner up for the other petal." },
    ],
    eyes: [[-0.08, 0.2], [0.08, 0.2]],
    idle: "sway",
    creatureRotation: 0,
  },
  {
    id: "bird",
    name: "Bird",
    steps: [
      { from: [-A, 0], to: [0, A - 1], text: "Fold the left corner to the middle line." },
      { from: [A, 0], to: [0, A - 1], text: "Fold the right corner to the middle line." },
      { from: [0, -A], to: [0, 0.05], text: "Fold the bottom point up to make the wings." },
      { from: [0, A], to: [-0.12, 0.42], text: "Fold the top tip over to make a little beak." },
    ],
    eyes: [[0.05, 0.36]],
    idle: "sway",
    creatureRotation: 0,
  },
  {
    id: "boat",
    name: "Sailboat",
    steps: [
      { from: [0, -A], to: [0, A], text: "Fold the bottom corner up to the top corner to make the sail." },
      { from: [0, 0], to: [0, 0.28], text: "Fold the bottom edge up to make the boat." },
      { from: [0, A], to: [0.14, 0.46], text: "Fold the top tip over to make a flag." },
    ],
    eyes: [[-0.14, 0.2], [0.14, 0.2]],
    idle: "swim",
    creatureRotation: 0,
  },
];

export function modelById(id: string): OrigamiModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}

/** The paper plane folded for the post; not a garden creature. */
export const PLANE_MODEL: OrigamiModel = {
  id: "plane",
  name: "Paper plane",
  steps: [
    { from: [-A, 0], to: [0, A - 1], text: "Fold the left edge in to the middle line." },
    { from: [A, 0], to: [0, A - 1], text: "Fold the right edge in to the middle line." },
    { from: [-0.15, -0.2], to: [0.15, -0.2], text: "Fold it in half, left side over the right." },
  ],
  eyes: [],
  idle: "sway",
  creatureRotation: 0,
};
