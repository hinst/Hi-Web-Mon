import type Chart from "chart.js/auto";
import { useEffect, useRef } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import {
	appendDiskPoints,
	createDiskChart,
	DISK_PALETTE,
	type DiskSeries,
	type Point,
} from "../typescript/chart.ts";

interface Props {
	metrics: Metrics | null;
}

export default function DiskCard({ metrics }: Props) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const chartRef = useRef<Chart<"line", Point[]> | null>(null);
	const seriesRef = useRef<Map<string, DiskSeries>>(new Map());
	const colorIdxRef = useRef(0);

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
		if (!chart || !metrics) return;
		const tSec = new Date(metrics.t).getTime() / 1000;
		appendDiskPoints(
			chart,
			seriesRef.current,
			metrics.disks ?? [],
			tSec,
			() => DISK_PALETTE[colorIdxRef.current++ % DISK_PALETTE.length],
		);
	}, [metrics]);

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
