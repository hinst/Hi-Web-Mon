import type { Reading, Snapshot } from "./lhm.ts";

/** Compact payload sent to the browser: four usage percentages.
 * null means "no data" (rendered as a gap in the chart). */
export interface Metrics {
	t: string;
	ok: boolean;
	cpu: number | null;
	gpu: number | null;
	ram: number | null;
	vram: number | null;
	ramTotalGB?: number;
	vramTotalGB?: number;
	gpuName?: string;
	error?: string;
}

/** Converts a memory reading to GB using its unit suffix
 * (LHM reports RAM in GB but GPU memory in MB). */
function toGB(r: Reading): number {
	return /\bMB\b/i.test(r.raw) ? r.value / 1024 : r.value;
}

/** Picks CPU / GPU / RAM / VRAM usage from a snapshot. */
export function select(snap: Snapshot): Metrics {
	const m: Metrics = {
		t: snap.time.toISOString(),
		ok: true,
		cpu: null,
		gpu: null,
		ram: null,
		vram: null,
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
	if (ramUsed && ramAvail && ramUsed.value + ramAvail.value > 0) {
		// LHM rounds Used/Available to 0.1 GB, so their sum jitters by ±0.1 GB;
		// physical capacity is a whole number of GB — round to keep the axis stable.
		m.ramTotalGB = Math.round(toGB(ramUsed) + toGB(ramAvail));
	}
	const ramLoad = rs.find(
		(r) => r.type === "Load" && r.name === "Memory" && isRam(r),
	);
	if (ramLoad) {
		m.ram = ramLoad.value;
	} else if (ramUsed && ramAvail && ramUsed.value + ramAvail.value > 0) {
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

	return m;
}
