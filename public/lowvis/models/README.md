# `public/lowvis/models`

## `mannequin-male.glb` — the default character figure

| | |
|---|---|
| Author | Quaternius (@Quaternius) |
| Pack | Universal Base Characters [Standard] — https://quaternius.com/packs/universalbasecharacters.html |
| Download | https://quaternius.itch.io/universal-base-characters (free Standard zip) |
| License | **CC0 1.0 Universal** — public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/ |
| License text | `LICENSE-quaternius.txt`, copied verbatim out of the zip (`License_Standard.txt`) |

The pack page and the zip's license file both state CC0. The pack is dated 2025-08-18 and this
zip was uploaded 2025-12-16, before Quaternius changed the site-wide license (2026-08-28) to the
non-CC0 Quaternius Asset License; a CC0 release cannot be withdrawn.

### What was used and what changed

- Source: `Universal Base Characters[Standard]/Base Characters/Godot - UE/Superhero_Male_FullBody.gltf` + `.bin`
- Standard zip sha256: `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40`
- Source `.gltf` sha256: `e7fcea214ecf8855afbf910b50de6f9c7d1decfb71ca28bad8a4481452dafeb4`
- Source `.bin` sha256: `459003f9745853ae562a85506a2b94dd56515c1f37728f9fa3d2ce1a3e4cd92f`
- `mannequin-male.glb` sha256: `750039ca99401dfbb8e1e191f637cd5f98ae003111f1168d2c491fc02889c252` (741,296 bytes)

Changes: images, textures and samplers removed; `TEXCOORD_*` and `COLOR_*` attributes dropped;
the three materials replaced with plain PBR colours (ivory body, graphite brows, near-black
eyes); packed into one binary glTF. Mesh, skin weights, skeleton, bone names and the T-pose are
unchanged.

14,318 triangles, 65 bones, 1.81 m tall in T-pose with the soles at y = 0, metres, +Z forward.
