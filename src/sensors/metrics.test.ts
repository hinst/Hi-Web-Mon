import { expect, test } from "bun:test";
import { hardwareID, parseValue, type Reading } from "./lhm.ts";
import { select } from "./metrics.ts";

test("parseValue", () => {
	const cases: [string, number | null][] = [
		["12,3 %", 12.3],
		["45.0 °C", 45.0],
		["1,234 GB", 1.234],
		["0 %", 0],
		["–", null],
		["", null],
	];
	for (const [input, want] of cases) {
		expect(parseValue(input)).toBe(want);
	}
});

test("select", () => {
	const readings: Reading[] = [
		// Virtual Memory (RAM + pagefile) appears before physical RAM in LHM's
		// tree and uses the same sensor names; it must not be picked for RAM.
		{ hardware: "Virtual Memory", hardwareId: "/vram", name: "Memory", type: "Load", sensorId: "/vram/load/1", value: 65.3, raw: "65,3 %" },
		{ hardware: "Virtual Memory", hardwareId: "/vram", name: "Memory Used", type: "Data", sensorId: "/vram/data/2", value: 71.8, raw: "71,8 GB" },
		{ hardware: "Virtual Memory", hardwareId: "/vram", name: "Memory Available", type: "Data", sensorId: "/vram/data/3", value: 38.2, raw: "38,2 GB" },
		{ hardware: "Intel Core i7", hardwareId: "/intelcpu/0", name: "CPU Total", type: "Load", sensorId: "/intelcpu/0/load/0", value: 23.5, raw: "23,5 %" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Core", type: "Load", sensorId: "/gpu/0/load/0", value: 61, raw: "61,0 %" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Memory Used", type: "SmallData", sensorId: "/gpu/0/smalldata/0", value: 2048, raw: "2048 MB" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Memory Total", type: "SmallData", sensorId: "/gpu/0/smalldata/1", value: 10240, raw: "10240 MB" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory", type: "Load", sensorId: "/ram/load/0", value: 50, raw: "50,0 %" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory Used", type: "SmallData", sensorId: "/ram/data/0", value: 8, raw: "8 GB" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory Available", type: "SmallData", sensorId: "/ram/data/1", value: 8, raw: "8 GB" },
	];
	const m = select({ time: new Date(), readings });
	expect(m.ok).toBe(true);
	expect(m.cpu).toBe(23.5);
	expect(m.gpu).toBe(61);
	expect(m.ram).toBe(50);
	expect(m.vram).toBe(20);
	expect(m.ramTotalGB).toBe(16);
	expect(m.vramTotalGB).toBe(10); // 10240 MB -> GB
	expect(m.gpuName).toBe("NVIDIA GeForce RTX 3080");
});

test("ram total is rounded to whole GB (Used/Available jitter by ±0.1)", () => {
	const readings: Reading[] = [
		{ hardware: "Total Memory", hardwareId: "/ram", name: "Memory Used", type: "Data", sensorId: "/ram/data/0", value: 39.7, raw: "39,7 GB" },
		{ hardware: "Total Memory", hardwareId: "/ram", name: "Memory Available", type: "Data", sensorId: "/ram/data/1", value: 24.2, raw: "24,2 GB" },
	];
	const m = select({ time: new Date(), readings });
	expect(m.ramTotalGB).toBe(64);
	expect(m.ram).toBeCloseTo((39.7 / 63.9) * 100, 5);
});

test("hardwareID", () => {
	expect(hardwareID("/intelcpu/0/load/0")).toBe("/intelcpu/0");
});
