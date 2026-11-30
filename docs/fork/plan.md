# 포크 구현 계획: A1~A8의 PR 단위

STATUS: 2026-11-30 작성. 기준 커밋은 `0e850df`(업스트림 v3.3.6 + `ROADMAP_FORK.md`)이다. 스펙과 완료 기준은 `ROADMAP_FORK.md` §3에 있고, 이 문서는 **순서와 PR 경계**만 정한다.
Issues는 2026-11-30에 켜졌다(§6-11). PR #1만 이슈 없이 축 id로 열었고, A6(#2)부터는 이슈 1개 = PR 1개, 제목에 `(#n)`을 단다.

## 1. 코드로 확인한 사실 (계획을 바꾸는 것만)

| 사실 | 근거 | 영향 |
|---|---|---|
| 카메라 무브를 기하로 판정하는 함수가 이미 있다. static·zoom·pan·tilt·dolly-zoom·orbit·crane·push-in·pull-out·tracking을 구분한다 | `src/camera-move.js` `classifyMove` | A7은 판정기를 새로 만들지 않고 이 함수를 감싼다 |
| Seedance 2.5 실험 결과를 반영한 샷별 카메라 문장이 이미 있다 | `src/ai-reference-prompt.js` 머리 주석 | A7은 이 문구 규칙을 재사용해 같은 문장을 낸다 |
| 에디터 렌즈 범위는 수직 FOV 14–90°다 | `src/domains/shots.js` `cameraPatch`, `shot.setLens` 스키마, `lens-scrub-math.js` | 풀프레임 16:9에서 85mm는 13.6°라 범위 밖이다. 최대는 약 82mm이고, 2.39:1에서는 약 61mm다(§6-6) |
| Camera 모드의 컨트롤 예산은 39개이고 남는 여유가 없다 | `tools/qa/studio-control-count.mjs`, `docs/studio-ui-ia.md` R6 | A6 컨트롤은 카메라를 선택했을 때만 보이는 Details 카드에 둔다(§6-7) |
| `App.jsx`, `MenuBar.jsx`, `ViewportToolbar.jsx`, `tools/run-tests.mjs`는 250줄 래칫 대상이다 | `tools/loc-baseline.json` | 새 기능은 새 파일에 두고, 기존 파일에는 이미 있는 줄에 덧붙여 줄 수를 늘리지 않는다 |
| 새 `test/verify-*.mjs`는 `NODE_FILES`에 등록해야 한다 | `tools/run-tests.mjs`의 인벤토리 검사 | 포크 테스트는 목록 마지막 줄에 덧붙인다 |
| 중국어 사전은 영역별 파일로 나뉘어 있다 | `src/locale-zh/*.js` | 포크에서 추가하는 문자열은 `src/locale-zh/fork.js` 하나에 모은다 |
| take v3에는 내용 해시가 없다 | `src/motion3/take.js`. `specHash`는 `src` 어디에도 없다 | A8의 모션 항목은 1차에서 참조 정보만 저장한다(§6-3) |

## 2. PR 순서

| M | PR (브랜치) | 축 | 요점 |
|---|---|---|---|
| M0 | `docs/fork-plan` | — | 이 문서와 §6 추가. README 포크 표기와 버전 변경은 업스트림 충돌 때문에 보류한다(§6-10) |
| M1 | `feat/shot-recipe` | A8 | `src/shot-recipe.js` + `ShotRecipePanel.jsx` + `verify-shot-recipe.mjs` |
| M1 | `feat/lens-aspect-presets` | A6 | `src/lens-presets.js` + Details "렌즈·프레임" 카드 + `verify-lens-presets.mjs` |
| M2 | `feat/camera-prompt` | A7 | `describeCamera()`. **ROADMAP의 M4에서 앞당긴다**: 판정기와 문구가 이미 있고, A2와 A4가 이 결과를 입력으로 쓴다 |
| M2 | `feat/stepping-core`, `feat/stepping-export` | A5 | 순수 모듈 `stepping.js`로 재생을 양자화한 뒤, 같은 규칙을 mp4·depth·OTIO 내보내기에 적용한다 |
| M3 | `feat/cinema-presets`, `feat/handheld-whip`, `feat/cinema-preset-ui` | A2 | 핸드헬드와 휩팬은 판정기와 A7 어휘에도 추가한다 |
| M4 | `feat/silhouette-pass`, `feat/seedance-pack` | A4 | `PASS_KINDS`에 실루엣을 추가하되 기존 계약은 유지한다 |
| M5 | `perf/bench-harness`, 이어서 A1의 6개 PR(`mocap-bvh`, `mocap-bone-map`, `mocap-retarget`, `mocap-fbx-glb`, `mocap-trim-blend`, `mocap-drop-ux`) | A1 | 벤치를 먼저 둬서 A1의 실제 병목을 측정으로 확인한다 |
| M6 | `feat/live-health`, `feat/connect-panel` | A3 | 다른 축과 독립적이라 어느 시점에든 끼울 수 있다 |
| M7 | `perf/channels-rs`, `perf/retarget-rs` | WASM | 측정으로 이득이 증명된 것만 옮긴다. 결과는 JS와 같아야 하고 JS 폴백을 둔다 |
