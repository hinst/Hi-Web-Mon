import type { Reading, Snapshot } from "./lhm.ts";
import type { WinDisk } from "./disks.ts";

/** One storage device's busy-time sample for the shared disk chart. */
export interface DiskMetric {
	id: string; // stable hardware id, e.g. "/nvme/2"
	name: string; // display label, e.g. "C:WDC"
	busy: number | null; // % busy time ("Total Activity")
}

/** Compact payload sent to the browser.
 * null means "no data" (rendered as a gap in the chart). */
export interface Metrics {
	t: string;
	ok: boolean;
	cpu: number | null;
	gpu: number | null;
	ram: number | null;
	vram: number | null;
	netUp: number | null; // KB/s
	netDown: number | null; // KB/s
	ramTotalGB?: number;
	vramTotalGB?: number;
	gpuName?: string;
	netName?: string;
	disks?: DiskMetric[];
	error?: string;
}

/** Converts a memory reading to GB using its unit suffix
 * (LHM reports RAM in GB but GPU memory in MB). */
function toGB(r: Reading): number {
	return /\bMB\b/i.test(r.raw) ? r.value / 1024 : r.value;
}

/** Normalizes a throughput reading to KB/s using its unit suffix. */
function toKBps(r: Reading): number {
	if (/\bGB\/s\b/i.test(r.raw)) return r.value * 1024 * 1024;
	if (/\bMB\/s\b/i.test(r.raw)) return r.value * 1024;
	if (/\bKB\/s\b/i.test(r.raw)) return r.value;
	return r.value / 1024; // B/s
}

/** Sequential drive labels: A, B, … Z, AA, AB, … */
function driveLetter(i: number): string {
	let n = i + 1;
	let s = "";
	while (n > 0) {
		n--;
		s = String.fromCharCode(65 + (n % 26)) + s;
		n = Math.floor(n / 26);
	}
	return s;
}

/** Resolves a storage device's Windows volume letters (e.g. "C:") by matching
 * its physical-drive index and model against the WMI disk map. Identical
 * models are told apart by index; a unique model matches even if its index
 * differs. Returns null when no letter can be resolved. */
function resolveLetters(model: string, index: number, winDisks?: WinDisk[]): string | null {
	if (!winDisks?.length || !Number.isInteger(index)) return null;
	const norm = (s: string) => s.trim().toLowerCase();
	const m = norm(model);
	const byIndex = winDisks.find((d) => d.index === index && norm(d.model) === m);
	if (byIndex?.letters.length) return byIndex.letters.join(",");
	const byModel = winDisks.filter((d) => norm(d.model) === m);
	if (byModel.length === 1 && byModel[0].letters.length) return byModel[0].letters.join(",");
	return null;
}

/** Picks CPU / GPU / RAM / VRAM usage, network throughput and disk busy time
 * from a snapshot. `activeIfaces`: OS interface names with a non-internal IPv4
 * address; LHM names its NIC hardware the same way. `winDisks`: physical-disk →
 * volume-letter map used to label the disk chart. */
