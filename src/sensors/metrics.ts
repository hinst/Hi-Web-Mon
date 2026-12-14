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
	gpuName?: string;
	error?: string;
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
	const ramLoad = rs.find(
		(r) => r.type === "Load" && r.name === "Memory" && r.hardwareId.includes("ram"),
	);
	if (ramLoad) {
		m.ram = ramLoad.value;
	} else {
		const used = rs.find((r) => r.name === "Memory Used");
		const avail = rs.find((r) => r.name === "Memory Available");
		if (used && avail && used.value + avail.value > 0) {
			m.ram = (used.value / (used.value + avail.value)) * 100;
		}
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
		}
	}

	return m;
}
