<h1 align="center">CozyClay2-Director</h1>

<p align="center">
  <a href="README.md">English</a> ·
  <b>한국어</b> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <b>영상 생성에 돈을 쓰기 전에, 샷부터 디렉팅하세요.</b><br>
  <em>AI 영상을 위한 브라우저 프리비즈: 장면을 블로킹하고, 모캡을 불러오고, 카메라를 잡은 뒤, 모델이 따라올 수 있는 샷 팩을 넘깁니다.</em>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
  <img alt="Node 22.19+" src="https://img.shields.io/badge/node-22.19%2B-brightgreen">
  <a href="https://github.com/HaD0Yun/CozyClay"><img alt="Fork of CozyClay" src="https://img.shields.io/badge/fork%20of-CozyClay-8a6d3b"></a>
</p>

<p align="center">
  <img src="docs/media/director/action.gif" alt="X Bot 액션 프리비즈 몽타주. 샷 카메라 컷 11개로 두 손 벽 넘기, 낮은 봉 아래 슬라이딩, 어깨 구르기, 블록 위 콩 볼트, 앞공중돌기 후 격투 자세까지 이어진다" width="1100">
</p>
<p align="center"><sub>액션 다섯 비트를 샷 카메라로 잘라 이은 몽타주: 벽 넘기, 봉 아래 슬라이딩, 어깨 구르기, 콩 볼트, 앞공중돌기 후 격투 자세. 비트마다 스튜디오에서 컴파일한 모션 스펙(QA 통과)이고, 로우 앵글과 휩 팬을 섞은 카메라 컷 11개로 봅니다. 스펙과 카메라: <a href="docs/media/director/action/"><code>docs/media/director/action/</code></a>.</sub></p>

<p align="center">
  <img src="docs/media/director/hero.ko.gif" alt="X Bot에 넣은 BVH 걷기 테이크를 2.39:1 샷 카메라로 보는 화면. 오빗 프리셋이 인물 주위를 돌고, 시네마틱 프리셋 카드와 타임라인이 함께 보인다" width="1000">
</p>
<p align="center"><sub>80프레임 BVH 모캡 테이크를 X Bot에 넣고 샷 카메라로 본 화면. 오빗 프리셋이 2.39:1 샷에서 인물 주위를 180° 돌고, 테이크·카메라 키 3개·키를 쓴 프리셋이 한 화면에 있습니다.</sub></p>

