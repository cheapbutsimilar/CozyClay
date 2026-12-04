# CozyClay2-Director 로드맵 (CozyClay 포크) — 하이브리드(JS/Three.js + Rust→WASM) 프리비즈 스튜디오

STATUS: 포크 초기 세팅(2026-11-30). 이 문서가 이 포크의 작업 기준선이며, `CLAUDE.md`(작업 규칙)는 **원본 그대로** 둔다.
이 문서는 규칙이 아니라 **제품 방향과 기능 스펙**을 담는다. 규칙이 충돌하면 `CLAUDE.md`가 우선한다.

| 항목 | 값 |
|---|---|
| 포크 | `github.com/cheapbutsimilar/CozyClay2-Director` (fork of `HaD0Yun/CozyClay`). 2026-11-30 저장소 이름을 `CozyClay`에서 바꿨다 |
| 프로젝트명 | **CozyClay2-Director**. 무엇을 바꿨고 무엇을 그대로 뒀는지는 `docs/fork/rebrand.md` |
| 기준 커밋 | `42f8f7d` — upstream `main`, v3.3.6 (2026-11-29) |
| 업스트림 | `HaD0Yun/CozyClay`, `main`, 2,751 commits, ★1.9k·포크 213 |
| 라이선스 | `AGPL-3.0-or-later`. `LICENSE`, `LICENSING.md`, `THIRD_PARTY_NOTICES.md`, `CLA.md`는 **수정·삭제하지 않는다** |
| 스택 | JavaScript 95.5%, Vite, Three.js r187, React Three Fiber, Node 22.19+ |
| 원칙 | 업스트림과 계속 합칠 수 있는 구조를 유지한다(포크는 영구 분기하지 않는다) |

> **AGPL 주의**: 이 포크를 서버에서 서비스(네트워크로 UI 제공)하면 AGPL §13에 따라 대응 소스를 제공해야 한다. 포크를 public으로 유지하면 기본은 충족된다. 배포물에 원저작자(Doyun / NomaDamas) 크레딧과 라이선스 고지를 유지한다.

---

## 0. 이 저장소에서 일하는 에이전트에게

1. `CLAUDE.md`의 규칙(브랜치, 이슈, PR, 테스트, 250줄 래칫, knip, 커밋 서명 금지)을 먼저 따른다.
2. 이 저장소는 **포크**다. PR은 `HaD0Yun/CozyClay`가 아니라 **이 포크의 `main`** 으로 연다. `upstream` 원격은 fetch 전용으로만 쓴다.
3. 작업은 아래 **A1~A9** 중 하나의 이슈 단위로 자른다. 한 PR이 두 축을 건드리면 쪼갠다.
4. 1번 구현 전에 §1(현재 구조)을 실제 코드로 확인한다. 이 문서의 "현재" 서술은 v3.3.6 기준이며, 코드와 다르면 코드가 사실이다.
5. 새 UI 문자열은 전부 `ko(en, koText, zhText)`를 통과시킨다(`src/locale.js`). 중국어는 `src/locale-zh.js` 사전에 키를 추가한다.
6. 애매하면 이 문서를 고치는 PR을 먼저 열고, 구현은 그 결정 뒤에 한다.

---

## 1. 지금 저장소에 있는 것 (v3.3.6 실측)

### 1.1 진입점과 스택

| 경로 | 하는 일 |
|---|---|
| `src/App.jsx` | 스튜디오 셸. 뷰포트·타임라인·패널·도메인 훅 배선 |
| `src/main.jsx`, `index.html`, `vite.config.js` | Vite 진입점, `/app/` 스튜디오 라우트 |
| `src/shell/` | 상단바(`TopBar.jsx`), 메뉴바(`MenuBar.jsx`), Export 메뉴 조각들(`AiReferenceMenuItem.jsx`, `ExportMoreItems.jsx`, `ExportAspectChoice.jsx`), 상태바 |
| `src/panels/` | 프로젝트·오브젝트·카메라 등 인스펙터 패널 |
| `src/domains/`, `src/store/`, `src/bus-*.js`, `src/command-bus.js` | 도메인 상태·undo·에이전트 명령 버스 |
| `src/studio-agent-*.js`, `bin/agent/` | 스튜디오 내 에이전트(모델 로그인/모션 작성자) 경로 |
| `mcp/` | MCP 서버(stdio + `--http 5183` Streamable HTTP), 31개 툴, 라이브 허브 `ws://127.0.0.1:5184` |
| `bin/` | `cozyclay.mjs`(CLI), `live-endpoint.mjs`, `mcp-runtime.mjs`, `agent/` |
| `native/pose-rs/` | Rust→WASM 크레이트(현재 `pose()` 본 편집 1종) |
| `test/` | 444개 항목, `node tools/run-tests.mjs` 매니페스트, `test/verify-*.mjs` 관례 |
| `tools/` | 빌드·린트·QA(`qa-browser.mjs`)·테스트 선택기(`select-tests.mjs`) |
| `docs/` | `studio-ui-ia.md`(UI IA 결정 기록), `v3-plan.md`(모션 컴파일러 설계), `agent-cli.md`, `motion-api-v3.1.md`, `privacy.md` |

### 1.2 모션

- 두 엔진: Studio 에이전트 기본 경로는 `motion` 도구 + `src/lowvis/`(결정적 엔진, 17관절), 레거시 정밀 경로는 `src/motion3/compiler/`(Mixamo X/Y-bot 65본, PCHIP 채널, IK, 손가락 프리셋). (`CLAUDE.md`, `docs/v3-plan.md`)
- `src/motion3/compiler/channels.js`: 채널별 PCHIP. **`step` 키를 이미 지원**한다("a step key holds the previous value right up to its frame"). → A5의 토대.
- `src/motion3/rigs/retarget.js`: 컴파일된 take를 캐릭터 원본 스켈레톤에 옮기는 리타게팅(바인드 오프셋·축 변환 포함). `src/motion3/rigs/templates/mixamo.json`에 Mixamo 본 템플릿.
- `src/poser/retarget.js`: 월드 포즈 → 본 트랜스폼 쓰기/읽기(순수 데이터).
- `src/character-import.js`, `src/scene-fbx.js`(`FBXLoader`로 **메시** 파싱), `src/imported-character.jsx`, `src/mesh-sniff.js`: 파일 가져오기 계열. **스켈레탈 애니메이션 클립 가져오기는 아직 없다.**
- `tools/motionbricks/bvh.mjs`: BVH 파서가 **도구 쪽에만** 있다. 앱에는 없다.

### 1.3 카메라

- `src/camera-move.js`: 순수 수학. `CAMERA_PRESETS`(현재 2종: `mocapLocomotion`, `mocapInteraction`), A/B 프레이밍 보간, `EASES`(easeInOut/linear/easeIn/easeOut), 기하로 무브 이름을 판정하는 로직. three.js를 import하지 않는 순수 모듈.
- `src/camera-block.js`, `camera-follow.js`, `camera-travel.js`, `camera-rail-*.js`, `use-shot-camera-tracks.js`, `shot-hand-framing.js`: 키·레일·팔로우·손 조작.
- `src/shot-lens.js`(`shotWithLens`), `src/shot.js`(`focalMmToFov`/`fovToFocalMm`, `shotAspectRatio`), `src/shot-guides.js`(가이드 모드 `off/thirds/golden/center/safe`, 정규화 0..100 좌표), `src/shot-prompt.js`(초점거리→`wide/normal/long` 렌즈 워드).
- `src/stage-startup-defaults.js`: `SHOT_ASPECT_PRESETS` = **16:9, 2.39:1, 9:16, 1:1, 4:3, 12:7, fal 480P** 이미 존재.
- `src/shell/ExportAspectChoice.jsx`: Export 메뉴에서 출력 비율 선택.

### 1.4 Export

