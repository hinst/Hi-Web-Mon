import { useEffect, useState } from "react";
import type { Metrics } from "../../sensors/metrics.ts";
import { recentSamples } from "../../history.ts";
import { METRICS } from "../typescript/metrics.ts";
import MetricCard from "./metricCard.tsx";
import NetworkCard from "./networkCard.tsx";
import DiskCard from "./diskCard.tsx";

export default function App() {
	const [ok, setOk] = useState(false);
	const [history, setHistory] = useState<Metrics[]>([]);

	useEffect(() => {
		let stream: EventSource | null = null;
		function syncVisibility() {
			stream?.close();
			stream = null;
			if (document.hidden) return;

			const es = new EventSource("/events");
			stream = es;
			es.addEventListener("history", (ev: MessageEvent<string>) => {
				const samples: Metrics[] = JSON.parse(ev.data);
				setOk(samples.at(-1)?.ok ?? false);
				setHistory(samples);
			});
			es.onmessage = (ev: MessageEvent<string>) => {
				const sample: Metrics = JSON.parse(ev.data);
				setOk(sample.ok);
				setHistory(prev => [...recentSamples(prev, Date.parse(sample.t)), sample]);
			};
			es.onerror = () => setOk(false);
		}
		syncVisibility();
		document.addEventListener("visibilitychange", syncVisibility);
		return () => {
			document.removeEventListener("visibilitychange", syncVisibility);
			stream?.close();
		};
	}, []);

	useEffect(() => {
		document.title = ok ? "Hi-Web-Mon" : "Hi-Web-Mon 📵";
	}, [ok]);

	// Card order: CPU, GPU, NETWORK, RAM, VRAM, DISK
	const cards = METRICS.map((def) => (
		<MetricCard
			key={def.key}
			def={def}
			history={history}
		/>
	));
	cards.splice(2, 0, <NetworkCard key="network" history={history} />);

	return (
		<>
			<main>
				{cards}
				<DiskCard history={history} />
			</main>
		</>
	);
}
