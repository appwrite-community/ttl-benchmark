import { Client, TablesDB, Query } from 'node-appwrite';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    ENDPOINT,
    PROJECT_ID,
    API_KEY,
    DATABASE_ID,
    TABLE_ID,
    FETCH_ITERATIONS as DEFAULT_ITERATIONS,
    PAGE_LIMIT,
    CACHE_TTL
} from './config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RESULTS_DIR = join(__dirname, 'results');

const FETCH_ITERATIONS = Number(process.env.ITERATIONS || DEFAULT_ITERATIONS);

const client = new Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setKey(API_KEY);

const db = new TablesDB(client);

const COLOR = {
    reset: '\x1b[0m',
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    magenta: '\x1b[35m',
    cyan: '\x1b[36m',
    gray: '\x1b[90m'
};

function c(color, s) {
    return `${COLOR[color]}${s}${COLOR.reset}`;
}

function formatMs(ms) {
    if (ms < 1) return `${(ms * 1000).toFixed(0)}µs`;
    if (ms < 1000) return `${ms.toFixed(3)}ms`;
    const s = ms / 1000;
    if (s < 60) return `${s.toFixed(2)}s`;
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    return `${m}m ${rem.toFixed(1)}s`;
}

function percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[idx];
}

function stats(samples) {
    const sorted = [...samples].sort((a, b) => a - b);
    const sum = samples.reduce((a, b) => a + b, 0);
    const mean = sum / samples.length;
    return {
        total: sum,
        count: samples.length,
        mean,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        p50: percentile(sorted, 50),
        p90: percentile(sorted, 90),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99)
    };
}

