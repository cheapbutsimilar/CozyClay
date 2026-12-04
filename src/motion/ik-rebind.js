// Whether a character's keyed IK corrections can be evaluated on `rig`, binding the state to that rig first when it
// still holds another one. A rig is rebuilt under a character that is not the active one whenever its drawn model
// changes (the blockout detail level, part colours); only the active character's state is rebound by App's effect, and
// the others kept the chains of the rig that was replaced, so their keyed poses dropped out of playback and exports
// until the motion document was next projected. The binding is the one domains/motion.js project() makes.
// A character with no keys, and a rig IK cannot drive (resolveIkRig answers null), are left as they are.
import { resolveIkRig } from "./ik.js";

export function ikEvaluableOn(ikState, rig) {
	if (!ikState || !rig || !(ikState.keys?.size > 0)) return false;
	if (ikState.rig !== rig) {
		const resolved = resolveIkRig(rig);
		if (!resolved) return false;
		Object.assign(ikState, resolved, { rig });
	}
	return Boolean(ikState.chains);
}
