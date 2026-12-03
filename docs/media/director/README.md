# README media

Every image in the READMEs is recorded from this repository's own studio: `npm run build`, `vite preview` on
127.0.0.1, headless Chromium over CDP. Nothing here is a mockup or a retouched screenshot. The cast is the studio's
default look, the bare-head doll mannequin (`DEFAULT_LOOK = "doll"`), so the clips show what a new project opens with.

| File | Shows |
| --- | --- |
| `action.gif` | An action previs montage, 9.7 s, eleven shot-camera cuts over five beats: two-hand wall vault, speed slide under a low bar, shoulder roll, kong vault over a block, front tuck into a fighting stance. One `capturePlate()` per timeline frame at 24 fps. No UI is in frame, so there is one file for every README. The beats and cameras are in [`action/`](action/). |
| `studio-ui.gif` / `studio-ui.ko.gif` | One live pass over the whole studio window with the cursor: the Low angle then Orbit preset on the shot and Look through, the playhead dragged through the take, an Alt-drag orbit of the shot camera, the Shading menu, Toon look off and on, onion-skin ghosts, then File › Export › Seedance shot pack rendering its RGB, depth and normal clips (time-lapsed). |
| `hero.gif` / `hero.ko.gif` | The shot camera looking at an 80-frame BVH take on the X Bot while the Orbit preset (180°, 35mm, 2.39:1) circles it. One screenshot per timeline frame at 24 fps. |
| `camera.gif` / `camera.ko.gif` | Dolly zoom applied to the shot, then Orbit: the presets card updates, the viewport follows the new keys. |
| `stepping.gif` / `stepping.ko.gif` | The same take played on 1s, then 2s, then 3s, with the rhythm menu open between them. |
| `mocap.gif` / `mocap.ko.gif` | `test/fixtures/mocap/walk.bvh` read into the Mocap import card (frame count, mapped bones, foot slide), installed, then played back on the timeline. |
| `pass-strip.png` / `.ko` / `.zh` | One frame as the RGB plate, the depth pass, the normal pass and the Seedance 2.5 camera prompt, next to the files the shot pack holds. |
| `export-menu.png` / `.ko` / `.zh` | File › Export open on the Seedance shot pack item. |

## How they were made

The studio was driven over the Chrome DevTools Protocol. The scene state (X Bot, the BVH take, the shot and its
camera keys) came from a project exported with `window.__cozyclayProject.export()`, seeded into `localStorage` before
the page loaded, so every run starts from the same shot.

The motion clips are deterministic captures, not screen recordings: for each timeline frame the recorder sets
`window.__cozyclay.setFrame(f)`, waits for the app to paint (`window.__cozyclayRenders`), and takes one screenshot.
That is why the movement is smooth at 24 fps even though software rendering in CI cannot play in real time. The UI
moments (opening a menu, reading a file, installing a take) were captured live while the action happened.

Each clip is encoded with one palette for the whole clip:

```sh
ffmpeg -framerate 24 -start_number 1 -i frames/%05d.png \
  -vf "scale=1100:-1:flags=lanczos,palettegen=max_colors=200:stats_mode=full" -update 1 palette.png
ffmpeg -framerate 24 -start_number 1 -i frames/%05d.png -i palette.png \
  -lavfi "scale=1100:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle" -loop 0 out.gif
```

### `action.gif`

Each beat in [`action/`](action/) is one project scene: the props (`objects`, the wall, bar, block) and a motion3
spec. The wall vault and kong vault started from `test/motion3/fixtures/parkour-vault-spec.json` and
`bench-parkour-spec.json` (keys reworked, the kong vault trimmed to start at the run-up). The
slide under the bar is new. The shoulder roll is the `flip` skill's front flip, retimed and lowered onto the floor,
and the last beat is the `flip` skill into a stepped fighting stance from `standIdle`. Every beat compiles with the
studio's `motion.compile` action on the X Bot (`thin: false`). The receipts in this recording: the slide and the
kong vault beat 0 blocking problems, the shoulder roll 1 (a foot contact at frame 31), the wall vault 2 (the same
foot contact, and 1.8% over the spin limit in the air), the front tuck none. The frames in the clip are the takes
the studio installed, played back as they are. The shots in [`action/shots.json`](action/shots.json) are ordinary
keyed shot cameras (one key per frame: follow, low angle, whip pans that settle over six frames), written into the
project before it is opened with `window.__cozyclayProject.open()`. For each frame the recorder looks through the
shot, calls `setFrame(f)`, waits for a paint, and saves `capturePlate()` (2390×1000). The frames are scaled to
1100 px and encoded with one 48-colour palette and no dither, which keeps 232 frames under 8 MB.

### `studio-ui.gif`

Captured live at 1440×810 with real `Input.dispatchMouseEvent` moves and drags for the playhead and the Alt-drag,
and element clicks for the menus; Chromium in headless mode draws no cursor, so the recorder puts an arrow `div` at
the pointer position (and a key-hint badge during the Alt-drag) and it does not catch events. The pass is recorded in
three parts that each rebuild the same state; the parts are stitched in order and encoded at 10 fps, so a step reads
for as long as it takes to follow. The Seedance shot pack really runs: in software rendering the pack takes minutes,
so the shot range is trimmed to 12 frames for that part and the render is sampled every couple of seconds. The ZIP it wrote holds `rgb/clip.mp4`,
`depth/depth.mp4`, `normal/normal.mp4`, the first and last frames, the camera prompt, `camera.json`, the shot
recipe and the manifest. The studio has no separate Depth / Normal viewport switch: those passes exist as exports,
which `pass-strip.png` shows side by side.

The strips are composed in the browser from `window.__cozyclay.capturePlate()` and
`window.__cozyclay.renderPass("depth" | "normal")`, captured at 2x and downscaled to 2000 px wide, so the type stays
sharp.

The Korean and Chinese READMEs use the `*.ko.gif` clips, and the `pass-strip` / `export-menu` stills in their own
language. The GIFs in the Chinese README show the English UI; every control in them is also available in Simplified
Chinese.
