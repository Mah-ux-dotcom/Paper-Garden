# Paper Garden

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-a4fjvmb3)

A hands-first origami game for Meta Quest, built with WebXR and three.js for the Meta VR Start Developer Competition 2026.

Pinch the corner of a sheet of paper and fold it across the dashed crease. Finish a model and it comes alive, then moves into a little garden on your table. A new fold each day; every 3 creatures unlocks a new paper colour. "Fold it for real" walks you through the same folds with real paper.

## Run it

```bash
npm install
npm run dev      # local dev server
npm run build    # production build into dist/ (Netlify publishes this)
```

Open the HTTPS link in the Meta Quest browser and press **Start XR**. On a desktop without a headset, the Immersive Web Emulator (IWER) loads automatically, and you can also play with the mouse: click and drag the blue dot.

## Controls

- **Fold:** pinch near the blue dot and move your hand across the dashed line. With *Assist* on, a fold that is 40% done finishes itself.
- **Buttons:** poke them with a fingertip, pinch on them, or click.
- **Undo / Assist / Reach:** under the paper. *Reach: Near* brings everything closer.

Everything is usable with one hand and works seated.

## Code map

- `src/fold/engine.ts`: flat-fold geometry (pure TypeScript, no three.js)
- `src/fold/models.ts`: the origami models; each step is "move this point to that point"
- `src/paperView.ts`: the interactive sheet (grabbing, folding animation, guides)
- `src/game.ts`: game flow (fold, comes alive, garden or fold it for real)
- `src/garden.ts`, `src/foldMesh.ts`, `src/ui.ts`, `src/sound.ts`, `src/save.ts`

Sounds are synthesised with Web Audio, so there are no audio files. Progress is saved in `localStorage`.

Test hooks: `?debug` exposes the game on `window.paperGarden`; `?nodevui` skips the emulator's control panel so scripts can drive the emulated hands.
