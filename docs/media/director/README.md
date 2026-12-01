# README media

Every image in the READMEs is recorded from this repository's own studio: `npm run build`, `vite preview` on
127.0.0.1, headless Chromium over CDP. Nothing here is a mockup or a retouched screenshot.

| File | Shows |
| --- | --- |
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

The strips are composed in the browser from `window.__cozyclay.capturePlate()` and
`window.__cozyclay.renderPass("depth" | "normal")`, captured at 2x and downscaled to 2000 px wide, so the type stays
sharp.

The Korean and Chinese READMEs use the `*.ko.gif` clips, and the `pass-strip` / `export-menu` stills in their own
language. The GIFs in the Chinese README show the English UI; every control in them is also available in Simplified
Chinese.
