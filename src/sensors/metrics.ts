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
	t: string; // sample time, ISO 8601 UTC (e.g. "2026-02-10T12:34:56.789Z")
	ok: boolean;
	cpu: number | null;
	cpuTemp: number | null; // °C
	gpu: number | null;
	gpuTemp: number | null; // °C, hot spot only
	ram: number | null;
	vram: number | null;
	vramShared: number | null; // GPU memory spilled into system RAM, % of dedicated total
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

/** Resolves a storage device's Windows volume letters (e.g. "C:") from the
 * WMI disk map, matching by physical-drive index and model. */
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

/** Groups readings by hardware id, keeping only devices whose id matches. */
function groupByHardware(
	rs: Reading[],
	matches: (id: string) => boolean,
): Map<string, Reading[]> {
	const groups = new Map<string, Reading[]>();
	for (const r of rs) {
		if (!matches(r.hardwareId)) continue;
		const list = groups.get(r.hardwareId);
		if (list) list.push(r);
		else groups.set(r.hardwareId, [r]);
	}
	return groups;
}

/** CPU: "CPU Total" load; returns the reading itself — the temperature
 * selection needs its hardware id. */
function selectCpu(rs: Reading[]): Reading | undefined {
	return rs.find((r) => r.type === "Load" && r.name === "CPU Total");
}

/** CPU temperature on the same hardware as the load sensor: prefer the
 * package/Tdie sensor, then core aggregates, then any core temperature. */
function selectCpuTemp(rs: Reading[], cpu: Reading | undefined): number | null {
	if (!cpu) return null;
	const temps = rs.filter(
		(r) => r.type === "Temperature" && r.hardwareId === cpu.hardwareId,
	);
	const preferred = [
		"CPU Package", // Intel
		"Core (Tctl/Tdie)", // AMD
		"Core (Tdie)",
		"Core Max",
		"Core Average",
	];
	for (const name of preferred) {
		const t = temps.find((r) => r.name === name);
		if (t) return t.value;
	}
	return temps[0]?.value ?? null;
}

/** GPU: "GPU Core" load; prefer discrete (NVIDIA/AMD) over integrated.
 * Returns the reading itself — VRAM selection needs its hardware id. */
function selectGpu(rs: Reading[]): Reading | undefined {
	const isDiscrete = (r: Reading) => {
		const hw = r.hardware.toLowerCase();
		return hw.includes("nvidia") || hw.includes("amd") || hw.includes("radeon");
	};
	return (
		rs.find((r) => r.type === "Load" && r.name === "GPU Core" && isDiscrete(r)) ??
		rs.find((r) => r.type === "Load" && r.name === "GPU Core")
	);
}

/** GPU temperature: the "GPU Hot Spot" sensor on the selected GPU only. */
function selectGpuTemp(rs: Reading[], gpu: Reading | undefined): number | null {
	if (!gpu) return null;
	return rs.find(
		(r) =>
			r.type === "Temperature" &&
			r.name === "GPU Hot Spot" &&
			r.hardwareId === gpu.hardwareId,
	)?.value ?? null;
}

/** RAM: prefer a Load sensor named "Memory"; otherwise Used/(Used+Available).
 * Only the physical RAM node ("/ram"): LHM also exposes "Virtual Memory"
 * ("/vram", RAM + pagefile) with identically named sensors. */
function selectRam(rs: Reading[]): { ram: number | null; ramTotalGB?: number } {
	const isRam = (r: Reading) => r.hardwareId.startsWith("/ram");
	const ramUsed = rs.find((r) => isRam(r) && r.name === "Memory Used");
	const ramAvail = rs.find((r) => isRam(r) && r.name === "Memory Available");
	const ramSumOk = ramUsed && ramAvail && ramUsed.value + ramAvail.value > 0;
	const out: { ram: number | null; ramTotalGB?: number } = { ram: null };
	if (ramSumOk) {
		// LHM rounds Used/Available to 0.1 GB, so their sum jitters by ±0.1 GB;
		// physical capacity is a whole number of GB — round to keep the axis stable.
		out.ramTotalGB = Math.round(toGB(ramUsed) + toGB(ramAvail));
	}
	const ramLoad = rs.find(
		(r) => r.type === "Load" && r.name === "Memory" && isRam(r),
	);
	if (ramLoad) {
		out.ram = ramLoad.value;
	} else if (ramSumOk) {
		out.ram = (ramUsed.value / (ramUsed.value + ramAvail.value)) * 100;
	}
	return out;
}

