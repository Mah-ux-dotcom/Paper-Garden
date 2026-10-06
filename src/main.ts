import "./style.css";
import { PerspectiveCamera, Timer, Vector3, WebGLRenderer, type Object3D } from "three";
import { XRButton } from "three/examples/jsm/webxr/XRButton.js";
import { createScene } from "./scene";
import { HandTracker } from "./hands";
import { Game } from "./game";
import { MousePointer } from "./pointer";
import { unlockAudio } from "./sound";

async function setupIWER(): Promise<unknown> {
  const { XRDevice, metaQuest3 } = await import("iwer");
  const { DevUI } = await import("@iwer/devui");

  const device = new XRDevice(metaQuest3);
  device.primaryInputMode = "hand";
  // Desktop Chrome exposes navigator.xr even with no headset attached, so
  // force the emulator in (we only get here when no real XR session is available).
  device.installRuntime({ forceInstall: true });

  // ?nodevui lets automated tests drive the emulated hands directly.
  if (!new URLSearchParams(location.search).has("nodevui")) device.installDevUI(DevUI);
  return device;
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
  const camera = new PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.01, 100);
  resetDesktopCamera(camera);
  return camera;
}

/**
 * Desktop view: sitting at the table, looking down at the paper. While in XR,
 * three.js moves this camera to the headset's pose, so it's reset on exit.
 */
function resetDesktopCamera(camera: PerspectiveCamera): void {
  camera.fov = 55;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.position.set(0.04, 1.26, 0.22);
  camera.lookAt(0.07, 1.0, -0.4);
  camera.updateProjectionMatrix();
}

async function main(): Promise<void> {
  const scene = createScene();
  const renderer = createRenderer();
  const camera = createCamera();

  const handTracker = new HandTracker(renderer.xr);
  for (const handMesh of handTracker.meshes) scene.add(handMesh);
  for (const indicator of handTracker.indicators) scene.add(indicator);

  const game = new Game(scene, handTracker);
  // The virtual table moves with the layout when it recentres on the player.
  const table = scene.getObjectByName("table");
  if (table) game.rig.attach(table);

  const mouse = new MousePointer(renderer.domElement, camera, {
    down: (ray) => {
      unlockAudio();
      game.mouseDown(ray, (objs) => mouse.intersect(objs));
    },
    move: (ray) => game.mouseMove(ray),
    up: () => game.mouseUp(),
  });

  // IWER must be set up BEFORE the XR button is created, because the button
  // calls navigator.xr.isSessionSupported. If there's no real WebXR, install
  // IWER so that the button detects the emulated runtime.
  const realWebXR = await checkRealWebXR();
  const device = realWebXR ? null : await setupIWER();

  // ?debug exposes internals for automated browser tests.
  if (new URLSearchParams(location.search).has("debug")) {
    Object.assign(window, { paperGarden: { game, camera, device, handTracker } });
  }

  const sessionInit: XRSessionInit = {
    optionalFeatures: ["hand-tracking", "local-floor", "layers"],
  };
  document.body.appendChild(XRButton.createButton(renderer, sessionInit));

  // In passthrough (immersive-ar) the real room must show through, so drop the
  // virtual background, fog, floor and table while the session runs.
  const background = scene.background;
  const fog = scene.fog;
  const virtualRoom = ["ground", "table"]
    .map((n) => scene.getObjectByName(n))
    .filter((o): o is Object3D => !!o);
  let needsRecenter = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsRecenter = true;
    unlockAudio();
    mouse.active = false;
    game.setDesktop(false);
    const session = renderer.xr.getSession();
    const passthrough = session?.environmentBlendMode !== "opaque";
    if (!passthrough) return;
    scene.background = null;
    scene.fog = null;
    for (const o of virtualRoom) o.visible = false;
  });
  renderer.xr.addEventListener("sessionend", () => {
    game.recenter(null);
    resetDesktopCamera(camera);
    renderer.setSize(window.innerWidth, window.innerHeight);
    mouse.active = true;
    game.setDesktop(true);
    scene.background = background;
    scene.fog = fog;
    for (const o of virtualRoom) o.visible = true;
  });

  const timer = new Timer();
  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.05);
    if (needsRecenter && renderer.xr.isPresenting) {
      // Wait for the first real head pose, then lay the table out around it.
      const head = new Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
      if (head.y > 0.3) {
        game.recenter(head);
        needsRecenter = false;
      }
    }
    handTracker.update();
    game.update(dt, timer.getElapsed());
    renderer.render(scene, camera);
  });

  // Browsers pause hidden tabs, so check for planes as soon as the game is back in view.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") game.checkMail();
  });
  window.addEventListener("focus", () => game.checkMail());

  window.addEventListener("resize", () => {
    if (renderer.xr.isPresenting) return; // the headset owns the size while in XR
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

main().catch((err) => {
  console.error("Failed to start Paper Garden:", err);
});
