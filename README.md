<h1 align="center">CozyClay2-Director</h1>

<p align="center">
  <b>English</b> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <b>Direct the shot before you pay for the video.</b><br>
  <em>Browser previs for AI video: block the scene, bring in mocap, frame the camera, then hand the model a shot pack it can follow.</em>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
  <img alt="Node 22.19+" src="https://img.shields.io/badge/node-22.19%2B-brightgreen">
  <a href="https://github.com/HaD0Yun/CozyClay"><img alt="Fork of CozyClay" src="https://img.shields.io/badge/fork%20of-CozyClay-8a6d3b"></a>
</p>

<p align="center">
  <img src="docs/media/director/action.gif" alt="An action previs montage on the X Bot through eleven shot-camera cuts: a two-hand wall vault, a speed slide under a low bar, a shoulder roll, a kong vault over a block, and a front tuck that lands in a fighting stance" width="1100">
</p>
<p align="center"><sub>Five action beats cut together from the shot camera: wall vault, slide under a bar, shoulder roll, kong vault, front tuck into a fighting stance. Each beat is a motion spec compiled in the studio (QA clean), seen through eleven camera cuts with low angles and whip pans. Specs and cameras: <a href="docs/media/director/action/"><code>docs/media/director/action/</code></a>.</sub></p>

<p align="center">
  <img src="docs/media/director/hero.gif" alt="A BVH walk take on an X Bot, seen through a 2.39:1 shot camera while the Orbit preset circles the subject, with the Cinematic presets card and the timeline around it" width="1000">
</p>
<p align="center"><sub>An 80-frame BVH mocap take on the X Bot, seen through the shot camera. The Orbit preset circles it 180° in a 2.39:1 shot; the take, the three camera keys and the presets that wrote them are all in the frame.</sub></p>

