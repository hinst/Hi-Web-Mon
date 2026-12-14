// Maps physical disks to their Windows volume letters (C:, D:, …) via WMI.
// LHM's data.json only reports drive models, so the letters come from the OS.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** One physical disk as Windows reports it. */
export interface WinDisk {
	index: number; // physical-drive number (matches LHM's "/ssd/<n>" suffix)
	model: string;
	letters: string[]; // mounted volume letters, e.g. ["C:"]
}

// DiskDrive -> DiskPartition -> LogicalDisk yields each disk's volume letters.
const PS_QUERY = `
Get-CimInstance Win32_DiskDrive | ForEach-Object {
  $d = $_
  $letters = Get-CimAssociatedInstance -InputObject $d -ResultClassName Win32_DiskPartition |
    ForEach-Object { Get-CimAssociatedInstance -InputObject $_ -ResultClassName Win32_LogicalDisk } |
    Select-Object -ExpandProperty DeviceID
  [PSCustomObject]@{ Index = $d.Index; Model = $d.Model; Letters = ($letters -join ',') }
} | ConvertTo-Json -Compress`;

/** Reads the physical-disk → drive-letter map. Returns [] off Windows or on
 * any failure so callers can fall back to model-only labels. */
export async function queryWinDisks(): Promise<WinDisk[]> {
	try {
		const { stdout } = await execFileAsync(
			"powershell.exe",
			["-NoProfile", "-NonInteractive", "-Command", PS_QUERY],
			{ timeout: 10_000, windowsHide: true },
		);
		const parsed: unknown = JSON.parse(stdout);
		const arr = Array.isArray(parsed) ? parsed : [parsed];
		const out: WinDisk[] = [];
		for (const d of arr) {
			const index = Number(d?.Index);
			const model = String(d?.Model ?? "").trim();
			const letters = String(d?.Letters ?? "")
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
			if (Number.isInteger(index) && model) out.push({ index, model, letters });
		}
		return out;
	} catch {
		return [];
	}
}
