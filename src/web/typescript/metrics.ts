export const METRICS = [
	{ key: "cpu", title: "CPU", color: "#4cc2ff" },
	{ key: "gpu", title: "GPU", color: "#3fb950" },
	{ key: "ram", title: "RAM", color: "#d29922" },
	{ key: "vram", title: "VRAM", color: "#bc8cff" },
] as const;

export type MetricDef = (typeof METRICS)[number];

export const AMD_GPU_COLOR = "#f85149";

/** Temperature thresholds: >80 °C yellow, >90 °C orange, >100 °C red. */
export const TEMP_WARN_COLOR = "#d29922";
export const TEMP_HOT_COLOR = "#ff9e64";
export const TEMP_CRIT_COLOR = AMD_GPU_COLOR;

/** Header color for a temperature reading; undefined keeps the default. */
export function tempColor(value: number | null): string | undefined {
	if (value == null) return undefined;
	if (value > 100) return TEMP_CRIT_COLOR;
	if (value > 90) return TEMP_HOT_COLOR;
	if (value > 80) return TEMP_WARN_COLOR;
	return undefined;
}

/** Chart color for a metric; the GPU chart turns red for AMD brands. */
export function metricColor(def: MetricDef, gpuName?: string): string {
	if (def.key === "gpu" && gpuName?.toUpperCase().startsWith("AMD")) return AMD_GPU_COLOR;
	return def.color;
}