- `src/shell/MenuBar.jsx` Export 메뉴: `mp4`, 뎁스 mp4, `depth + normal` 정지 패스, `Keyframe pack (zip)`, `AI video reference (zip)`, 스토리보드, OTIO 컷리스트. (Alt를 누르면 전체 포맷)
- `src/render-passes.js`: 컨디셔닝 플레이트 **depth·normal** 생성(같은 캡처 리그, 머티리얼 오버라이드 후 즉시 원복). `PASS_KINDS = ["depth","normal"]`.
- `src/keyframe-pack.js`: 샷 1개를 폴더로 묶은 ZIP(첫/끝 프레임, 모션 클립, 카메라 상태, 프롬프트, README).
- `src/ai-reference-export.js`: 블러/모자이크 레퍼런스 영상 + 프롬프트 ZIP.
- `src/export-workspace.js`, `src/export-attempt.js`, `src/zip-store.js`: Export 생명주기·ZIP.
- `src/otio.js`, `src/usd-camera.js`: 컷리스트·USD 카메라.

### 1.5 에이전트·MCP 연결

- `mcp/server.mjs` + `mcp/tool-handlers.mjs`(+ `mcp/shot-tools.mjs`, `mcp/shot-pack-tool.mjs`, `mcp/detail-tool.mjs`, `mcp/sheet-tool.mjs`): 33개 툴, 에디터 없이도 동작하는 인메모리 경로와 라이브 경로. 샷 툴 4개(#33)는 §6-21.
- `src/live-control.js`: 라이브 허브 포트 해석(`VITE_COZYCLAY_LIVE_PORT`, 기본 5184).
- `src/shell/TopBar.jsx`: MCP 상태 칩은 **숨겨져 있다**(#570에서 UI에서 제거, `data-live-workspace` 훅만 유지). 즉 사용자가 보는 연결 UI는 현재 없다.
- 포크에서 중요: npm 패키지 이름 `cozyclay`는 업스트림 소유다. 우리 포크에서는 `npx cozyclay` 가 **업스트림**을 받는다. 연결 안내는 `npx github:cheapbutsimilar/CozyClay2-Director mcp` 또는 로컬 경로를 써야 한다.

### 1.6 WASM

- `native/pose-rs/src/lib.rs`(377줄): `pose()`의 본 편집(팔꿈치/무릎 clamp, 서브트리 회전)을 JS와 **비트 단위로 동일하게** 옮긴 크레이트. `src/motion3/compiler/pose-wasm.js`가 로드.
- 빌드: `npm run build:pose-wasm` → `src/motion3/compiler/pose-rs.wasm` (**이 산출물은 커밋된다**). Rust `wasm32-unknown-unknown` 툴체인 필요.
- 규칙: wasm은 JS와 결과가 같아야 하고(비트 동일 또는 명시 허용 오차), 실패 시 JS로 폴백한다.

### 1.7 테스트·린트

- `npm test` = `npm run build` + `node tools/run-tests.mjs`. 단일: `node test/verify-<이름>.mjs`.
- `npm run lint` = knip + `tools/check-loc.mjs`(파일 250줄 래칫) + eslint 래칫. 기준선은 `tools/*-baseline.json`, **기준선을 올려 PR을 통과시키지 않는다**.
- PR CI는 변경 파일에 닿는 테스트만 고른다(`tools/select-tests.mjs`). `package*.json`, `vite.config.js`, `tools/run-tests*` 등을 건드리면 전체가 돈다.

---

## 2. 아키텍처 원칙 — 하이브리드 유지·강화

```
[UI / 3D 씬 / 타임라인 / Export]   JavaScript + Three.js + React + Vite   ← 유지. 즉시 반복 개발이 이 제품의 속도다.
            │  순수 데이터 계약(JSON, Float32Array, take/clip 스키마)
[수학·포즈·IK·리타게팅·프레임 연산]  Rust → WebAssembly (native/*-rs)      ← 확장. 핫패스만.
```

**경계 규칙**

1. **UI·렌더 경로는 JS에 둔다.** three.js 렌더링, React 상태, DOM, 캡처 리그를 Rust로 옮기지 않는다.
2. **수학 모듈은 three.js를 import하지 않는다.** Node에서 그대로 테스트되어야 한다(`camera-move.js`, `timeline-fps.js`가 이 규칙의 선례). 데이터는 평범한 객체/배열로 주고받는다.
3. **wasm 계약**: 입력/출력은 연속 배열(Float32Array 등)과 정수 핸들만. JS 래퍼(`*-wasm.js`)가 폴백과 버전 확인을 담당하고, 호출부는 wasm을 몰라야 한다.
4. **빌드 산출물은 커밋**(기존 `pose-rs.wasm` 관례). `npm run build:*` 스크립트를 같은 PR에 추가한다.
5. **성능 이득이 측정으로 증명된 것만** wasm으로 옮긴다. `tools/bench/`에 JS vs wasm 시간 비교를 남긴다.

**wasm 이관 후보(우선순위)**

| 순위 | 대상 | 근거 |
|---|---|---|
| 1 | 채널 PCHIP 샘플링·`sample-at` 프레임 평가 | 모든 재생/내보내기 프레임이 지나감 |
| 2 | 2본 IK·리타게팅 베이크 | 모캡 클립 전체 프레임 재계산 |
| 3 | BVH/FBX 클립 리샘플·트림·블렌딩 | A1에서 프레임 수천 개 단위 |
| 4 | 접촉·발 미끄러짐 측정(QA 수치) | 모캡 품질 판정 |

렌더(depth/normal 래스터)는 GPU 작업이므로 제외.

---

## 3. 기능 축 A1~A9

각 축은 **현재 / 만들 것 / 진입점 / 완료 기준** 순서다. 완료 기준은 테스트 파일명까지 정한다.

### A1. 모캡 임포트 & 리타게팅

**현재**: FBX 메시 가져오기만 있음(`scene-fbx.js`, `FBXLoader`). 리타게팅 인프라는 `motion3/rigs/retarget.js` + `poser/retarget.js` + `mixamo.json`. BVH 파서는 `tools/motionbricks/bvh.mjs`에만.

**만들 것**

- `src/mocap/` 신규 디렉터리(전부 three 비의존 순수 모듈 + 얇은 로더 어댑터):
  - `bvh.js` — `tools/motionbricks/bvh.mjs`를 앱 모듈로 승격(도구 쪽은 재노출만). 채널/프레임/rest 포즈 파싱, 단위·Y-up 정규화.
  - `fbx-anim.js` — `FBXLoader` 결과의 `animations`(AnimationClip)에서 본별 쿼터니언/위치 트랙 추출, `THREE.AnimationClip` → 내부 `MocapClip` 변환. `glb-anim.js` — `GLTFLoader`의 `animations` 동일 처리.
  - `mocap-clip.js` — 공통 스키마 `cozyclay.mocap.v1 { name, fps, frameCount, bones:[{name,parent,restQ,restP}], rot:Float32Array, hips:Float32Array, scale, upAxis }`.
  - `bone-map.js` — 휴리스틱 본 매핑(이름 정규화: `mixamorig:Hips`/`Hips`/`hip_01`, 좌우 접두사, 표준 휴머노이드 20개 코어 본) + **프리셋 JSON**(`mixamo`, `uthana`, `hunyuan-motion`, `quickmagic`, `plask`, `deepmotion`) + 사용자 저장 매핑.
  - `retarget-mocap.js` — `MocapClip` → X Bot 65본 take. 기존 `retargetPlan`/`retargetPose` 재사용, 스케일·rest 차이 보정.
  - `ground-snap.js` — 발바닥 본(ToeBase/ToeEnd)의 월드 Y를 지면에 클램프하는 루트 보정. 발 미끄러짐 수치(프레임당 접지점 이동 m) 리포트.
  - `trim-blend.js` — 클립 구간 트림, 두 클립 크로스페이드(가중치 블렌드), 루프 접합.
- 가져오기 UX: Content/Asset shelf 드래그앤드롭(`src/asset-drop.js`, `src/asset-shelf.js` 관례) → 클립 타일 → 캐릭터 트랙에 take로 설치. 진행률·실패 사유 표시(파일이 크면 파싱을 `requestIdleCallback`/워커로).
- 테스트 픽스처: `test/fixtures/mocap/`에 소형 BVH 1개(직접 생성), FBX 1개(애니메이션 포함 최소 리그), GLB 1개.

**진입점**: Asset shelf → Import motion, 캐릭터 Motion 패널 → "모캡 클립" 목록.

**완료 기준**: `test/verify-mocap-bvh.mjs`, `test/verify-mocap-retarget.mjs`, `test/verify-mocap-ground-snap.mjs` 통과. 골반 위치 오차 < 2cm, 발 미끄러짐 0.05 m/frame 이하(테스트 픽스처 기준). 브라우저 QA 스크린샷 PR 첨부.

**위험**: FBX 단위(cm)·업축(Z-up)·rest 포즈 차이, blendshape/face 트랙 혼입, 대용량 파일 파싱 블로킹. AI 모캡 서비스의 실제 본 네이밍은 문서가 아니라 **샘플 파일로** 검증한다(없으면 프리셋은 휴리스틱 + 수동 매핑으로 시작).

### A2. 시네마틱 카메라 프리셋

**현재**: `CAMERA_PRESETS` 2종(모캡용), A/B 보간·이징·무브 이름 판정은 이미 있다.

**만들 것**: `src/camera-presets-cinema.js`(순수) — 프리셋 정의 + `presetFramings(id, subject, filmback)`.

| 프리셋 | 파라미터 | 구현 요점 |
|---|---|---|
| 로우앵글 | 높이 0.5–0.9m, 상향 pitch, 24–35mm | 피사체 중심 위를 조준 |
| 하이앵글 | 높이 3–5m, 하향, 35mm | 상단 여백 확보 |
| 오버더숄더(OTS) | 앞 피사체 어깨 뒤 0.6–0.9m, 옆 0.35m, 50–85mm | 두 캐릭터 관계 필요 → `studio-relations.js`로 상대 위치·시선 축 계산 |
| 돌리 줌(버티고) | 거리 d(t)와 FOV(t) 역보정 | 피사체 화면 점유율 고정(오차 <3%), 카메라 키마다 FOV 커브 |
| 오빗 | 방위각 스윕(90/180/360°), 반경 고정 | 기존 `decompose` 좌표계 사용 |
| 핸드헬드 | 시드 고정 결정적 노이즈(회전 0.2–0.8°, 위치 1–3cm) | 재현 가능해야 Export가 같다 |
| 다이나믹 액션 패닝 | 빠른 팬/휩, 모션 블러 힌트 문자열 동봉 | 무브 이름 판정과 프롬프트에 반영 |

- 공통: 프리셋 적용 시 키 2개(A/B)와 이징을 자동 생성하고, 사용자가 이후 자유롭게 조정. FOV 커브는 `shotWithLens`와 같은 필름백 계산을 쓴다.
- UI: Shot Camera 카드 + 뷰포트 카메라 바에 프리셋 아이콘 그리드(현 `ViewportToolbar.jsx`의 프리셋 select 확장).

**완료 기준**: `test/verify-camera-presets.mjs`(프리셋별 프레이밍·점유율·시드 재현성), 돌리 줌 점유율 편차 <3% 테스트, 무브 이름 판정과 프리셋 이름 일치. 브라우저 QA 스크린샷.

### A3. MCP 원클릭 연결

**현재**: MCP 서버·라이브 허브는 완성, **연결 UI는 숨겨져 있다**.

**만들 것**: `src/panels/ConnectPanel.jsx`(+ Settings/Help 진입) — 클라이언트 탭과 복사 버튼.

| 클라이언트 | 복사할 명령 |
|---|---|
| Claude Code | `claude mcp add cozyclay -- npx -y github:cheapbutsimilar/CozyClay2-Director mcp` |
| Claude Desktop | `claude_desktop_config.json` 조각 |
| Codex | `codex mcp add cozyclay -- npx -y github:cheapbutsimilar/CozyClay2-Director mcp` |
| Cursor | `cursor://anysphere.cursor-deeplink/mcp/install?name=cozyclay&config=<base64>` |

- 상태 점검: 라이브 허브 연결 여부, 툴 개수, 서버 버전, 마지막 핸드셰이크 시각을 1회 조회(폴링 금지). 허브에 `GET /health`(JSON)를 추가하고 `src/live-control.js`에 조회 함수를 둔다.
- 연결 가이드: 스튜디오가 떠 있는 상태에서 "에이전트가 지금 이 창을 조작할 수 있음"을 문장으로 보여 주고, 끊김 시 원인(포트 점유, 허브 미기동, 에디터 없음)을 구분해 안내.
- **포크 사실 고지**: npm `cozyclay`는 업스트림이므로, `npx cozyclay mcp`를 쓰면 이 포크가 아니라 업스트림이 실행된다. UI 문구를 포크 경로로 고정한다.

**완료 기준**: `test/verify-connect-panel.mjs`(명령 문자열·딥링크 base64·상태 3분기), `test/verify-live-health.mjs`. 실제 Claude Code에서 `add` 후 `tools/list` 32개(#33 이전에는 27개) 확인 로그를 PR에 남긴다.

### A4. 시댄스 인풋 원클릭 Export (샷 팩)

**현재**: mp4·뎁스·노멀·키프레임 팩·AI 레퍼런스가 **각각** 있다. 한 번에 묶는 항목은 없다.

**만들 것**: `src/seedance-pack.js` + Export 메뉴 항목 `Seedance shot pack (zip)`.

```
<shot>/ 
  rgb/first.png, rgb/last.png
  rgb/clip.mp4            (샷 구간, 스텝 설정 반영)
  depth/0001.png …        (또는 depth.mp4)
  normal/0001.png …
  silhouette/0001.png …   (캐릭터·오브젝트만 흰색, 배경 검정 = 마스크)
  camera_prompt.txt       (A7 생성기 출력)
  shot.json               (카메라 키·렌즈·비율·프레임 범위·모델 타깃)
  README.md               (각 파일 용도, 모델별 권장 입력)
```

- 실루엣 패스: 머티리얼 오버라이드(무조건 흰색) + 배경 검정으로 `render-passes.js`와 같은 캡처 리그에서 뽑는다. `PASS_KINDS`에 `silhouette`를 추가하되 기존 호출부 계약은 유지.
- 용량: 패스 프레임 수 상한(기본 240프레임)·해상도 선택을 README와 `shot.json`에 기록. 초과 시 경고.

**완료 기준**: `test/verify-seedance-pack.mjs`(ZIP 엔트리 목록·이름·매니페스트), `test/verify-render-passes.mjs` 확장(실루엣 픽셀 검증). Export 1회로 전부 생성되는 브라우저 QA.

### A5. 콤마(1·2·3콤마) 스텝 프리뷰 & Export

**현재**: 타임라인은 24fps 고정(`timeline-fps.js`), 컴파일러 채널에 `step` 키 지원은 있으나 **재생/출력 단위의 스텝 모드는 없다**.

**만들 것**: `src/stepping.js`(순수).

```js
// 1콤마 = 매 프레임, 2콤마 = 2프레임 홀드(12fps), 3콤마 = 3프레임 홀드(8fps)
export const STEP_MODES = { "1": 1, "2": 2, "3": 3 };
export const steppedFrame = (f, hold) => Math.floor(f / hold) * hold;   // 포즈를 잡는 프레임
```

- 프리뷰: 재생 시 캐릭터/오브젝트 take 샘플 프레임을 `steppedFrame`으로 양자화. 카메라는 별도 토글(카메라까지 계단으로 할지) — 기본은 **캐릭터만**, 카메라는 연속(선택 시 카메라도 계단).
- 키 포즈 홀드: 컴파일러 `step` 채널과 같은 의미로, 키 포즈 사이를 계단 유지(보간 끔)하는 옵션.
- Export: `hold`배 프레임 복제로 굽는다. 2콤마 48프레임 → 24포즈. `mp4`·`depth mp4`·OTIO fps 일관성 유지(출력 fps는 24 그대로, 내용만 계단).
- UI: 타임라인 좌측 재생 바에 `1·2·3콤마` 세그먼트 토글 + 단축키(예: `Shift+1/2/3`), 상태 저장.

**완료 기준**: `test/verify-stepping.mjs`(프레임 매핑·복제·경계), `test/verify-otio.mjs` 유지, 샘플 샷 2콤마 mp4의 프레임 수·포즈 반복 검증.

### A6. 렌즈·비율 가이드 프리셋

**현재**: 비율 프리셋(16:9·2.39:1·9:16·1:1·4:3·12:7·fal480P)과 가이드(삼분할·황금분할·중앙·세이프)는 **이미 있다**. 없는 것은 **원클릭 렌즈 버튼**과 손이 닿는 위치의 UI.

**만들 것**

- `src/lens-presets.js`: `18mm 광각 액션`, `35mm 스탠다드`, `85mm 인물 망원`(+선택 `50mm`, `135mm`). 포컬 기준으로 필름백별 FOV를 계산해 `shotWithLens`로 현재 샷 전체(또는 키 1개)에 적용. 프리셋 이름·용도 툴팁.
- 비율: `SHOT_ASPECT_PRESETS` 키를 원클릭 세그먼트(16:9 / 2.39:1 / 9:16)로 노출하고, 크롭 시 가이드·Export·샷 프레임이 동시에 바뀌는지 확인.
- 가이드: 삼분할 토글을 뷰포트 바에 직접 노출(`shot-guides.js`의 `GUIDE_MODES` 재사용, 새 좌표계 발명 금지).

**완료 기준**: `test/verify-lens-presets.mjs`(렌즈→FOV→보고값 왕복), `test/verify-shot-guides.mjs` 확장(9:16·2.39:1에서 정규화 좌표 정확), 3개 비율 × 3개 렌즈 브라우저 QA.

### A7. 시댄스 카메라 프롬프트 자동 생성

**현재**: `shot-prompt.js`가 렌즈 워드를 만들고, `camera-move.js`·`ai-reference-export.js`가 카메라 세그먼트를 분류한다. **시댄스용 영문 프롬프트 문장 생성기는 없다.**

**만들 것**: `src/camera-prompt.js`(순수) — `describeCamera(shot, keys, filmback, subject)` → `{ text, json }`.

- 입력: 카메라 키(위치·yaw·pitch·fov), 렌즈, 샷 비율, 피사체 점유율, 이동 분류(정적/푸시인/풀아웃/팬/틸트/오빗/트래킹/핸드헬드/돌리줌).
- 출력 예: `low-angle medium shot, 35mm, slow push-in over 2.5s, subject fills 40% of frame height, slight handheld drift` + 같은 내용의 구조화 JSON(모델별 템플릿용).
- 규칙: **실제로 하지 않은 무브를 쓰지 않는다**(기존 "prompt claims push-in only when the camera actually pushes in" 원칙 계승). 숫자는 반올림 규칙을 고정(렌즈 1mm, 각도 1°, 초 0.1s).
- 배선: A4 샷 팩의 `camera_prompt.txt`, 기존 `AI video reference` README에도 같은 문장을 재사용.

**완료 기준**: `test/verify-camera-prompt.mjs` — 8개 무브 케이스 스냅샷(`정적/푸시인/풀아웃/팬/틸트/오빗/트래킹/돌리줌`), 금지어(하지 않은 무브) 미포함 검사, 한국어 UI에는 영어 프롬프트 그대로(모델 입력용) + 한국어 설명 병기.

### A8. 샷 레시피(`.json`) 저장/불러오기

**현재**: 프로젝트 저장/불러오기와 카메라 상태는 있으나, **샷 1개 단위 레시피** 개념은 없다.

**만들 것**: `src/shot-recipe.js`(순수) + 스키마 `cozyclay.recipe.v1`.

```jsonc
{
  "schema": "cozyclay.recipe.v1",
  "name": "로우앵글 푸시인 35mm",
  "camera": { "keys": [/* framing + lens */], "easing": "easeInOut", "lens": { "focalMm": 35 }, "aspect": "2.39:1", "guides": "thirds" },
  "lights": { "key": { /* 조명 세팅 */ } },
  "motion": { "kind": "clip-ref", "id": "mocap:walk-01", "hash": "…" },   // 1차는 참조. 없으면 카메라만 적용
  "prompts": { "camera": "…" },
  "presets": { "cameraPreset": "lowAngle" }
}
```

- 저장: Shot Camera 카드의 `Save recipe` → 파일 저장 + made shelf 타일 등록. 불러오기: `Apply recipe` (현재 샷에 덮어쓰기 / 새 샷으로 만들기 선택).
- 검증: 알 수 없는 필드는 보존(앞으로의 확장), 스키마 위반은 필드 경로와 함께 거부. 버전 마이그레이션 훅(`migrate(recipe)`).
- id 충돌: 다른 프로젝트에 적용할 때 캐릭터·오브젝트 id는 이름 기반 리매핑.

**완료 기준**: `test/verify-shot-recipe.mjs` — 왕복(직렬화→역직렬화→샷 비교 동등), 손상 파일 거부, 리매핑, 구버전 마이그레이션.

### A9. 2D 탑뷰 블로킹 뷰 & 컷 보드 (#35) — 1차 구현됨

**이전**: 평면도는 R3F 인셋(`planview.jsx`, 3D 렌더 루프 안, 카메라 1대, 부채꼴은 16:9 고정)과 에이전트용 다이어그램(`plan-diagram.js`)뿐이었다. 씬에 여러 카메라를 두고 오가는 개념은 타임라인 샷밖에 없었다.

**만든 것** (`src/blocking/`)

| 파일 | 하는 일 |
|---|---|
| `topview-math.js` (순수) | 월드↔2D 변환, 맞춤·이동·확대, 그리드 간격, 방위각, 풋프린트 |
| `camera-fov.js` (순수) | 수평/수직 FOV, 카메라 기저, 프러스텀 네 모서리의 평면 투영 부채꼴(yaw·pitch·roll·화면비 반영), 도달 거리, 바닥 풋프린트 |
| `blocking-model.js` (순수) | `stage.blocking = { cameras, notes }` 정규화, 컷 카메라·노트 CRUD, 렌즈 표시값, 뷰포트 배치 인자 |
| `cut-sequence.js` (순수) | 컷 카메라 → 타임라인 샷(`cutCameraId` 링크), 고정 샷 갱신 |
| `topview-scene.js` (순수) | 에디터 상태 → 탑뷰가 그리는 모델 |
| `TopView.jsx`, `topview-markers.jsx`, `NoteEditor.jsx` | SVG 탑뷰와 포인터 조작 |
| `CutBoard.jsx`, `BlockingLayer.jsx`, `BlockingMenuGroup.jsx`, `use-blocking.js`, `blocking-view-store.js` | 컷 보드, 패널, 표시(Show) 메뉴 항목, 명령 버스 접근, 뷰 상태 |

- **저장**: `stage.blocking`은 스테이지 봉투의 선택 필드다. `SCENES_VERSION`(5)과 `PROJECT_VERSION`(5)은 그대로이고, 필드가 없는 본문은 빈 보드로 읽고, 컷 카메라와 노트가 하나도 없으면 필드를 쓰지 않는다(기존 스테이지가 바이트 단위로 그대로 저장된다). 샷에는 선택 필드 `cutCameraId`만 더했다(`shot-authoring.js` v8 그대로).
- **명령**: `stage.setBlocking`(undo 도메인 `stage`, 드래그는 `run.begin` 트랜잭션 하나), `shot.layCuts`(UI 전용, 샷과 테이크 길이를 한 번에 써서 undo 한 번). 뷰포트 전환은 기존 `shot.placeCamera`를 쓴다.
- **보고 있는 컷 카메라의 편집은 undo 한 번**: 컷 카메라는 스테이지 문서, 뷰포트 카메라는 샷 문서에 있다. `stage.setBlocking`의 `viewport` 인자가 있으면 스테이지 도메인이 같은 트랜잭션 안에서 샷 카메라 배치를 중첩 기록한다(`domains/stage.js` `setBlocking`, `app-context.js`의 합성). 드래그·회전은 `run.begin` 트랜잭션의 매 업데이트가 `viewport`를 싣고, 카드의 렌즈 수정은 명령 한 번이다. 어느 쪽이든 히스토리 엔트리는 하나이고, 실행 취소·다시 실행 한 번에 마커와 뷰포트가 함께 움직인다. 보고 있지 않은 카메라의 드래그는 스테이지 엔트리 하나다. (§6-8의 레시피 undo는 이 방식으로 바꾸지 않았다.)
- **`stage.blocking`을 일반 set 경로에 넣지 않은 이유**: 씬 영수증의 readback은 경로 32개가 상한인데 스테이지 필드가 이미 32개다. 33번째를 넣으면 씬을 대상으로 하는 모든 명령의 영수증이 `INVALID_RECEIPT`가 된다. 그래서 요소 표에는 `readOnly`로 올리고 전용 액션 `stage.setBlocking`이 쓴다(`stage.set`은 이 필드를 받지 않는다).
- **분할 배치**: 패널은 스테이지 왼쪽 절반을 덮는 DOM이다. 에디터 뷰는 `viewport-visible-rect.js`가 남은 영역 가운데로 다시 맞추고, 샷 카메라 시점일 때는 `.vp-main`의 왼쪽 경계를 CSS로 옮긴다(`blocking.css`).
- **테스트**: `test/verify-blocking-topview.mjs`, `test/verify-blocking-fov.mjs`(three.js `PerspectiveCamera`와 대조), `test/verify-blocking-cuts.mjs`(CRUD, 전환, 시퀀스, 왕복, 구버전 픽스처), `test/bus/verify-blocking-commands.mjs`(실제 스테이지·샷 도메인, undo), `test/bus/verify-blocking-undo.mjs`(두 도메인을 한 앱에 올려 히스토리 엔트리 수를 센다), 브라우저 QA `test/qa-blocking-view-browser.mjs`.

**하지 않은 것 (다음 PR 후보)**

- 3D 뷰에 컷 카메라 기즈모가 없다. 3D에서 잡은 앵글은 카드의 "뷰에서"로 가져온다.
- 탑뷰는 배치 위치와 웨이포인트만 그린다. 플레이헤드 시점의 테이크 루트 이동, 카메라 레일, 키 라이트는 그리지 않는다.
- 컷 카메라의 높이·pitch·roll을 카드에서 숫자로 고치는 입력이 없다(초점 거리만 있다).
- 화면비와 센서는 씬 단위다. 카메라별 화면비는 없다.
- 컷 카메라를 직접 내보내는 Export 항목은 없다. 시퀀스에 넣은 뒤 기존 샷 Export를 쓴다. 평면도 이미지 내보내기도 없다.
- 분할 폭 조절, 좁은 화면(1000px 이하) 전용 배치, 단축키가 없다.
- MCP 툴은 추가하지 않았다. 에이전트는 `run_action`으로 `stage.setBlocking`을 부를 수 있다.
- 기존 R3F 인셋(`planview.jsx`)의 16:9 고정 부채꼴은 그대로다.
- README는 영어와 한국어만 고쳤다. 다른 언어 README와 중국어 스크린샷은 손대지 않았다.

### A10. 블록아웃 디테일 레벨 (#37) — 구현됨

씬 단위 토글 하나로 모든 인물을 Lv.1 매스 / Lv.2 로우 / Lv.3 디테일 사이에서 바꾼다. 배치, 블로킹, 컷 카메라, 샷 시퀀스는 건드리지 않는다.

| 파일 | 하는 일 |
|---|---|
| `src/blockout-detail.js` (순수) | 레벨 어휘와 라벨(en/ko/zh), `1 \| 2 \| 3 \| "lv2" \| "mass"…` 파싱, 저장 형태(`stageDetailLevel`), 레벨별 룩(`lookForLevel`)과 톤 |
| `src/blockout-figure.js` | lowvis 룩 한 개에 대한 머티리얼 패스: Lv.1은 회색 단일 머티리얼에 엣지 라인 제거, Lv.2는 단색. 루트에 붙는 표시(`detailMarks`) |
| `src/stage-characters.jsx`, `src/lowvis/studio/skin.jsx` | `Character`가 레벨로 `buildRigModel(model, look)`을 만들고, X Bot 위의 `LowvisSkin`도 같은 레벨을 따른다. 가져온 인물은 Lv.1/Lv.2에서 X Bot 리그의 대역 인물로 그리고 `ImportedCharacter`를 마운트하지 않는다(파일을 요청하지 않는다) |
| `src/shell/DetailLevelControl.jsx` | 뷰포트 툴바 버튼(`data-testid="detail-level-toggle"`)과 표시(Show) 메뉴 그룹 |
| `mcp/detail-tool.mjs` | MCP `set_detail_level`, `describe_scene`의 `detailLevel` 줄 |

- **저장**: `stage.detailLevel`은 `"mass" | "low"`만 저장한다. Lv.3이면 필드를 쓰지 않으므로 이전 파일과 Lv.3 씬은 바이트 단위로 같다. `createSceneStage`가 정규화하고 모르는 값은 버린다. 버전은 그대로다.
- **명령**: `stage.setDetailLevel { level }`(undo 도메인 `stage`, 레지스트리 126 → 127). 같은 레벨은 no-op으로 답한다. `stage.blocking`과 같은 이유로 일반 `stage.set` 경로에는 넣지 않았다(씬 영수증 readback 32개 상한). 영수증은 `summary`로 레벨을 알려 준다.
- **Lv.2의 윤곽선 끄기**: 잉크 패스와 툰 마감이 이미 쓰는 `userData.noInk`를 피규어 루트에 붙인다. 룩이 렌더마다 손 모양의 `visible`을 직접 켜고 끄기 때문에(skin-pose.js) 메시마다 붙이면 손만 다시 그려진다.
- **캡처와 Export**: `capture_frame`, 샷 팩, 영상 Export는 같은 뷰포트를 렌더하므로 씬의 현재 레벨로 나온다.
- **비활성 인물의 IK 키**: 레벨을 바꾸면 모든 인물의 리그가 다시 만들어지는데, 리그가 바뀔 때 IK 체인을 다시 묶는 것은 활성 인물뿐이었다. `poseMemberAtFrame`이 `src/motion/ik-rebind.js`의 `ikEvaluableOn`으로 상태를 현재 리그에 먼저 묶는다(`domains/motion.js`의 `project()`와 같은 바인딩). 키가 없는 인물과 IK가 안 되는 리그는 그대로다.
- **테스트**: `test/verify-blockout-detail.mjs`, `test/bus/verify-blockout-detail-commands.mjs`, `mcp/verify-detail-level.mjs`(메모리 경로와 실제 허브 경로), `test/qa-blockout-detail-browser.mjs`(리그 인물 하나와 가져온 인물 하나, 실제 브라우저).

**하지 않은 것 (다음 PR 후보)**

- 세트 프롭은 모든 레벨에서 그대로다(이슈의 범위 밖). Lv.1에서 프롭을 박스로 바꾸는 것은 후속 작업이다.
- 가져온 인물의 대역은 기본 포즈로 서 있고 사람 크기다. 파일 본의 테이크는 Lv.3에서만 재생된다(대역에는 그 본이 없다).
- 캡슐 프록시 인물은 모든 레벨에서 같다.
- Lv.2에서 인물은 윤곽선 프리패스에서 빠지므로, 인물 뒤 프롭의 윤곽선이 인물 위로 보일 수 있다. 고치려면 마감 셰이더에 마스크가 필요하다.
- 포즈 썸네일과 탑뷰는 레벨을 따르지 않는다.

---

### A11. 레퍼런스 에셋 시트 (#39) — 구현됨

인물과 프롭에 사용자의 레퍼런스 이미지(턴어라운드, 의상, 소품 디테일)와 스타일 메모를 붙이고, 샷이 쓰는 슬롯의 시트를 샷 팩에 매핑 표와 함께 넣는다. 그레이박스가 담지 못하는 "누구인지, 무슨 재질인지"를 생성 단계로 넘기는 3단계다.

| 파일 | 하는 일 |
|---|---|
| `src/reference-sheet.js` (순수) | 역할 어휘와 라벨(en/ko/zh), 태그 규칙(`[a-z0-9-]`, 32자, 슬롯 안에서 유일), 쓰기 전 검사(`sheetProblems`), 저장 정규화(`normalizeSheet`, 비면 필드 없음), 샷이 쓰는 슬롯(`shotSheetSlots`), 매핑 표와 파일 이름(`buildSheetRefs`), 디코더 없이 이미지 크기 읽기(`imageHeader`) |
| `src/commands/reference-sheet.js` | `cast.setReferenceSheet { characterId, sheet }`, `object.setReferenceSheet { objectId, sheet }` |
| `src/panels/ReferenceSheetPanel.jsx`, `src/panels/SheetBadge.jsx` | 세부 정보의 레퍼런스 시트 카드(파일 선택·드롭, 썸네일, 태그, 역할, 메모, 순서, 스타일 메모)와 아웃라이너 줄의 배지(`sheet-badge-<id>`) |
| `src/shell/sheet-pack-files.js` | 팩에 넣을 이미지를 에셋 저장소에서 읽어 긴 변 1024로 다시 인코딩(PNG 또는 WebP). 저장된 원본은 그대로다 |
| `src/shell/sheet-live.js` | 라이브 명령 `import_sheet_image`: data URL 이미지를 `importImageFile`로 저장하고 id를 답한다 |
| `mcp/sheet-tool.mjs` | MCP `set_reference_sheet`, `describe_scene`의 `sheet:` 표시, 메모리 모드의 에셋 레코드 |

- **저장**: `character.sheets`, `object.sheets`는 `{ images: [{ assetId, tag, role, note? }], styleNote? }`다. `assetId`는 에셋 저장소의 `img-<32 hex>`이고 씬 문서에는 바이트가 들어가지 않는다. 시트가 비면 필드를 쓰지 않으므로 이전 파일과 시트 없는 씬은 바이트 단위로 같다. `createCharacterEntry`와 `normalizeSceneObject`가 정규화한다. 버전은 그대로다. `character.identityImage`는 별개 필드로 남는다.
- **명령**: 두 액션 모두 시트 전체를 바꾸고 undo 한 단계다(레지스트리 127 → 129). 같은 시트는 no-op으로 답하고, `{ images: [], styleNote: null }`은 시트를 지운다. 두 요소 경로는 `stage.blocking`과 같은 이유로 일반 set에 `readOnly`다(씬 영수증 readback 32개 상한). 영수증 `summary`가 시트를 가진 슬롯 수를 알려 준다.
- **에셋 저장소**: 어떤 액션도 에셋을 지우지 않는다. `referencedAssetIds`가 시트의 id를 참조로 세므로 붙여 둔 이미지는 미사용 정리 대상이 되지 않고, 프로젝트 저장 때 함께 임베드된다. 저장소에 없는 id도 받아들인다(카드에 "없음"으로 표시).
- **샷 팩**: 샷이 쓰는 슬롯은 `shot.subjectIds`가 있으면 그 인물·프롭과 그 인물이 든 프롭, 없으면 보이는 인물과 프롭이다. 팩 끝에 `refs/<tag>.<ext>`, `refs/sheets.json`(`cozyclay.sheets.v1`), `refs/assemble.md`가 붙고 기존 항목의 이름과 순서는 그대로다. `manifest.json`에 `refs: { files, slots }`와 파일 목록이 들어간다. 없는 이미지는 건너뛰고 `manifest.warnings`에 `missing-reference`로 남긴다. 내보내기를 거절하지 않는다.
- **MCP**: `set_reference_sheet`(32 → 33개 툴). 에디터가 연결돼 있으면 위 액션을 실행하고 `dataUrl`은 에디터가 저장한다. 에디터가 없으면 메모리 씬에 쓰고 `dataUrl`은 `save_project`가 임베드하는 에셋 레코드로 둔다. `describe_scene`은 슬롯별 태그를, `export_shot_pack`은 `refs: { files, slots }`를 답한다.
- **테스트**: `test/verify-reference-sheet.mjs`, `test/bus/verify-sheet-commands.mjs`, `test/verify-seedance-pack-refs.mjs`, `mcp/verify-reference-sheet.mjs`(메모리 경로와 실제 허브 경로), `test/qa-reference-sheet-browser.mjs`(실제 브라우저: 카드, 배지, 새로고침, undo, 내보낸 팩의 `refs/`).

**하지 않은 것 (다음 PR 후보)**

- 태그는 슬롯 안에서만 유일하다. 한 샷의 두 슬롯이 같은 태그를 쓰면 팩에서 뒤쪽 파일에 번호를 붙이고 경고를 남긴다. 씬 전체에서 유일하게 강제하지는 않는다.
- `subjectIds`가 없는 샷은 보이는 프롭을 모두 쓴다. 카메라 시야로 걸러 내지는 않는다.
- 카드에는 자르기·매트 도구와 에셋 선반에서 고르는 버튼이 없다(파일 선택과 드롭만 있다).
- 에셋 저장소 관리 화면은 시트 이미지를 "사용 중" 목록에 세지 않는다(미사용 목록에는 나오지 않고 삭제도 막힌다).
- Studio 에이전트의 레퍼런스 목록과 `capture_framing_png`의 `references`는 그대로다. 시트 이미지를 거기에 싣지 않는다.
- 에디터가 연결된 상태의 `save_project`는 이전처럼 에셋 바이트를 싣지 않는다(바이트는 브라우저 저장소에 있다). 이미지까지 담으려면 Studio에서 저장한다.
- README는 영어와 한국어만 고쳤다.

## 4. 마일스톤과 PR 순서 (제안)

| 마일스톤 | 내용 | 이유 |
|---|---|---|
| **M0** | 포크 정비: 이 문서, `README` 포크 표기, `upstream` 원격(fetch 전용), 버전 `3.3.6-fork.0`, GitHub Pages 워크플로 정리 | 기준선 고정 |
| **M1** | A8 샷 레시피 → A6 렌즈/비율 | 작고 독립적. 카메라·샷 구조를 먼저 손에 익힌다 |
| **M2** | A5 콤마 스텝 프리뷰/Export | 사쿠가 리듬의 핵심, 순수 모듈이라 테스트 쉬움 |
| **M3** | A2 시네마틱 카메라 프리셋 | A7 프롬프트의 입력을 풍부하게 |
| **M4** | A7 카메라 프롬프트 → A4 시댄스 샷 팩 | Export 한 방 경험 완성 |
| **M5** | A1 모캡 임포트·리타게팅 | 가장 큰 작업. M1~M4의 take/샷 구조가 안정된 뒤 |
| **M6** | A3 MCP 원클릭 연결 | 독립적, 언제든 가능(작업 분산용) |
| **M7** | WASM 가속(PCHIP→IK/리타겟→모캡) | M5의 모캡 파이프라인이 실제 병목을 드러낸 뒤 측정 기반으로 |

각 마일스톤은 **이슈 1개 = PR 1개**로 쪼개고, PR 본문에 (1) 무엇이 바뀌었나 (2) 테스트 (3) 브라우저 QA 증거 (4) 포크 사실에 비추어 업스트림과 충돌할 부분을 적는다.

---

## 5. 완료 정의 (Definition of Done)

- [ ] `node tools/run-tests.mjs` 통과, 새 동작에는 `test/verify-*.mjs` 존재
- [ ] `npm run lint` 통과(250줄 래칫·knip·eslint, 기준선 상향 금지)
- [ ] UI 문자열 `ko()` 경유, 중국어 키 추가
- [ ] UI 변경은 브라우저 QA 스크린샷 PR 첨부
- [ ] 새 wasm은 `npm run build:*` 재현 + 산출물 커밋 + JS 폴백
- [ ] `LICENSE`·`LICENSING.md`·`THIRD_PARTY_NOTICES*`·저작자 크레딧 무변경
- [ ] 커밋 메시지에 도구 서명 금지

---

## 6. 미결정 (구현 전에 사람이 정할 것)

1. **시댄스 실제 인풋 스펙**: Seedance 2.5가 받는 패스 조합·해상도·프레임 상한·프롬프트 문법. 현재 `seedance-camera-control/index.html`, `greybox-to-video/index.html` 가이드 기준으로만 설계했다.
2. **AI 모캡 서비스 실물 샘플**: Uthana/Hunyuan Motion/QuickMagic/Plask/DeepMotion의 실제 익스포트 본 네이밍·포맷. 샘플 파일 없이는 프리셋이 휴리스틱이다.
3. **모캡 클립 보관 위치**: 프로젝트에 임베드(용량 큼) vs 참조(깨짐 위험). A8과 같은 결정이 필요.
4. **업스트림 동기화 주기**: 주 1회 `git fetch upstream && git merge upstream/main`인지, 릴리스(v3.x) 단위인지. 포크가 무거워지면 병합 비용이 급증한다.
5. **npm 배포 여부**: 포크를 npm에 올릴지(이름 충돌 회피: `@cheapbutsimilar/cozyclay`), 아니면 GitHub 경로·로컬 클론만 쓸지.

### 6.1 코드를 확인하며 추가한 항목 (2026-11-30, `docs/fork/plan.md`)

6. **망원 렌즈와 FOV 14° 하한**: 에디터 렌즈 범위는 수직 FOV 14–90°다(`domains/shots.js`, `shot.setLens`). 풀프레임 16:9에서 85mm는 13.6°라 범위에 들어가지 않는다. 이 조합의 최대는 약 82mm이고, 2.39:1에서는 약 61mm다. 9:16이나 65mm 센서에서는 85mm가 들어간다. 정할 것: 포크에서 하한을 낮출지, 아니면 A6처럼 도달할 수 없는 프리셋을 이유와 함께 비활성으로 둘지. 하한을 낮추면 업스트림 코드와 스키마를 바꿔야 하고, 프리뷰와 Export의 정밀도도 확인해야 한다. 풀리는 조건: 오너의 선택, 그리고 하한을 낮췄을 때 `verify-lens-scrub`와 `verify-object-gizmo`에 미치는 영향 확인.
   - 결정(2026-11-30): 하한은 낮추지 않는다. A6 프리셋은 **에디터 범위 끝으로 클램프해서 적용**하고, 실제 적용값을 함께 보인다(풀프레임 16:9: 85mm → 82mm, 2.39:1: 85mm → 61mm, 9:16: 85mm 그대로). 이 값은 `test/verify-lens-presets.mjs`로 고정한다.
7. **뷰포트 바 노출과 R6 예산**: Camera 모드 컨트롤 예산은 39개이고 남는 여유가 없다. A6 버튼 7개를 뷰포트 바에 두면 예산을 넘는다. 1차에서는 카메라를 선택했을 때만 보이는 Details 카드에 둔다. 정할 것: 포크에서 예산을 올릴지, 아니면 기존 렌즈·비율 메뉴 안에 프리셋 섹션을 둘지(이 경우 2클릭).
8. **레시피 적용의 undo 단위**: 샷 도메인(`shot.replace`)과 스테이지 도메인(`stage.set`)은 undo 기록이 따로 있다. 그래서 레시피를 한 번 적용하면 실행 취소가 2단계로 나뉜다. 정할 것: 그대로 둘지, 아니면 두 도메인을 묶는 배치 트랜잭션을 만들지(업스트림 `command-bus` 변경 필요).
9. **레시피 보관 방식**: 1차에서는 파일 저장과 불러오기만 한다. Content shelf 타일 등록과 모션 임베드(§6-3)는 보류한다.
10. **M0 포크 표기**: README의 포크 표기와 `3.3.6-fork.0` 버전 표기는 업스트림을 병합할 때마다 충돌하는 파일을 건드린다. 정할 것: `README.fork.md` 같은 새 파일로 대신할지.
11. **이슈 트래커** — 해결: **Issues 켜짐(2026-11-30)**. PR #1(A8·M0)은 Issues가 꺼져 있던 때라 이슈 없이 축 id로 열었다. A6(#2)부터는 `CLAUDE.md` 규칙대로 이슈를 먼저 만들고 PR 제목에 `(#n)`을 단다.
12. **핸드헬드 노이즈를 넣는 위치**(A2): 노이즈를 카메라 키에 구울지, 샘플 시점(`sample-at.js`)에 얹을지 정해야 한다. 키에 구우면 편집할 수 있지만 키가 많아진다. 샘플 시점에 얹으면 키는 깔끔하지만 A7 판정기가 노이즈를 따로 알아야 한다. 어느 쪽이든 같은 시드면 같은 프레임이 나오는 Export 결정성은 지켜야 한다.
   - 결정(2026-11-30, A2 #8): **샘플 시점**에 얹는다. 샷 카메라 블록이 `camera.handheld { seed, rotDeg, posM }`를 가지고, `sample-at.js`와 뷰포트 `ShotRig`가 프레임마다 시드 고정 드리프트(`camera-handheld.js`, 채널마다 0.25–1.2 Hz 사인 3개)를 더한다. 키는 깨끗하게 남고 classifyMove도 오판하지 않는다. A7 프롬프트는 블록을 읽어 핸드헬드라고 쓴다. 같은 샷을 두 번 내보내면 프레임이 같다(코덱 잡음 수준의 차이만 있다).
13. **시댄스 컨디셔닝 입력을 확인하는 방법**(§6-1 보충): Seedance가 depth·normal·마스크를 컨디셔닝 입력으로 받는지는 확인되지 않았다. `ai-reference-prompt.js`에 기록된 Seedance 2.5 실험은 레퍼런스 이미지·영상·텍스트만 썼다. 풀리는 조건: 공식 API 문서의 입력 필드 목록을 확인하거나, 패스 하나를 넣은 실호출과 넣지 않은 실호출을 1회씩 비교한다. 받지 않는다면 A4의 패스는 ControlNet 계열 같은 다른 도구용 동봉물이라고 README에 명시한다.
14. **AI 모캡 본 네이밍을 확인하는 방법**(§6-2 보충): Uthana, Hunyuan Motion, QuickMagic, Plask, DeepMotion에서 FBX/BVH/GLB 익스포트 샘플을 하나씩 받아 `test/fixtures/mocap/`에 넣으면, 프리셋이 휴리스틱에서 검증된 표로 바뀐다. 라이선스 때문에 재배포할 수 없는 샘플이면 본 이름 목록만 추출해 커밋한다.
15. **시댄스 2.5 카메라 프롬프트의 "문법"**(A7): `seedance-camera-control/index.html`은 형식 문법을 정의하지 않는다. 이 문서가 말하는 규칙은 세 가지다. 카메라 단어는 넛지일 뿐 사양이 아니다. 레퍼런스 클립을 붙였다면 카메라를 글로 다시 쓰지 않는다. 생성 1회는 샷 1개이고 3–5초가 좋다. 그래서 A7은 두 프롬프트를 만든다. "텍스트만" 프롬프트는 `ai-reference-prompt.js`가 2026-11 Seedance 2.5 실험에서 쓴 어순과 숫자 표기("one continuous move: …", 렌즈 mm, 초)를 따른다. "레퍼런스 클립" 프롬프트는 카메라를 설명하지 않는다. 풀리는 조건: 같은 샷을 두 모드로 각각 실생성해 카메라 일치율을 비교하고, 문구는 그 결과로 고친다.
16. **스텝 모드의 저장 위치와 범위**(A5): 1차에서는 스텝 모드(1·2·3콤마, 키 포즈 홀드)를 브라우저별 뷰어 설정(`localStorage` `cozyclay.stepping.v1`)으로 저장한다. 그래서 같은 프로젝트라도 다른 브라우저에서 내보내면 리듬이 다를 수 있다. 계단이 되는 것은 캐릭터의 테이크와 그 위치(take root)뿐이다. 카메라, 이동 경로를 탄 소품, 테이크 없이 키로 놓은 배치는 연속으로 남는다. 정할 것: ① 모드를 장면 문서(`stage`)에 저장할지(업스트림 스키마 변경) ② 카메라 계단 옵션 ③ 단축키(`Shift+1/2/3`은 모드 키 1–5와 겹치지 않는지 확인 필요) ④ 키 포즈 자동 판정(속도 국소 최소)을 사람이 고칠 수 있게 할지. Optical-flow 기반 콤마 자동 태깅은 다음 단계로 보류했다.
17. **하이앵글 높이**(A2): ROADMAP §3 A2는 하이앵글을 3–5 m로 적었지만, `shot.js`는 렌즈 높이가 2.5 m 이상이면 "overhead"(버즈아이)라고 부른다. 그러면 "프리셋 이름 = 무브 판정"이라는 완료 기준이 깨진다. 그래서 프리셋은 2.4 m("high angle")를 쓴다. 정할 것: 3 m 이상의 하이앵글을 별도 "오버헤드" 프리셋으로 둘지.
18. **A4 샷 팩의 남은 범위**(#10): 1차 팩은 RGB/뎁스/노멀 mp4, 첫/끝 PNG, 카메라 프롬프트(.txt/.json), 샷 레시피, camera.json, manifest, README를 ZIP 하나에 담는다. ROADMAP §3 A4에 있던 **실루엣/마스크 패스**(`PASS_KINDS`에 `silhouette` 추가)와 **ZIP을 풀지 않은 폴더로 저장**(내보내기 폴더가 지정됐을 때 하위 폴더에 파일을 바로 씀)은 다음 PR로 미뤘다. 정할 것: 마스크를 캐릭터만 담을지, 오브젝트까지 담을지. 프레임 PNG 시퀀스(`depth/0001.png …`)가 필요한지(지금은 mp4).
19. **A1 모캡 임포트의 남은 범위**(#12): 1차는 **BVH 한 형식**만 받는다. Motion 모드 캐릭터 Details의 "모캡 가져오기 (.bvh)" 카드에서 파일을 고르면, `src/mocap/`(파서·본 매핑·리타겟·지면 스냅, 전부 three 비의존)이 X Bot / Y Bot take로 바꾸고 `motion.v4.install`로 설치한다. 트림(원본 프레임 구간)과 지면 스냅 토글이 있다. 보류한 것: FBX/GLB 애니메이션(`fbx-anim.js`, `glb-anim.js`)과 그 픽스처, 서비스별 프리셋(`uthana` 등, §6-14의 실제 샘플이 있어야 검증할 수 있다), 사용자 저장 매핑, `mocap-clip.js` 공통 스키마(지금은 BVH가 바로 take가 된다), 블렌드·루프(`trim-blend.js`), Asset shelf 드래그앤드롭과 클립 타일, 워커 파싱, 발 고정 IK(지금은 미끄러짐을 측정만 한다). 지면 스냅은 클립 전체를 한 번만 올리고 내린다(점프가 점프로 남게 하려고). 풀리는 조건: FBX 샘플과 서비스 샘플이 생기면 다음 PR에서 `MocapClip`을 도입하고, 이 BVH 경로를 그 위로 옮긴다.
20. **A1 모캡 2차: .fbx / .glb**(#15): §6-19의 "FBX/GLB 애니메이션"을 받았다. 같은 카드("모캡 가져오기 (.bvh .fbx .glb)")에서 파일을 고르거나 끌어놓는다.
    - **경로**: `src/mocap/anim-file.js`가 three의 `FBXLoader` / `GLTFLoader`를 동적 import로 불러온다. 패널도 이 모듈을 동적 import한다. 클립을 `AnimationMixer`로 24 fps에서 월드 공간으로 샘플한다. 그 결과를 `anim-skeleton.js`(순수)가 **`parseBvh`와 같은 모양**으로 바꾼다. rest는 항등 월드 회전이고, 프레임 값은 rest 이후의 회전이다.
    - 그래서 `guessPreset`·`retargetBvh`·`groundSnap`·`mocapTake`·`motion.v4.install`은 바뀌지 않는다. 바뀐 곳은 두 군데뿐이다. `mocapTake`가 텍스트 대신 이 모양도 받고, `bone-map.js`가 `mixamorig1:`처럼 숫자가 붙은 접두와 콜론이 빠진 `mixamorigHips`를 읽는다.
    - **§6-19와 다르게 간 점**: `MocapClip` 공통 스키마 파일은 만들지 않았다. BVH 모양을 중간 표현으로 쓰면 이미 검증된 리타겟을 그대로 쓸 수 있다. 픽스처 테스트에서 FBX·GLB 테이크는 같은 걷기를 담은 BVH 테이크와 골반 0.0004 cm, 뼈 0.04° 안에서 같다. 스키마 파일은 블렌드·트림이 여러 형식의 클립을 섞어야 할 때 둔다.
    - **기본값은 BVH와 같다**:
      - 단위(cm/m)와 정면(±Z)은 `retargetBvh`의 엉덩이 높이 비율과 정면 맞춤이 처리한다.
      - Z-up FBX는 FBXLoader가 장면을 돌려 주고, 월드 공간 샘플이 그것을 포함한다.
      - 루트 모션은 첫 프레임 기준으로 유지한다.
      - rest는 클립을 재생하기 전 노드 자세(FBX Lcl+PreRotation, glTF TRS)다.
      - 클립이 여럿이면 카드에서 고른다.
    - **보류**: §6-14 서비스 프리셋(서비스 FBX/GLB도 `heuristic`으로 간다), 비루트 관절의 스케일 애니메이션(무시한다), 워커 파싱, 블렌드·루프, 발 IK.
21. **MCP로 "한 문장 → 샷 팩"**(#33): 샷 팩(A4)·시네마틱 프리셋(A2)·스텝(A5)은 스튜디오 UI에서만 닿았다(`shot.replace`는 ui-only, 스텝은 스토어). 에이전트가 닿는 문을 네 개 냈다. MCP 툴은 `apply_camera_preset`, `add_shot`, `plan_sequence`, `export_shot_pack`이고(27 → 31개), 에디터 명령은 `shot.applyPreset`, `shot.add`, `shot.planSequence`, `view.setStepMode`다(120 → 124개).
    - **한 구현**: 샷 배치와 프리셋 적용은 `src/shot-sequence.js`(순수) 하나다. 에디터 명령(`src/commands/shot-sequence.js`)과 MCP 메모리 모드(`mcp/shot-tools.mjs`)가 같은 함수를 부른다. 프리셋 자체는 카드가 쓰는 `cinemaPresetPlan` 그대로다. 카드(`CinemaPresetsPanel.jsx`)는 건드리지 않았다.
    - **`plan_sequence`의 뜻**: 0프레임부터 빈틈없이 다시 깐다. 이름(또는 id)이 같은 기존 샷은 지우지 않고 새 구간으로 옮기며, 카메라 키는 샷 안의 비율 위치를 유지한다(오빗이 여전히 샷 전체에 걸친다). 레일 샷의 클립 범위(`camera.railFollow`, 샷 첫 프레임 기준)도 같은 비율로 옮긴다. 그대로 두면 늘어난 뒷부분에 레일이 없다. 녹화된 조준 테이크(`aimTake`)는 프레임 단위라 그대로 둔다. 목록에 없는 샷은 지운다. 타임라인 길이는 시퀀스 길이가 된다.
    - **샷 없는 타임라인의 프리셋**: `apply_camera_preset`은 프리셋을 실을 2초 샷을 먼저 만든다. "프리셋 → 샷 추가" 순서와 "샷 추가 → 프리셋" 순서가 둘 다 된다.
    - **렌더는 에디터만 한다**: `export_shot_pack`은 `capture_frame`과 같은 라이브 허브 길로 에디터에 샷마다 `export_shot_pack` 명령(LIVE-PROTOCOL.md)을 보내고, base64로 받은 ZIP을 검사한 뒤 프로젝트 루트 아래에 쓴다. `out_dir`은 폴더를 만들기 전에, 이미 있는 조상 경로를 `realpath`로 풀어 루트 안인지 본다. 루트 밖을 가리키는 링크는 아무것도 만들지 않고 거부한다. 에디터가 없으면 빈 팩을 쓰지 않고 이유를 말한다. Export 메뉴 항목은 같은 `renderSeedancePack`을 부르고 동작은 그대로다.
    - **정할 것**: ① 스텝은 여전히 브라우저별 뷰어 설정(§6-16)이라 메모리 모드에서 저장되지 않는다. `plan_sequence { step }`은 에디터가 있을 때만 적용되고, 없으면 `export_shot_pack { step }`으로 넘기라고 답한다. ② 샷 하나는 영상 내보내기 세 번쯤 걸려서 허브 상한 300초에 묶인다. 긴 샷은 실패로 보고된다(3–5초 샷 권장). ③ 팩 한 개가 WebSocket 프레임 하나(기본 100 MiB)로 온다. 그보다 크면 조각 전송이 필요하다.

---

## 7. 업스트림 동기화 규칙

```sh
git remote add upstream https://github.com/HaD0Yun/CozyClay.git   # fetch 전용
git remote set-url --push upstream DISABLED
git fetch upstream main && git merge upstream/main               # 포크 main에서
```

- 충돌이 잦은 파일(`CLAUDE.md`, `README*.md`, `package.json`)은 **우리 쪽 수정을 최소화**한다. 포크 고유 문서는 새 파일(`ROADMAP_FORK.md`, `docs/fork/*`)로 둔다.
- 업스트림 코드를 고칠 때는 "업스트림에도 쓸 만한 일반화"인지 먼저 판단한다. 그렇다면 우리 포크에만 넣지 말고 이슈에 표시해 둔다(추후 업스트림 PR 후보).
