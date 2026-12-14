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
		// Virtual Memory sensors share the physical RAM sensor names.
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
	expect(m.vramTotalGB).toBe(10);
	expect(m.gpuName).toBe("NVIDIA GeForce RTX 3080");
});

test("ram total is rounded to whole GB", () => {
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

/** One NIC's sensor set, as LHM reports it. */
const nic = (
	id: string,
	hardware: string,
	upGB: number,
	downGB: number,
	upKBps: number,
	downKBps: number,
): Reading[] => [
	{ hardware, hardwareId: id, name: "Data Uploaded", type: "Data", sensorId: `${id}/data/2`, value: upGB, raw: `${upGB} GB` },
	{ hardware, hardwareId: id, name: "Data Downloaded", type: "Data", sensorId: `${id}/data/3`, value: downGB, raw: `${downGB} GB` },
	{ hardware, hardwareId: id, name: "Upload Speed", type: "Throughput", sensorId: `${id}/throughput/7`, value: upKBps, raw: `${upKBps} KB/s` },
	{ hardware, hardwareId: id, name: "Download Speed", type: "Throughput", sensorId: `${id}/throughput/8`, value: downKBps, raw: `${downKBps} KB/s` },
];

test("network picks the busiest OS-active adapter", () => {
	const readings: Reading[] = [
		...nic("/nic/a", "vEthernet (WSL)", 0, 0, 0, 0),
		...nic("/nic/b", "Ethernet", 1.5, 4.3, 1.2, 5.9),
		// Busier, but no non-internal IPv4 address on the OS side.
		...nic("/nic/c", "WiFi", 99, 99, 100, 100),
	];
	const m = select({ time: new Date(), readings }, new Set(["Ethernet", "vEthernet (WSL)"]));
	expect(m.netName).toBe("Ethernet");
	expect(m.netUp).toBe(1.2);
	expect(m.netDown).toBe(5.9);
});

test("network without OS interface names falls back to all adapters", () => {
	const readings: Reading[] = [
		...nic("/nic/a", "Ethernet", 0, 0, 0, 0),
		...nic("/nic/b", "WiFi", 2, 3, 1, 2),
	];
	const m = select({ time: new Date(), readings });
	expect(m.netName).toBe("WiFi");
	expect(m.netUp).toBe(1);
	expect(m.netDown).toBe(2);
});

test("network breaks traffic ties by current speed", () => {
	const readings: Reading[] = [
		...nic("/nic/a", "Ethernet", 1, 1, 0, 0),
		...nic("/nic/b", "WiFi", 1, 1, 5, 5),
	];
	const m = select({ time: new Date(), readings });
	expect(m.netName).toBe("WiFi");
});

test("network normalizes throughput units to KB/s", () => {
	const readings = nic("/nic/a", "Ethernet", 0, 0, 0, 0);
	readings[3] = { ...readings[3], value: 1.5, raw: "1,5 MB/s" };
	const m = select({ time: new Date(), readings });
	expect(m.netDown).toBe(1536);
});

test("network without sensors", () => {
	const m = select({ time: new Date(), readings: [] });
	expect(m.netUp).toBeNull();
	expect(m.netDown).toBeNull();
	expect(m.netName).toBeUndefined();
});
