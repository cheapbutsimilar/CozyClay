# CozyClay MCP server

Lets an AI assistant (Claude Desktop, Cursor, any MCP client) block a scene, place the camera,
compile character motion and read the shot back as film vocabulary — then turn it into an AI
image/video prompt.

Works two ways, with one tool catalog:

- **Editor open** — tool calls drive the visible viewport live: camera, cast, set and the
  compiled motion on the timeline (`studio_run` with `motion.compile`).
- **No editor** — scene, camera, shot, prompt and project-file tools run in memory with no browser,
  GPU or build step. `capture_frame`, `export_shot_pack`, `apply_batch`, `import_mesh`,
  `studio_commands` and `studio_run` explicitly require a live editor.

## Run it locally

```sh
cd mcp
npm install
npm start          # speaks MCP over stdio and hosts ws://127.0.0.1:5184/live
npm run verify     # drives the no-editor fallback as a client and checks results
npm run verify:live # drives a fake editor over the live WebSocket protocol
npm run verify:shot-pack # one sentence to a shot pack: no editor, then through the live hub
```

Then point a client at it. For Claude Desktop, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "cozyclay": {
      "command": "node",
      "args": ["/absolute/path/to/CozyClay/mcp/server.mjs"]
    }
  }
}
```

Restart the client; 33 tools appear.

Prefer a long-lived endpoint? `node server.mjs --http 5183` serves Streamable HTTP at
`http://127.0.0.1:5183/mcp` (one isolated session per client), with a plain status page at `/`.

## What it does

Describe the shot you want. The server does the trigonometry and answers the way a crew would.

> "Put a detective and a courier in an alley, then give me a low wide profile shot of the courier."

```
WIDE SHOT · RIGHT PROFILE · KNEE LEVEL · 24MM

size      wide shot — the subject fills 40% of frame height
view      a right-side profile view
level     a low knee-level angle looking up at the subject
distance  4.39m
...
```

(Abbreviated: the full answer also carries `lens` and `elevation` lines and a closing
`texture guidance` line.)

`render_prompt` turns that same geometry into a prompt that carries the real framing, so the
generated frame matches the blocking instead of drifting off into a generic shot.

## Tools

