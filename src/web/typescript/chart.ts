import Chart from "chart.js/auto";
import type { ChartDataset, ScaleOptions, TooltipItem } from "chart.js";
import type { DiskMetric } from "../../sensors/metrics.ts";

const WINDOW_S = 600; // rolling 10-minute window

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

/** Creates a line chart bound to `buf` (sorted {x, y} points, mutated in place).
 * `shared` adds a second "Shared" series; the main series is then labelled
 * "Dedicated". */
export function createMetricChart(
	canvas: HTMLCanvasElement,
	color: string,
	buf: Point[],
	shared?: { color: string; buf: Point[] },
): Chart<"line", Point[]> {
	const datasets = [lineDataset(shared ? "Dedicated" : "%", color, buf)];
	if (shared) datasets.push(lineDataset("Shared", shared.color, shared.buf, false));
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
	chart.update("none");
}

const RATE_FLOOR = 10; // KB/s; keeps the axis calm while the link is idle

/** Creates a download/upload chart whose rate axis follows the traffic. */
export function createNetChart(
	canvas: HTMLCanvasElement,
	bufDown: Point[],
	bufUp: Point[],
): Chart<"line", Point[]> {
	return createLineChart(
		canvas,
		[
			lineDataset("Download", NET_DOWN_COLOR, bufDown),
			lineDataset("Upload", NET_UP_COLOR, bufUp),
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
			chart.update("none");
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
	chart.update("none");
}

function trim(buf: Point[], cutoff: number): void {
	while (buf.length && buf[0].x < cutoff) buf.shift();
}

/** Slides the rolling time window; returns the cutoff for trimming. */
function slideWindow(chart: Chart<"line", Point[]>, tSec: number): number {
	const cutoff = tSec - WINDOW_S;
	chart.options.scales!.x!.min = cutoff;
	chart.options.scales!.x!.max = tSec;
	return cutoff;
}

/** Appends a sample, trims the rolling window and redraws without animation. */
export function appendPoint(
	chart: Chart<"line", Point[]>,
	buf: Point[],
	tSec: number,
	value: number | null,
): void {
	buf.push({ x: tSec, y: value });
	trim(buf, slideWindow(chart, tSec));
	chart.update("none");
}

/** Appends a dedicated/shared VRAM sample pair and redraws without animation.
 * The % axis stays fixed at 0..100; shared values above 100 clip at the top
 * (the header still shows the true percentage). */
export function appendVramPoint(
	chart: Chart<"line", Point[]>,
	buf: Point[],
	bufShared: Point[],
	tSec: number,
	value: number | null,
	shared: number | null,
): void {
	buf.push({ x: tSec, y: value });
	bufShared.push({ x: tSec, y: shared });
	const cutoff = slideWindow(chart, tSec);
	trim(buf, cutoff);
	trim(bufShared, cutoff);
	chart.update("none");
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

/** Appends a download/upload sample pair and redraws without animation. */
export function appendNetPoint(
	chart: Chart<"line", Point[]>,
	bufDown: Point[],
	bufUp: Point[],
	tSec: number,
	down: number | null,
	up: number | null,
): void {
	bufDown.push({ x: tSec, y: down });
	bufUp.push({ x: tSec, y: up });
	const cutoff = slideWindow(chart, tSec);
	trim(bufDown, cutoff);
	trim(bufUp, cutoff);
	setRateScale(chart, bufDown, bufUp);
	chart.update("none");
}

/** One drive's series on the shared disk chart: its buffer plus identity. */
export interface DiskSeries {
	id: string;
	name: string;
	color: string;
	buf: Point[];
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

/** Reconciles per-drive datasets with the latest sample, appends a point to
 * each drive, slides the rolling window and redraws. `nextColor` assigns a
 * palette color to drives seen for the first time. */
export function appendDiskPoints(
	chart: Chart<"line", Point[]>,
	series: Map<string, DiskSeries>,
	disks: DiskMetric[],
	tSec: number,
	nextColor: () => string,
): void {
	const present = new Set(disks.map((d) => d.id));
	for (const [id, s] of series) {
		if (present.has(id)) continue;
		const i = chart.data.datasets.findIndex((ds) => ds.data === s.buf);
		if (i >= 0) chart.data.datasets.splice(i, 1);
		series.delete(id);
	}
	for (const d of disks) {
		let s = series.get(d.id);
		if (!s) {
			s = { id: d.id, name: d.name, color: nextColor(), buf: [] };
			series.set(d.id, s);
			chart.data.datasets.push(lineDataset(d.name, s.color, s.buf, false));
		}
		const cur = s;
		const ds = chart.data.datasets.find((ds) => ds.data === cur.buf);
		if (ds && ds.label !== d.name) ds.label = d.name;
		cur.buf.push({ x: tSec, y: d.busy });
	}
	const cutoff = slideWindow(chart, tSec);
	for (const s of series.values()) trim(s.buf, cutoff);
	chart.update("none");
}
