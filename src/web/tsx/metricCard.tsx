import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { appendPoint, appendVramPoint, createMetricChart, fmtPercent, fmtTemp, setGBScale, setMetricColor, VRAM_SHARED_COLOR, type Point } from "../typescript/chart.ts";
import { metricColor, tempColor, type MetricDef } from "../typescript/metrics.ts";

interface Props {
	def: MetricDef;
	metrics: Metrics | null;
	sub?: string;
}

export default function MetricCard({ def, metrics, sub }: Props) {
	const isVram = def.key === "vram";
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);
	const bufRef = useRef<Point[]>([]);
	const bufSharedRef = useRef<Point[]>([]);

	useEffect(() => {
		const chart = createMetricChart(
			canvasRef.current!,
			def.color,
			bufRef.current,
			isVram ? { color: VRAM_SHARED_COLOR, buf: bufSharedRef.current } : undefined,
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
		if (isVram) {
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
