<h1 align="center">CozyClay2-Director</h1>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ko.md">한국어</a> ·
  <b>简体中文</b>
</p>

<p align="center">
  <b>先把镜头导演好，再为视频生成付费。</b><br>
  <em>面向 AI 视频的浏览器预演：搭好场景、导入动捕、架好摄像机，再把模型能照着做的镜头包交给它。</em>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
  <img alt="Node 22.19+" src="https://img.shields.io/badge/node-22.19%2B-brightgreen">
  <a href="https://github.com/HaD0Yun/CozyClay"><img alt="Fork of CozyClay" src="https://img.shields.io/badge/fork%20of-CozyClay-8a6d3b"></a>
</p>

<p align="center">
  <img src="docs/media/director/action.gif" alt="X Bot 的动作预演剪辑：十一个镜头摄像机切镜里，依次是双手撑墙翻越、从低杆下滑铲、肩滚翻、猴式跳跃越过方块、前空翻落成格斗站姿" width="1100">
</p>
<p align="center"><sub>五个动作段落从镜头摄像机剪在一起：翻墙、杆下滑铲、肩滚翻、猴式跳跃、前空翻接格斗站姿。每段都是在工作室里编译的动作规格（QA 通过），用十一个带低角度和甩镜的切镜来看。规格和摄像机：<a href="docs/media/director/action/"><code>docs/media/director/action/</code></a>。</sub></p>

<p align="center">
  <img src="docs/media/director/hero.gif" alt="X Bot 上的 BVH 走路动捕，通过 2.39:1 的镜头摄像机观看，「环绕」预设绕人物旋转，画面里有电影感预设卡片和时间轴" width="1000">
</p>
<p align="center"><sub>把 80 帧的 BVH 动捕放到 X Bot 上，再从镜头摄像机看出去。「环绕」预设在 2.39:1 的镜头里绕人物转 180°，动作、三个摄像机关键帧和写出它们的预设都在同一个画面里。</sub></p>

