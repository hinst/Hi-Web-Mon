import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const host = readFileSync(new URL('./remote.key-file.txt', import.meta.url), 'utf8').trim();
const address = /^[\w.][\w.-]*@([\d.]+)$/.exec(host);
if (!address || !isIPv4(address[1])) {
	throw new Error('Expected username@IPv4-address in remote.key-file.txt');
}

const directory = 'C:/App/Hi-Web-Mon';
const exe = 'hi-web-mon.exe';
const cwd = fileURLToPath(new URL('.', import.meta.url));

// Check the local build before interrupting the remote monitor.
const build = statSync(new URL(exe, import.meta.url), { throwIfNoEntry: false });
if (!build?.isFile() || !build.size) {
	throw new Error(`Missing or empty ${exe}. Run "bun run build" first.`);
}

const prepare = `
	$ErrorActionPreference = 'Stop'
	$ProgressPreference = 'SilentlyContinue'
	$directory = [IO.Directory]::CreateDirectory('${directory}')
	$target = Join-Path $directory.FullName '${exe}'
	Get-Process -Name 'hi-web-mon' -ErrorAction SilentlyContinue |
		Where-Object { $_.Path -eq $target } |
		ForEach-Object {
			Stop-Process -InputObject $_ -Force
			if (-not $_.WaitForExit(15000)) { throw "Timed out stopping $target" }
		}
`;

// EncodedCommand preserves PowerShell syntax through the remote SSH shell.
const encoded = Buffer.from(prepare, 'utf16le').toString('base64');
const options = { cwd, stdio: 'inherit' };
console.log(`Preparing ${host} and stopping ${exe} if running...`);
execFileSync('ssh', [
	host, 'powershell.exe', '-NoProfile', '-NonInteractive',
	'-EncodedCommand', encoded,
], options);

const destination = `${host}:${directory}/${exe}`;
execFileSync('scp', [exe, destination], options);
console.log(`Deployed to ${destination}`);

// Use the login task so the monitor keeps its configured flags and survives SSH logout.
console.log('Starting Hi-Web-Mon...');
execFileSync('ssh', [host, 'schtasks.exe', '/Run', '/TN', '\\Hi-Web-Mon'], options);

const url = `http://${address[1]}:30003/`;
for (let attempt = 1; attempt <= 15; attempt++) {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
		await response.body?.cancel();
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		console.log(`Hi-Web-Mon is responding at ${url}`);
		break;
	} catch (error) {
		if (attempt === 15) throw new Error(`Monitor check failed at ${url}`, { cause: error });
		await delay(1000);
	}
}
