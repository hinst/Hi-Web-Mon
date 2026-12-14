import { expect, test } from "bun:test";
import { hardwareID, parseValue, type Reading } from "./lhm.ts";
import { select } from "./metrics.ts";
import type { WinDisk } from "./disks.ts";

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
		{ hardware: "Intel Core i7", hardwareId: "/intelcpu/0", name: "CPU Package", type: "Temperature", sensorId: "/intelcpu/0/temperature/0", value: 52.5, raw: "52,5 °C" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Core", type: "Load", sensorId: "/gpu/0/load/0", value: 61, raw: "61,0 %" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Hot Spot", type: "Temperature", sensorId: "/gpu/0/temperature/1", value: 71.5, raw: "71,5 °C" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Memory Used", type: "SmallData", sensorId: "/gpu/0/smalldata/0", value: 2048, raw: "2048 MB" },
		{ hardware: "NVIDIA GeForce RTX 3080", hardwareId: "/gpu/0", name: "GPU Memory Total", type: "SmallData", sensorId: "/gpu/0/smalldata/1", value: 10240, raw: "10240 MB" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory", type: "Load", sensorId: "/ram/load/0", value: 50, raw: "50,0 %" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory Used", type: "SmallData", sensorId: "/ram/data/0", value: 8, raw: "8 GB" },
		{ hardware: "Generic Memory", hardwareId: "/ram", name: "Memory Available", type: "SmallData", sensorId: "/ram/data/1", value: 8, raw: "8 GB" },
	];
	const m = select({ time: new Date(), readings });
	expect(m.ok).toBe(true);
	expect(m.cpu).toBe(23.5);
	expect(m.cpuTemp).toBe(52.5);
	expect(m.gpu).toBe(61);
	expect(m.gpuTemp).toBe(71.5);
	expect(m.ram).toBe(50);
	expect(m.vram).toBe(20);
	expect(m.vramShared).toBeNull();
	expect(m.ramTotalGB).toBe(16);
	expect(m.vramTotalGB).toBe(10);
	expect(m.gpuName).toBe("NVIDIA GeForce RTX 3080");
});

const cpuLoad = (id: string): Reading =>
	({ hardware: "CPU", hardwareId: id, name: "CPU Total", type: "Load", sensorId: `${id}/load/0`, value: 10, raw: "10 %" });
const cpuTemp = (id: string, name: string, value: number): Reading =>
	({ hardware: "CPU", hardwareId: id, name, type: "Temperature", sensorId: `${id}/temperature/0`, value, raw: `${value} °C` });

test("cpuTemp prefers package/Tdie over per-core sensors", () => {
	const readings = [
		cpuLoad("/intelcpu/0"),
		cpuTemp("/intelcpu/0", "CPU Core #1", 40),
		cpuTemp("/intelcpu/0", "Core Max", 48),
		cpuTemp("/intelcpu/0", "CPU Package", 55),
		// Temperatures of other hardware must not leak in.
		cpuTemp("/gpu/0", "GPU Core", 70),
	];
	expect(select({ time: new Date(), readings }).cpuTemp).toBe(55);
});

test("cpuTemp falls back to Tdie, then any core temperature", () => {
	const amd = [
		cpuLoad("/amdcpu/0"),
		cpuTemp("/amdcpu/0", "Core (Tctl/Tdie)", 62),
		cpuTemp("/amdcpu/0", "CPU Core #1", 50),
	];
	expect(select({ time: new Date(), readings: amd }).cpuTemp).toBe(62);
	const coresOnly = [
		cpuLoad("/intelcpu/0"),
		cpuTemp("/intelcpu/0", "CPU Core #1", 41),
	];
	expect(select({ time: new Date(), readings: coresOnly }).cpuTemp).toBe(41);
});

test("cpuTemp is null without a CPU load or temperature sensor", () => {
	expect(select({ time: new Date(), readings: [] }).cpuTemp).toBeNull();
	expect(select({ time: new Date(), readings: [cpuLoad("/intelcpu/0")] }).cpuTemp).toBeNull();
});

const gpuTempReading = (id: string, hardware: string, name: string, value: number): Reading =>
	({ hardware, hardwareId: id, name, type: "Temperature", sensorId: `${id}/temperature/0`, value, raw: `${value} °C` });

