import {
  Scene,
  HemisphereLight,
  DirectionalLight,
  AmbientLight,
  Color,
  Fog,
  Mesh,
  PlaneGeometry,
  MeshStandardMaterial,
  BoxGeometry,
} from "three";

export function createScene(): Scene {
  const scene = new Scene();

  scene.background = new Color(0xf2efe6);
  scene.fog = new Fog(0xf2efe6, 8, 20);

  const hemi = new HemisphereLight(0xffffff, 0xded8c8, 1.5);
  scene.add(hemi);

  const ambient = new AmbientLight(0xffffff, 0.6);
  scene.add(ambient);

  const dir = new DirectionalLight(0xfff8e8, 1.1);
  dir.position.set(3, 6, 4);
  scene.add(dir);

  const ground = new Mesh(
    new PlaneGeometry(40, 40),
    new MeshStandardMaterial({ color: 0xe6e0d0, roughness: 0.95 }),
  );
  ground.name = "ground";
  ground.rotation.x = -Math.PI / 2;
  // local-floor reference space puts the real floor at y = 0
  ground.position.y = 0;
  scene.add(ground);

  // A simple wooden table for VR mode (hidden in passthrough, where the real desk shows).
  const table = new Mesh(
    new BoxGeometry(1.1, 0.04, 0.6),
    new MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.8 }),
  );
  table.name = "table";
  table.position.set(0.05, 0.74, -0.42);
  scene.add(table);

  return scene;
}
