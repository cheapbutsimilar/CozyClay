import { ko } from "../locale.js";
import "./reference-sheet.css";

/**
 * The mark a cast or prop row wears while its slot carries a reference sheet (hierarchy-model.js `sheet`): the number
 * of pictures, or a dot for a style note alone. It says who is described without opening each panel.
 */
export default function SheetBadge({ sheet }) {
	if (!sheet) return null;
	const title = ko(`Reference sheet: ${sheet.line}`, `레퍼런스 시트: ${sheet.line}`, `参考设定：${sheet.line}`);
	return <span className="sheet-badge" data-testid={`sheet-badge-${sheet.id}`} data-count={sheet.count} title={title} aria-label={title}>{sheet.count || "•"}</span>;
}
