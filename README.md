# Hi-Web-Mon

Tiny web hardware monitor: one [Bun](https://bun.com) server serves an HTML page
with six live charts — **CPU, GPU, RAM, VRAM** usage, **Network** IO and **Disk**
busy time — fed by
[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor).

Frontend: React + [Chart.js](https://www.chartjs.org/) (npm dependency,
bundled into `dist/app.js` and embedded into the compiled exe — no CDN, works
offline). Live updates via Server-Sent Events.

The server keeps the last 10 minutes of samples in memory, even with no
open tabs. Each tab disconnects while hidden and restores the available
history when it becomes visible or reconnects. Restarting the server clears
the history.

## Setup

1. **Run LibreHardwareMonitor** (download from
   [LibreHardwareMonitor releases](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases)
   and extract it anywhere outside this project):
   - Run `LibreHardwareMonitor.exe` **as Administrator** (needed for sensor access).
   - Enable **Options → Remote Web Server → Run** (default port **8085**).
   - Keep it running (minimize to tray).

2. **Run the monitor:**

   ```
   bun start
   ```

   Open <http://localhost:30003>. Run `bun install` first (Chart.js is bundled
   from `node_modules`). `bun start` builds the frontend bundle, then starts
   the server; after editing `src/web/app.js`, re-run `bun run build:web`
   (or restart `bun dev`).

## Flags

| Flag         | Default                           | Meaning                   |
|--------------|-----------------------------------|---------------------------|
| `--addr`     | `:30003`                          | Web server listen address |
| `--lhm`      | `http://localhost:8085/data.json` | LHM data.json URL         |
| `--interval` | `2s`                              | Sensor poll interval      |

Example: `bun start --addr :9000 --interval 500ms`
(Go-style single-dash flags `-addr`, `-lhm`, `-interval` are also accepted.)

## Build a single exe

```
bun run build
```

Produces `hi-web-mon.exe`. The web UI is embedded — the exe is fully
self-contained and needs no Bun install (LHM still runs separately).

## Tests

```
bun test
```

## How metrics are picked

| Chart | Source sensors                                                        |
|-------|-----------------------------------------------------------------------|
| CPU   | Load `CPU Total`                                                      |
| GPU   | Load `GPU Core` (prefers NVIDIA/AMD over integrated Intel)            |
| RAM   | Load `Memory`, fallback `Memory Used / (Used + Available)`            |
| VRAM  | `GPU Memory Used / GPU Memory Total` (Intel: D3D Dedicated Memory)    |
| Network | `Download Speed` / `Upload Speed` of the primary adapter: the NIC with the most cumulative traffic among interfaces that have a non-internal IPv4 address |
| Disk  | Load `Total Activity` (% busy time) of every storage device (`/hdd`, `/ssd`, `/nvme`); one series per drive on a shared 0–100% chart |

Disk series are labeled `<Windows drive letter><first word of model>` (e.g.
`C:WDC`, `A:SanDisk`). Letters come from WMI (`src/sensors/disks.ts`), matched
to LHM devices by physical-drive index and model; identical models are told
apart by index. Off Windows (or if WMI is unavailable) labels fall back to
sequential letters (`ASanDisk`, `BSanDisk`).

Missing sensors render as gaps. Inspect all raw sensors at
<http://localhost:30003/api/sensors> to tweak selection in `src/sensors/metrics.ts`.

## Layout

```
src/index.ts               HTTP server, SSE hub, poll loop
src/sensors/lhm.ts         LHM data.json client + tree flattener
src/sensors/disks.ts       physical-disk → Windows drive-letter map (WMI)
src/sensors/metrics.ts     picks the metrics
src/sensors/metrics.test.ts  tests (bun test)
src/web/                   UI sources (index.html, css/, tsx/, typescript/)
dist/app.js                bundled frontend (bun run build:web, gitignored)
```
