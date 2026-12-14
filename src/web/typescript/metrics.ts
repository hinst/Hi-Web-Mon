export const METRICS = [
	{ key: "cpu", title: "CPU", color: "#4cc2ff" },
	{ key: "gpu", title: "GPU", color: "#3fb950" },
	{ key: "ram", title: "RAM", color: "#d29922" },
	{ key: "vram", title: "VRAM", color: "#bc8cff" },
] as const;

export type MetricKey = (typeof METRICS)[number]["key"];
export type MetricDef = (typeof METRICS)[number];