test("gpuTemp uses only the Hot Spot sensor on the selected GPU", () => {
	const readings = [
		...gpuMem("/gpu/0", "NVIDIA GeForce RTX 3080", 2048, 10240, null),
		// Core temperature must not be used as a fallback.
		gpuTempReading("/gpu/0", "NVIDIA GeForce RTX 3080", "GPU Core", 60),
		gpuTempReading("/gpu/0", "NVIDIA GeForce RTX 3080", "GPU Hot Spot", 78),
		// Hot spot of another GPU must not leak in.
		gpuTempReading("/gpu/1", "NVIDIA GeForce RTX 3080", "GPU Hot Spot", 90),
	];
	expect(select({ time: new Date(), readings }).gpuTemp).toBe(78);
});

test("gpuTemp is null without a Hot Spot sensor", () => {
	const noHotSpot = [
		...gpuMem("/gpu/0", "NVIDIA GeForce RTX 3080", 2048, 10240, null),
		gpuTempReading("/gpu/0", "NVIDIA GeForce RTX 3080", "GPU Core", 60),
	];
	expect(select({ time: new Date(), readings: noHotSpot }).gpuTemp).toBeNull();
	expect(select({ time: new Date(), readings: [] }).gpuTemp).toBeNull();
});

/** GPU memory sensors incl. D3D shared, as LHM reports. */
const gpuMem = (id: string, hardware: string, usedMB: number, totalMB: number, sharedMB: number | null): Reading[] => {
	const rs: Reading[] = [
		{ hardware, hardwareId: id, name: "GPU Core", type: "Load", sensorId: `${id}/load/0`, value: 10, raw: "10 %" },
		{ hardware, hardwareId: id, name: "GPU Memory Used", type: "SmallData", sensorId: `${id}/smalldata/0`, value: usedMB, raw: `${usedMB} MB` },
		{ hardware, hardwareId: id, name: "GPU Memory Total", type: "SmallData", sensorId: `${id}/smalldata/2`, value: totalMB, raw: `${totalMB} MB` },
	];
	if (sharedMB !== null) {
		rs.push({ hardware, hardwareId: id, name: "D3D Shared Memory Used", type: "SmallData", sensorId: `${id}/smalldata/6`, value: sharedMB, raw: `${sharedMB} MB` });
	}
	return rs;
};

test("vram shared reports the spill into RAM, scaled to dedicated total", () => {
	// 2 GB dedicated used of 10 GB; 0.5 GB spilled into system RAM.
	const m = select({ time: new Date(), readings: gpuMem("/gpu-amd/0", "AMD Radeon RX 7900", 2048, 10240, 512) });
	expect(m.vram).toBe(20);
	expect(m.vramShared).toBe(5); // 512 / 10240
	expect(m.vramTotalGB).toBe(10);
});

test("vram shared without a shared sensor is null", () => {
	const m = select({ time: new Date(), readings: gpuMem("/gpu/0", "NVIDIA GeForce RTX 3080", 2048, 10240, null) });
	expect(m.vram).toBe(20);
	expect(m.vramShared).toBeNull();
});

