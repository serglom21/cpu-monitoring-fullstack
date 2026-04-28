# Todo Reorder Demo — Sentry CPU & Performance Instrumentation

A full-stack reference app demonstrating how to instrument a CPU-intensive backend workflow end-to-end with Sentry custom spans, span attributes, and custom metrics.

**Use case:** a two-level todo list where users drag items to reorder them. The backend validates the reorder request (hierarchy check, optimistic locking, position normalisation) — operations that are CPU-bound and historically cause lag as the list grows.

## Stack

- **Backend:** Node.js + Express · `@sentry/node` v8 · `@sentry/profiling-node`
- **Frontend:** React + Vite · `@sentry/react` v8
- **Tracing:** Distributed tracing via `sentry-trace` / `baggage` headers — frontend and backend spans appear in a single waterfall

## Quick start

```bash
# 1. Configure environment variables
cd backend  && cp .env.example .env   # paste your Sentry Node DSN
cd ../frontend && cp .env.example .env  # paste your Sentry React DSN

# 2. Install
cd ../backend  && npm install
cd ../frontend && npm install

# 3. Run
# Terminal 1 — backend (port 3001)
cd backend && npm run dev

# Terminal 2 — frontend (port 5173)
cd frontend && npm run dev
```

Open http://localhost:5173 and drag todo items to trigger instrumented reorders.

## What appears in Sentry

### Trace waterfall

Each drag-to-reorder produces a distributed trace:

```
ui.todo.drag  — Drag Reorder  (frontend, full round-trip felt by the user)
  └─ todo.reorder              — Reorder Todo List  (backend root span)
       ├─ todo.reorder.fetch              — Fetch Current State
       ├─ todo.reorder.conflict_check     — Check Concurrent Modification
       ├─ todo.reorder.validate_permutation — Validate Permutation
       ├─ todo.reorder.validate_hierarchy — Validate Hierarchy  ← CPU spike
       ├─ todo.reorder.normalise          — Normalise Positions ← CPU spike
       └─ todo.reorder.persist            — Persist Reorder
  └─ ui.todo.render            — Render Todo List  (React repaint time)
```

### Span attributes (visible in trace detail)

Every sub-step span carries:

| Attribute | Description |
|---|---|
| `cpu_delta_ms` | OS-measured CPU time via `process.cpuUsage()` — aggregatable in span widgets |
| `node_count` | Total nodes in the list at time of reorder |
| `valid` / `violations_found` | Hierarchy validation result |
| `conflict_detected` | Whether optimistic lock failed |

### Custom metrics

| Metric | Type | Description |
|---|---|---|
| `todo.reorder.duration` | Distribution | End-to-end reorder time |
| `todo.reorder.cpu_delta` | Distribution | CPU cost per workflow step |
| `todo.reorder.completed` | Counter | Success / failure counter |
| `todo.reorder.conflict` | Counter | Concurrent modification rejections |
| `todo.list.node_count` | Gauge | List size at time of reorder |
| `system.cpu_usage_pct` | Gauge | CPU cost of validate_hierarchy step |
| `todo.reorder.ui_duration` | Distribution | Frontend drag round-trip time |
| `todo.render_duration` | Distribution | React repaint time after reorder |

## Sentry dashboard

`sentry-dashboard.json` contains a ready-to-import dashboard payload with widgets covering:

- **KPIs:** total reorders, concurrent conflicts, p95 duration
- **Latency:** percentile breakdown, frontend vs backend split
- **CPU cost:** `avg/p95(cpu_delta_ms)` per step, trend over time, p95 table
- **Hierarchy validation:** duration trend, CPU cost trend
- **Conflict rate:** volume over time, success vs conflict bar chart

Import via the Sentry dashboard API:

```bash
curl -X POST "https://us.sentry.io/api/0/organizations/<your-org>/dashboards/" \
  -H "Authorization: Bearer <your-auth-token>" \
  -H "Content-Type: application/json" \
  -d @sentry-dashboard.json
```

## Why `cpu_delta_ms` instead of `span.duration`?

`span.duration` is wall-clock time — it includes GC pauses, V8 scheduler jitter, and any other work that happened to run while the span was open. `cpu_delta_ms` is the delta from `process.cpuUsage()` (user + system microseconds), converted to milliseconds. For compute-bound operations like the SHA-256 tree walk in `validate_hierarchy`, the two are close but `cpu_delta_ms` is the precise CPU cost. It is stored as a span attribute and is aggregatable in Sentry EAP span widgets once data has been ingested.

## Concurrent modification simulation

The conflict check span includes a ~12% random simulated conflict rate on top of real version mismatches. This generates a realistic stream of `CONCURRENT_MODIFICATION` (409) responses so the conflict-rate widgets always have data to display.

## Environment variables

### `backend/.env`

| Variable | Default | Description |
|---|---|---|
| `SENTRY_DSN` | — | **Required.** Sentry Node project DSN |
| `NODE_ENV` | `development` | Sets Sentry `environment` tag |
| `PORT` | `3001` | Express listen port |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | CORS allowed origin |

### `frontend/.env`

| Variable | Description |
|---|---|
| `VITE_SENTRY_DSN` | **Required.** Sentry React project DSN |
