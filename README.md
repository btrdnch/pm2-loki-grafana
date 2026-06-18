# PM2 → Alloy → Loki → Grafana: Log Visibility POC

## Goal

Demonstrate structured log visibility for Node.js processes managed by PM2 using pino.
Two isolated Docker Compose stacks mimic separate servers (app server vs monitoring server).
Grafana Alloy ships logs across the network boundary to Loki; Grafana visualizes them.

---

## Architecture

```mermaid
flowchart LR
    subgraph APP["docker-compose-app.yml · app server · app-net (internal)"]
        direction TB
        PM2["PM2\n3 procs · pino"]
        VOL["/pm2-logs/\nshared volume"]
        ALLOY["Alloy\ntail · parse · push"]
        PM2 -- "stdout/stderr" --> VOL
        VOL -- "tail" --> ALLOY
    end

    subgraph MON["docker-compose-monitoring.yml · monitoring server · monitoring-net"]
        direction TB
        LOKI["Loki\n30-day retention"]
        GRAFANA["Grafana :3000"]
        GRAFANA -- "query" --> LOKI
    end

    ALLOY -- "pm2-loki-ingress\nHTTP :3100" --> LOKI
```

**Network isolation:**
- `app-net` — internal Docker network (no external egress); PM2 containers live here
- `monitoring-net` — internal Docker network; Loki and Grafana live here
- `pm2-loki-ingress` — shared bridge network; only Alloy and Loki join it, simulating the cross-server link

**PM2 log flow:**
1. PM2 processes write pino JSON to `/pm2-logs/*.log` (Docker volume shared with Alloy)
2. Alloy tails the files, parses JSON, maps numeric pino level to string
3. Alloy pushes to `http://loki:3100` over `pm2-loki-ingress`
4. Loki stores, indexes, and retains for 30 days (compactor deletes older data)
5. Grafana queries Loki and renders the pre-provisioned dashboard

---

## Components

| Component | Role | Stack |
|-----------|------|-------|
| PM2 (`pm2-runtime`) | Manages 3 demo Node.js processes | app |
| pino | Structured JSON logger in each demo process | app |
| Grafana Alloy | Tails files, parses JSON, pushes to Loki | app |
| Loki | Log storage, indexing, 30-day retention | monitoring |
| Grafana | Dashboard + Explore UI | monitoring |

---

## How to Run

### Prerequisites

- Docker Engine ≥ 24
- Docker Compose plugin (`docker compose version`)
- Ports `3000` and `3100` free on localhost

### Step 1 — Start the monitoring stack

The monitoring stack creates the shared `pm2-loki-ingress` network. **Start it first.**

```bash
cd pm2-loki-grafana
docker compose -f docker-compose-monitoring.yml up -d
```

Wait for Loki to be ready:
```bash
docker compose -f docker-compose-monitoring.yml ps
# loki should show "(healthy)"
```

Or poll directly:
```bash
until curl -sf http://localhost:3100/ready; do sleep 2; done && echo "Loki ready"
```

### Step 2 — Start the app stack

```bash
docker compose -f docker-compose-app.yml up -d --build
```

This builds the PM2 image, starts 3 demo processes (api-gateway, order-service, payment-service),
and starts Alloy which immediately begins tailing `/pm2-logs/`.

### Step 3 — Verify logs are flowing

**PM2 writing logs:**
```bash
docker compose -f docker-compose-app.yml exec pm2 sh -c "tail -f /pm2-logs/api-gateway-out-*.log"
# Should show pino JSON lines every ~0.7s
# Note: PM2 appends app ID to log filenames (api-gateway-out-0.log, not api-gateway-out.log)
```

**Alloy ingesting:**
```bash
docker compose -f docker-compose-app.yml logs -f alloy
# Should show no errors; Alloy logs are minimal by default
```

**Loki receiving data:**
```bash
curl -s 'http://localhost:3100/loki/api/v1/labels' | jq .
# Should include: job, process, level, stream
```

**Query logs directly from Loki:**
```bash
# Most recent 5 log lines from all PM2 processes
curl -sG 'http://localhost:3100/loki/api/v1/query_range' \
  --data-urlencode 'query={job="pm2"}' \
  --data-urlencode 'limit=5' | jq .
```

### Step 4 — Open Grafana

