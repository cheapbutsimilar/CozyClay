// MCP connection page (ROADMAP_FORK.md A3), shown under Preferences › MCP connection. A tab per client with a copy
// button, and one plain sentence on the live hub. The hub is asked once when the page opens and once per "Check again"
// press: no timer, no polling (src/live-health.js). Commands and status text are pure (src/connect-clients.js).
import { useEffect, useState } from "react";
import { ko } from "../locale.js";
import { CONNECT_CLIENTS, liveStatusText } from "../connect-clients.js";
import { fetchLiveHealth, resolveLiveControlPort } from "../live-control.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { copyText } from "../shell/camera-prompt-export.js";
import "./connect-panel.css";

export default function ConnectPanel() {
	const shell = useStudioShell();
	const port = resolveLiveControlPort();
	const [clientId, setClientId] = useState(CONNECT_CLIENTS[0].id);
	const [result, setResult] = useState(null);
	const [copied, setCopied] = useState("");
	const [round, setRound] = useState(0);
	const client = CONNECT_CLIENTS.find((entry) => entry.id === clientId) ?? CONNECT_CLIENTS[0];

	// One query when the page opens and one per "Check again" press (round); a closed page ignores a late answer.
	useEffect(() => {
		let current = true;
		fetchLiveHealth({ port }).then((next) => { if (current) setResult(next); });
		return () => { current = false; };
	}, [port, round]);
	const checkAgain = () => {
		setResult(null);
		setRound((value) => value + 1);
	};

	async function copy() {
		const done = await copyText(client.snippet);
		setCopied(done ? client.id : "");
		shell?.setToast?.(done ? ko(`${client.label} setup copied`, `${client.label} 설정을 복사했어요`, `已复制 ${client.label} 设置`) : ko("Could not reach the clipboard; select the text and copy it", "클립보드에 접근하지 못했어요. 텍스트를 선택해 복사하세요", "无法访问剪贴板；请选中文本后复制"));
	}

	const status = liveStatusText(result, { thisWindow: Boolean(shell?.liveWorkspaceHandle), port });
	return (
		<div className="connect-panel" data-testid="connect-panel">
			<section className="connect-panel__status" data-testid="connect-status" data-state={result?.state ?? "checking"} data-tone={status.tone} aria-live="polite">
				<p className="connect-panel__sentence"><i className="connect-panel__dot" aria-hidden="true" />{status.sentence}</p>
				{status.facts && <p className="connect-panel__facts" data-testid="connect-facts">{status.facts}</p>}
				{status.action && <p className="connect-panel__action">{status.action}</p>}
				<button type="button" className="v2-preferences__language connect-panel__check" data-testid="connect-check" disabled={!result} onClick={checkAgain}>{ko("Check again", "다시 확인")}</button>
			</section>
			<div className="v2-preferences__language-controls connect-panel__tabs" role="tablist" aria-label={ko("MCP client", "MCP 클라이언트")}>
				{CONNECT_CLIENTS.map((entry) => (
					<button key={entry.id} type="button" role="tab" id={`connect-tab-${entry.id}`} aria-selected={entry.id === client.id} aria-controls="connect-client-panel"
						className={"v2-preferences__language" + (entry.id === client.id ? " is-selected" : "")} data-testid="connect-client-tab" data-client={entry.id} onClick={() => setClientId(entry.id)}>{entry.label}</button>
				))}
			</div>
			<div className="connect-panel__client" role="tabpanel" id="connect-client-panel" aria-labelledby={`connect-tab-${client.id}`}>
				<p className="connect-panel__where">{client.where()}</p>
				<pre className="connect-panel__snippet" data-testid="connect-snippet" data-language={client.language} tabIndex={0}>{client.snippet}</pre>
				<div className="connect-panel__buttons">
					<button type="button" className="v2-preferences__language" data-testid="connect-copy" onClick={() => void copy()}>{copied === client.id ? ko("Copied", "복사됨") : ko("Copy", "복사")}</button>
					{client.deepLink && <a className="v2-preferences__language" data-testid="connect-deeplink" href={client.deepLink}>{ko("Open in Cursor", "Cursor에서 열기")}</a>}
				</div>
			</div>
			<p className="connect-panel__fork" data-testid="connect-fork-note">
				{ko("This fork runs from GitHub. The npm package cozyclay is upstream's, so npx cozyclay mcp would start upstream's server, not this one.", "이 포크는 GitHub에서 실행해요. npm 패키지 cozyclay는 업스트림의 것이라, npx cozyclay mcp는 이 포크가 아니라 업스트림 서버를 띄워요.")}
			</p>
		</div>
	);
}
