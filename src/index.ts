import { networkInterfaces } from "node:os";
import { parseArgs } from "node:util";
import { recentSamples } from "./history.ts";
import { errMsg, LHM } from "./sensors/lhm.ts";
import { select, type Metrics } from "./sensors/metrics.ts";
import { queryWinDisks, type WinDisk } from "./sensors/disks.ts";

// UI assets. `type: "file"` imports resolve to real paths in dev and get
// embedded into the single-file exe by `bun build --compile`.
import indexHTMLFile from "./web/index.html" with { type: "file" };
// `type: "file"` yields a path string; bun-types models plain HTML imports as HTMLBundle.
const indexHTML = indexHTMLFile as unknown as string;
// Bundled frontend (React + Chart.js): `bun run build:web` produces dist/app.js + dist/app.css.
import appJS from "../dist/app.js" with { type: "file" };
import appCSS from "../dist/app.css" with { type: "file" };
// Favicon / touch icon (see scripts/gen-icons.ts).
import icon192 from "./web/icons/icon-192.png" with { type: "file" };

// Accept Go-style single-dash flags (-addr) as well as --addr.
const argv = process.argv
	.slice(2)
	.map((a) => (/^-(addr|lhm|interval)(=|$)/.test(a) ? "-" + a : a));
const { values: flags } = parseArgs({
	args: argv,
	options: {
		addr: { type: "string", default: ":30003" },
		lhm: { type: "string", default: "http://localhost:8085/data.json" },
		interval: { type: "string", default: "2s" },
	},
});

/** Parses Go-style durations: "500ms", "1s", "2m", "1h". */
function parseDuration(s: string): number {
	const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)$/.exec(s);
	if (!m) throw new Error(`invalid interval ${JSON.stringify(s)} (use e.g. 500ms, 1s, 2m)`);
	const unit = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as "ms" | "s" | "m" | "h"];
	return Number(m[1]) * unit;
}

/** Splits ":30003" / "localhost:9000" into Bun.serve options. */
function parseAddr(addr: string): { hostname?: string; port: number } {
	const i = addr.lastIndexOf(":");
	const port = Number(i < 0 ? addr : addr.slice(i + 1));
	if (!Number.isInteger(port) || port < 0 || port > 65535) {
		throw new Error(`invalid addr ${JSON.stringify(addr)}`);
	}
	const host = i < 0 ? "" : addr.slice(0, i);
	return { hostname: host || undefined, port };
}

/** Non-internal IPv4 addresses, for printing URLs reachable from the LAN. */
function lanAddresses(): string[] {
	const addrs: string[] = [];
	for (const ifaces of Object.values(networkInterfaces())) {
		for (const iface of ifaces ?? []) {
			if (iface.family === "IPv4" && !iface.internal) addrs.push(iface.address);
		}
	}
	return addrs;
}

/** Names of interfaces with a non-internal IPv4 address. */
function activeIfaceNames(): Set<string> {
	const names = new Set<string>();
	for (const [name, addrs] of Object.entries(networkInterfaces())) {
		if (addrs?.some((a) => a.family === "IPv4" && !a.internal)) names.add(name);
	}
	return names;
}

const intervalMs = parseDuration(flags.interval!);
const { hostname, port } = parseAddr(flags.addr!);
const src = new LHM(flags.lhm!);

// Physical-disk → drive-letter map for the disk chart (Windows only).
let winDisks: WinDisk[] = [];
if (process.platform === "win32") {
	winDisks = await queryWinDisks();
	setInterval(async () => {
		const next = await queryWinDisks();
		if (next.length) winDisks = next;
	}, 60_000);
}

// Hub: fans out SSE payloads to all connected browsers.
const clients = new Set<ReadableStreamDefaultController<string>>();
let history: Metrics[] = [];

function broadcast(payload: string): void {
	const frame = `data: ${payload}\n\n`;
	for (const c of clients) {
		try {
			c.enqueue(frame);
		} catch {
			clients.delete(c); // slow/dead client: drop rather than block
		}
	}
}

async function pollOnce(): Promise<Metrics> {
	try {
		return select(await src.poll(), activeIfaceNames(), winDisks);
	} catch (err) {
		return {
			t: new Date().toISOString(),
			ok: false,
			cpu: null,
			cpuTemp: null,
			gpu: null,
			gpuTemp: null,
			ram: null,
			vram: null,
			vramShared: null,
			netUp: null,
			netDown: null,
			error: errMsg(err),
		};
	}
}

setInterval(async () => {
	const sample = await pollOnce();
	history.push(sample);
	history = recentSamples(history, Date.now());
	broadcast(JSON.stringify(sample));
}, intervalMs);

function sseResponse(req: Request): Response {
	let ctrl!: ReadableStreamDefaultController<string>;
	const stream = new ReadableStream<string>({
		start(c) {
			ctrl = c;
			clients.add(c);
			history = recentSamples(history, Date.now());
			c.enqueue(`event: history\ndata: ${JSON.stringify(history)}\n\n`);
		},
		cancel() {
			clients.delete(ctrl);
		},
	});
	req.signal.addEventListener("abort", () => {
		clients.delete(ctrl);
		try {
			ctrl.close();
		} catch {
			// already closed
		}
	});
	return new Response(stream, {
		headers: {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache",
			Connection: "keep-alive",
		},
	});
}

const staticFiles = new Map<string, string>([
	["/", indexHTML],
	["/index.html", indexHTML],
	["/app.js", appJS],
	["/app.css", appCSS],
	["/icon-192.png", icon192],
]);

const server = Bun.serve({
	hostname,
	port,
	async fetch(req) {
		const { pathname } = new URL(req.url);
		if (pathname === "/events") return sseResponse(req);
		if (pathname === "/api/sensors") {
			// Debug: all raw sensors, useful when tweaking metric selection.
			try {
				const snap = await src.poll();
				return Response.json({ time: snap.time.toISOString(), readings: snap.readings });
			} catch (err) {
				return Response.json({ error: errMsg(err) }, { status: 502 });
			}
		}
		const file = staticFiles.get(pathname);
		if (file) return new Response(Bun.file(file));
		return new Response("Not Found", { status: 404 });
	},
});

console.log(
	`Hi-Web-Mon on http://${hostname ?? "localhost"}:${server.port} (LHM: ${flags.lhm}, interval ${flags.interval})`,
);
// Bound to all interfaces: also show LAN URLs for browsers on other devices.
if (!hostname) {
	for (const addr of lanAddresses()) {
		console.log(`  network: http://${addr}:${server.port}`);
	}
}
