// The Blockout Detail Level controls (src/blockout-detail.js): the viewport toolbar's button, which shows the scene's
// level and steps it Lv.1 -> Lv.2 -> Lv.3 -> Lv.1, and the same three levels as a group of the View menu. Both read
// the stage's `detailLevel` and write it through stage.setDetailLevel, so a change is one undo step, saved with the scene.
import { useStudioShell } from "./studio-shell-context.js";
import { useDocumentDomain } from "../store/use-document-store.js";
import { ko } from "../locale.js";
import { DETAIL_LABELS, DETAIL_LEVELS, detailLevelOf, nextDetailLevel } from "../blockout-detail.js";

const TITLE = () => ko("Blockout detail level", "블록아웃 디테일 레벨", "预演细节级别");
const name = (level) => ko(DETAIL_LABELS[level].en, DETAIL_LABELS[level].ko, DETAIL_LABELS[level].zh);
const HINTS = {
	mass: () => ko("block figures, one grey", "박스 인물, 회색 한 톤", "方块人偶，单一灰色"),
	low: () => ko("mannequins, one flat tone", "마네킹, 단색", "人偶模型，单一色调"),
	detail: () => ko("each character's own look", "인물 본래 모습", "角色原本的外观"),
};

function useDetailLevel() {
	const { appContext, runStudioAction } = useStudioShell();
	const stage = useDocumentDomain(appContext.storeDomain("stage").documentStore, "stage");
	return { level: detailLevelOf(stage), set: (level) => runStudioAction("stage.setDetailLevel", { level }) };
}

export function DetailLevelToggle() {
	const { level, set } = useDetailLevel(), next = nextDetailLevel(level);
	const label = `${TITLE()}: ${DETAIL_LABELS[level].short} ${name(level)}`;
	return (
		<button
			type="button"
			className="vp-pill-segment detail-level-toggle"
			data-testid="detail-level-toggle"
			data-level={level}
			aria-label={label}
			title={`${label} (${HINTS[level]()}) → ${DETAIL_LABELS[next].short} ${name(next)}`}
			onClick={() => set(next)}
		>
			<span className="detail-level-value">{DETAIL_LABELS[level].short}</span>
		</button>
	);
}

export function DetailLevelMenuGroup() {
	const { level, set } = useDetailLevel();
	return (
		<div className="view-menu-group" role="group" aria-label={TITLE()}>
			<span className="view-menu-label" aria-hidden="true">{TITLE()}</span>
			{DETAIL_LEVELS.map((value) => (
				<button type="button" key={value} role="menuitemradio" className={"view-menu-item" + (level === value ? " active" : "")} data-testid={`view-detail-${value}`} aria-checked={level === value} onClick={() => set(value)}>
					<span className="view-menu-mark" aria-hidden="true">{level === value ? "✓" : ""}</span>
					{DETAIL_LABELS[value].short} {name(value)}
					<small>{HINTS[value]()}</small>
				</button>
			))}
		</div>
	);
}