| tool | what it does |
| --- | --- |
| `describe_scene` | the whole state: camera, framing, cast, set |
| `live_status` | whether an editor tab is connected for live control |
| `describe_shot` | current camera geometry as film vocabulary |
| `capture_frame` | a compressed live render with camera-plane, visibility and occlusion assertions |
| `set_camera` | move the lens / change focal length directly |
| `frame_shot` | frame by intent — size, view, level, side |
| `add_character` / `place_character` / `remove_character` | the cast: a new rig character is the rig figure (`x-bot-tpose`; an older `y-bot-tpose` is added as one), drawn in the Studio as the doll figure, or as the block figure when the Studio is started with `COZYCLAY_FIGURE=block`; `add_character { model: "proxy-figure", posture: "stand" \| "sit" \| "lie" }` adds a rigless capsule figure |
| `focus_character` | choose who the camera frames |
| `place_object` / `update_object` / `remove_object` | the set — `place_object` also accepts `name` and `parent`, so multi-part assets like "Building A" land as one named assembly |
| `import_mesh` | load a local GLB, OBJ or FBX file (a filesystem path) as a mesh prop; needs a connected live editor. Optional floor position, yaw, standing height and `clay` (matte material) switch |
| `sculpt_object` | build a clay prop from a recipe of soft parts (blob, box, cylinder, torus, frame), usually from a reference image; pass `id` with `recipe` to re-sculpt or with `edits` to patch parts; `capture: true` returns the frame too. Works without an editor. Contract: `docs/sculpt-from-image.md` |
| `compare_sculpt` | score a sculpt's silhouette against its reference image (PNG/JPEG path): IoU, proportion delta, missing area by height band, parts that stick out, and a reference \| overlay sheet; `views` [{ yaw, reference, weight? }] scores several views (front 0.6, side 0.25, back 0.15 by default) in place of `reference`; `candidates` ranks up to 12 edit sets without applying any. Works without an editor |
| `group_objects` | attach children to a parent so they move as one; pass `parent: null` to detach |
| `apply_batch` | execute up to 100 object mutations as one user-visible undo transaction |
| `render_prompt` | the shot as an AI image or video prompt |
| `mark_camera_move` / `describe_camera_move` | name a move between two camera positions |
| `add_scene` / `switch_scene` | multiple scenes per project |
| `open_project` / `save_project` | read and write `.cclayproject` files |
| `apply_camera_preset` | lay one of the Studio's seven cinematic presets onto a shot as camera keys, by id, name (en / ko / zh) or 1-based index: `lowAngle`, `highAngle`, `overShoulder`, `dollyZoom`, `orbit`, `handheld`, `actionPan`. On a timeline with no shot it adds the shot that carries it |
| `add_shot` | add one shot to the timeline: `name`, `duration_s` or `frames`, `start_frame`, and optionally a `preset` |
| `plan_sequence` | lay the whole timeline out from a shot list (`name`, length, `preset` each), back to back from frame 0; a named shot that exists is kept and retimed. `step` sets the pose rhythm: `"1"`, `"2"`, `"3"` or `"keys"` |
| `export_shot_pack` | render through the connected editor and write one Seedance shot pack ZIP per shot to `out_dir` under the project root; needs a connected live editor |
| `set_detail_level` | set the scene's blockout detail level, which decides how every character is drawn: `1` / `"mass"` block figures in one grey, `2` / `"low"` the doll mannequin in one flat tone, `3` / `"detail"` each character as the project holds it (the default). `scene` names a scene (with an editor connected, the active one). Placement, poses, cameras, shots and set props are untouched; `capture_frame`, `export_shot_pack` and the video export draw the level the scene is at. `describe_scene` reports it as `detailLevel` in its STAGE block |
| `set_reference_sheet` | bind the user's own reference pictures and a style note to a cast member or a prop: `target: { kind: "character" \| "object", id }`, `images: [{ assetId or dataUrl, tag?, role?, note? }]` in order (`assetId` a stored picture id `img-<32 hex>`, `dataUrl` a base64 PNG / JPEG / WebP / GIF that is stored for you; `tag` the prompt tag, a-z 0-9 `-`, at most 32, made from the slot's name when omitted; `role` one of `turnaround`, `outfit`, `prop`, `expression`, `style`), `styleNote` free prompt text. An omitted `images` or `styleNote` keeps what the slot has; `images: []` and `styleNote: null` remove them. The scene keeps ids, never bytes; without an editor a `dataUrl` is kept as an asset that `save_project` embeds (longest edge at most 2048). The answer is the sheet the slot now has. `describe_scene` lists each slot's tags as `sheet: …`, and `export_shot_pack` packs the sheets of the slots a shot uses under `refs/` (pictures at longest edge 1024, `refs/sheets.json`, `refs/assemble.md`) and answers `refs: { files, slots }` |

Project file tools are restricted to `COZYCLAY_PROJECT_ROOT` (the server
working directory by default), accept direct child `.cclayproject` files only,
anchor relative opens to the retained project-root working-directory inode, reject symlink escapes,
open the final name with `O_NOFOLLOW`, and require
`overwrite: true` before replacing an existing regular file. `export_shot_pack` writes under the
same root: `out_dir` may be a folder inside it (made on demand), a path or link that leads outside
is refused, and an existing ZIP is kept unless `overwrite: true`.

Coordinates are metres (`x` right, `z` toward the default camera, `y` height above the floor).
Rotations are degrees of yaw. Characters are addressed by letter (`"A"`), slot (`"2"`) or id
(`"char-a"`).

## One sentence to a shot pack