Open [http://localhost:3000](http://localhost:3000) in your browser.
Login: **admin / admin**

---

## How to Observe in Grafana

### Pre-provisioned dashboard

Go to **Dashboards → PM2 Logs Overview**.

Panels:
| Panel | What it shows |
|-------|--------------|
| Log volume by level | rate of all logs split by level (info/warn/error/debug) |
| Error rate by process | rate of error-level logs per PM2 process |
| Logs | Live tail of all PM2 logs with JSON detail expansion |

Set the time range to **Last 15 minutes** and enable auto-refresh at **10s**.
Click any log line to expand it and inspect all pino fields.

### Explore (ad-hoc queries)

Go to **Explore → Loki**.

Useful LogQL queries:

```logql
# All logs
{job="pm2"}

# Errors only
{job="pm2", level="error"}

# Single process
{job="pm2", process="api-gateway"}

# Full-text search
{job="pm2"} |= "timeout"

# Error rate per process (use as metric query)
sum by (process) (rate({job="pm2", level="error"}[1m]))

# Parse JSON fields and filter
{job="pm2"} | json | duration > 500

# Slow requests (duration > 500ms)
{job="pm2"} | json | duration > 500 | line_format "{{.name}} {{.msg}} {{.duration}}ms"
```

Switch between **Logs** and **Metrics** modes in the Explore toolbar to toggle between log lines and rate graphs.

---

## Log Retention

Loki is configured to retain logs for **30 days** (720 hours).

Relevant `loki/config.yaml` settings:
```yaml
compactor:
  working_directory: /loki/compactor
  retention_enabled: true
  delete_request_store: filesystem

limits_config:
  retention_period: 720h
```

The compactor runs periodically and deletes chunks older than the retention period.
No manual intervention required — this is automatic.

---

## File Structure

```
pm2-loki-grafana/
├── SPEC.md
├── docker-compose-app.yml          # Stack A: PM2 + Alloy (app server)
├── docker-compose-monitoring.yml   # Stack B: Loki + Grafana (monitoring server)
│
├── app/
│   ├── Dockerfile                  # node:20-alpine + pm2 + logrotate
│   ├── entrypoint.sh               # runs logrotate loop (copytruncate), execs pm2-runtime
│   ├── logrotate.conf              # 10k size limit, copytruncate, nocompress, rotate 3
│   ├── package.json                # pino dependency
│   ├── ecosystem.config.js         # PM2: 3 processes, log paths, env vars
│   └── logger.js                   # Random pino log emitter (10 scenario types)
│
├── alloy/
│   └── config.alloy                # File discovery, JSON parse, label extraction, push
│
├── loki/
│   └── config.yaml                 # Single-node Loki, filesystem storage, 30-day retention
│
└── grafana/
    └── provisioning/
        ├── datasources/
        │   └── loki.yaml           # Auto-provision Loki datasource (uid: loki)
        └── dashboards/
            ├── dashboards.yaml     # Dashboard provider config
            └── pm2-logs.json       # Pre-built dashboard: volume + error rate + log panel
```

---

## Tearing Down

```bash
# Stop both stacks
docker compose -f docker-compose-app.yml down
docker compose -f docker-compose-monitoring.yml down

# Remove volumes (deletes all stored logs)
docker compose -f docker-compose-app.yml down -v
docker compose -f docker-compose-monitoring.yml down -v
```

---

## Adapting to a Real Setup

| POC | Real setup |
|-----|-----------|
| PM2 in Docker container | PM2 running directly on host via systemd or init.d |
| Shared Docker volume for logs | PM2 writes to `/var/log/pm2/*.log`; Alloy reads from host path |
| `pm2-loki-ingress` Docker network | Alloy pushes to remote Loki IP/hostname over HTTPS |
| No auth on Loki | Add `basic_auth` in Alloy config; enable `auth_enabled: true` in Loki |
| `app-net internal: true` | Firewall rules between app server and monitoring server |

Alloy config change for remote Loki:
```hcl
loki.write "loki_remote" {
  endpoint {
    url = "https://loki.your-domain.com/loki/api/v1/push"
    basic_auth {
      username = "alloy"
      password = env("LOKI_PASSWORD")
    }
  }
}
```

---

## Known Gotchas

- **Start order matters**: `docker-compose-monitoring.yml` must start first — it creates the `pm2-loki-ingress` network that the app stack references as `external`.

- **PM2 log rotation**: default pm2-logrotate rotation **renames** the log file and creates a new one. Alloy tracks files by inode — after rename the inode is gone, Alloy loses the tail and the new empty file may not be picked up until the next `sync_period` (5s gap, potential loss). **This setup applies the fix** via system `logrotate` with `copytruncate`: the original file is truncated in place (same inode, same path) after its content is copied to the rotated file. Alloy tails continuously with no gap. `nocompress` is set because Alloy cannot read gzipped files. Configured in `app/logrotate.conf`, run every 5s from `app/entrypoint.sh` (demo cadence; real deployments use daily/hourly cron). On a real host using pm2-logrotate instead, apply equivalent settings:
  ```bash
  pm2 set pm2-logrotate:workaround cut
  pm2 set pm2-logrotate:compress false
  ```

- **pino-pretty**: this POC does not use it. `app/logger.js` calls `pino()` directly — output is raw NDJSON. The warning applies when adapting to real services: if a process start script pipes through `pino-pretty` (e.g. `node server.js | pino-pretty`), PM2 captures the human-readable output, not JSON. Alloy's `stage.json` then fails to parse every line. Never pipe through pino-pretty in production.

- **High cardinality labels**: Loki stores each unique label combination as a separate **stream** with its own index entry. Low-cardinality labels (few distinct values) are fine. High-cardinality labels (many distinct values) make the index explode and queries slow.

  Example — adding `requestId` as a label:
  ```
  # Each unique requestId = a new stream
  {job="pm2", process="api-gateway", level="info", requestId="a1b2c3d4"}  ← stream 1
  {job="pm2", process="api-gateway", level="info", requestId="e5f6g7h8"}  ← stream 2
  # 10k requests/day = 10k streams/day = index bloat
  ```

  Keep `requestId`, `userId`, `pid` as **log line content** only. Query them with LogQL:
  ```logql
  {job="pm2"} | json | requestId = "a1b2c3d4"
  ```

  Safe labels in this setup: `job` (1 value), `process` (3 values), `level` (5 values), `stream` (2 values). Total unique streams: 1×3×5×2 = 30.

- **`reject_old_samples_max_age: 24h`**: Loki rejects log lines timestamped more than 24h in the past. If Alloy is down for over a day and restarts, it re-reads the positions file and tries to push backlogged lines — Loki silently drops them. To recover: delete the positions file (`docker volume rm <alloy-data-volume>`) so Alloy re-tails from the current end of each file.

- **Clock skew**: Loki rejects logs with timestamps too far in the past or future. Keep app server and monitoring server clocks in sync (NTP).