test("vram shared follows the Intel D3D dedicated fallback", () => {
	const readings: Reading[] = [
		{ hardware: "Intel UHD", hardwareId: "/gpu-intel/0", name: "GPU Core", type: "Load", sensorId: "/gpu-intel/0/load/0", value: 5, raw: "5 %" },
		{ hardware: "Intel UHD", hardwareId: "/gpu-intel/0", name: "D3D Dedicated Memory Used", type: "SmallData", sensorId: "/gpu-intel/0/smalldata/3", value: 1024, raw: "1024 MB" },
		{ hardware: "Intel UHD", hardwareId: "/gpu-intel/0", name: "D3D Dedicated Memory Total", type: "SmallData", sensorId: "/gpu-intel/0/smalldata/5", value: 4096, raw: "4096 MB" },
		{ hardware: "Intel UHD", hardwareId: "/gpu-intel/0", name: "D3D Shared Memory Used", type: "SmallData", sensorId: "/gpu-intel/0/smalldata/6", value: 2048, raw: "2048 MB" },
	];
	const m = select({ time: new Date(), readings });
	expect(m.vram).toBe(25);
	expect(m.vramShared).toBe(50);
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

/** One storage device's sensor set, as LHM reports it. */
const disk = (id: string, hardware: string, busy: number | null): Reading[] => {
	const rs: Reading[] = [
		{ hardware, hardwareId: id, name: "Used Space", type: "Load", sensorId: `${id}/load/30`, value: 50, raw: "50,0 %" },
		{ hardware, hardwareId: id, name: "Read Activity", type: "Load", sensorId: `${id}/load/51`, value: 1, raw: "1,0 %" },
		{ hardware, hardwareId: id, name: "Write Activity", type: "Load", sensorId: `${id}/load/52`, value: 2, raw: "2,0 %" },
		{ hardware, hardwareId: id, name: "Read Rate", type: "Throughput", sensorId: `${id}/throughput/54`, value: 100, raw: "100 KB/s" },
	];
	if (busy !== null) {
		rs.push({ hardware, hardwareId: id, name: "Total Activity", type: "Load", sensorId: `${id}/load/53`, value: busy, raw: `${busy} %` });
	}
	return rs;
};

const winDisks: WinDisk[] = [
	{ index: 0, model: "SanDisk SSD PLUS 2000GB", letters: ["A:"] },
	{ index: 1, model: "SanDisk SSD PLUS 2000GB", letters: ["B:"] },
	{ index: 2, model: "WDC WDS100T2B0C-00PXH0", letters: ["C:"] },
];

test("disks report % busy time with Windows drive letters", () => {
	const readings: Reading[] = [
		...disk("/nvme/2", "WDC WDS100T2B0C-00PXH0", 0.4),
		...disk("/ssd/0", "SanDisk SSD PLUS 2000GB ", 12.5),
		...disk("/ssd/1", "SanDisk SSD PLUS 2000GB ", 87),
		{ hardware: "Intel Core i7", hardwareId: "/intelcpu/0", name: "Total Activity", type: "Load", sensorId: "/intelcpu/0/load/9", value: 99, raw: "99 %" },
	];
	const m = select({ time: new Date(), readings }, undefined, winDisks);
	expect(m.disks).toEqual([
		{ id: "/nvme/2", name: "C:WDC", busy: 0.4 },
		{ id: "/ssd/0", name: "A:SanDisk", busy: 12.5 },
		{ id: "/ssd/1", name: "B:SanDisk", busy: 87 },
	]);
});

test("a unique model matches even when the index differs", () => {
	const readings = disk("/hdd/5", "Seagate BarraCuda", 3);
	const wd: WinDisk[] = [{ index: 9, model: "Seagate BarraCuda", letters: ["E:"] }];
	const m = select({ time: new Date(), readings }, undefined, wd);
	expect(m.disks?.[0].name).toBe("E:Seagate");
});

test("a disk with several volumes lists all letters", () => {
	const readings = disk("/hdd/0", "Seagate BarraCuda", 3);
	const wd: WinDisk[] = [{ index: 0, model: "Seagate BarraCuda", letters: ["C:", "D:"] }];
	const m = select({ time: new Date(), readings }, undefined, wd);
	expect(m.disks?.[0].name).toBe("C:,D:Seagate");
});

test("without a Windows map, labels fall back to sequential letters", () => {
	const readings: Reading[] = [
		...disk("/ssd/0", "SanDisk SSD PLUS 2000GB", 1),
		...disk("/ssd/1", "SanDisk SSD PLUS 2000GB", 2),
	];
	const m = select({ time: new Date(), readings });
	expect(m.disks?.map((d) => d.name)).toEqual(["ASanDisk", "BSanDisk"]);
});

test("drive without a busy-time sensor reports null", () => {
	const readings = disk("/hdd/0", "Seagate BarraCuda", null);
	const wd: WinDisk[] = [{ index: 0, model: "Seagate BarraCuda", letters: ["E:"] }];
	const m = select({ time: new Date(), readings }, undefined, wd);
	expect(m.disks).toEqual([{ id: "/hdd/0", name: "E:Seagate", busy: null }]);
});

test("no storage devices leaves disks unset", () => {
	const m = select({ time: new Date(), readings: [] });
	expect(m.disks).toBeUndefined();
});