The four shot tools go from a sentence to files a video model takes, with no hand on the Studio.
Open the Studio in a Chromium tab (it is the renderer), connect this server, and say:

> "Use the cozyclay tools. A courier hands a package to a detective in an alley. Three shots: a
> 3 s wide establishing shot, a 4 s 180-degree orbit around them, a 3 s low hero angle.
> Animate on twos and export the Seedance shot packs to `shot-packs`."

1. `live_status`, `describe_scene`: is an editor connected, and what is on the stage.
2. `add_character { subject: "a courier holding a package", x: -0.4, facing: 90 }`,
   `add_character { subject: "a detective in a trench coat", x: 1.2, z: 0.2, facing: -90 }` (`place_character` moves one that is there).
3. `frame_shot { size: "wide shot", view: "front" }`: the look new shots are keyed with.
4. `plan_sequence { shots: [{ name: "Wide", duration_s: 3 }, { name: "Orbit", duration_s: 4, preset: "orbit", sweep_deg: 180 }, { name: "Hero", duration_s: 3, preset: "lowAngle" }], step: "2" }`,
   or shot by shot: `add_shot { name, duration_s }`, then `apply_camera_preset { preset, shot }`.
5. `capture_frame` to look at the result, `describe_scene` to read the `SHOTS` section back.
6. `export_shot_pack { out_dir: "shot-packs" }`: each ZIP's path, byte size and frame count.

```
shot-packs/cozyclay-seedance-2-orbit.zip
  2-orbit/rgb/{clip.mp4,first.png,last.png}       the greybox shot and its end frames
  2-orbit/depth/depth.mp4, normal/normal.mp4      conditioning passes of the same frames
  2-orbit/camera_prompt.txt, camera_prompt.json   Seedance 2.5 prompt: text-only and reference-clip
  2-orbit/shot.recipe.json, camera.json           camera keys, lens, frame, lights
  2-orbit/manifest.json, README.md                frames, fps, pose step, warnings; how to use it
```

Without an editor steps 1 to 4 run in memory and `save_project` keeps the shots for the Studio;
`export_shot_pack` then answers an `isError` result that says to open the Studio. A pack is about
three video exports per shot and the hub waits 300 s for each: keep shots at the 3-5 s a Seedance
reference clip holds best. `step` is a viewer setting of that browser; the manifest records it.
From a shell the same tools run on this server's hub: `cclay live tool export_shot_pack --args '{"out_dir":"shot-packs"}'`.

## Live editor control

The server hosts `ws://127.0.0.1:5184/live` by default (`COZYCLAY_LIVE_PORT` or
`--live-port <port>` to change it). Start the editor with that same `COZYCLAY_LIVE_PORT` so its
Vite build connects to the selected loopback endpoint; `npm run dev` preserves the environment
variable for the browser. A CozyClay editor tab then connects on its own; `live_status` tells you whether one is attached. With an editor connected, mutations
forward to it and reads report its real state — the screen you are looking at is the source of
truth. Without one, headless-capable tools keep their in-memory behaviour while `capture_frame`
returns an explicit connected-editor error, and so do `export_shot_pack`, `import_mesh`,
`studio_commands` and `studio_run` (an `isError` result). `apply_batch` returns a readable ordinary response
explaining that an editor is required. In `--http` mode each session
child attempts to bind the live port, so one session owns the editor and the others
intentionally run memory-only.

The wire protocol — one WebSocket, seventeen commands, editor-side rules — is specified in
[`LIVE-PROTOCOL.md`](LIVE-PROTOCOL.md).

The same socket also admits a second role: a **controller** is a local terminal process
(`cclay live`) that authenticates with the token from the hub's endpoint file — a browser page
can never read it, so the role stays with local processes. Controllers drive the very same
commands and tools through the very same workspace routing as an MCP client does; the CLI is a
thin terminal front end over this hub, not a parallel surface, so anything true of the tools
above (admission envelopes, receipts, per-workspace exclusion) is true of it too. The
terminal-agent guide for it is [`../docs/agent-cli.md`](../docs/agent-cli.md).