CozyClay2-Director는 [CozyClay](https://github.com/HaD0Yun/CozyClay)(Doyun, NomaDamas)의 포크입니다. CozyClay 스튜디오를
그대로 두고, "장면 블로킹이 끝났다"와 "AI 영상 모델이 렌더한다" 사이에 감독에게 필요한 도구를 더했습니다. 바꾸기 싼
3D에서 샷을 한 번 정하고, 모델이 그 샷을 따라오는 데 필요한 것을 내보냅니다.

```mermaid
flowchart LR
  A["배치<br/>세트 + 인물"] --> B["모션<br/>BVH 모캡 · 에이전트"] --> C["카메라<br/>시네마틱 프리셋 · 렌즈"] --> D["디렉팅<br/>콤마 스텝 · 카메라 프롬프트 · 레시피"] --> E["시댄스 샷 팩<br/>ZIP 하나"] --> F["AI 영상 모델"]
```

<p align="center">
  <img src="docs/media/director/studio-ui.ko.gif" alt="스튜디오 창 전체를 한 번에 훑는 화면. 카메라에 로우앵글과 오빗 프리셋을 차례로 적용해 샷 시점으로 보고, 재생 헤드를 끌어 모캡 테이크를 훑고, Alt 드래그로 샷 카메라를 돌리고, 셰이딩·표시 메뉴에서 툰 룩과 고스트를 바꾸고, 파일 › 내보내기 › 시댄스 샷 팩으로 RGB·뎁스·노멀 클립을 ZIP 하나로 렌더한다" width="1100">
</p>
<p align="center"><sub>같은 흐름을 스튜디오에서 한 번에: 테이크 스크럽, 카메라 프리셋 적용과 샷 시점, 시점 궤도 회전, 룩 전환, 시댄스 샷 팩 내보내기. 커서와 함께 실시간으로 녹화했고, 내보내기 구간은 타임랩스입니다.</sub></p>

## 한 샷, 네 가지 출력

<p align="center">
  <img src="docs/media/director/pass-strip.ko.png" alt="같은 프레임을 RGB, 뎁스, 노멀 패스와 시댄스 2.5 카메라 프롬프트로 나란히 놓고, 샷 팩에 들어가는 파일 목록을 함께 보여 주는 그림" width="1000">
</p>

샷 카메라로 잡은 같은 프레임을 네 가지로 내보냅니다. 뷰티 패스는 프리비즈 그 자체이고, 뎁스·노멀 패스는 영상 모델이
형상을 읽는 입력이며, 카메라 프롬프트는 그 무브를 글로 쓴 것입니다. **파일 › 내보내기 › 시댄스 샷 팩 (zip)** 은
플레이헤드 아래 샷의 네 가지를 ZIP 하나로 묶고, 첫·끝 프레임과 샷 레시피, 각 파일의 쓰임을 적은 매니페스트를 함께 넣습니다.

<p align="center">
  <img src="docs/media/director/export-menu.ko.png" alt="파일 › 내보내기를 연 화면. 비율 선택과 함께 시댄스 샷 팩 (zip) 항목이 보인다" width="900">
</p>

## 이 포크가 더한 것

| | 기능 | 위치 |
|---|---|---|
| 🎞️ | **시댄스 샷 팩(ZIP).** 플레이헤드 아래 샷을 ZIP 하나로 내보냅니다. 같은 프레임의 RGB·뎁스·노멀 mp4, 첫·끝 PNG, 카메라 프롬프트(.txt, .json), 샷 레시피, `camera.json`, 매니페스트와 사용법 README가 들어갑니다. | 파일 › 내보내기 › 시댄스 샷 팩 (zip) |
| 🗣️ | **시댄스 카메라 프롬프트.** 샷의 실제 카메라 무브, 렌즈, 비율, 길이를 Seedance 2.5 프롬프트로 씁니다. "텍스트만" 모드와, 카메라를 글로 반복하지 않는 "레퍼런스 클립" 모드가 있습니다. 복사, .txt 저장, 모든 샷 한 번에 내보내기를 지원합니다. | 카메라 › 세부 정보 › 카메라 프롬프트, 파일 › 내보내기 › 카메라 프롬프트 (txt) |
| 🎥 | **시네마틱 카메라 프리셋 7종.** 로우앵글, 하이앵글, 오버더숄더, 돌리 줌, 오빗, 핸드헬드, 다이나믹 액션 패닝. 프리셋은 샷의 카메라 키를 씁니다(실행 취소 한 번). 핸드헬드는 시드로 고정한 흔들림이라 같은 샷은 언제 내보내도 같은 프레임이 나옵니다. | 카메라 › 세부 정보 › 시네마틱 프리셋 |
| ⏱️ | **1·2·3콤마 스텝.** 1콤마·2콤마·3콤마(초당 24·12·8포즈) 또는 키 포즈 홀드로 미리 보고 내보냅니다. 손 애니메이션 같은 리듬이 나오고, mp4와 샷 팩 내보내기도 이 리듬을 따릅니다. | 타임라인 재생 컨트롤, 프레임 숫자 옆 |
| 📄 | **샷 레시피(.json).** 샷의 카메라 무브, 렌즈, 프레임, 조명을 파일 하나(`cozyclay.recipe.v1`)로 저장하고, 다른 샷이나 새 샷에 적용합니다. 잘못된 파일은 이유와 함께 거절합니다. | 카메라 › 세부 정보 › 샷 레시피 |
| 🕺 | **모캡 가져오기 (BVH, FBX, GLB).** `.bvh`, `.fbx`, `.glb` 애니메이션을 불러오거나 끌어놓으면(클립이 여럿이면 하나를 고릅니다) X Bot / Y Bot 리그에 리타게팅하고, 24 fps로 다시 샘플링하고, 클립 전체를 한 번만 바닥에 맞춥니다(그래서 점프는 점프로 남습니다). 넣기 전에 요약과 발 미끄러짐 수치를 보여 줍니다. Mixamo 이름은 그대로 연결되고, CMU·Rokoko 같은 이름은 휴리스틱으로 연결됩니다. A-포즈 파일도 T-포즈 리그에 맞게 들어가고, cm/m 단위나 바라보는 방향이 달라도 같은 테이크가 됩니다. | 모션 모드 › 인물 선택 › 모캡 가져오기 (.bvh .fbx .glb) |

이 밖에 **렌즈·프레임 프리셋**(18 / 35 / 85 mm. 에디터 범위 끝으로 맞추고 실제 적용값을 보여 줌)과 3분할 가이드가 있습니다
(카메라 › 세부 정보 › 렌즈·프레임).

## 시네마틱 카메라 프리셋

<p align="center">
  <img src="docs/media/director/camera.ko.gif" alt="샷에 돌리 줌을 적용한 뒤 오빗으로 바꾸는 화면. 뷰포트의 샷 카메라가 움직이고, 시네마틱 프리셋 카드가 어떤 프리셋이 키를 썼는지 보여 준다" width="960">
</p>

프리셋은 필터가 아니라 "셋업"입니다. 높이와 방향, 유리를 정한 뒤 무브를 얹습니다. 적용하면 그냥 편집할 수 있는 카메라
키가 되므로, 프리셋은 출발점이고 실행 취소 한 번이면 원래 프레이밍으로 돌아갑니다. **돌리 줌**은 들어가면서 렌즈를
넓혀 인물 크기는 유지하고 공간을 일그러뜨리고, **오빗**은 고정 반경으로 90°·180°·360° 돌고, **핸드헬드**는 카메라
움직임 위에 시드 고정 흔들림을 얹습니다. 카드는 무엇을 몇 개의 키로 적용했는지 알려 주고, 샷 자체의 판독값은 그 무브를
"미디엄 샷 · 정면 · 눈높이 · 35mm"처럼 다시 이름 붙여 줍니다.

모든 프리셋은 샷의 인물이 어디에 서 있든 그 인물에 맞춰 프레이밍하므로, 카메라 키가 하나도 없는 새 샷에도 바로 쓸 수 있습니다.

## 포즈 리듬: 1콤마·2콤마·3콤마

<p align="center">
  <img src="docs/media/director/stepping.ko.gif" alt="같은 걷기 테이크를 1콤마, 2콤마, 3콤마로 차례로 재생하는 화면. 재생 컨트롤의 포즈 리듬 메뉴가 열려 있다" width="960">
</p>

손으로 그린 동작을 타이밍하듯 1콤마·2콤마·3콤마로 재생합니다. 재생 컨트롤의 리듬 버튼으로 테이크를 1콤마(초당 24포즈),
2콤마(12포즈), 3콤마(8포즈), 또는 각 키 포즈를 다음 키까지 유지하는 키 포즈 홀로 바꿉니다. 카메라와 24 fps 출력은
계속 이어지므로 인물이 스텝으로 끊기는 동안 카메라 무브는 매끄럽게 흐르고, 모든 내보내기가 이 리듬을 따릅니다.

## 모캡 가져오기: BVH, FBX, GLB

<p align="center">
  <img src="docs/media/director/mocap.ko.gif" alt="모션 모드에서 walk.bvh를 모캡 가져오기 카드로 읽어 프레임 수·연결된 뼈대·발 미끄러짐을 보여 주고, X Bot에 넣은 뒤 타임라인에서 재생하는 화면" width="960">
</p>

카드에 파일을 놓으면 넣기 전에 이 인물에 맞춰 계산해 보여 줍니다. 원본 프레임 레이트, 24 fps로 바꾼 테이크 길이, 몇 개의
뼈대가 어떤 규칙으로 연결됐는지(여기서는 mixamo, 22개 전부), 바닥에 맞추느라 얼마나 옮겼는지, 프레임당 최악의 발
미끄러짐까지입니다. **이 인물에 넣기**를 누르면 테이크가 되고, 타임라인이 그 길이에 맞춰 늘어나며, 실행 취소 한 번이면
이전 테이크가 돌아옵니다.

## 빠른 시작

이 포크는 npm에 없습니다. **`npx cozyclay`는 이 포크가 아니라 업스트림 CozyClay를 설치합니다.** 클론해서 실행하세요.

```bash
git clone https://github.com/cheapbutsimilar/CozyClay2-Director.git && cd CozyClay2-Director
npm install
npm run dev     # http://127.0.0.1:5180/app/
```

Node.js 22.19 이상과 Chromium 계열 브라우저가 필요합니다. GPU, Python, 모델 다운로드는 필요 없습니다.

포크 기능을 5분 안에 둘러보는 순서:

1. **모션** 모드 → *Character 1* 선택 → **모캡 가져오기 (.bvh .fbx .glb)** → `test/fixtures/mocap/walk.bvh`(또는 `walk.fbx` / `walk.glb`) 불러오기 → **이 인물에 넣기**.
2. 타임라인의 카메라 컷 레인에 샷을 추가합니다. **카메라** 모드에서 카메라를 고르고 **시네마틱 프리셋**의 **오빗**을 누릅니다.
3. 재생 컨트롤에서 **2콤마**를 고르고 Space로 리듬을 봅니다.
4. 샷의 **카메라 프롬프트**를 읽고, 무브를 다시 쓰려면 **샷 레시피**로 저장합니다.
5. **파일 › 내보내기 › 시댄스 샷 팩 (zip)**. `rgb/clip.mp4`와 `camera_prompt.txt`를 영상 모델에 넘깁니다.

> 터미널과 스튜디오의 업데이트 알림은 npm의 **업스트림** CozyClay 릴리스를 가리킵니다. 포크 설치에서는
> `--no-update-check`로 시작하거나 `COZYCLAY_NO_UPDATE_CHECK=1`을 설정하세요. 자세한 내용은 [`docs/fork/rebrand.md`](docs/fork/rebrand.md).

## AI로 디렉팅하기

CozyClay의 연결 방식은 그대로 동작합니다. 스튜디오 안의 **에이전트 패널**(`Cmd/Ctrl+B`), **MCP 서버**, `cclay live` 터미널
브리지입니다. 이 포크의 MCP 서버를 쓰려면 클라이언트가 클론 경로를 가리키게 하세요. 처음 실행할 때 MCP 의존성을 설치합니다.

```json
{ "mcpServers": { "cozyclay": { "command": "node", "args": ["/path/to/CozyClay2-Director/bin/cozyclay.mjs", "mcp"] } } }
```

명령 이름(`cozyclay`, `cclay`), MCP 서버 이름, 파일 형식은 바꾸지 않았습니다. 그래서 기존 CozyClay 프로젝트, 설정, 에이전트 안내가
그대로 동작합니다.

## 바탕이 되는 CozyClay 기능

| | |
| --- | --- |
| **배치** | 기본 도형으로 세트를 짓고, 조명을 놓고, 리그 인물(마네킹 인형)이나 캡슐 대역을 세우고, 3D 에디터처럼 시점을 움직입니다. |
| **움직임** | 에이전트 패널에 동작을 말하면, 모션 작성 모델이 스펙을 쓰고 결정적 엔진이 모든 프레임을 만들고 측정합니다. 또는 BVH 모캡을 불러옵니다(위). |
| **촬영** | 타임라인의 샷, 탑뷰의 돌리 레일, 렌즈로 보기, 이징 카메라 키, 모델별 샷 제한. |
| **내보내기** | 키프레임 팩, AI 영상 레퍼런스 zip, mp4, 뎁스·노멀 패스, 콘택트 시트, OTIO 컷 리스트, 그리고 이 포크의 시댄스 샷 팩과 카메라 프롬프트. |
| **무엇이든 실행 취소** | 에이전트의 수정, 프리셋, 레시피를 포함한 모든 편집을 되돌릴 수 있습니다. |

전체 소개는 업스트림 README에 있습니다: [HaD0Yun/CozyClay](https://github.com/HaD0Yun/CozyClay#readme).

새로 더한 UI는 모두 영어, 한국어, 중국어(간체)를 지원합니다.

## 개발

```bash
npm test          # 빌드 후 테스트
npm run lint      # knip, 250줄 파일 래칫, eslint (기준선: tools/*-baseline.json)
```

| 문서 | 내용 |
| --- | --- |
| [`ROADMAP_FORK.md`](ROADMAP_FORK.md) | 포크의 기능 축 A1–A8, 마일스톤, 미결정 사항(§6) |
| [`docs/fork/plan.md`](docs/fork/plan.md) | 축을 PR 단위로 나눈 계획 |
| [`docs/fork/rebrand.md`](docs/fork/rebrand.md) | CozyClay2-Director 이름으로 바꾼 것과 호환성 때문에 그대로 둔 것 |
| [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md) | 작업·기여 규칙(업스트림) |
| [`INSTALL_FOR_AGENTS.md`](INSTALL_FOR_AGENTS.md), `mcp/README.md`, [`docs/agent-cli.md`](docs/agent-cli.md) | 에이전트, MCP, `cclay live` 안내(업스트림) |

이 README의 이미지는 스튜디오에서 직접 캡처했습니다(헤드리스 Chromium, 타임라인 프레임마다 스크린샷). 캡처 방법은
[`docs/media/director/README.md`](docs/media/director/README.md)에 적어 두었습니다.

포크 기능의 버그는 [이슈](https://github.com/cheapbutsimilar/CozyClay2-Director/issues)로 알려 주세요.

## 라이선스와 크레딧

AGPL-3.0-or-later. [`LICENSE`](LICENSE), [`LICENSING.md`](LICENSING.md),
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)를 보세요. CozyClay는 [NomaDamas](https://github.com/NomaDamas)의
[Doyun](https://github.com/HaD0Yun)이 만들었습니다. CozyClay2-Director는 그 크레딧과 라이선스 고지를 유지하는 포크입니다.
수정본을 네트워크로 제공하면 AGPL §13에 따라 그 소스를 제공해야 합니다. 스튜디오의 **Source code (AGPL)** 링크는 이 저장소를 가리킵니다.
