"use strict";

const WINDOW_S = 300; // rolling 5-minute window
const METRICS = [
	{ key: "cpu", color: "#4cc2ff" },
	{ key: "gpu", color: "#3fb950" },
	{ key: "ram", color: "#d29922" },
	{ key: "vram", color: "#bc8cff" },
];

const charts = {};

for (const m of METRICS) {
	const el = document.getElementById("chart-" + m.key);
	const buf = { t: [], v: [] };
	const opts = {
		width: el.clientWidth || 600,
		height: 220,
		scales: { x: { time: true }, y: { range: [0, 100] } },
		series: [
			{},
			{
				label: "%",
				stroke: m.color,
				width: 2,
				fill: m.color + "22",
				spanGaps: false,
				value: (u, v) => (v == null ? "–" : v.toFixed(1) + " %"),
			},
		],
		axes: [
			{ stroke: "#8a93a2", grid: { stroke: "#2a2e37" } },
			{ stroke: "#8a93a2", grid: { stroke: "#2a2e37" }, values: (u, vals) => vals.map(v => v + "%") },
		],
		cursor: { drag: { x: false, y: false } },
		legend: { show: false },
	};
	const plot = new uPlot(opts, [buf.t, buf.v], el);
	charts[m.key] = { plot, buf, el };

	new ResizeObserver(() => {
		plot.setSize({ width: el.clientWidth, height: 220 });
	}).observe(el);
}

function push(key, tSec, value) {
	const { plot, buf } = charts[key];
	buf.t.push(tSec);
	buf.v.push(value);
	const cutoff = tSec - WINDOW_S;
	while (buf.t.length && buf.t[0] < cutoff) { buf.t.shift(); buf.v.shift(); }
	plot.setData([buf.t, buf.v], false);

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