## Motion

Motion is compiled, not generated: run `motion.compile` through `studio_run` with a motion
spec (key poses, anchors, props, walks, hinged objects, task checks). The Studio bakes every
frame on the rig, answers the QA groups, and installs the take; `motion.sample` and
`motion.qa` read it back. The spec format and the loop are in
[`../docs/motion3-agent-guide.md`](../docs/motion3-agent-guide.md).

This is the old motion engine, which MCP and `cclay live` keep. The Studio's own Agent panel makes
body motion with its `motion` tool instead (a second model writes the motion, a deterministic
engine builds it; see [`../INSTALL_FOR_AGENTS.md`](../INSTALL_FOR_AGENTS.md#4-make-motion)). A
compile is made for the body the character stands as: its scale times the figure look's body (the
doll figure, the default, is 0.943 of the rig at scale 1, as the cube figure is).

## Capsule figures

The tool list is fixed when the server starts, so it is the same 33 tools in every project. A
tool that does not apply to its target answers a structured refusal instead of acting; nothing
changes. The refusal is the tool's only text content, with `isError: true`:

| code | when | tools |
| --- | --- | --- |
| `TARGET_NOT_READY` | the target character is a capsule figure (`model: "proxy-figure"`) | `studio_run` motion, take, IK and pose actions |

`describe_scene` marks each cast member `kind: rig` or `kind: proxy`, with a capsule figure's
`posture`.

A **capsule figure** is a rigless stand-in for blocking: `add_character { subject, model:
"proxy-figure", posture: "sit" }`. It places, turns and frames like any cast member and holds a
posture (`stand`, `sit` or `lie`), but it has no skeleton, so motion and takes are refused with
`TARGET_NOT_READY` and the reason, for example `<name> is a proxy-figure body, which motion
compile cannot drive; use an X Bot or Y Bot character.` for `motion.compile`. The editor refuses its own IK, pose, physics,
collision and line-edit commands on a capsule figure with the same code when they arrive
through `studio_run`. Use a rig character for anything that moves a body.

## Round-trips with the studio

`save_project` writes a real `.cclayproject` file, so a scene blocked here opens in the studio to
be posed, timed and generated — and a scene built in the studio opens here with `open_project`.
The configured project-root directory must only be writable by the trusted user running the MCP
server; project I/O rejects symlinks and hard-linked project files but relies on that directory
permission boundary to prevent an untrusted local process from adding links during an operation.

## Design

This server owns no geometry, no film vocabulary and no prompt text. Every answer is computed by
the same modules the studio renders with, imported straight from the working tree:

| module | responsibility |
| --- | --- |
| `../src/shot.js` | geometry → film vocabulary → prompt |
| `../src/scenes.js` | the scene document and its stage envelope |
| `../src/scene-objects.js` | the set: create / update / remove, clamped and snapped |
| `../src/camera-move.js` | two framings → a named camera move |
| `../src/project.js` | the `.cclayproject` envelope |

That is the whole design. Because the imports are relative, the server always speaks the working
tree's vocabulary: retune a band in `shot.js` and this server reports the new answer on its next
start, with nothing to publish or reinstall. The studio and the MCP server cannot disagree about
what a 35mm medium shot is, because there is only one implementation of it.

`frame_shot` is the one place that inverts `shot.js` rather than calling it — it solves for the
camera position that produces a requested size. `npm run verify` checks all 420 combinations the
schema accepts, so a retune in `shot.js` fails loudly here instead of quietly mis-framing.

### Framing conflicts

Shot size is treated as the stronger request. An extreme close-up from an overhead lens is
geometrically impossible on a wide lens — the camera would sit inside the subject — so the server
lengthens the lens until the requested angle fits and says so, the way a crew swaps glass rather
than abandoning the close-up.
