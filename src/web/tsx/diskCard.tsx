import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import {
	updateDiskChart,
	createDiskChart,
	type Point,
} from "../typescript/chart.ts";

interface Props {
	history: Metrics[];
}

export default function DiskCard({ history }: Props) {
	const metrics = history.findLast(sample => sample.ok);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);

	useEffect(() => {
		const chart = createDiskChart(canvasRef.current!);
		chartRef.current = chart;
		return () => {
			chartRef.current = null;
			chart.destroy();
		};
	}, []);

	useEffect(() => {
		const chart = chartRef.current;
		if (chart) updateDiskChart(chart, history, metrics?.disks ?? []);
	}, [history, metrics]);

	const count = metrics?.disks?.length ?? 0;

	return (
		<div className="card">
			<div className="head">
				<span className="title">
					Disk
					<span className="sub">busy time</span>
				</span>
				<span className="value">
					{count > 0 ? `${count} drive${count === 1 ? "" : "s"}` : "–"}
				</span>
			</div>
			<div className="chart">
				<canvas ref={canvasRef} />
			</div>
		</div>
	);
}
