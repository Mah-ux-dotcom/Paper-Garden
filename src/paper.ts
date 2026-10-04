import { Mesh, PlaneGeometry, MeshStandardMaterial, DoubleSide } from "three";

export function createPaper(): Mesh {
  const size = 0.2; // 20 cm

  const geometry = new PlaneGeometry(size, size);
  const material = new MeshStandardMaterial({
    color: 0xfaf7f0,
    roughness: 0.85,
    metalness: 0,
    side: DoubleSide,
  });

  const paper = new Mesh(geometry, material);

  // Place ~0.35 m in front of the player, at seated chest height (~1.1 m)
  paper.position.set(0, 1.1, -0.35);
  paper.rotation.x = -0.15; // slight tilt toward viewer

  return paper;
}
