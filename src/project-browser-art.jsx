// Start-screen art: the brand mark and the template thumbnail that fills both
// the card and the larger preview. Thumbnails are real studio renders, one per
// theme, made by tools/render-start-thumbs.mjs into public/thumbs/. A template
// without a render (a starter added since the last run) keeps the plain tile
// its wrapper already paints.
import { useState } from "react";
import { useUiTheme } from "./theme.js";

// Public assets sit at the build's base, which is "/" on the apex domain and
// "/CozyClay2-Director/" on GitHub Pages, so every path is joined to it.
const BASE = import.meta.env.BASE_URL;

export function TemplateThumb({ id }) {
	const theme = useUiTheme();
	const src = `${BASE}thumbs/${id}-${theme}.webp`;
	const [failed, setFailed] = useState(null);
	if (failed === src) return null;
	return <img className="v2-start-art" src={src} alt="" aria-hidden="true" draggable="false" decoding="async" onError={() => setFailed(src)} />;
}

export function BrandMark() {
	return <img className="v2-start-brand-mark" src={`${BASE}icons/icon-192.png`} alt="" aria-hidden="true" draggable="false" width="26" height="26" />;
}
