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
  <img src="docs/media/director/hero.gif" alt="通过镜头摄像机观看 BVH 走路和跳跃动作，环绕预设绕着人物转" width="900">
</p>
<p align="center"><sub>通过镜头摄像机观看 BVH 动捕动作（原地踏步、跳跃、落地）。「环绕」电影感预设在 80 帧内绕人物旋转。</sub></p>

CozyClay2-Director 是 [CozyClay](https://github.com/HaD0Yun/CozyClay)（Doyun，NomaDamas）的分支。它完整保留 CozyClay
工作室，并在「场景已经走位」和「AI 视频模型开始渲染」之间加入导演需要的工具。在修改成本很低的 3D 里把镜头定一次，
再导出模型照着做所需要的内容。

```mermaid
flowchart LR
  A["布景<br/>场景 + 角色"] --> B["动作<br/>BVH 动捕 · 智能体"] --> C["摄像机<br/>电影感预设 · 镜头"] --> D["导演<br/>一拍二/三 · 摄像机提示词 · 配方"] --> E["Seedance 镜头包<br/>一个 ZIP"] --> F["AI 视频模型"]
```

## 这个分支新增了什么

| | 功能 | 位置 |
|---|---|---|
| 🎞️ | **Seedance 镜头包（ZIP）。** 把播放头所在的镜头导出成一个 ZIP：同一组帧的 RGB、深度、法线 mp4，首帧和尾帧 PNG，摄像机提示词（.txt 和 .json），镜头配方，`camera.json`，清单文件，以及说明每个文件用法的 README。 | 文件 › 导出 › Seedance 镜头包 (zip) |
| 🗣️ | **Seedance 摄影机提示词。** 把镜头真实的运镜、焦距、画幅比例和时长写成 Seedance 2.5 提示词。有「仅文字」和「配参考片段」两种模式，后者不会用文字重复描述运镜。可以复制、保存为 .txt，或一次导出所有镜头。 | 摄影机 › 详细信息 › 摄影机提示词；文件 › 导出 › 摄像机提示词 (txt) |
| 🎥 | **7 种电影摄像机预设。** 低角度、高角度、过肩、滑动变焦、环绕、手持、动作甩镜。预设会写入镜头的摄像机关键帧（撤销一次即可还原）。手持使用固定种子的晃动，同一个镜头每次导出的帧都相同。 | 摄影机 › 详细信息 › 电影感预设 |
| ⏱️ | **一拍一 / 二 / 三（1·2·3 콤마）。** 以一拍一、一拍二、一拍三（每秒 24、12、8 个姿势）或关键姿势定格来预览和导出，得到手绘动画般的节奏。mp4 和镜头包导出也遵循这个节奏。 | 时间轴播放控制，帧号旁边 |
| 📄 | **镜头配方（.json）。** 把镜头的运镜、焦距、画幅和灯光保存成一个文件（`cozyclay.recipe.v1`），再应用到其他镜头或新镜头上。无效文件会被拒绝并说明原因。 | 摄影机 › 详细信息 › 镜头配方 |
| 🕺 | **导入动捕（BVH、FBX、GLB）。** 载入或拖入 `.bvh`、`.fbx` 或 `.glb` 动画（文件有多个片段时选择其一），重定向到 X Bot / Y Bot 骨骼，重采样到 24 fps，并对整段只做一次贴地（跳跃依然是跳跃）。添加前会显示摘要和脚步滑动数值。Mixamo 骨骼名直接对应；CMU、Rokoko 等命名通过启发式规则对应。A 姿势文件也能对上 T 姿势骨骼，单位是 cm 还是 m、朝向如何，都得到同样的动作。 | 动作模式 › 选择角色 › 导入动捕 (.bvh .fbx .glb) |

另外还有**镜头与画幅预设**（18 / 35 / 85 mm，超出编辑器范围时取边界值并显示实际值）和三分法参考线
（摄影机 › 详细信息 › 镜头与画幅）。

<table>
  <tr>
    <td width="33%"><img src="docs/media/director/export-zh.png" alt="文件 › 导出菜单中的 Seedance 镜头包"></td>
    <td width="33%"><img src="docs/media/director/prompt-zh.png" alt="摄影机提示词卡片"></td>
    <td width="33%"><img src="docs/media/director/cinema-zh.png" alt="电影感预设卡片"></td>
  </tr>
  <tr>
    <td align="center"><sub>文件 › 导出中的 Seedance 镜头包</sub></td>
    <td align="center"><sub>摄影机提示词，仅文字模式</sub></td>
    <td align="center"><sub>电影感预设：已应用环绕 180°</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/director/stepping-zh.png" alt="节奏菜单：一拍一、一拍二、一拍三、关键姿势定格"></td>
    <td><img src="docs/media/director/recipe-zh.png" alt="镜头配方卡片"></td>
    <td><img src="docs/media/director/mocap-zh.png" alt="导入动捕卡片和摘要"></td>
  </tr>
  <tr>
    <td align="center"><sub>一拍一 / 二 / 三</sub></td>
    <td align="center"><sub>镜头配方的保存与载入</sub></td>
    <td align="center"><sub>导入 BVH 动捕：摘要、裁剪、贴地</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/media/director/studio.png" alt="通过镜头摄像机查看动捕动作第 56 帧的工作室" width="900"></p>

所有新增界面都支持英文、韩文和简体中文。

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
| **布景** | 用基本几何体搭场景、放灯光，加入骨骼角色（方块人偶）或胶囊替身，像 3D 编辑器一样移动视角。 |
| **动作** | 在智能体面板描述动作：动作编写模型写出规格，确定性引擎生成并测量每一帧。也可以导入 BVH 动捕（见上）。 |
| **拍摄** | 时间轴上的镜头、俯视图里的轨道、透过镜头观看、带缓动的摄像机关键帧、按模型限制镜头。 |
| **导出** | 关键帧包、AI 视频参考 zip、mp4、深度和法线通道、印样、OTIO 剪辑表，以及这个分支的 Seedance 镜头包和摄像机提示词。 |
| **全部可撤销** | 所有编辑都能撤销，包括智能体的每次修改、每个预设和配方。 |

完整介绍见上游 README：[HaD0Yun/CozyClay](https://github.com/HaD0Yun/CozyClay#readme)。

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

分支功能的问题请[提交 issue](https://github.com/cheapbutsimilar/CozyClay2-Director/issues)。

## 许可证与致谢

AGPL-3.0-or-later。参见 [`LICENSE`](LICENSE)、[`LICENSING.md`](LICENSING.md) 和
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。CozyClay 由 [NomaDamas](https://github.com/NomaDamas) 的
[Doyun](https://github.com/HaD0Yun) 制作。CozyClay2-Director 是保留这些致谢和许可声明的分支。
如果通过网络提供修改版，AGPL §13 要求提供其源代码。工作室里的 **Source code (AGPL)** 链接指向本仓库。
