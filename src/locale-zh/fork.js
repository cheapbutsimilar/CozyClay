// Chinese UI copy for this fork's own features (ROADMAP_FORK.md A1–A8). One file, so merging upstream
// never touches the shared area files; locale-zh.js spreads it first, so upstream entries win on a clash.
export const ZH_FORK = {
	// A8 shot recipe (panels/ShotRecipePanel.jsx)
	"Shot recipe": "镜头配方",
	"Save this shot's camera move, lens, frame and lights as one file, or lay a recipe onto a shot.": "将此镜头的摄影机运动、镜头、画幅和灯光保存为一个文件，或把配方应用到镜头上。",
	"Recipe name": "配方名称",
	"Save as .recipe.json": "保存为 .recipe.json",
	"Select a Shot block first": "请先选择一个镜头块",
	"Save recipe": "保存配方",
	"Load recipe…": "载入配方…",
	"keys": "个关键帧",
	"Camera move + lens": "摄影机运动 + 镜头",
	"Aspect, sensor + guides": "画幅、传感器 + 参考线",
	"Overwrite the selected shot": "覆盖所选镜头",
	"Apply to this shot": "应用到此镜头",
	"Apply as new shot": "作为新镜头应用",
	"Undo takes the shot and the stage back as two steps.": "撤销会分两步恢复镜头和舞台。",
	// A6 lens & frame (panels/LensFramePanel.jsx); preset names and uses carry their own zh in lens-presets.js
	"Lens & frame": "镜头与画幅",
	"Lens presets": "镜头预设",
	"Rule of thirds": "三分法参考线",
	// A7 camera prompt (panels/CameraPromptPanel.jsx, shell/CameraPromptMenuItem.jsx)
	"Camera prompt": "摄影机提示词",
	"Select a Shot block to write its camera as a Seedance prompt.": "选择一个镜头块，即可把它的摄影机写成 Seedance 提示词。",
	"Prompt mode": "提示词模式",
	"Describe the camera in words, for a generation without a reference clip": "用文字描述摄影机，用于不带参考片段的生成",
	"Text only": "仅文本",
	"With the shot's reference clip as @vid1: the clip carries the camera, so the words do not describe it again": "附上镜头的参考片段作为 @vid1：片段已承载摄影机运动，文字不再重复描述",
	"With reference clip": "附参考片段",
	"Seedance 2.5 camera prompt": "Seedance 2.5 摄影机提示词",
	"Static": "固定",
	"Copy": "复制",
	"Save .txt": "保存 .txt",
	"The prompt stays in English for the model. Every shot at once: File › Export › Camera prompts.": "提示词保持英文，供模型使用。一次导出所有镜头：文件 › 导出 › 摄影机提示词。",
	"Each shot's camera move, lens and frame as an English Seedance 2.5 prompt, with and without its reference clip": "将每个镜头的摄影机运动、镜头和画幅写成 Seedance 2.5 英文提示词（带与不带参考片段两种）",
	"Camera prompts (txt)": "摄影机提示词 (txt)",
};
