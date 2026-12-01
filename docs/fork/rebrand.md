# CozyClay2-Director 리브랜딩 기록

2026-11-30. 저장소 이름을 `cheapbutsimilar/CozyClay`에서 `cheapbutsimilar/CozyClay2-Director`로 바꿨다. 이 문서는 이름을 어디서 바꿨고, 어디서 일부러 그대로 뒀는지 적는다. 원칙은 두 가지다.

- 사용자가 보는 이름과 이 포크의 저장소 주소는 새 이름을 쓴다.
- 저장 파일·통신 형식·환경 변수·업스트림 배포 경로처럼 **호환성이 걸린 식별자**는 그대로 둔다. 업스트림과 계속 합칠 수 있어야 하고(`ROADMAP_FORK.md` 원칙), 기존 프로젝트 파일이 계속 열려야 한다.

## 바꾼 것

| 위치 | 전 | 후 |
|---|---|---|
| `package.json` `name` | `cozyclay` | `cozyclay2-director` |
| `package.json` `description`, `homepage`, `repository`, `bugs` | 업스트림 설명, 없음 | 포크 설명, 포크 저장소 주소 |
| `package.json` `bin` | `cozyclay`, `cclay` | `cozyclay2-director` 추가(기존 두 개 유지) |
| `package-lock.json` 루트 | `cozyclay` | `cozyclay2-director`, bin 동일 |
| `app/index.html` | `<title>`, description, og/twitter 제목, `og:site_name`, Apple 앱 제목, noscript 문구 | CozyClay2-Director |
| `public/manifest.webmanifest` | `Cozy Clay` | `CozyClay2 Director` / 짧은 이름 `CC2 Director` |
| Help › About (`src/shell/MenuBar.jsx`) | 메뉴 "About Cozy Clay", 제목 `Cozy Clay` | 메뉴 "About CozyClay2-Director", 제목 `CozyClay2 Director`, 설명에 "NomaDamas의 CozyClay를 바탕으로 만들었어요" (en/ko/zh-CN) |
| AGPL §13 소스 링크 (`src/source-offer.jsx`) | 업스트림 저장소 | **이 포크 저장소**. 수정본을 네트워크로 제공하면 그 수정본의 소스를 가리켜야 한다 |
| `ROADMAP_FORK.md` | 포크 주소, `npx -y github:cheapbutsimilar/CozyClay mcp` | 새 주소 |
| `README.md`, `README.ko.md`, `README.zh-CN.md` | 업스트림 소개 | 포크 기능 중심으로 새로 씀. 업스트림 크레딧과 라이선스 절은 유지 |

`bin`에 `cozyclay2-director`를 더한 이유: `npx -y github:cheapbutsimilar/CozyClay2-Director mcp`는 실행 파일을 패키지 이름으로 고른다. 이름만 바꾸고 bin을 더하지 않으면 bin이 두 개(`cozyclay`, `cclay`)라 npx가 무엇을 실행할지 정하지 못한다.

## 그대로 둔 것과 이유

| 무엇 | 예 | 이유 |
|---|---|---|
| 명령 이름 | `cozyclay`, `cclay`, `cclay live` | 문서·에이전트 안내·테스트가 이 이름을 쓴다. 새 이름은 bin 별칭으로만 더했다 |
| 저장·통신 형식 | `cozyclay.take.v3`, `cozyclay.recipe.v1`, 프로젝트 `app: "cozyclay"` | 바꾸면 기존 파일을 못 연다 |
| 브라우저 저장 키, 전역 훅 | `localStorage` `cozyclay.*`, `window.__cozyclay` | 기존 설정 유지, QA 스크립트 호환 |
| 환경 변수, 설정 폴더 | `COZYCLAY_*`, `~/.config/cozyclay` | 기존 설치와 세션을 그대로 쓴다 |
| MCP 서버 이름 | `cozyclay`, `cozyclay-mcp` | 클라이언트 설정이 이 이름을 키로 쓴다 |
| 업데이트·릴리스 경로 | npm `cozyclay` 조회, 릴리스 노트, 설치 파일, 패키지 서명, 별 누르기 안내 | **업스트림 배포 채널**이다. 이 포크는 아직 릴리스 채널이 없다(아래 미결정) |
| 랜딩 사이트 | 루트 `index.html`, `previs-software/` 등 SEO 페이지 | 업스트림의 `cozyclay.org` 사이트다. 포크 도메인이 없다 |
| 다른 언어 README | `README.ja.md` 등 7개 | 업스트림 번역이다. 새 README는 en/ko/zh-CN 세 개만 링크한다 |
| 크레딧과 라이선스 | `LICENSE`, `LICENSING.md`, `THIRD_PARTY_NOTICES*`, `CLA.md`, "Made by Doyun at NomaDamas" | 수정하지 않는다(포크 규칙) |
| 업데이트 알림 문구 | "A new version of CozyClay is ready." | 위 업데이트 경로와 같은 이유. 번역 사전이 영어 문구를 키로 쓴다 |

## 미결정

1. **업데이트 확인이 업스트림을 가리킨다.** `cozyclay` 명령은 npm `cozyclay`의 최신판을 조회하고, 전역 설치라면 "지금 업데이트"가 업스트림 패키지를 설치한다. 포크 설치에서는 이 알림이 포크를 업스트림으로 덮을 수 있다. 정할 것: 포크에서는 확인을 끌지(`COZYCLAY_NO_UPDATE_CHECK=1` 기본값), 포크 릴리스 채널(GitHub 릴리스 또는 `@cheapbutsimilar/…` npm)을 만들지. `ROADMAP_FORK.md` §6-5(npm 배포 여부)와 같은 결정이다.
2. **og:url, canonical, og:image**가 `cozyclay.org`를 가리킨다. 포크 도메인이 정해지면 바꾼다.
3. **로고**: 새 로고가 없어 README 머리는 텍스트 제목과 데모 GIF를 쓴다. PWA 아이콘과 `docs/images/cozyclay-logo.png`는 업스트림 것 그대로다. 새 로고가 생기면 둘 다 바꾼다.
4. **README의 모캡 항목은 #13(A1)에 있는 기능이다.** 이 리브랜딩 PR이 #13보다 먼저 머지되면 README가 아직 main에 없는 기능을 설명하게 된다. #13을 먼저 머지한다.
5. README 이미지(`docs/media/director/`)는 #13 브랜치(main + A1)에서 찍었다. 새 기능이 붙으면 같은 장면(`test/fixtures/mocap/walk.bvh` + 오빗 프리셋)으로 다시 찍는다.
