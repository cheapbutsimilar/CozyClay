// MCP one-click connect (ROADMAP_FORK.md A3): what each MCP client is told to run, and the live hub's state
// as one plain sentence. Pure: no React, no DOM. panels/ConnectPanel.jsx renders it.
//
// Fork fact: the npm package `cozyclay` is upstream's (HaD0Yun/CozyClay). `npx cozyclay mcp` would start
// upstream's server, not this fork's, so every string here runs the fork straight from GitHub.
import { ko } from "./locale.js";

export const FORK_PACKAGE = "github:cheapbutsimilar/CozyClay2-Director";
const SERVER_NAME = "cozyclay";
/** The command an MCP client launches: npx fetches the fork from GitHub and starts its stdio server. */
const LAUNCH = ["npx", "-y", FORK_PACKAGE, "mcp"];
/** The server entry every JSON-configured client takes (Claude Desktop, Cursor). */
const SERVER_ENTRY = { command: LAUNCH[0], args: LAUNCH.slice(1) };

// UTF-8 safe, and the same in a browser and in Node (both have btoa and TextEncoder).
const base64 = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));

const cursorDeepLink = () => `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(base64(JSON.stringify(SERVER_ENTRY)))}`;

/** One entry per client: `snippet` is what the copy button copies; `deepLink` opens the client directly. */
export const CONNECT_CLIENTS = [
	{
		id: "claude-code",
		label: "Claude Code",
		language: "shell",
		snippet: `claude mcp add ${SERVER_NAME} -- ${LAUNCH.join(" ")}`,
		where: () => ko("Run in a terminal, then start a new Claude Code session.", "터미널에서 실행한 뒤 Claude Code 세션을 새로 시작하세요."),
	},
	{
		id: "claude-desktop",
		label: "Claude Desktop",
		language: "json",
		snippet: JSON.stringify({ mcpServers: { [SERVER_NAME]: SERVER_ENTRY } }, null, 2),
		where: () => ko("Merge into claude_desktop_config.json (Settings › Developer › Edit Config), then restart Claude Desktop.", "claude_desktop_config.json(설정 › 개발자 › 구성 편집)에 합친 뒤 Claude Desktop을 다시 시작하세요."),
	},
	{
		id: "codex",
		label: "Codex",
		language: "shell",
		snippet: `codex mcp add ${SERVER_NAME} -- ${LAUNCH.join(" ")}`,
		where: () => ko("Run in a terminal, then start a new Codex session.", "터미널에서 실행한 뒤 Codex 세션을 새로 시작하세요."),
	},
	{
		id: "cursor",
		label: "Cursor",
		language: "url",
		snippet: cursorDeepLink(),
		deepLink: cursorDeepLink(),
		where: () => ko("Open in Cursor and confirm the install, or paste the link into a browser.", "Cursor에서 열어 설치를 확인하거나, 링크를 브라우저에 붙여 넣으세요."),
	},
];

const OWNER_LABELS = { "dev-full": () => ko("the dev server (npm run dev)", "개발 서버(npm run dev)"), cozyclay: () => ko("the studio launcher", "스튜디오 런처") };

function handshakeAgo(iso, now) {
	const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
	if (!Number.isFinite(seconds)) return null;
	if (seconds < 60) return ko(`${seconds} s ago`, `${seconds}초 전`, `${seconds} 秒前`);
	const minutes = Math.round(seconds / 60);
	return minutes < 60 ? ko(`${minutes} min ago`, `${minutes}분 전`, `${minutes} 分钟前`) : new Date(iso).toLocaleString();
}

/** live -> tool count, server version and last handshake, each only when the hub reported it. */
function liveFacts(health, now) {
	const facts = [];
	if (health.tools !== null) facts.push(ko(`${health.tools} tools`, `툴 ${health.tools}개`, `${health.tools} 个工具`));
	if (health.version) facts.push(ko(`server ${health.version}`, `서버 ${health.version}`, `服务器 ${health.version}`));
	const ago = health.lastHandshakeAt ? handshakeAgo(health.lastHandshakeAt, now) : null;
	if (ago) facts.push(ko(`last handshake ${ago}`, `마지막 핸드셰이크 ${ago}`, `上次握手 ${ago}`));
	return facts.join(" · ");
}

/**
 * One `fetchLiveHealth` result -> `{ tone, sentence, facts?, action? }` in the UI language.
 * `thisWindow` is whether this tab holds a live workspace handle; `port` is the port the tab was built for.
 */
