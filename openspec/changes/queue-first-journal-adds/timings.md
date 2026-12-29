# Journal add timings (2026-12-28, `origin/main` cbd43e05)

140 online adds through the built web app and API server, half Quick Add and half
Add under. No failed adds. All times in milliseconds: **median / p90 / max**.

## Result

Tap to composer usable, all 140: median **2.60 s**, p90 3.06 s, p95 3.13 s,
min 2.22 s, max 5.85 s.

## Step by step, home Wi-Fi profile (60 ms round trip, 30 per flow)

| Step | Quick Add | Add under |
| --- | --- | --- |
| Tap to request sent | 1 / 1 / 4 | 1 / 1 / 6 |
| Request transit | 39 / 48 / 169 | 39 / 50 / 65 |
| Server: `git fetch` | 661 / 729 / 791 | 666 / 711 / 803 |
| Server: other git before push (the file write and commit) | 113 / 136 / 209 | 130 / 160 / 212 |
| Server: `git push` | 1331 / 1428 / 1495 | 1309 / 1391 / 4560 |
| Server: after push (fast-forward, index rebuild) | 134 / 151 / 358 | 139 / 153 / 344 |
| Server: time outside git | 93 / 106 / 157 | 103 / 116 / 171 |
| Response transit | 32 / 34 / 146 | 33 / 36 / 165 |
| Index re-read | 71 / 87 / 150 | 70 / 76 / 400 |
| Day note re-read | 83 / 87 / 102 | 84 / 90 / 119 |
| Render to composer usable | 30 / 58 / 110 | 11 / 24 / 66 |
| **Total** | **2581 / 2786 / 3427** | **2593 / 2790 / 5847** |

Each row has its own percentiles, so the rows do not sum exactly to the total.

## Totals by network profile

| Profile (added round trip) | Quick Add (n) | Add under (n) |
| --- | --- | --- |
| Loopback, 0 ms | 2381 / 2497 / 2619 (20) | 2407 / 2534 / 3121 (20) |
| Home Wi-Fi, 60 ms | 2581 / 2786 / 3427 (30) | 2593 / 2790 / 5847 (30) |
| Cellular, 150 ms | 2914 / 3109 / 3160 (20) | 2894 / 3129 / 3165 (20) |

The git steps do not depend on the client's network. A slower link adds about three
round trips (POST, index, day note).

## SSH connection reuse (8 runs each, same remote)

| | `fetch` | `push` |
| --- | --- | --- |
| New connection (as deployed) | about 630 | about 1320 |
| Reused connection | about 240 | about 910 |

Saves about 0.8 s per add; an add would still take about 1.8 s. Not proposed here.

## Environment

- Server and client: Mac mini, wired Ethernet, Node 26.14, Playwright WebKit with
  an iPhone 13 profile, service worker blocked.
- Remote: a private throwaway GitHub repository over SSH with its own deploy key
  (the same transport as the deployment).
- Notes: made-up, sized like the real repository from its file listing only
  (120 files, 50 journal days, about 690 commits). The real journal was not read or
  written.
- Instrumentation: a `git` shim on `PATH`, a Node `--import` preload, a TCP delay
  proxy and a `fetch` wrapper in the test browser. All outside the source tree; no
  product file was changed. The shim adds about 6 ms per git call, roughly 0.15 to
  0.2 s of the server time.

## Not measured

- The NAS itself (the live server). No workload was run on it; its CPU and disk are
  likely slower than the Mac mini's, so real adds are unlikely to be faster.
- The real Cloudflare Access and tunnel path; transit is a fixed added delay, with
  no bandwidth limit, jitter or packet loss.
- A real iPhone.
- The first add of a day, concurrent writers, and other times of day.
