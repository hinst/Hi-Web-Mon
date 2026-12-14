"use strict";

import Chart from "chart.js/auto";

const WINDOW_S = 300; // rolling 5-minute window
const METRICS = [
	{ key: "cpu", color: "#4cc2ff" },
	{ key: "gpu", color: "#3fb950" },
	{ key: "ram", color: "#d29922" },
	{ key: "vram", color: "#bc8cff" },
];

const fmtTime = (tSec) =>
	new Date(tSec * 1000).toLocaleTimeString([], { hour12: false });

const charts = {};

for (const m of METRICS) {
	const el = document.getElementById("chart-" + m.key);
	const canvas = document.createElement("canvas");
	el.appendChild(canvas);
	const buf = []; // sorted {x: unixSeconds, y: percent|null} points
	const chart = new Chart(canvas, {
		type: "line",
		data: {
			datasets: [
				{
					label: "%",
					data: buf,
					borderColor: m.color,
					backgroundColor: m.color + "22",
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
						callback: (v) => fmtTime(v),
					},
					grid: { color: "#2a2e37" },
					border: { color: "#2a2e37" },
				},
				y: {
					min: 0,
					max: 100,
					ticks: { color: "#8a93a2", callback: (v) => v + "%" },
					grid: { color: "#2a2e37" },
					border: { color: "#2a2e37" },
				},
			},
			plugins: {
				legend: { display: false },
				tooltip: {
					callbacks: {
						title: (items) => (items.length ? fmtTime(items[0].parsed.x) : ""),
						label: (ctx) =>
							ctx.parsed.y == null ? "–" : ctx.parsed.y.toFixed(1) + " %",
					},
				},
			},
		},
	});
	charts[m.key] = { chart, buf };
}

function push(key, tSec, value) {
	const { chart, buf } = charts[key];
	buf.push({ x: tSec, y: value });
	const cutoff = tSec - WINDOW_S;
	while (buf.length && buf[0].x < cutoff) buf.shift();
	chart.options.scales.x.min = cutoff;
	chart.options.scales.x.max = tSec;
	chart.update("none");

	const valEl = document.getElementById("val-" + key);
	valEl.textContent = value == null ? "–" : value.toFixed(1) + " %";
}

function setStatus(ok, text) {
	document.getElementById("dot").classList.toggle("ok", ok);
	document.getElementById("status-text").textContent = text;
}

const es = new EventSource("/events");
es.onmessage = (ev) => {
	const m = JSON.parse(ev.data);
	if (!m.ok) {
		setStatus(false, m.error || "no data");
		return;
	}
	setStatus(true, "live");
	const tSec = new Date(m.t).getTime() / 1000;
	for (const { key } of METRICS) push(key, tSec, m[key]);
	if (m.gpuName) document.getElementById("sub-gpu").textContent = m.gpuName;
};
es.onerror = () => setStatus(false, "connection lost, retrying…");