export function liveStatusText(result, { thisWindow = false, port = 5184, now = Date.now() } = {}) {
	const state = result?.state ?? "checking";
	if (state === "checking") return { tone: "pending", sentence: ko(`Checking the live hub on port ${port}…`, `포트 ${port}의 라이브 허브를 확인하는 중…`, `正在检查端口 ${port} 上的实时中枢…`) };
	if (state === "down") {
		if (result.reason === "timeout") return { tone: "off", sentence: ko(`Port ${port} did not answer in time: the live hub is busy or stuck.`, `포트 ${port}이(가) 제때 답하지 않았어요. 라이브 허브가 바쁘거나 멈췄어요.`, `端口 ${port} 未及时响应：实时中枢繁忙或卡住了。`), action: ko("Restart your MCP client, then check again.", "MCP 클라이언트를 다시 시작한 뒤 다시 확인하세요.") };
		return { tone: "off", sentence: ko(`Nothing answers on port ${port}: the live hub is not running, so no agent can reach this window.`, `포트 ${port}에서 아무것도 답하지 않아요. 라이브 허브가 꺼져 있어 에이전트가 이 창에 닿지 못해요.`, `端口 ${port} 无响应：实时中枢未运行，代理无法连接此窗口。`), action: ko("Add CozyClay to your client below and start it: the client launches the hub. Then check again.", "아래에서 클라이언트에 CozyClay를 추가하고 실행하세요. 클라이언트가 허브를 띄워요. 그런 다음 다시 확인하세요.") };
	}
	if (state === "foreign") return { tone: "off", sentence: ko(`Another program holds port ${port}, not the CozyClay live hub, so the MCP server runs memory-only and cannot move this window.`, `다른 프로그램이 포트 ${port}을(를) 쓰고 있어요. CozyClay 라이브 허브가 아니라서 MCP 서버는 메모리 전용으로 돌고 이 창을 움직이지 못해요.`, `端口 ${port} 被其他程序占用，而不是 CozyClay 实时中枢，因此 MCP 服务器仅在内存中运行，无法操作此窗口。`), action: ko(`Quit the program on port ${port}, then restart your MCP client.`, `포트 ${port}을(를) 쓰는 프로그램을 끈 뒤 MCP 클라이언트를 다시 시작하세요.`, `退出占用端口 ${port} 的程序，然后重启 MCP 客户端。`) };
	const health = result.health;
	// A hub the studio hosts itself (dev server, launcher) serves its Agent panel; an MCP client started next to it loses the port.
	const ownerLabel = OWNER_LABELS[health.owner]?.();
	const ownerNote = ownerLabel ? ko(`This hub belongs to ${ownerLabel}, so an MCP client started now runs memory-only; give one of them another port with COZYCLAY_LIVE_PORT.`, `이 허브는 ${ownerLabel}의 것이라, 지금 띄운 MCP 클라이언트는 메모리 전용으로 돌아요. 둘 중 하나에 COZYCLAY_LIVE_PORT로 다른 포트를 주세요.`, `此中枢属于${ownerLabel}，现在启动的 MCP 客户端只会在内存中运行；请用 COZYCLAY_LIVE_PORT 为其中一方指定其他端口。`) : null;
	if (state === "live" && thisWindow) return { tone: "on", sentence: ko("An agent can drive this window right now.", "에이전트가 지금 이 창을 조작할 수 있어요."), facts: liveFacts(health, now), action: ownerNote };
	if (state === "live") return { tone: "warn", sentence: ko(`The live hub has ${health.editors} studio window(s) connected, but not this one.`, `라이브 허브에 스튜디오 창 ${health.editors}개가 연결돼 있지만 이 창은 아니에요.`, `实时中枢已连接 ${health.editors} 个工作室窗口，但不包括此窗口。`), facts: liveFacts(health, now), action: ownerNote ?? ko("An agent drives the connected window. Close it and reload this one to move control here.", "에이전트는 연결된 창을 조작해요. 그 창을 닫고 이 창을 새로 고치면 여기로 옮겨 와요.") };
	return { tone: "warn", sentence: ko(`The live hub on port ${port} is running, but no studio window is connected as an editor.`, `포트 ${port}의 라이브 허브는 켜져 있지만 에디터로 연결된 스튜디오 창이 없어요.`, `端口 ${port} 上的实时中枢正在运行，但没有工作室窗口作为编辑器连接。`), facts: liveFacts(health, now), action: ownerNote ?? ko("Reload this window so it connects. Until then the agent edits a scene in memory only.", "이 창을 새로 고치면 연결돼요. 그 전까지 에이전트는 메모리 속 장면만 편집해요.") };
}
