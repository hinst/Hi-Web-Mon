export const METRICS = [
	{ key: "cpu", title: "CPU", color: "#4cc2ff" },
	{ key: "gpu", title: "GPU", color: "#3fb950" },
	{ key: "ram", title: "RAM", color: "#d29922" },
	{ key: "vram", title: "VRAM", color: "#bc8cff" },
] as const;

export type MetricDef = (typeof METRICS)[number];

/** AMD GPUs get a red usage chart instead of the default green. */
export const AMD_GPU_COLOR = "#f85149";

/** Chart color for a metric; the GPU chart turns red for AMD brands. */
export function metricColor(def: MetricDef, gpuName?: string): string {
	if (def.key === "gpu" && gpuName?.toUpperCase().startsWith("AMD")) return AMD_GPU_COLOR;
	return def.color;
}