CozyClay2-Director 是 [CozyClay](https://github.com/HaD0Yun/CozyClay)（Doyun，NomaDamas）的分支。它完整保留 CozyClay
工作室，并在「场景已经走位」和「AI 视频模型开始渲染」之间加入导演需要的工具。在修改成本很低的 3D 里把镜头定一次，
再导出模型照着做所需要的内容。

```mermaid
flowchart LR
  A["布景<br/>场景 + 角色"] --> B["动作<br/>BVH 动捕 · 智能体"] --> C["摄像机<br/>电影感预设 · 镜头"] --> D["导演<br/>一拍二/三 · 摄像机提示词 · 配方"] --> E["Seedance 镜头包<br/>一个 ZIP"] --> F["AI 视频模型"]
```

<p align="center">
  <img src="docs/media/director/studio-ui.gif" alt="一次走完整个工作室窗口：先给摄像机套用低角度和环绕预设并从镜头视角看，拖动播放头扫过动作捕捉片段，用 Alt 拖动环绕镜头摄像机，在着色和显示菜单里切换卡通外观和洋葱皮残影，再用 文件 › 导出 › Seedance 镜头包 把 RGB、深度和法线片段渲染进一个 ZIP" width="1100">
</p>
<p align="center"><sub>同一套流程在工作室里走一遍：拖动动作、套用摄像机预设并从镜头视角看、环绕视角、切换外观、导出 Seedance 镜头包。带光标实时录制，导出部分为延时。</sub></p>

> 动图和截图画的是英文界面；韩文和简体中文的说明见 [README.ko.md](README.ko.md) 与上方语言切换。

## 一个镜头，四种输出

<p align="center">
  <img src="docs/media/director/pass-strip.zh.png" alt="同一帧的 RGB 成片、深度通道、法线通道和 Seedance 2.5 摄像机提示词并排展示，旁边是镜头包里的文件清单" width="1000">
</p>

同一帧从镜头摄像机看出去，导出四种结果。成片通道就是预演本身；深度和法线通道是视频模型理解形体的输入；摄像机提示词
把这段运镜写成文字。**文件 › 导出 › Seedance 镜头包 (zip)** 把播放头所在镜头的这四种结果装进一个 ZIP，连同首帧和尾帧、
镜头配方，以及说明每个文件用途的清单文件。

<p align="center">
  <img src="docs/media/director/export-menu.zh.png" alt="打开的文件 › 导出菜单，画幅比例选项和 Seedance 镜头包 (zip) 条目" width="900">
</p>

## 这个分支新增了什么

| | 功能 | 位置 |
|---|---|---|
| 🎞️ | **Seedance 镜头包（ZIP）。** 把播放头所在的镜头导出成一个 ZIP：同一组帧的 RGB、深度、法线 mp4，首帧和尾帧 PNG，摄像机提示词（.txt 和 .json），镜头配方，`camera.json`，清单文件，以及说明每个文件用法的 README。 | 文件 › 导出 › Seedance 镜头包 (zip) |
| 🗣️ | **Seedance 摄影机提示词。** 把镜头真实的运镜、焦距、画幅比例和时长写成 Seedance 2.5 提示词。有「仅文字」和「配参考片段」两种模式，后者不会用文字重复描述运镜。可以复制、保存为 .txt，或一次导出所有镜头。 | 摄影机 › 详细信息 › 摄影机提示词；文件 › 导出 › 摄像机提示词 (txt) |
| 🎥 | **7 种电影摄像机预设。** 低角度、高角度、过肩、滑动变焦、环绕、手持、动作甩镜。预设会写入镜头的摄像机关键帧（撤销一次即可还原）。手持使用固定种子的晃动，同一个镜头每次导出的帧都相同。 | 摄影机 › 详细信息 › 电影感预设 |
| ⏱️ | **一拍一 / 二 / 三。** 以一拍一、一拍二、一拍三（每秒 24、12、8 个姿势）或关键姿势定格来预览和导出，得到手绘动画般的节奏。mp4 和镜头包导出也遵循这个节奏。 | 时间轴播放控制，帧号旁边 |
| 📄 | **镜头配方（.json）。** 把镜头的运镜、焦距、画幅和灯光保存成一个文件（`cozyclay.recipe.v1`），再应用到其他镜头或新镜头上。无效文件会被拒绝并说明原因。 | 摄影机 › 详细信息 › 镜头配方 |
| 🕺 | **导入动捕（BVH、FBX、GLB）。** 载入或拖入 `.bvh`、`.fbx` 或 `.glb` 动画（文件有多个片段时选择其一），重定向到 X Bot / Y Bot 骨骼，重采样到 24 fps，并对整段只做一次贴地（跳跃依然是跳跃）。添加前会显示摘要和脚步滑动数值。Mixamo 骨骼名直接对应；CMU、Rokoko 等命名通过启发式规则对应。A 姿势文件也能对上 T 姿势骨骼，单位是 cm 还是 m、朝向如何，都得到同样的动作。 | 动作模式 › 选择角色 › 导入动捕 (.bvh .fbx .glb) |

另外还有**镜头与画幅预设**（18 / 35 / 85 mm，超出编辑器范围时取边界值并显示实际值）和三分法参考线
（摄影机 › 详细信息 › 镜头与画幅）。

## 电影感摄像机预设

<p align="center">
  <img src="docs/media/director/camera.gif" alt="先给镜头套用滑动变焦，再换成环绕：视口里的镜头摄像机动起来，电影感预设卡片显示是哪个预设写入了关键帧" width="960">
</p>

预设不是滤镜，而是一套「机位」：先定高度、方向和镜头，再叠上运镜。应用后它就是一串可以继续编辑的摄像机关键帧，
所以预设只是起点，撤销一次就能回到原来的构图。**滑动变焦**一边推进一边放宽镜头（人物大小保持，空间被压扭）；
**环绕**以固定半径绕人物转 90°、180° 或 360°；**手持**在任何运镜之上叠加固定种子的晃动。卡片会说明应用了什么、
写了几个关键帧，镜头自己的读数还会把这套运镜重新命名（「中景 · 正面 · 视平线 · 35mm」）。

每个预设都会按镜头里的角色所在位置重新构图，所以对没有任何摄像机关键帧的新镜头也能直接用。

## 节奏：一拍一、一拍二、一拍三

<p align="center">
  <img src="docs/media/director/stepping.gif" alt="同一段走路动作依次按一拍一、一拍二、一拍三播放，播放控制的节奏菜单处于打开状态" width="960">
</p>

像手绘动画那样定节奏。播放控制里的节奏按钮把动作切成一拍一（每秒 24 个姿势）、一拍二（12）、一拍三（8），或者
关键姿势定格（每个关键姿势保持到下一个）。摄像机和 24 fps 输出保持连续，所以角色一顿一顿的同时运镜仍然顺滑，
所有导出也都遵循这个节奏。

## 导入动捕：BVH、FBX、GLB

<p align="center">
  <img src="docs/media/director/mocap.gif" alt="在动作模式下把 walk.bvh 读进导入动捕卡片，显示帧数、对应骨骼和脚步滑动，再添加到 X Bot 并在时间轴上播放" width="960">
</p>

把文件放到卡片上，它会先按这个角色算给你看：源帧率、换成 24 fps 后的长度、多少个骨骼按什么规则对应（这里是
mixamo，22 个全部对应）、为了让动作贴上地面移动了多少、以及每帧最严重的脚步滑动。点**添加到此角色**就成为它的动作，
时间轴跟着变长，撤销一次就换回原来的动作。

## 快速开始

这个分支没有发布到 npm。**`npx cozyclay` 安装的是上游 CozyClay，而不是这个分支。** 请克隆后运行：

```bash
git clone https://github.com/cheapbutsimilar/CozyClay2-Director.git && cd CozyClay2-Director
npm install
npm run dev     # http://127.0.0.1:5180/app/
```

需要 Node.js 22.19 或更高版本和 Chromium 系浏览器。不需要 GPU、Python 或下载模型。

五分钟体验分支功能：

1. **动作**模式 → 选择 *Character 1* → **导入动捕 (.bvh .fbx .glb)** → 载入 `test/fixtures/mocap/walk.bvh`（或 `walk.fbx` / `walk.glb`） → **添加到此角色**。
2. 在时间轴的摄像机剪辑轨道里添加一个镜头。在**摄影机**模式下选中摄影机，在**电影感预设**里点**环绕**。
3. 在播放控制里选择**一拍二**，按空格看节奏。
4. 阅读镜头的**摄影机提示词**；想复用运镜，就保存为**镜头配方**。
5. **文件 › 导出 › Seedance 镜头包 (zip)**。把 `rgb/clip.mp4` 和 `camera_prompt.txt` 交给视频模型。

> 终端和工作室里的更新提示指向 npm 上的**上游** CozyClay 版本。分支安装请用 `--no-update-check` 启动，或设置
> `COZYCLAY_NO_UPDATE_CHECK=1`。详见 [`docs/fork/rebrand.md`](docs/fork/rebrand.md)。

## 用 AI 导演

CozyClay 原有的连接方式都能继续用：工作室内的**智能体面板**（`Cmd/Ctrl+B`）、**MCP 服务器**和 `cclay live` 终端桥接。
要使用这个分支的 MCP 服务器，让客户端指向克隆目录即可。第一次运行时会自动安装 MCP 依赖。

```json
{ "mcpServers": { "cozyclay": { "command": "node", "args": ["/path/to/CozyClay2-Director/bin/cozyclay.mjs", "mcp"] } } }
```

命令名（`cozyclay`、`cclay`）、MCP 服务器名和文件格式都没有改，所以原有的 CozyClay 项目、设置和智能体说明照常可用。

## 底层的 CozyClay 功能

| | |
| --- | --- |
| **布景** | 用基本几何体搭场景、放灯光，加入骨骼角色（人偶模特）或胶囊替身，像 3D 编辑器一样移动视角。 |
| **动作** | 在智能体面板描述动作：动作编写模型写出规格，确定性引擎生成并测量每一帧。也可以导入 BVH 动捕（见上）。 |
| **拍摄** | 时间轴上的镜头、俯视图里的轨道、透过镜头观看、带缓动的摄像机关键帧、按模型限制镜头。 |
| **导出** | 关键帧包、AI 视频参考 zip、mp4、深度和法线通道、印样、OTIO 剪辑表，以及这个分支的 Seedance 镜头包和摄像机提示词。 |
| **全部可撤销** | 所有编辑都能撤销，包括智能体的每次修改、每个预设和配方。 |

完整介绍见上游 README：[HaD0Yun/CozyClay](https://github.com/HaD0Yun/CozyClay#readme)。

所有新增界面都支持英文、韩文和简体中文。

## 开发

```bash
npm test          # 先构建，再运行测试
npm run lint      # knip、250 行文件棘轮、eslint（基线在 tools/*-baseline.json）
```

| 文档 | 内容 |
| --- | --- |
| [`ROADMAP_FORK.md`](ROADMAP_FORK.md) | 分支的功能轴 A1–A8、里程碑和待定事项（§6） |
| [`docs/fork/plan.md`](docs/fork/plan.md) | 各功能轴如何拆成 PR |
| [`docs/fork/rebrand.md`](docs/fork/rebrand.md) | 改名为 CozyClay2-Director 时改了什么，以及为兼容保留了什么 |
| [`CLAUDE.md`](CLAUDE.md)、[`AGENTS.md`](AGENTS.md) | 工作与贡献规则（来自上游） |
| [`INSTALL_FOR_AGENTS.md`](INSTALL_FOR_AGENTS.md)、[`mcp/README.md`](mcp/README.md)、[`docs/agent-cli.md`](docs/agent-cli.md) | 上游的智能体、MCP 和 `cclay live` 指南 |

本 README 里的图片都是直接在工作室里录制的（无头 Chromium，时间轴每一帧截一次图），录制方法见
[`docs/media/director/README.md`](docs/media/director/README.md)。

分支功能的问题请[提交 issue](https://github.com/cheapbutsimilar/CozyClay2-Director/issues)。

## 许可证与致谢

AGPL-3.0-or-later。参见 [`LICENSE`](LICENSE)、[`LICENSING.md`](LICENSING.md) 和
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。CozyClay 由 [NomaDamas](https://github.com/NomaDamas) 的
[Doyun](https://github.com/HaD0Yun) 制作。CozyClay2-Director 是保留这些致谢和许可声明的分支。
如果通过网络提供修改版，AGPL §13 要求提供其源代码。工作室里的 **Source code (AGPL)** 链接指向本仓库。