/** VRAM: GPU Memory Used / GPU Memory Total on the selected GPU. */
function selectVram(
	rs: Reading[],
	gpu: Reading | undefined,
): { vram: number | null; vramShared: number | null; vramTotalGB?: number } {
	const out: { vram: number | null; vramShared: number | null; vramTotalGB?: number } = {
		vram: null,
		vramShared: null,
	};
	if (!gpu) return out;
	const gpuID = gpu.hardwareId;
	let used = rs.find((r) => r.hardwareId === gpuID && r.name === "GPU Memory Used");
	let total = rs.find((r) => r.hardwareId === gpuID && r.name === "GPU Memory Total");
	if (!used) {
		// Intel fallback: D3D dedicated memory.
		used = rs.find((r) => r.name === "D3D Dedicated Memory Used");
		total = rs.find((r) => r.name === "D3D Dedicated Memory Total");
	}
	if (used && total && total.value > 0) {
		out.vram = (used.value / total.value) * 100;
		out.vramTotalGB = toGB(total);
		// Prefer the same hardware as the dedicated sensor.
		const shared =
			rs.find((r) => r.hardwareId === used.hardwareId && r.name === "D3D Shared Memory Used") ??
			rs.find((r) => r.name === "D3D Shared Memory Used");
		if (shared) out.vramShared = (shared.value / total.value) * 100;
	}
	return out;
}

/** Network: the primary adapter carries the most cumulative traffic. */
function selectNet(
	rs: Reading[],
	activeIfaces?: ReadonlySet<string>,
): { netName?: string; netUp: number | null; netDown: number | null } {
	const nics = groupByHardware(rs, (id) => id.startsWith("/nic/"));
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
	const out: { netName?: string; netUp: number | null; netDown: number | null } = {
		netUp: null,
		netDown: null,
	};
	if (best) {
		out.netName = best[0].hardware;
		const up = best.find((r) => r.name === "Upload Speed");
		const down = best.find((r) => r.name === "Download Speed");
		if (up) out.netUp = toKBps(up);
		if (down) out.netDown = toKBps(down);
	}
	return out;
}

/** Disks: "Total Activity" load per storage device. */
function selectDisks(rs: Reading[], winDisks?: WinDisk[]): DiskMetric[] | undefined {
	const diskGroups = groupByHardware(rs, (id) => /^\/(hdd|ssd|nvme)\//.test(id));
	if (!diskGroups.size) return undefined;
	const entries = [...diskGroups.entries()].sort(([a], [b]) =>
		a.localeCompare(b, undefined, { numeric: true }),
	);
	return entries.map(([id, list], i) => {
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

/** Picks CPU / GPU / RAM / VRAM usage, network throughput and disk busy time
 * from a snapshot. `activeIfaces`: OS interface names with a non-internal IPv4
 * address; LHM names its NIC hardware the same way. `winDisks`: physical-disk →
 * volume-letter map used to label the disk chart. */
export function select(
	snap: Snapshot,
	activeIfaces?: ReadonlySet<string>,
	winDisks?: WinDisk[],
): Metrics {
	const rs = snap.readings;
	const cpu = selectCpu(rs);
	const gpu = selectGpu(rs);
	const m: Metrics = {
		t: snap.time.toISOString(),
		ok: true,
		cpu: cpu?.value ?? null,
		cpuTemp: selectCpuTemp(rs, cpu),
		gpu: null,
		gpuTemp: null,
		ram: null,
		vram: null,
		vramShared: null,
		netUp: null,
		netDown: null,
	};
	if (gpu) {
		m.gpu = gpu.value;
		m.gpuName = gpu.hardware;
	}
	m.gpuTemp = selectGpuTemp(rs, gpu);
	Object.assign(m, selectRam(rs), selectVram(rs, gpu), selectNet(rs, activeIfaces));
	const disks = selectDisks(rs, winDisks);
	if (disks) m.disks = disks;
	return m;
}