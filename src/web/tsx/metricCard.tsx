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
		const chart =
			def.key === "vram"
				? createMetricChart(canvasRef.current!, def.color, bufRef.current, {
						color: VRAM_SHARED_COLOR,
						buf: bufSharedRef.current,
					})
				: createMetricChart(canvasRef.current!, def.color, bufRef.current);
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
	const headValue =
		def.key === "vram" ? (
			// Legend + live readouts in the header, like the Network card.
			<span className="value net">
				<span style={{ color: metricColor(def, metrics?.gpuName) }}>
					Dedicated {fmtPercent(metrics?.vram ?? null)}
				</span>
				<span style={{ color: VRAM_SHARED_COLOR }}>
					Shared {fmtPercent(metrics?.vramShared ?? null)}
				</span>
			</span>
		) : (
			<span className="value">{fmtPercent(value)}</span>
		);

	return (
		<div className="card">
			<div className="head">
				<span className="title">
					{def.title}
					{sub ? <span className="sub">{sub}</span> : null}
				</span>
				{headValue}
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