export function select(
	snap: Snapshot,
	activeIfaces?: ReadonlySet<string>,
	winDisks?: WinDisk[],
): Metrics {
	const m: Metrics = {
		t: snap.time.toISOString(),
		ok: true,
		cpu: null,
		gpu: null,
		ram: null,
		vram: null,
		netUp: null,
		netDown: null,
	};
	const rs = snap.readings;

	// CPU: "CPU Total" load.
	const cpu = rs.find((r) => r.type === "Load" && r.name === "CPU Total");
	if (cpu) m.cpu = cpu.value;

	// GPU: "GPU Core" load; prefer discrete (NVIDIA/AMD) over integrated.
	const isDiscrete = (r: Reading) => {
		const hw = r.hardware.toLowerCase();
		return hw.includes("nvidia") || hw.includes("amd") || hw.includes("radeon");
	};
	const gpu =
		rs.find((r) => r.type === "Load" && r.name === "GPU Core" && isDiscrete(r)) ??
		rs.find((r) => r.type === "Load" && r.name === "GPU Core");
	if (gpu) {
		m.gpu = gpu.value;
		m.gpuName = gpu.hardware;
	}

	// RAM: prefer a Load sensor named "Memory"; otherwise Used/(Used+Available).
	// Only the physical RAM node ("/ram"): LHM also exposes "Virtual Memory"
	// ("/vram", RAM + pagefile) with identically named sensors.
	const isRam = (r: Reading) => r.hardwareId.startsWith("/ram");
	const ramUsed = rs.find((r) => isRam(r) && r.name === "Memory Used");
	const ramAvail = rs.find((r) => isRam(r) && r.name === "Memory Available");
	const ramSumOk = ramUsed && ramAvail && ramUsed.value + ramAvail.value > 0;
	if (ramSumOk) {
		// LHM rounds Used/Available to 0.1 GB, so their sum jitters by ±0.1 GB;
		// physical capacity is a whole number of GB — round to keep the axis stable.
		m.ramTotalGB = Math.round(toGB(ramUsed) + toGB(ramAvail));
	}
	const ramLoad = rs.find(
		(r) => r.type === "Load" && r.name === "Memory" && isRam(r),
	);
	if (ramLoad) {
		m.ram = ramLoad.value;
	} else if (ramSumOk) {
		m.ram = (ramUsed.value / (ramUsed.value + ramAvail.value)) * 100;
	}

	// VRAM: GPU Memory Used / GPU Memory Total on the selected GPU.
	if (gpu) {
		const gpuID = gpu.hardwareId;
		let used = rs.find((r) => r.hardwareId === gpuID && r.name === "GPU Memory Used");
		let total = rs.find((r) => r.hardwareId === gpuID && r.name === "GPU Memory Total");
		if (!used) {
			// Intel fallback: D3D dedicated memory.
			used = rs.find((r) => r.name === "D3D Dedicated Memory Used");
			total = rs.find((r) => r.name === "D3D Dedicated Memory Total");
		}
		if (used && total && total.value > 0) {
			m.vram = (used.value / total.value) * 100;
			m.vramTotalGB = toGB(total);
		}
	}

	// Network: the primary adapter carries the most cumulative traffic.
	const nics = new Map<string, Reading[]>();
	for (const r of rs) {
		if (!r.hardwareId.startsWith("/nic/")) continue;
		const list = nics.get(r.hardwareId);
		if (list) list.push(r);
		else nics.set(r.hardwareId, [r]);
	}
	let candidates = [...nics.values()];
	if (activeIfaces?.size) {
		const active = candidates.filter((list) => activeIfaces.has(list[0].hardware));
		if (active.length) candidates = active;
	}
	let best: Reading[] | undefined;
	let bestTraffic = -1;
	let bestSpeed = -1;
	for (const list of candidates) {
		const sum = (name: string) => list.find((r) => r.name === name)?.value ?? 0;
		const traffic = sum("Data Uploaded") + sum("Data Downloaded");
		const speed = sum("Upload Speed") + sum("Download Speed");
		if (traffic > bestTraffic || (traffic === bestTraffic && speed > bestSpeed)) {
			best = list;
			bestTraffic = traffic;
			bestSpeed = speed;
		}
	}
	if (best) {
		m.netName = best[0].hardware;
		const up = best.find((r) => r.name === "Upload Speed");
		const down = best.find((r) => r.name === "Download Speed");
		if (up) m.netUp = toKBps(up);
		if (down) m.netDown = toKBps(down);
	}

	// Disks: every storage device's % busy time ("Total Activity" load),
	// all drawn on one shared chart.
	const diskGroups = new Map<string, Reading[]>();
	for (const r of rs) {
		if (!/^\/(hdd|ssd|nvme)\//.test(r.hardwareId)) continue;
		const list = diskGroups.get(r.hardwareId);
		if (list) list.push(r);
		else diskGroups.set(r.hardwareId, [r]);
	}
	if (diskGroups.size) {
		const entries = [...diskGroups.entries()].sort(([a], [b]) =>
			a.localeCompare(b, undefined, { numeric: true }),
		);
		// Short label: Windows drive letter + the model's first word
		// (e.g. "C:WDC"); sequential letters when no map is available.
		m.disks = entries.map(([id, list], i) => {
			const model = list[0].hardware;
			const first = model.trim().split(/\s+/)[0] || "Disk";
			const letters = resolveLetters(model, Number(id.split("/").pop()), winDisks);
			const activity = list.find(
				(r) => r.type === "Load" && r.name === "Total Activity",
			);
			return {
				id,
				name: `${letters ?? driveLetter(i)}${first}`,
				busy: activity ? activity.value : null,
			};
		});
	}

	return m;
}
