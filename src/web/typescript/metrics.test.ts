import { expect, test } from "bun:test";
import { AMD_GPU_COLOR, METRICS, metricColor } from "./metrics.ts";

const gpuDef = METRICS.find((m) => m.key === "gpu")!;
const cpuDef = METRICS.find((m) => m.key === "cpu")!;

test("metricColor: AMD GPU is red", () => {
	for (const name of [
		"AMD Radeon RX 7900 XTX",
		"AMD Radeon Graphics",
		"amd radeon rx 6800", // case-insensitive brand match
	]) {
		expect(metricColor(gpuDef, name)).toBe(AMD_GPU_COLOR);
	}
});

test("metricColor: non-AMD GPU keeps default color", () => {
	for (const name of [
		"NVIDIA GeForce RTX 3080",
		"Intel(R) UHD Graphics",
		"Radeon RX 580", // brand not at the start
		undefined,
	]) {
		expect(metricColor(gpuDef, name)).toBe(gpuDef.color);
	}
});

test("metricColor: other metrics unaffected by GPU name", () => {
	expect(metricColor(cpuDef, "AMD Radeon RX 7900 XTX")).toBe(cpuDef.color);
});
