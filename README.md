# Appwrite TTL cache benchmark

A two-phase benchmark for [Appwrite Databases TTL list caching](https://appwrite.io/docs/products/databases/rows#cache-list-responses). Phase one issues `listRows` calls with the cache disabled. Phase two issues the same calls with a TTL set. The script measures per-request latency, distribution percentiles, and wall-clock time, then writes a timestamped markdown report.

Accompanying write-up: [Benchmarking TTL list caching: a 200,000-request look at Appwrite at scale](https://appwrite.io/blog/post/ttl-cache-performance-benchmark).

## Requirements

- Node.js 20+
- pnpm
- An Appwrite instance running a version that supports TTL list caching, with an API key that has the `databases.write` and `tables.write` scopes

## Setup

```bash
pnpm install
cp .env.example .env
```

Fill `.env` with your endpoint, project id, and API key:

```
APPWRITE_ENDPOINT=http://localhost/v1
APPWRITE_PROJECT_ID=your_project_id
APPWRITE_API_KEY=your_api_key
```

## Provision the database

Creates the `bench_db` database, the `products` table, fifteen typed columns, and seeds 10,000 rows of deterministic product data. Safe to re-run; existing resources are reused.

```bash
node setup.js
```

Expected runtime: ~15 seconds on a local instance.

## Run the benchmark

Runs both phases (100,000 requests each by default) and writes `results/<timestamp>.md`.

```bash
node bench.js
```

Override the iteration count for a quick check:

```bash
ITERATIONS=500 node bench.js
```

Expected runtime at the default iteration count: ~35 minutes on a local instance, dominated by the no-cache phase.

## Purge the cache

Clears all cached list responses for the `products` table.

```bash
node purge.js
```

## File layout

| file | purpose |
| --- | --- |
| `config.js` | Loads env vars and exports benchmark constants |
| `data.js` | Seeded product row generator |
| `setup.js` | Creates database, table, columns, and seeds rows |
| `bench.js` | Runs both phases, prints a summary, writes a markdown report |
| `purge.js` | Forces an immediate cache purge |
| `results/` | Timestamped markdown reports from each run |

## Report format

Each report under `results/` starts with machine-readable frontmatter (iteration count, ttl, endpoint, average latency per phase, wall clock per phase) followed by a readable summary, the parameters, the full results table, and the cache-impact deltas.
