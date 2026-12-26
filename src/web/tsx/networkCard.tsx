import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import {
	updateNetChart,
	createNetChart,
	fmtRate,
	NET_DOWN_COLOR,
	NET_UP_COLOR,
	type Point,
} from "../typescript/chart.ts";

interface Props {
	history: Metrics[];
}

export default function NetworkCard({ history }: Props) {
	const metrics = history.findLast(sample => sample.ok);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);

	useEffect(() => {
		const chart = createNetChart(canvasRef.current!);
		chartRef.current = chart;
		return () => {
			chartRef.current = null;
			chart.destroy();
		};
	}, []);

	useEffect(() => {
		const chart = chartRef.current;
		if (chart) updateNetChart(chart, history);
	}, [history]);

	return (
		<div className="card">
			<div className="head">
				<span className="title">
					Network
					{metrics?.netName ? <span className="sub">{metrics.netName}</span> : null}
				</span>
				<span className="value net">
					<span style={{ color: NET_DOWN_COLOR }}>↓ {fmtRate(metrics?.netDown ?? null)}</span>
					<span style={{ color: NET_UP_COLOR }}>↑ {fmtRate(metrics?.netUp ?? null)}</span>
				</span>
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
