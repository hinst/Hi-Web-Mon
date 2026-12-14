import { useEffect, useState } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { METRICS } from "../typescript/metrics.ts";
import MetricCard from "./metricCard.tsx";
import NetworkCard from "./networkCard.tsx";
import DiskCard from "./diskCard.tsx";

export default function App() {
	const [ok, setOk] = useState(false);
	const [metrics, setMetrics] = useState<Metrics | null>(null);

	useEffect(() => {
		const es = new EventSource("/events");
		es.onmessage = (ev: MessageEvent<string>) => {
			const m: Metrics = JSON.parse(ev.data);
			if (!m.ok) {
				setOk(false);
				return;
			}
			setOk(true);
			setMetrics(m);
		};
		es.onerror = () => setOk(false);
		return () => es.close();
	}, []);

	useEffect(() => {
		document.title = ok ? "Hi-Web-Mon" : "Hi-Web-Mon 📵";
	}, [ok]);

	// Card order: CPU, GPU, NETWORK, RAM, VRAM, DISK
	const cards = METRICS.map((def) => (
		<MetricCard
			key={def.key}
			def={def}
			metrics={metrics}
			sub={def.key === "gpu" ? metrics?.gpuName : undefined}
		/>
	));
	cards.splice(2, 0, <NetworkCard key="network" metrics={metrics} />);

	return (
		<>
			<main>
				{cards}
				<DiskCard metrics={metrics} />
			</main>
		</>
	);
}
