// Reads hardware sensors from LibreHardwareMonitor's built-in remote web
// server (data.json).

/** One node of LHM's JSON sensor tree. */
export interface Node {
	id: number;
	Text: string;
	Children?: Node[];
	Min: string;
	Value: string;
	Max: string;
	SensorId: string;
	Type: string;
}

/** One flattened sensor value. */
export interface Reading {
	hardware: string; // e.g. "Intel Core i7-9700K"
	hardwareId: string; // e.g. "/intelcpu/0"
	name: string; // e.g. "CPU Total"
	type: string; // Load, Temperature, SmallData, ...
	sensorId: string;
	value: number;
	raw: string; // original localized string, e.g. "12,3 %"
}

/** One poll result. */
export interface Snapshot {
	time: Date;
	readings: Reading[];
}

const NUM_RE = /^[-+]?\d+(?:[.,]\d+)?/;

/** Handles localized strings like "12,3 %", "1.234 GB", "45,0 °C".
 * Returns null when the value is missing/unparseable (e.g. "–"). */
export function parseValue(s: string): number | null {
	const m = NUM_RE.exec(s.trim());
	if (!m) return null;
	const v = Number(m[0].replace(",", "."));
	return Number.isFinite(v) ? v : null;
}

/** Strips the sensor part: "/intelcpu/0/load/0" -> "/intelcpu/0". */
export function hardwareID(sensorID: string): string {
	const parts = sensorID.replace(/^\/+|\/+$/g, "").split("/");
	if (parts.length >= 2) return "/" + parts.slice(0, -2).join("/");
	return sensorID;
}

function flatten(n: Node, hardware: string, out: Reading[]): void {
	if (n.SensorId) {
		const v = parseValue(n.Value ?? "");
		if (v !== null) {
			out.push({
				hardware,
				hardwareId: hardwareID(n.SensorId),
				name: n.Text,
				type: n.Type,
				sensorId: n.SensorId,
				value: v,
				raw: n.Value,
			});
		}
	}
	for (const c of n.Children ?? []) flatten(c, hardware, out);
}

export function errMsg(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

/** Polls LibreHardwareMonitor's remote web server. */
export class LHM {
	constructor(private url: string) {}

	async poll(signal?: AbortSignal): Promise<Snapshot> {
		let resp: Response;
		try {
			resp = await fetch(this.url, { signal: signal ?? AbortSignal.timeout(3_000) });
		} catch (err) {
			throw new Error(`LHM unreachable (${this.url}): ${errMsg(err)}`);
		}
		if (resp.status !== 200) throw new Error(`LHM returned HTTP ${resp.status}`);
		let root: Node;
		try {
			root = (await resp.json()) as Node;
		} catch (err) {
			throw new Error(`bad LHM JSON: ${errMsg(err)}`);
		}
		const readings: Reading[] = [];
		// Tree: root -> computer -> hardware -> groups -> sensors.
		for (const computer of root.Children ?? []) {
			for (const hw of computer.Children ?? []) {
				flatten(hw, hw.Text, readings);
			}
		}
		return { time: new Date(), readings };
	}
}
