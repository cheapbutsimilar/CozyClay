// Read a STORE-only ZIP (src/zip-store.js writes nothing else) back into its entries, for the shot pack suites: what
// export_shot_pack wrote to disk is opened here the way an unzip would, not trusted from the tool's own answer.

/** @returns {Array<[string, Uint8Array]>} name and bytes of every entry, in archive order */
export function unzipStored(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = [];
	let offset = 0;
	while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
		const size = view.getUint32(offset + 18, true), nameLength = view.getUint16(offset + 26, true), extra = view.getUint16(offset + 28, true);
		const start = offset + 30 + nameLength + extra;
		files.push([new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength)), bytes.subarray(start, start + size)]);
		offset = start + size;
	}
	return files;
}
