// Generates the app icon (src/web/icons/icon-192.png): a dark full-bleed
// background with an accent "monitor pulse" trace, encoded as PNG via node:zlib.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BG = [0x14, 0x16, 0x1a] as const; // matches --bg
const FG = [0x4c, 0xc2, 0xff] as const; // matches --accent

// Pulse trace in normalized coords.
const TRACE: [number, number][] = [
	[0.12, 0.55], [0.3, 0.55], [0.38, 0.3], [0.46, 0.72], [0.54, 0.42], [0.6, 0.55], [0.88, 0.55],
];

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
	const dx = bx - ax, dy = by - ay;
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function render(size: number): Uint8Array {
	const rgba = new Uint8Array(size * size * 4);
	const half = size * 0.03; // trace half-thickness
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const u = (x + 0.5) / size, v = (y + 0.5) / size;
			let d = Infinity;
			for (let i = 0; i + 1 < TRACE.length; i++) {
				d = Math.min(d, distToSegment(u, v, TRACE[i][0], TRACE[i][1], TRACE[i + 1][0], TRACE[i + 1][1]));
			}
			// 1px antialiased edge
			const a = Math.max(0, Math.min(1, (half - d * size) + 0.5));
			const o = (y * size + x) * 4;
			for (let c = 0; c < 3; c++) rgba[o + c] = Math.round(BG[c] + (FG[c] - BG[c]) * a);
			rgba[o + 3] = 255;
		}
	}
	return rgba;
}

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

function crc32(buf: Uint8Array): number {
	let c = 0xffffffff;
	for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
	const out = Buffer.alloc(12 + data.length);
	out.writeUInt32BE(data.length, 0);
	out.write(type, 4, "ascii");
	out.set(data, 8);
	out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
	return out;
}

function encodePNG(size: number, rgba: Uint8Array): Buffer {
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0);
	ihdr.writeUInt32BE(size, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 6; // color type RGBA
	// Raw scanlines, each prefixed with filter byte 0.
	const raw = Buffer.alloc(size * (size * 4 + 1));
	for (let y = 0; y < size; y++) {
		raw[y * (size * 4 + 1)] = 0;
		raw.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1);
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", ihdr),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", new Uint8Array(0)),
	]);
}

const outDir = join(import.meta.dir, "..", "src", "web", "icons");
mkdirSync(outDir, { recursive: true });
const file = join(outDir, "icon-192.png");
writeFileSync(file, encodePNG(192, render(192)));
console.log(`wrote ${file}`);