function drawBar(value, max, width) {
    const filled = max > 0 ? Math.round((value / max) * width) : 0;
    return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function progress(phase, current, total, startedAt, color) {
    const pct = current / total;
    const barWidth = 30;
    const filled = Math.round(pct * barWidth);
    const bar = '█'.repeat(filled) + '░'.repeat(barWidth - filled);
    const elapsed = (Date.now() - startedAt) / 1000;
    const rate = current / elapsed;
    const eta = rate > 0 ? (total - current) / rate : 0;
    const line = `  ${c(color, phase.padEnd(12))} ${c(color, bar)} ${(pct * 100).toFixed(1).padStart(5)}%  `
        + `${c('dim', `${current.toLocaleString()}/${total.toLocaleString()}`)}  `
        + `${c('dim', `${rate.toFixed(0)} req/s`)}  `
        + `${c('dim', `eta ${formatMs(eta * 1000)}`)}`;
    process.stdout.write(`\r${line}   `);
}

const QUERY = [
    Query.equal('category', 'electronics'),
    Query.greaterThan('rating', 3.5),
    Query.orderDesc('reviewCount'),
    Query.limit(PAGE_LIMIT)
];

async function warmup() {
    await db.listRows({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        queries: QUERY
    });
}

async function runPhase({ label, color, ttl, iterations }) {
    const samples = new Float64Array(iterations);
    const startedAt = Date.now();
    let lastDraw = 0;
    for (let i = 0; i < iterations; i++) {
        const t0 = performance.now();
        await db.listRows({
            databaseId: DATABASE_ID,
            tableId: TABLE_ID,
            queries: QUERY,
            ...(ttl ? { ttl } : {})
        });
        samples[i] = performance.now() - t0;

        const now = Date.now();
        if (now - lastDraw >= 250 || i === iterations - 1) {
            progress(label, i + 1, iterations, startedAt, color);
            lastDraw = now;
        }
    }
    process.stdout.write('\n');
    return { label, color, stats: stats(Array.from(samples)), wall: Date.now() - startedAt };
}

function renderHeader() {
    const title = ' Appwrite TablesDB TTL Cache Benchmark ';
    const sub = `  iterations per phase: ${FETCH_ITERATIONS.toLocaleString()}   ttl: ${CACHE_TTL}s   page: ${PAGE_LIMIT}   table: ${TABLE_ID}  `;
    const width = Math.max(title.length, sub.length) + 2;
    const pad = s => s + ' '.repeat(width - s.length - 2);
    console.log();
    console.log(c('cyan', '┌' + '─'.repeat(width - 2) + '┐'));
    console.log(c('cyan', '│') + c('bold', pad(title)) + c('cyan', '│'));
    console.log(c('cyan', '│') + c('dim', pad(sub)) + c('cyan', '│'));
    console.log(c('cyan', '└' + '─'.repeat(width - 2) + '┘'));
    console.log();
}

function renderResults(phases) {
    const rows = [
        ['metric', ...phases.map(p => p.label)],
        ['total wall', ...phases.map(p => formatMs(p.wall))],
        ['sum of req', ...phases.map(p => formatMs(p.stats.total))],
        ['avg / req', ...phases.map(p => formatMs(p.stats.mean))],
        ['min', ...phases.map(p => formatMs(p.stats.min))],
        ['p50', ...phases.map(p => formatMs(p.stats.p50))],
        ['p90', ...phases.map(p => formatMs(p.stats.p90))],
        ['p95', ...phases.map(p => formatMs(p.stats.p95))],
        ['p99', ...phases.map(p => formatMs(p.stats.p99))],
        ['max', ...phases.map(p => formatMs(p.stats.max))],
        ['req/sec', ...phases.map(p => (p.stats.count / (p.wall / 1000)).toFixed(0))]
    ];

    const widths = rows[0].map((_, col) => Math.max(...rows.map(r => String(r[col]).length)));
    const pad = (s, w, right = false) => right ? String(s).padStart(w) : String(s).padEnd(w);

    console.log();
    console.log(c('bold', '  Results'));
    const line = widths.map(w => '─'.repeat(w + 2)).join('┼');
    const top = '┌' + widths.map(w => '─'.repeat(w + 2)).join('┬') + '┐';
    const mid = '├' + line + '┤';
    const bot = '└' + widths.map(w => '─'.repeat(w + 2)).join('┴') + '┘';
    console.log(c('gray', '  ' + top));
    const header = rows[0].map((cell, i) => ` ${pad(cell, widths[i])} `).join(c('gray', '│'));
    console.log(c('gray', '  │') + c('bold', header) + c('gray', '│'));
    console.log(c('gray', '  ' + mid));
    for (let r = 1; r < rows.length; r++) {
        const cells = rows[r].map((cell, i) => {
            const padded = i === 0 ? pad(cell, widths[i]) : pad(cell, widths[i], true);
            if (i === 0) return ` ${c('dim', padded)} `;
            return ` ${padded} `;
        });
        console.log(c('gray', '  │') + cells.join(c('gray', '│')) + c('gray', '│'));
    }
    console.log(c('gray', '  ' + bot));
}

function renderDelta(noCache, cached) {
    const avgSpeedup = noCache.stats.mean / cached.stats.mean;
    const wallSpeedup = noCache.wall / cached.wall;
    const saved = noCache.wall - cached.wall;
    const pctFaster = ((1 - cached.stats.mean / noCache.stats.mean) * 100);

    console.log();
    console.log(c('bold', '  Cache impact'));
    console.log(`  avg latency    ${c('yellow', formatMs(noCache.stats.mean))} → ${c('green', formatMs(cached.stats.mean))}   ${c('bold', `${avgSpeedup.toFixed(1)}× faster`)}   ${c('dim', `(${pctFaster.toFixed(1)}% reduction)`)}`);
    console.log(`  p95 latency    ${c('yellow', formatMs(noCache.stats.p95))} → ${c('green', formatMs(cached.stats.p95))}   ${c('bold', `${(noCache.stats.p95 / cached.stats.p95).toFixed(1)}× faster`)}`);
    console.log(`  wall clock     ${c('yellow', formatMs(noCache.wall))} → ${c('green', formatMs(cached.wall))}   ${c('bold', `${wallSpeedup.toFixed(1)}× faster`)}   ${c('dim', `(saved ${formatMs(saved)})`)}`);

    const maxMean = Math.max(noCache.stats.mean, cached.stats.mean);
    console.log();
    console.log(c('bold', '  avg latency — visual'));
    console.log(`  ${c('yellow', 'no cache'.padEnd(10))} ${c('yellow', drawBar(noCache.stats.mean, maxMean, 40))} ${formatMs(noCache.stats.mean)}`);
    console.log(`  ${c('green', 'ttl cache'.padEnd(10))} ${c('green', drawBar(cached.stats.mean, maxMean, 40))} ${formatMs(cached.stats.mean)}`);
}

async function main() {
    renderHeader();
    console.log(c('dim', '  warming connection...'));
    await warmup();
    console.log();

    console.log(c('bold', '  Phase 1 — no cache (every call hits the database)'));
    const noCache = await runPhase({
        label: 'no cache',
        color: 'yellow',
        ttl: 0,
        iterations: FETCH_ITERATIONS
    });

    console.log();
    console.log(c('bold', `  Phase 2 — ttl cache (ttl=${CACHE_TTL}s)`));
    const cached = await runPhase({
        label: 'ttl cache',
        color: 'green',
        ttl: CACHE_TTL,
        iterations: FETCH_ITERATIONS
    });

    renderResults([noCache, cached]);
    renderDelta(noCache, cached);
    console.log();

    const path = await writeResults(noCache, cached);
    console.log(c('dim', `  results saved → ${path}`));
    console.log();
}

function buildMarkdown(noCache, cached, runAt) {
    const iso = runAt.toISOString();
    const avgSpeedup = noCache.stats.mean / cached.stats.mean;
    const wallSpeedup = noCache.wall / cached.wall;
    const pctFaster = (1 - cached.stats.mean / noCache.stats.mean) * 100;

    const fmt = formatMs;
    const row = (label, pick) => `| ${label} | ${pick(noCache)} | ${pick(cached)} |`;

    const lines = [];
    lines.push('---');
    lines.push(`iterations: ${FETCH_ITERATIONS}`);
    lines.push(`date: ${iso}`);
    lines.push(`ttl: ${CACHE_TTL}`);
    lines.push(`page_limit: ${PAGE_LIMIT}`);
    lines.push(`endpoint: ${ENDPOINT}`);
    lines.push(`database_id: ${DATABASE_ID}`);
    lines.push(`table_id: ${TABLE_ID}`);
    lines.push(`avg_speedup: ${avgSpeedup.toFixed(2)}`);
    lines.push(`wall_speedup: ${wallSpeedup.toFixed(2)}`);
    lines.push(`no_cache_avg_ms: ${noCache.stats.mean.toFixed(3)}`);
    lines.push(`ttl_cache_avg_ms: ${cached.stats.mean.toFixed(3)}`);
    lines.push(`no_cache_wall_ms: ${noCache.wall}`);
    lines.push(`ttl_cache_wall_ms: ${cached.wall}`);
    lines.push('---');
    lines.push('');
    lines.push('# TTL cache benchmark');
    lines.push('');
    lines.push(`Run at \`${iso}\` against \`${ENDPOINT}\`.`);
    lines.push('');
    lines.push('## Parameters');
    lines.push('');
    lines.push('| parameter | value |');
    lines.push('| --- | --- |');
    lines.push(`| iterations per phase | ${FETCH_ITERATIONS.toLocaleString()} |`);
    lines.push(`| page limit | ${PAGE_LIMIT} |`);
    lines.push(`| ttl | ${CACHE_TTL}s |`);
    lines.push(`| database | \`${DATABASE_ID}\` |`);
    lines.push(`| table | \`${TABLE_ID}\` |`);
    lines.push('');
    lines.push('## Results');
    lines.push('');
    lines.push('| metric | no cache | ttl cache |');
    lines.push('| --- | ---: | ---: |');
    lines.push(row('total wall', p => fmt(p.wall)));
    lines.push(row('sum of req', p => fmt(p.stats.total)));
    lines.push(row('avg / req', p => fmt(p.stats.mean)));
    lines.push(row('min', p => fmt(p.stats.min)));
    lines.push(row('p50', p => fmt(p.stats.p50)));
    lines.push(row('p90', p => fmt(p.stats.p90)));
    lines.push(row('p95', p => fmt(p.stats.p95)));
    lines.push(row('p99', p => fmt(p.stats.p99)));
    lines.push(row('max', p => fmt(p.stats.max)));
    lines.push(row('req/sec', p => (p.stats.count / (p.wall / 1000)).toFixed(0)));
    lines.push('');
    lines.push('## Cache impact');
    lines.push('');
    lines.push(`- **Avg latency**: ${fmt(noCache.stats.mean)} → ${fmt(cached.stats.mean)} (**${avgSpeedup.toFixed(2)}× faster**, ${pctFaster.toFixed(1)}% reduction)`);
    lines.push(`- **p95 latency**: ${fmt(noCache.stats.p95)} → ${fmt(cached.stats.p95)} (**${(noCache.stats.p95 / cached.stats.p95).toFixed(2)}× faster**)`);
    lines.push(`- **Wall clock**: ${fmt(noCache.wall)} → ${fmt(cached.wall)} (**${wallSpeedup.toFixed(2)}× faster**, saved ${fmt(noCache.wall - cached.wall)})`);
    lines.push('');
    return lines.join('\n');
}

function filenameFor(date) {
    const pad = n => String(n).padStart(2, '0');
    const y = date.getFullYear();
    const mo = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const h = pad(date.getHours());
    const mi = pad(date.getMinutes());
    const s = pad(date.getSeconds());
    return `${y}-${mo}-${d}_${h}-${mi}-${s}.md`;
}

async function writeResults(noCache, cached) {
    const runAt = new Date();
    await mkdir(RESULTS_DIR, { recursive: true });
    const file = join(RESULTS_DIR, filenameFor(runAt));
    await writeFile(file, buildMarkdown(noCache, cached, runAt));
    return file.replace(__dirname + '/', '');
}

main().catch(err => {
    console.error('\n' + c('red', 'bench failed:'), err);
    process.exit(1);
});
