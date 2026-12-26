import type { Metrics } from "./sensors/metrics.ts";

export const WINDOW_S = 600;

/** Samples arrive in timestamp order. Also expire stale data on reconnect
 * in case the machine slept between polls. */
export function recentSamples(samples: Metrics[], nowMs: number): Metrics[] {
	const cutoff = new Date(nowMs - WINDOW_S * 1000).toISOString();
	let first = 0;
	while (first < samples.length && samples[first].t < cutoff) first++;
	return first ? samples.slice(first) : samples;
}
