import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { appendPoint, createMetricChart, fmtPercent, setGBScale, setMetricColor, type Point } from "../typescript/chart.ts";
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

	useEffect(() => {
		const chart = createMetricChart(canvasRef.current!, def.color, bufRef.current);
		chartRef.current = chart;
		return () => {
			chartRef.current = null;
			chart.destroy();
		};
	}, [def.color]);

	useEffect(() => {
		const chart = chartRef.current;
		if (!chart || !metrics) return;
		setMetricColor(chart, metricColor(def, metrics.gpuName));
		const tSec = new Date(metrics.t).getTime() / 1000;
		if (def.key === "ram") setGBScale(chart, metrics.ramTotalGB ?? null);
		else if (def.key === "vram") setGBScale(chart, metrics.vramTotalGB ?? null);
		appendPoint(chart, bufRef.current, tSec, metrics[def.key]);
	}, [metrics, def.key]);

	const value = metrics ? metrics[def.key] : null;

	return (
		<div className="card">
			<div className="head">
				<span className="title">
					{def.title}
					{sub ? <span className="sub">{sub}</span> : null}
				</span>
				<span className="value">{fmtPercent(value)}</span>
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
