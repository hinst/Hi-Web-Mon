import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { appendPoint, appendVramPoint, createMetricChart, fmtPercent, setGBScale, setMetricColor, VRAM_SHARED_COLOR, type Point } from "../typescript/chart.ts";
import { metricColor, type MetricDef } from "../typescript/metrics.ts";

interface Props {
	def: MetricDef;
	metrics: Metrics | null;
	sub?: string;
}

export default function MetricCard({ def, metrics, sub }: Props) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);
	const bufRef = useRef<Point[]>([]);
	const bufSharedRef = useRef<Point[]>([]);

	useEffect(() => {
		const chart = createMetricChart(
			canvasRef.current!,
			def.color,
			bufRef.current,
			def.key === "vram" ? { color: VRAM_SHARED_COLOR, buf: bufSharedRef.current } : undefined,
		);
		chartRef.current = chart;
		return () => {
			chartRef.current = null;
			chart.destroy();
		};
	}, [def.color, def.key]);

	useEffect(() => {
		const chart = chartRef.current;
		if (!chart || !metrics) return;
		setMetricColor(chart, metricColor(def, metrics.gpuName));
		const tSec = new Date(metrics.t).getTime() / 1000;
		if (def.key === "vram") {
			setGBScale(chart, metrics.vramTotalGB ?? null);
			appendVramPoint(
				chart,
				bufRef.current,
				bufSharedRef.current,
				tSec,
				metrics.vram,
				metrics.vramShared,
			);
		} else {
			if (def.key === "ram") setGBScale(chart, metrics.ramTotalGB ?? null);
			appendPoint(chart, bufRef.current, tSec, metrics[def.key]);
		}
	}, [metrics, def.key]);

	const value = metrics ? metrics[def.key] : null;
	const headValue = (
		<span
			className="value"
			style={def.key === "vram" ? { color: metricColor(def, metrics?.gpuName) } : undefined}
		>
			{fmtPercent(value)}
		</span>
	);

	return (
		<div className="card">
			<div className="head">
				<span className="title">
					{def.title}
					{sub ? <span className="sub">{sub}</span> : null}
				</span>
				{def.key === "vram" ? (
					// Shared readout centered in the space between title and dedicated %.
					<span className="value mid" style={{ color: VRAM_SHARED_COLOR }}>
						Shared {fmtPercent(metrics?.vramShared ?? null)}
					</span>
				) : null}
				{headValue}
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
