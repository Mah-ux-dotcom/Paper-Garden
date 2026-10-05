import "./style.css";
import { PerspectiveCamera, WebGLRenderer, Clock } from "three";
import { XRButton } from "three/examples/jsm/webxr/XRButton.js";
import { createScene } from "./scene";
import { HandTracker } from "./hands";
import { createPaper } from "./paper";

async function setupIWER(): Promise<void> {
  const { XRDevice, metaQuest3 } = await import("iwer");
  const { DevUI } = await import("@iwer/devui");

  const device = new XRDevice(metaQuest3);
  device.primaryInputMode = "hand";
  device.installRuntime();

  device.installDevUI(DevUI);
}

async function checkRealWebXR(): Promise<boolean> {
  const xr = navigator.xr;
  if (!xr) return false;
  try {
    const arSupported = await xr.isSessionSupported("immersive-ar");
    if (arSupported) return true;
    const vrSupported = await xr.isSessionSupported("immersive-vr");
    return vrSupported;
  } catch {
    return false;
  }
}

function createRenderer(): WebGLRenderer {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  document.body.appendChild(renderer.domElement);
  return renderer;
}

function createCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.01,
    100,
  );
  camera.position.set(0, 1.1, 0.3);
  camera.lookAt(0, 1.1, 0);
  return camera;
}

async function main(): Promise<void> {
  const scene = createScene();
  const renderer = createRenderer();
  const camera = createCamera();

  const paper = createPaper();
  scene.add(paper);

  const handTracker = new HandTracker(renderer.xr);
  for (const handMesh of handTracker.meshes) {
    scene.add(handMesh);
  }
  for (const indicator of handTracker.indicators) {
    scene.add(indicator);
  }

  // IWER must be set up BEFORE the XR button is created, because the button
  // calls navigator.xr.isSessionSupported. If there's no real WebXR, install
  // IWER so that the button detects the emulated runtime.
  const realWebXR = await checkRealWebXR();

  if (!realWebXR) {
    await setupIWER();
  }

  const sessionInit: XRSessionInit = {
    requiredFeatures: ["hand-tracking", "local-floor"],
    optionalFeatures: ["local-floor", "bounded-floor", "layers"],
  };

  const button = XRButton.createButton(renderer, sessionInit);
  document.body.appendChild(button);

  // In passthrough (immersive-ar) the real room must show through, so drop the
  // virtual background, fog and ground while the session runs.
  const background = scene.background;
  const fog = scene.fog;
  const ground = scene.getObjectByName("ground");
  renderer.xr.addEventListener("sessionstart", () => {
    const session = renderer.xr.getSession();
    const passthrough = session?.environmentBlendMode !== "opaque";
    if (!passthrough) return;
    scene.background = null;
    scene.fog = null;
    if (ground) ground.visible = false;
  });
  renderer.xr.addEventListener("sessionend", () => {
    scene.background = background;
    scene.fog = fog;
    if (ground) ground.visible = true;
  });

  const clock = new Clock();

  renderer.setAnimationLoop(() => {
    // Subtle paper floating animation
    paper.position.y = 1.1 + Math.sin(clock.elapsedTime * 0.8) * 0.015;
    paper.rotation.z = Math.sin(clock.elapsedTime * 0.5) * 0.02;

    handTracker.update();

    renderer.render(scene, camera);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

main().catch((err) => {
  console.error("Failed to start Paper Garden:", err);
});
