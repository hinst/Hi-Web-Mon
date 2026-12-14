# Hi-Web-Mon

Tiny web hardware monitor: one [Bun](https://bun.com) server serves an HTML page
with four live charts — **CPU, GPU, RAM, VRAM** usage — fed by
[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor).

No runtime dependencies. Frontend: vanilla JS + [uPlot](https://github.com/leeoniya/uPlot)
(vendored, embedded into the compiled exe). Live updates via Server-Sent Events.

## Setup

1. **Run LibreHardwareMonitor** (extracted to `third_party/LibreHardwareMonitor/`):
   - Run `LibreHardwareMonitor.exe` **as Administrator** (needed for sensor access).
   - Enable **Options → Remote Web Server → Run** (default port **8085**).
   - Keep it running (minimize to tray).

2. **Run the monitor:**

   ```
   bun start
   ```

   Open <http://localhost:8080>. (`bun install` is only needed for editor
   type hints; the app itself has zero runtime dependencies.)

## Flags

| Flag         | Default                           | Meaning                   |
|--------------|-----------------------------------|---------------------------|
| `--addr`     | `:8080`                           | Web server listen address |
| `--lhm`      | `http://localhost:8085/data.json` | LHM data.json URL         |
| `--interval` | `1s`                              | Sensor poll interval      |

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

Missing sensors render as gaps. Inspect all raw sensors at
<http://localhost:8080/api/sensors> to tweak selection in `src/sensors/metrics.ts`.

## Layout

```
src/index.ts               HTTP server, SSE hub, poll loop
src/sensors/lhm.ts         LHM data.json client + tree flattener
src/sensors/metrics.ts     picks the four metrics
src/sensors/metrics.test.ts  tests (bun test)
src/web/                   UI (index.html, app.js, vendored uPlot)
third_party/               LibreHardwareMonitor (from LibreHardwareMonitor.zip)
```
