import { expect, test } from "bun:test";
import { recentSamples } from "./history.ts";
import type { Metrics } from "./sensors/metrics.ts";
import { updateMetricChart, updateDiskChart, updateNetChart } from "./web/typescript/chart.ts";

function sample(ms: number, ok = true): Metrics {
	return {
		t: new Date(ms).toISOString(), ok,
		cpu: 12, cpuTemp: null, gpu: null, gpuTemp: null, ram: null,
		vram: 42, vramShared: 3, netDown: 120, netUp: 5,
		disks: [{ id: "ssd", name: "C", busy: 24 }],
	};
}

test("history expires by elapsed time, including on reconnect after sleep", () => {
	const history = [sample(999), sample(1000), sample(601000)];
	expect(recentSamples(history, 601000)).toEqual(history.slice(1));
	expect(recentSamples(history, 1201001)).toEqual([]);
});

test("replay replaces points, preserves gaps and redraws once per chart", () => {
	const history = [sample(1000), sample(2000, false), sample(3000)];
	let draws = 0;
	function makeChart() {
		return {
			data: { datasets: [{}, {}] },
			options: { scales: { x: {}, y: { ticks: {} } } },
			update: () => draws++,
		} as unknown as Parameters<typeof updateMetricChart>[0];
	}
	const vram = makeChart();
	const network = makeChart();
	const disk = makeChart();
	disk.data.datasets = [];
	for (let i = 0; i < 2; i++) {
		updateMetricChart(vram, history, "vram");
		updateNetChart(network, history);
		updateDiskChart(disk, history, history[2].disks!);
	}
	expect(draws).toBe(6);
	expect(vram.data.datasets[1].data.map(p => p.y)).toEqual([3, null, 3]);
	expect(network.data.datasets[0].data.map(p => p.y)).toEqual([120, null, 120]);
	expect(network.options.scales!.y!.max).toBe(200);
	expect(disk.data.datasets[0].data.map(p => p.y)).toEqual([24, null, 24]);
	expect(disk.options.scales!.x).toMatchObject({ min: -597, max: 3 });
	updateMetricChart(vram, [], "vram");
	expect(vram.data.datasets[0].data).toEqual([]);
});
