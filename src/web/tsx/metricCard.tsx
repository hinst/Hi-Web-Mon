import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { updateMetricChart, createMetricChart, fmtPercent, fmtTemp, setGBScale, setMetricColor, VRAM_SHARED_COLOR, type Point } from "../typescript/chart.ts";
import { metricColor, tempColor, type MetricDef } from "../typescript/metrics.ts";

interface Props {
	def: MetricDef;
	history: Metrics[];
}

export default function MetricCard({ def, history }: Props) {
	const metrics = history.findLast(sample => sample.ok);
	const isVram = def.key === "vram";
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);

	useEffect(() => {
		const chart = createMetricChart(canvasRef.current!, def.color, isVram);
		chartRef.current = chart;
		return () => {
			chartRef.current = null;
			chart.destroy();
		};
	}, [def.color, def.key]);

	useEffect(() => {
		const chart = chartRef.current;
		if (!chart) return;
		setMetricColor(chart, metricColor(def, metrics?.gpuName));
		if (isVram) setGBScale(chart, metrics?.vramTotalGB ?? null);
		if (def.key === "ram") setGBScale(chart, metrics?.ramTotalGB ?? null);
		updateMetricChart(chart, history, def.key);
	}, [history, def, metrics, isVram]);

	const value = metrics ? metrics[def.key] : null;
	const temp =
		def.key === "cpu" ? metrics?.cpuTemp ?? null :
		def.key === "gpu" ? metrics?.gpuTemp ?? null :
		undefined;
	const headValue = (
		<span className="value">
			{temp !== undefined ? (
				<>
					<span className="temp" style={{ color: tempColor(temp) }}>{fmtTemp(temp)}</span>
					<span className="sep">|</span>
				</>
			) : null}
			{isVram ? (
				<>
					<span style={{ color: VRAM_SHARED_COLOR }}>
						Shared {fmtPercent(metrics?.vramShared ?? null)}
					</span>
					<span className="sep">|</span>
				</>
			) : null}
			<span style={isVram ? { color: metricColor(def, metrics?.gpuName) } : undefined}>
				{fmtPercent(value)}
			</span>
		</span>
	);

	return (
		<div className="card">
			<div className="head">
				<span className="title">{def.title}</span>
				{headValue}
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