CozyClay2-Director is a fork of [CozyClay](https://github.com/HaD0Yun/CozyClay) (Doyun, NomaDamas). It keeps the
whole CozyClay studio and adds the pieces a director needs between "the scene is blocked" and "the AI video model
renders it". You decide the shot once, in 3D, where changes are cheap. Then you export what the model needs to
follow it.

```mermaid
flowchart LR
  A["Stage<br/>set + cast"] --> B["Motion<br/>BVH mocap · agent"] --> C["Camera<br/>cinematic presets · lens"] --> D["Direct<br/>stepping · camera prompt · recipe"] --> E["Seedance shot pack<br/>one ZIP"] --> F["AI video model"]
```

<p align="center">
  <img src="docs/media/director/studio-ui.gif" alt="One pass over the whole studio window: the camera gets the Low angle and then the Orbit preset and is looked through, the playhead is dragged through a mocap take, the shot camera is orbited with Alt-drag, the Shading and Show menus switch Toon look and onion-skin ghosts, and File › Export › Seedance shot pack renders the RGB, depth and normal clips into one ZIP" width="1100">
</p>
<p align="center"><sub>The same workflow in the studio, in one pass: scrub the take, lay a camera preset and look through it, orbit the view, switch the look, export the Seedance shot pack. Recorded live with the cursor; the export is time-lapsed.</sub></p>

## The shot, in four ways

<p align="center">
  <img src="docs/media/director/pass-strip.png" alt="One frame of the same shot as an RGB plate, a depth pass, a normal pass and the Seedance 2.5 camera prompt, next to the files the shot pack holds" width="1000">
</p>

One frame from the shot camera, exported four ways. The beauty pass is the previs itself; the depth and normal
passes are what a video model reads for geometry; the camera prompt is the move written in words. **File › Export ›
Seedance shot pack (zip)** renders all of them for the shot under the playhead, in one ZIP, with the first and last
frames, the shot recipe and a manifest that says what each file is for.

<p align="center">
  <img src="docs/media/director/export-menu.png" alt="File › Export open on the aspect choices, with Seedance shot pack (zip) in the list" width="900">
</p>

## What this fork adds

| | Feature | Where |
|---|---|---|
| 🎞️ | **Seedance shot pack (ZIP).** One click exports the shot under the playhead as one ZIP: RGB, depth and normal mp4 on the same frames; first and last PNG; the camera prompt (.txt and .json); the shot recipe; `camera.json`; a manifest and a README that says how to use each file. | File › Export › Seedance shot pack (zip) |
| 🗣️ | **Seedance camera prompt.** The shot's real camera move, lens, aspect and length, written as a Seedance 2.5 prompt. It has two modes: text only, and "with reference clip", which does not repeat the camera in words. Copy it, save it as .txt, or export every shot at once. | Camera › Details › Camera prompt; File › Export › Camera prompts (txt) |
| 🎥 | **7 cinematic camera presets.** Low angle, High angle, Over the shoulder, Dolly zoom, Orbit, Handheld, Action whip pan. A preset writes the shot's camera keys (one undo). Handheld adds a seeded drift, so the same shot exports the same frames every time. | Camera › Details › Cinematic presets |
| ⏱️ | **1s / 2s / 3s stepping.** Preview and export on ones, twos or threes (24, 12 or 8 poses a second), or hold each key pose, for a hand-animated rhythm. The mp4 and shot-pack exports follow it. | Timeline transport, next to the frame counter |
| 📄 | **Shot recipes (.json).** Save a shot's camera move, lens, frame and lights as one file (`cozyclay.recipe.v1`), then lay it on another shot or a new one. A bad file is refused with the reason. | Camera › Details › Shot recipe |
| 🕺 | **Mocap import (BVH, FBX, GLB).** Load or drop a `.bvh`, `.fbx` or `.glb` animation (pick the clip when a file has several). It is retargeted onto the X Bot / Y Bot rig, resampled to 24 fps and snapped to the floor once for the whole clip, so a jump stays a jump. Before you install, the card shows a summary and how much the feet slide. Mixamo names map exactly; CMU, Rokoko and similar names go through a heuristic. A-pose files land on the T-pose rig, and cm or m units and either facing give the same take. | Motion mode › select a character › Mocap import (.bvh .fbx .glb) |
| 🗺️ | **2D top view and cut board.** A grid-based plan of the scene, drawn as SVG beside (or over) the 3D view: the cast with facing arrows and travel paths, prop footprints, every camera with its coverage wedge, note pins and distance measures. Markers can be dragged and turned, and the 3D scene follows. The cut board keeps the scene's cut cameras as cards (lens, FOV, frame); one click switches the viewport to that camera, and "All to sequence" lays them in as shots so the exports reach them. | Show › Top view (2D blocking) |
| 🧱 | **Blockout detail level.** One button switches the whole cast between Lv.1 mass (block figures in one grey), Lv.2 low (the doll mannequin in one flat tone, no outline) and Lv.3 detail (each character's own look). Placement, poses, cameras and shots are untouched; captures and exports draw the level the scene is at. | Viewport toolbar › `Lv.1 / Lv.2 / Lv.3`, Show › Blockout detail level, MCP `set_detail_level` |
| 🖼️ | **Reference sheets.** Bind your own reference pictures (a character turnaround, an outfit, a prop detail) and a style note to a cast member or a prop. Each picture has a prompt tag and a role. The Seedance shot pack then carries the sheets of the slots a shot uses under `refs/`, with a table of which file and tag belong to which slot. | Select a character or a prop › Details › Reference sheet, MCP `set_reference_sheet` |

It also adds **lens and frame presets** (18 / 35 / 85 mm, clamped to the editor range with the applied value shown) and a
rule-of-thirds overlay (Camera › Details › Lens & frame).

## Top view and cut board

<p align="center">
  <img src="docs/media/director/blocking.png" alt="The split layout: on the left the 2D top view with two characters, a travel path, a prop, four numbered cut cameras with their coverage wedges, two note pins and a distance measure, and the cut board's cards under it; on the right the 3D view looking through cut camera 2" width="1000">
</p>

**Show › Top view (2D blocking)** opens a plan of the scene. *Split* lays it over the left half of the stage and the 3D
view moves to the right half; *Full* covers the stage. It is an SVG layer outside the 3D canvas: it redraws when the
scene changes, not on every frame.

- **What it draws.** The cast (a disc, a facing arrow, the travel path through the character's root waypoints), prop
  footprints, the viewport's shot camera, every cut camera (number, name, height) and the annotations.
- **Camera coverage.** A camera's wedge is computed from its real lens: the vertical FOV, the frame's aspect, and the
  camera's yaw, pitch and roll. The four frustum corner rays are projected onto the floor plan, so a level camera's
  wedge is exactly its horizontal FOV and a tilted or rolled camera's wedge widens or leans the way the frame does.
  When the whole frame looks at the floor, the dashed outline is the patch of floor inside it. The wedge is drawn to
  where the optical axis lands, 6 m at most: that length is a drawing distance, not a focus distance.
- **Editing.** Drag a marker to move it (Shift snaps to 0.5 m) and drag its dot to turn it. Characters and props are
  moved through the same commands as in the 3D view, so both views show one scene and Undo covers each drag.
  Dragging or turning the cut camera the viewport is looking through moves the view with it, and that is one step
  too: one Undo puts the marker and the view back together.
  Drag the paper or use the middle or right button to pan; the wheel zooms.
- **Notes.** *Note pin* drops a pin with a line of text and an optional height; *Measure* drags a line that shows its
  length. The selected camera also shows its floor distance to each cast member.
- **Cut board.** *+ Camera* adds a cut camera where the viewport's shot camera stands. A card shows the focal length
  (editable), the horizontal and vertical FOV, the frame's aspect and the camera height, and has Rename, Duplicate,
  Delete and *From view* (move the camera to the current view). Click a card, or a camera marker in the top view, and
  the viewport looks through that camera at its angle and lens.
- **Export.** Exports work on timeline shots. *To sequence* (one card) or *All to sequence* lays cut cameras in as
  40-frame shots that hold the camera on one key, growing the take when needed; after that the shot pack, keyframe
  pack, mp4 and cut list include them like any other shot. Pressing it again brings a held shot up to date with its
  camera, and leaves a shot you have keyed a move onto alone.
- **Saving.** Cut cameras and notes are stored per scene in a new optional `stage.blocking` field. The file version
  did not change: a project saved before this opens as it was, with an empty cut board.

Not in this version: cut cameras are not drawn as objects in the 3D view (they are edited in the top view or with
*From view*); the top view shows where the cast is placed and its waypoints, not the pose at the playhead; one frame
aspect and sensor apply to all cameras of a scene; the split is fixed at half the stage; and the plan is not exported
as an image. While a rail, a route or waypoints are being drawn, the Studio's own plan board takes the stage and the
top view hides until the drawing ends.

## Blockout detail level

<p align="center">
  <img src="docs/media/director/detail-levels.png" alt="The same scene at three levels: Lv.1 block figures in one grey, Lv.2 doll mannequins in one flat tone without outlines, Lv.3 the doll with its part colours beside an imported character's own mesh. The cube prop is the same in all three." width="900">
</p>

A director checks mass and silhouette before detail. The `Lv.` button in the viewport toolbar steps the scene through
three densities, Lv.1 → Lv.2 → Lv.3 → Lv.1, and shows the level it is at; **Show › Blockout detail level** lists the same
three.

| Level | What the cast draws |
|---|---|
| **Lv.1 Mass** | Block figures of plain boxes in the blockout grey, one flat material. A rigged character keeps its pose. A character imported from a `.glb` is a block figure standing at its placement, and its file is not loaded. |
| **Lv.2 Low** | The doll mannequin in one flat tone: no part colours, no texture, no outline. An imported character shows the doll instead of its mesh. |
| **Lv.3 Detail** | What the project holds: an imported character's own skinned mesh, the doll with its colours and the stage finish for everyone else. The default. |

- **Only the drawn cast changes.** Placement, pose playback, IK, cut cameras, the shot sequence and set props read the
  same records at every level.
- **Captures and exports follow it.** `capture_frame`, the Seedance shot pack and the video export render the viewport,
  so a shot taken at Lv.1 is the mass pass. Go back to Lv.3 before a final export.
- **Saving and undo.** The level is stored per scene in an optional `stage.detailLevel` field (`"mass"` or `"low"`); at
  Lv.3 the field is left out, so a project saved before this and a scene at Lv.3 are the same bytes. Each change is one
  undo step.
- **Agents.** The MCP tool `set_detail_level { level: 1 | 2 | 3 }` (or `"mass"`, `"low"`, `"detail"`, `"lv2"`) runs the
  same action, and `describe_scene` reports `detailLevel`.

Not in this version: set props keep their own geometry at every level; an imported character's stand-in stands in the
default pose and does not play the file's take until Lv.3; the capsule proxy figure is drawn the same at every level;
and at Lv.2 the outline of a prop behind a character can show across the character, because the character is left out
of the outline pass.

## Reference sheets

<p align="center">
  <img src="docs/media/director/reference-sheet.png" alt="The Studio with a character selected. The Details column shows the Reference sheet card: two picture rows with a prompt tag, a role and a note each, an Add reference images button and a style note. The character's Outliner row wears a badge with the number 2." width="900">
</p>

A greybox carries geometry, timing and a camera. It does not carry who a character is or what a prop is made of. A
reference sheet binds that to a slot once, so it does not have to be remembered for every shot.

- **A slot** is a cast member or a prop. Select one and open **Details › Reference sheet**: add pictures from the file
  picker or drop them on the card, then set each picture's **prompt tag** (`hero`, `hero-outfit`, `chair-oak`: a-z,
  0-9 and `-`, at most 32 characters, one per picture), its **role** (turnaround, outfit, prop, expression, style) and
  an optional note. One **style note** per slot holds free prompt text ("flat cel shading, warm key, no rim light").
- **A badge** on the slot's Outliner row counts its pictures, so you can see who is described without opening each one.
- **Stored by id.** A picture goes into the browser's asset store (longest edge 2048) and the scene keeps only its id
  (`character.sheets` / `object.sheets`), never bytes. A saved project embeds the pictures its sheets name. Every edit
  is one undo step. A character's identity image is a separate field and is not touched.
- **In the shot pack.** Export › Seedance shot pack adds, for the slots the shot uses (its subjects when it names any,
  with the props they carry; otherwise the shown cast and props): `refs/<tag>.<ext>` (longest edge 1024),
  `refs/sheets.json` (`cozyclay.sheets.v1`: slot, tag, prompt tag, role, file, note, and each slot's style note) and
  `refs/assemble.md` (one line per picture: the file to attach, the tag to write, the style text to paste). The other
  entries of the pack keep their names and order.
- **A missing picture is not an error.** A sheet may name a picture this browser does not hold (the card marks it
  missing); the pack leaves that file out and says so in `manifest.json` `warnings`.
- **Agents.** The MCP tool `set_reference_sheet { target: { kind, id }, images?, styleNote? }` runs the same actions
  (`cast.setReferenceSheet`, `object.setReferenceSheet`), `describe_scene` lists each slot's tags and `export_shot_pack`
  answers `refs: { files, slots }`.

Not in this version: the card has no crop or matte tool, pictures are not sent to any model from here, and tags are
unique per slot only (two slots of one shot that share a tag get numbered files, with a warning in the manifest).

## Cinematic camera presets

<p align="center">
  <img src="docs/media/director/camera.gif" alt="Dolly zoom applied to the shot, then Orbit: the shot camera moves in the viewport while the Cinematic presets card shows which preset wrote the keys" width="960">
</p>

A preset is a setup, not a filter: height, side and glass, then the move. Applying one writes plain camera keys you
can edit, so a preset is a starting point and one undo away from the framing you had. **Dolly zoom** pushes in while
the lens widens (the subject holds, the space warps); **Orbit** circles the subject at a fixed radius, 90°, 180° or
360°; **Handheld** is a seeded drift on top of whatever the camera does. The card reports what it applied and how
many keys it wrote, and the shot's own readout names the move back ("medium shot · front · eye level · 35mm").

Every preset frames the shot's subjects wherever they stand, so it works on a new shot with no camera keys at all.

## Pose rhythm: 1s, 2s, 3s

<p align="center">
  <img src="docs/media/director/stepping.gif" alt="The same walk take played on 1s, then 2s, then 3s, with the transport's pose rhythm menu open" width="960">
</p>

Animation on ones, twos or threes, the way hand-drawn action is timed. The transport's rhythm button switches the
take to 1s (24 poses a second), 2s (12), 3s (8) or a key-pose hold that keeps each key until the next. The camera and
the 24 fps output stay continuous, so a move glides while the character steps, and every export follows the rhythm.

## Mocap import: BVH, FBX, GLB

<p align="center">
  <img src="docs/media/director/mocap.gif" alt="Motion mode: walk.bvh read into the Mocap import card with its frame count, mapped bones and foot slide, installed on the X Bot, then played back on the timeline" width="960">
</p>

Drop a file on the card and it is fitted to this character before you commit: source frame rate, the take at 24 fps,
how many bones mapped and by what rule (mixamo here, 22 of 22), how far the clip was moved to sit on the floor, and
the worst foot slide per frame. **Install on this character** makes it the take, the timeline grows to fit it, and
Undo brings the previous take back.

## Quick start

This fork is not on npm. **`npx cozyclay` installs upstream CozyClay, not this fork.** Run it from a clone:

```bash
git clone https://github.com/cheapbutsimilar/CozyClay2-Director.git && cd CozyClay2-Director
npm install
npm run dev     # http://127.0.0.1:5180/app/
```

You need Node.js 22.19 or newer and a Chromium browser. You do not need a GPU, Python or a model download.

A five-minute path through the fork's features:

1. **Motion** mode → select *Character 1* → **Mocap import (.bvh .fbx .glb)** → load `test/fixtures/mocap/walk.bvh` (or `walk.fbx` / `walk.glb`) → **Install on this character**.
2. In the timeline's Camera Cuts lane, add a shot. In **Camera** mode select the camera, then pick **Orbit** under **Cinematic presets**.
3. Set **2s** stepping in the transport, then press Space to watch the rhythm.
4. Read the shot's **Camera prompt**, and save a **Shot recipe** to reuse the move.
5. Run **File › Export › Seedance shot pack (zip)**. Give `rgb/clip.mp4` and `camera_prompt.txt` to the video model.

> The update notice in the terminal and the studio refers to **upstream** CozyClay releases on npm. In a fork
> install, start with `--no-update-check` or set `COZYCLAY_NO_UPDATE_CHECK=1`. See [`docs/fork/rebrand.md`](docs/fork/rebrand.md).

## Direct it with AI

Everything from CozyClay still works: the in-studio **Agent panel** (`Cmd/Ctrl+B`), the **MCP server** and the
`cclay live` terminal bridge. To run this fork's MCP server, point your client at the clone. The first run installs
its MCP dependencies.

```json
{ "mcpServers": { "cozyclay": { "command": "node", "args": ["/path/to/CozyClay2-Director/bin/cozyclay.mjs", "mcp"] } } }
```

The command names (`cozyclay`, `cclay`), the MCP server name and the file formats are unchanged, so CozyClay projects,
settings and agent instructions keep working.

## What CozyClay gives you underneath

| | |
| --- | --- |
| **Stage** | Build the set from primitives, place lights, add rig characters (mannequin dolls) or capsule stand-ins, and fly the view like a 3D editor. |
| **Move** | Ask the Agent panel for an action: a motion writer model writes the spec and a deterministic engine builds and measures every frame. Or bring in BVH mocap (above). |
| **Shoot** | Shots on a timeline, dolly rails in the Top-View, look through the lens, eased camera keys, per-model shot limits. |
| **Export** | Keyframe pack, AI video reference zip, mp4, depth and normal passes, contact sheet, OTIO cut list, and the fork's Seedance shot pack and camera prompts. |
| **Undo anything** | Every edit, including each agent change and each preset or recipe, is undoable. |

The upstream README has the full tour: [HaD0Yun/CozyClay](https://github.com/HaD0Yun/CozyClay#readme).

Every new control is in English, Korean and Simplified Chinese.

## Develop

```bash
npm test          # build, then the test suite
npm run lint      # knip, the 250-line file ratchet, eslint (baselines in tools/*-baseline.json)
```

| Read | For |
| --- | --- |
| [`ROADMAP_FORK.md`](ROADMAP_FORK.md) | The fork's feature axes A1–A8, milestones and open decisions (§6) |
| [`docs/fork/plan.md`](docs/fork/plan.md) | How the axes were cut into PRs |
| [`docs/fork/rebrand.md`](docs/fork/rebrand.md) | What the CozyClay2-Director name changed, and what stayed for compatibility |
| [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md) | Working and contribution rules (from upstream) |
| [`INSTALL_FOR_AGENTS.md`](INSTALL_FOR_AGENTS.md), [`mcp/README.md`](mcp/README.md), [`docs/agent-cli.md`](docs/agent-cli.md) | Upstream guides for agents, MCP and `cclay live` |

The images in this README are recorded from the studio itself (headless Chromium, one screenshot per timeline frame);
the capture notes are in [`docs/media/director/README.md`](docs/media/director/README.md).

Found a bug in a fork feature? [Open an issue](https://github.com/cheapbutsimilar/CozyClay2-Director/issues).

## License and credits

AGPL-3.0-or-later. See [`LICENSE`](LICENSE), [`LICENSING.md`](LICENSING.md) and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). CozyClay is made by [Doyun](https://github.com/HaD0Yun) at
[NomaDamas](https://github.com/NomaDamas). CozyClay2-Director is a fork that keeps those credits and licence notices.
If you serve a modified version over a network, AGPL §13 asks you to offer its source. The studio's **Source code (AGPL)**
link points to this repository.
