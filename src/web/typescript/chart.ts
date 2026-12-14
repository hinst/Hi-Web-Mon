import Chart from "chart.js/auto";

const WINDOW_S = 300; // rolling 5-minute window

/** Pre-parsed chart point; y is null when the sensor has no data (gap). */
export interface Point {
	x: number; // unix seconds
	y: number | null; // percent
}

const fmtTime = (tSec: number): string =>
	new Date(tSec * 1000).toLocaleTimeString([], { hour12: false });

export const fmtPercent = (value: number | null): string =>
	value == null ? "–" : value.toFixed(1) + " %";

const fmtGB = (v: number): string => Math.round(v * 10) / 10 + " GB";

/** Creates a line chart bound to `buf` (sorted {x, y} points, mutated in place). */
export function createMetricChart(
	canvas: HTMLCanvasElement,
	color: string,
	buf: Point[],
): Chart<"line", Point[]> {
	return new Chart(canvas, {
		type: "line",
		data: {
			datasets: [
				{
					label: "%",
					data: buf,
					borderColor: color,
					backgroundColor: color + "22",
					fill: true,
					borderWidth: 2,
					pointRadius: 0,
					pointHitRadius: 6,
					tension: 0,
					spanGaps: false,
				},
			],
		},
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
						color: "#8a93a2",
						maxTicksLimit: 6,
						maxRotation: 0,
						callback: (v) => fmtTime(Number(v)),
					},
					grid: { color: "#2a2e37" },
					border: { color: "#2a2e37" },
				},
				y: {
					position: "right",
					min: 0,
					max: 100,
					ticks: { color: "#8a93a2", stepSize: 25, callback: (v) => v + "%" },
					grid: { color: "#2a2e37" },
					border: { color: "#2a2e37" },
				},
			},
			plugins: {
				legend: { display: false },
				tooltip: {
					callbacks: {
						title: (items) => (items.length ? fmtTime(items[0].parsed.x ?? 0) : ""),
						label: (ctx) => fmtPercent(ctx.parsed.y),
					},
				},
			},
		},
	});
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
		ticks: { color: "#8a93a2", stepSize: totalGB / 4, callback: (v) => fmtGB(Number(v)) },
		grid: { drawOnChartArea: false, color: "#2a2e37" },
		border: { color: "#2a2e37" },
	};
	chart.update("none");
}

/** Appends a sample, trims the rolling window and redraws without animation. */
export function appendPoint(
	chart: Chart<"line", Point[]>,
	buf: Point[],
	tSec: number,
	value: number | null,
): void {
	buf.push({ x: tSec, y: value });
	const cutoff = tSec - WINDOW_S;
	while (buf.length && buf[0].x < cutoff) buf.shift();
	chart.options.scales!.x!.min = cutoff;
	chart.options.scales!.x!.max = tSec;
	chart.update("none");
}
