// A look drawn from a model file (src/lowvis/looks lookPending: the mannequin) can be made only once that file is read.
// The rig character's model is made from the look the Studio draws (src/rig-model.js), so the Studio's stage holds a
// rig character back until then and draws it the moment the file is in.
import { useEffect, useState } from "react";
import { lookPending } from "../looks/index.js";
import { FIGURE } from "./figure.js";

/** Its children once look `look` (default: the look the Studio draws) can be made; nothing before. */
export function LookReady({ look = FIGURE ?? "block", children }) {
	const [, settled] = useState(0), pending = lookPending(look);
	useEffect(() => {
		let live = true;
		pending?.then(() => live && settled(n => n + 1));
		return () => { live = false; };
	}, [pending]);
	return pending ? null : children;
}
