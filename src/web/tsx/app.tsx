import { useEffect, useState } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { METRICS } from "../typescript/metrics.ts";
import MetricCard from "./metricCard.tsx";

interface Status {
	ok: boolean;
	text: string;
}

export default function App() {
	const [status, setStatus] = useState<Status>({ ok: false, text: "connecting…" });
	const [metrics, setMetrics] = useState<Metrics | null>(null);

	useEffect(() => {
		const es = new EventSource("/events");
		es.onmessage = (ev: MessageEvent<string>) => {
			const m: Metrics = JSON.parse(ev.data);
			if (!m.ok) {
				setStatus({ ok: false, text: m.error || "no data" });
				return;
			}
			setStatus({ ok: true, text: "live" });
			setMetrics(m);
		};
		es.onerror = () => setStatus({ ok: false, text: "connection lost, retrying…" });
		return () => es.close();
	}, []);

	return (
		<>
			<header>
				<h1>Hi-Web-Mon</h1>
				<div id="status">
					<span id="dot" className={status.ok ? "ok" : ""} />
					<span>{status.text}</span>
				</div>
			</header>
			<main>
				{METRICS.map((def) => (
					<MetricCard
						key={def.key}
						def={def}
						metrics={metrics}
						sub={def.key === "gpu" ? metrics?.gpuName : undefined}
					/>
				))}
			</main>
		</>
	);
}
