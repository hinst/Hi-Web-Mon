import Chart from "chart.js/auto";
import type { ChartDataset, ScaleOptions, TooltipItem } from "chart.js";
import type { DiskMetric, Metrics } from "../../sensors/metrics.ts";

import { WINDOW_S } from "../../history.ts";
import type { MetricDef } from "./metrics.ts";

/** Pre-parsed chart point; y is null when the sensor has no data (gap). */
export interface Point {
	x: number; // unix seconds
	y: number | null;
}

const fmtTime = (tSec: number): string =>
	new Date(tSec * 1000).toLocaleTimeString([], { hour12: false });

const fmtUnit = (value: number | null, unit: string): string =>
	value == null ? "–" : value.toFixed(1) + " " + unit;

export const fmtPercent = (value: number | null): string => fmtUnit(value, "%");
export const fmtTemp = (value: number | null): string => fmtUnit(value, "°C");

const fmtGB = (v: number): string => Math.round(v * 10) / 10 + " GB";

/** Formats a throughput given in KB/s. */
export const fmtRate = (kbps: number | null): string => {
	if (kbps == null) return "–";
	if (kbps >= 1024 * 1024) return (kbps / (1024 * 1024)).toFixed(1) + " GB/s";
	if (kbps >= 1024) return (kbps / 1024).toFixed(1) + " MB/s";
	if (kbps >= 1) return kbps.toFixed(1) + " KB/s";
	return Math.round(kbps * 1024) + " B/s";
};

export const NET_DOWN_COLOR = "#4cc2ff";
export const NET_UP_COLOR = "#f778ba";

/** Second VRAM series: GPU memory spilled into system RAM. */
export const VRAM_SHARED_COLOR = "#f778ba";

/** Series colors for the shared disk chart, cycled per drive. */
export const DISK_PALETTE = [
	"#4cc2ff", "#3fb950", "#d29922", "#bc8cff",
	"#f778ba", "#ff9e64", "#56d4dd", "#e3b341",
];

const GRID_COLOR = "#2a2e37";
const TICK_COLOR = "#8a93a2";

/** Translucent area-fill variant of a #RRGGBB color: appends alpha byte 0x22 (~13% opacity). */
function fillColor(color: string): string {
	return color + "22";
}

function lineDataset(label: string, color: string, buf: Point[], fill = true): ChartDataset<"line", Point[]> {
	return {
		label,
		data: buf,
		borderColor: color,
		backgroundColor: fillColor(color),
		fill,
		borderWidth: 2,
		pointRadius: 0,
		pointHitRadius: 6,
	};
}

function createLineChart(
	canvas: HTMLCanvasElement,
	datasets: ChartDataset<"line", Point[]>[],
	y: ScaleOptions<"linear">,
	tooltipLabel: (ctx: TooltipItem<"line">) => string,
	showLegend = false,
): Chart<"line", Point[]> {
	return new Chart<"line", Point[]>(canvas, {
		type: "line",
		data: { datasets },
		options: {
			responsive: true,
			maintainAspectRatio: false,
			animation: false,
			parsing: false, // data is pre-parsed {x, y}, sorted by x
			normalized: true,
			scales: {
				x: {
					type: "linear",
					ticks: {
						color: TICK_COLOR,
						maxTicksLimit: 6,
						maxRotation: 0,
						callback: (v) => fmtTime(Number(v)),
					},
					grid: { color: GRID_COLOR },
					border: { color: GRID_COLOR },
				},
				y,
			},
			plugins: {
				legend: {
					display: showLegend,
					labels: { color: "#d8dee6", boxWidth: 12, boxHeight: 12 },
				},
				tooltip: {
					callbacks: {
						title: (items) => (items.length ? fmtTime(items[0].parsed.x ?? 0) : ""),
						label: tooltipLabel,
					},
				},
			},
		},
	});
}

export function createMetricChart(
	canvas: HTMLCanvasElement,
	color: string,
	shared: boolean,
): Chart<"line", Point[]> {
	const datasets = [lineDataset(shared ? "Dedicated" : "%", color, [])];
	if (shared) datasets.push(lineDataset("Shared", VRAM_SHARED_COLOR, [], false));
	return createLineChart(
		canvas,
		datasets,
		{
			position: "right",
			min: 0,
			max: 100,
			ticks: { color: TICK_COLOR, stepSize: 25, callback: (v) => v + "%" },
			grid: { color: GRID_COLOR },
			border: { color: GRID_COLOR },
		},
		(ctx) =>
			shared ? `${ctx.dataset.label}: ${fmtPercent(ctx.parsed.y)}` : fmtPercent(ctx.parsed.y),
	);
}

/** Recolors a single-series metric chart (line + fill). */
export function setMetricColor(chart: Chart<"line", Point[]>, color: string): void {
	const ds = chart.data.datasets[0];
	if (!ds || ds.borderColor === color) return;
	ds.borderColor = color;
	ds.backgroundColor = fillColor(color);
}

const RATE_FLOOR = 10; // KB/s; keeps the axis calm while the link is idle

