import { expect, test } from "bun:test";
import { AMD_GPU_COLOR, METRICS, metricColor, TEMP_CRIT_COLOR, TEMP_HOT_COLOR, TEMP_WARN_COLOR, tempColor } from "./metrics.ts";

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

test("tempColor: thresholds are exclusive (>80 yellow, >90 orange, >100 red)", () => {
	expect(tempColor(null)).toBeUndefined();
	expect(tempColor(50)).toBeUndefined();
	expect(tempColor(80)).toBeUndefined();
	expect(tempColor(80.1)).toBe(TEMP_WARN_COLOR);
	expect(tempColor(90)).toBe(TEMP_WARN_COLOR);
	expect(tempColor(90.1)).toBe(TEMP_HOT_COLOR);
	expect(tempColor(100)).toBe(TEMP_HOT_COLOR);
	expect(tempColor(100.1)).toBe(TEMP_CRIT_COLOR);
	expect(tempColor(110)).toBe(TEMP_CRIT_COLOR);
});
