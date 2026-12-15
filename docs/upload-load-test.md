# Upload load test

`townService/scripts/uploadLoadTest.mjs` checks how the town service handles many players sharing files
at once (T28c). Each simulated player joins a town, uploads a file at the same time as everyone else,
then requests a download link and downloads the file. The script reports upload and download times, and
the server's memory use when it's given the server's process ID.

## Running it

Start the town service in one terminal, then run the script from `townService` in another:

```sh
cd townService
npm run serve
# in another terminal, from townService:
node scripts/uploadLoadTest.mjs --clients 25 --pid <town service PID>
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--url` | `http://localhost:8081` | Town service to test |
| `--clients` | 25 | Players uploading at the same time |
| `--per-town` | 5 | Players per town. Each town can store 100 MB, so large tests are spread over several towns |
| `--size-mb` | 10 | Size of each upload (10 MB is the upload limit) |
| `--pid` | none | Town service process ID, to sample its memory (RSS) every 100 ms |
| `--mixed` | Off | Probe movement and bulletin-board delivery during transfers in one town. Requires all clients to fit in that town. |
| `--no-download` | off | Only upload, without requesting links or downloading |

The script creates its own towns and deletes them when it finishes. It exits with code 1 if any upload or
download fails.

## Results

Local runs on Nov 18, on a laptop with local file storage, comparing `deployed_branch` (uploads held in
memory) with the T28 change (uploads written to a temporary file). Every upload and download succeeded.

| Version | Players × size | Upload p95 | Server memory before → peak |
| --- | --- | --- | --- |
| Uploads in memory | 25 × 10 MB | 430 ms | 644 → 932 MB (+288 MB) |
| Uploads in a temporary file | 25 × 10 MB | 358 ms | 659 → 666 MB (+7 MB) |
| Uploads in memory | 50 × 10 MB | 727 ms | 1050 → 1263 MB (+213 MB) |
| Uploads in a temporary file | 50 × 10 MB | 770 ms | 637 → 638 MB (+1 MB) |

## Decision (T28e)

We're keeping the limits at 10 MB per file and 100 MB per town. With uploads written to a temporary
file, the server's memory stayed flat (+1 to +7 MB) with 25 and 50 players uploading 10 MB at once,
and every upload and download succeeded, so the plan's fallback of a 5 MB limit isn't needed. We
didn't run the test on EC2 (T28d); these local results are what the decision is based on.

## Mixed traffic in one local town

Use a local backend with default file storage. Start it with `npm run serve`
from `townService`, then run these commands in another terminal from the same
directory.

```sh
node scripts/uploadLoadTest.mjs --mixed --clients 25 --per-town 25 --size-mb 1
node scripts/uploadLoadTest.mjs --mixed --clients 50 --per-town 50 --size-mb 1
```

The clients start uploads and downloads while sending ten bursts of movement
and five board posts. One client measures movement and post delivery from the
same local clock.

| Players | Transfers | Upload p95 | Link and download p95 | Movement p95 | Board p95 |
| --- | --- | --- | --- | --- | --- |
| 25 | 25/25 | 73 ms | 34 ms | 26 ms | 26 ms |
| 50 | 50/50 | 159 ms | 53 ms | 45 ms | 25 ms |

Both runs recorded zero missing movement updates, missing board updates, and
disconnects during the probe. These are local loopback measurements with
Socket.IO clients. WAN latency, sustained load, browser rendering, and Agora
media traffic require separate measurements.