/** Creates a download/upload chart whose rate axis follows the traffic. */
export function createNetChart(
	canvas: HTMLCanvasElement,
): Chart<"line", Point[]> {
	return createLineChart(
		canvas,
		[
			lineDataset("Download", NET_DOWN_COLOR, []),
			lineDataset("Upload", NET_UP_COLOR, []),
		],
		{
			position: "right",
			min: 0,
			max: RATE_FLOOR,
			ticks: { color: TICK_COLOR, stepSize: RATE_FLOOR / 4, callback: (v) => fmtRate(Number(v)) },
			grid: { color: GRID_COLOR },
			border: { color: GRID_COLOR },
		},
		(ctx) => `${ctx.dataset.label}: ${fmtRate(ctx.parsed.y)}`,
	);
}

/** Adds/updates a left-hand GB axis (0..totalGB) aligned with the right % axis.
 * Pass null to remove it. No-op if the total is unchanged. */
export function setGBScale(chart: Chart<"line", Point[]>, totalGB: number | null): void {
	const scales = chart.options.scales;
	if (!scales) return;
	const current = scales.yGB as { max?: number } | undefined;
	if (totalGB == null || totalGB <= 0) {
		if (current) {
			delete scales.yGB;
		}
		return;
	}
	if (current?.max === totalGB) return;
	scales.yGB = {
		type: "linear",
		position: "left",
		min: 0,
		max: totalGB,
		// 4 steps, matching the 25% steps of the % axis so gridlines align.
		ticks: { color: TICK_COLOR, stepSize: totalGB / 4, callback: (v) => fmtGB(Number(v)) },
		grid: { drawOnChartArea: false, color: GRID_COLOR },
		border: { color: GRID_COLOR },
	};
}

function points(history: Metrics[], read: (sample: Metrics) => number | null): Point[] {
	return history.map(sample => ({
		x: Date.parse(sample.t) / 1000,
		y: sample.ok ? read(sample) : null,
	}));
}

function redraw(chart: Chart<"line", Point[]>, history: Metrics[]): void {
	const last = history.at(-1);
	const end = last ? Date.parse(last.t) / 1000 : Date.now() / 1000;
	chart.options.scales!.x!.min = end - WINDOW_S;
	chart.options.scales!.x!.max = end;
	chart.update("none");
}

export function updateMetricChart(
	chart: Chart<"line", Point[]>,
	history: Metrics[],
	key: MetricDef["key"],
): void {
	chart.data.datasets[0].data = points(history, sample => sample[key]);
	if (key === "vram") {
		chart.data.datasets[1].data = points(history, sample => sample.vramShared);
	}
	redraw(chart, history);
}

/** Rounds up to a 1/2/5 × 10^n step so the rate axis stays readable. */
function niceRateMax(kbps: number): number {
	const target = Math.max(kbps * 1.1, RATE_FLOOR);
	const pow = 10 ** Math.floor(Math.log10(target));
	for (const m of [1, 2, 5]) if (m * pow >= target) return m * pow;
	return 10 * pow;
}

/** Grows/shrinks the rate axis to fit the buffered peaks. No-op if unchanged. */
function setRateScale(chart: Chart<"line", Point[]>, bufDown: Point[], bufUp: Point[]): void {
	let peak = 0;
	for (const buf of [bufDown, bufUp]) {
		for (const p of buf) if (p.y != null && p.y > peak) peak = p.y;
	}
	const max = niceRateMax(peak);
	const y = chart.options.scales!.y!;
	if (y.max === max) return;
	y.max = max;
	(y.ticks as { stepSize?: number }).stepSize = max / 4;
}

export function updateNetChart(chart: Chart<"line", Point[]>, history: Metrics[]): void {
	const down = points(history, sample => sample.netDown);
	const up = points(history, sample => sample.netUp);
	chart.data.datasets[0].data = down;
	chart.data.datasets[1].data = up;
	setRateScale(chart, down, up);
	redraw(chart, history);
}

/** Creates the multi-drive busy-time chart (0..100%, legend on). */
export function createDiskChart(canvas: HTMLCanvasElement): Chart<"line", Point[]> {
	return createLineChart(
		canvas,
		[],
		{
			position: "right",
			min: 0,
			max: 100,
			ticks: { color: TICK_COLOR, stepSize: 25, callback: (v) => v + "%" },
			grid: { color: GRID_COLOR },
			border: { color: GRID_COLOR },
		},
		(ctx) => `${ctx.dataset.label}: ${fmtPercent(ctx.parsed.y)}`,
		true,
	);
}

/** Keep dataset identity so legend visibility survives updates. */
export function updateDiskChart(
	chart: Chart<"line", Point[]>,
	history: Metrics[],
	disks: DiskMetric[],
): void {
	type DriveDataset = ChartDataset<"line", Point[]> & { driveId: string };
	const previous = chart.data.datasets as DriveDataset[];
	chart.data.datasets = disks.map((disk, i) => {
		const dataset = previous.find(ds => ds.driveId === disk.id) ?? {
			...lineDataset(disk.name, DISK_PALETTE[i % DISK_PALETTE.length], [], false),
			driveId: disk.id,
		};
		dataset.label = disk.name;
		dataset.borderColor = DISK_PALETTE[i % DISK_PALETTE.length];
		dataset.data = points(history, sample => sample.disks?.find(d => d.id === disk.id)?.busy ?? null);
		return dataset;
	});
	redraw(chart, history);
}
