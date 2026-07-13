/**
 * aggregate_isochrone.mjs — Phase 1: compute per-cell mean TTR + multi-metric
 * rankings for Ch3 small-multiples redesign.
 *
 * Reads:
 *   public/data/station_<id>.json × 14 (7003–7016) — {cells[h3]: {bus[72], moto, ttr[72]}}
 *   public/data/ttr_station.json (optional) — for mean_ttr_60min metric (existing computation)
 *
 * Writes:
 *   public/data/isochrone_per_station.json
 *
 * Metric (Option 1, per CLAUDE plan): per cell, mean_ttr = mean(ttr[cell, step]
 * for step where ttr != null). Cells with all-null ttr across 72 steps are
 * flagged bucket=-1 (unreachable) and EXCLUDED from % area denominators.
 *
 * Multi-metric rankings output for CHECKPOINT 0 — pick the metric where Bến Thành
 * genuinely leads before locking the highlight metric.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellToLatLng } from 'h3-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_DIR = join(ROOT, 'public', 'data');

const STATION_IDS = Array.from({ length: 14 }, (_, i) => 7003 + i);

const BUCKETS = [
    { max: 1.0, color: '#5E4FA2', label: '< 1×' },
    { max: 2.0, color: '#89CFA5', label: '1–2×' },
    { max: 3.0, color: '#F88E53', label: '2–3×' },
    { max: Infinity, color: '#9E0142', label: '≥ 3×' },
];

function meanTtr(ttrArr) {
    let sum = 0, n = 0;
    for (const v of ttrArr) {
        if (v != null && isFinite(v)) { sum += v; n++; }
    }
    return n === 0 ? null : sum / n;
}

function bucketFor(m) {
    if (m == null) return -1;
    for (let i = 0; i < BUCKETS.length; i++) {
        if (m < BUCKETS[i].max) return i;
    }
    return BUCKETS.length - 1;
}

function percentile(sorted, p) {
    if (sorted.length === 0) return null;
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

// ── Load existing ttr_station.json (provides mean_ttr_60min) ──────────────
let ttrStationById = new Map();
try {
    const ttr = JSON.parse(readFileSync(join(DATA_DIR, 'ttr_station.json'), 'utf8'));
    for (const s of ttr.stations) ttrStationById.set(s.id, s);
    console.log(`[aggregate] Loaded ttr_station.json: ${ttr.stations.length} stations`);
} catch (e) {
    console.warn('[aggregate] ttr_station.json not found — mean_ttr_60min will be null');
}

// ── Iterate 14 stations ──────────────────────────────────────────────────
const stations = [];
const seenH3 = new Set();
let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;

for (const id of STATION_IDS) {
    let data;
    try {
        data = JSON.parse(readFileSync(join(DATA_DIR, `station_${id}.json`), 'utf8'));
    } catch (e) {
        console.warn(`[aggregate] station_${id}.json missing — skipping`);
        continue;
    }

    const cellKeys = Object.keys(data.cells);
    const cells = [];
    const meanTtrs = []; // non-null only

    for (const h3 of cellKeys) {
        const cell = data.cells[h3];
        const m = meanTtr(cell.ttr);
        const bucket = bucketFor(m);
        cells.push({ h3, bucket, mean_ttr: m });
        if (m != null) meanTtrs.push(m);

        if (!seenH3.has(h3)) {
            seenH3.add(h3);
            const [lat, lng] = cellToLatLng(h3);
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
        }
    }

    meanTtrs.sort((a, b) => a - b);
    const reachable = meanTtrs.length;

    const metrics = {
        pct_red_3x: reachable > 0
            ? +(meanTtrs.filter(v => v >= 3).length / reachable * 100).toFixed(2)
            : 0,
        pct_orange_2x: reachable > 0
            ? +(meanTtrs.filter(v => v >= 2).length / reachable * 100).toFixed(2)
            : 0,
        mean_ttr_60min: ttrStationById.get(id)?.mean_ttr?.[3] ?? null,
        mean_ttr: reachable > 0
            ? +(meanTtrs.reduce((a, b) => a + b, 0) / reachable).toFixed(3)
            : null,
        p25_ttr: +percentile(meanTtrs, 0.25).toFixed(3),
        p75_ttr: +percentile(meanTtrs, 0.75).toFixed(3),
    };

    stations.push({
        id,
        name: data.station_name,
        total_cells: cellKeys.length,
        reachable_cells: reachable,
        metrics,
        cells,
    });

    console.log(`[aggregate] ${data.station_name.padEnd(18)} (${id}) | reachable ${reachable}/${cellKeys.length} | pct≥3× ${metrics.pct_red_3x}% | pct≥2× ${metrics.pct_orange_2x}% | mean ${metrics.mean_ttr}`);
}

// ── Rankings (1 = highest/worst for that metric) ─────────────────────────
const RANK_METRICS = ['pct_red_3x', 'pct_orange_2x', 'mean_ttr_60min', 'mean_ttr'];
for (const s of stations) s.ranking = {};
for (const mk of RANK_METRICS) {
    const sorted = [...stations].sort((a, b) => (b.metrics[mk] ?? -Infinity) - (a.metrics[mk] ?? -Infinity));
    sorted.forEach((s, i) => { s.ranking[mk] = i + 1; });
}

const projection_bounds = { min_lat: minLat, max_lat: maxLat, min_lng: minLng, max_lng: maxLng };

const output = {
    generated_at: new Date().toISOString(),
    metric_defn: 'mean_ttr[cell] = mean(ttr[cell, step] for step where ttr != null). Bucketed into 4 levels.',
    denominator_defn: '% area metrics use reachable_cells (cells with ≥1 non-null ttr) as denominator.',
    buckets: BUCKETS,
    projection_bounds,
    rank_metrics: RANK_METRICS,
    stations,
};

const outPath = join(DATA_DIR, 'isochrone_per_station.json');
writeFileSync(outPath, JSON.stringify(output, null, 2));

console.log(`\n[aggregate] Wrote ${outPath}`);
console.log(`[aggregate] Projection bounds:`, projection_bounds);
console.log(`[aggregate] Unique cells across 14 stations: ${seenH3.size}`);
console.log(`\n[aggregate] === CHECKPOINT 0: Rankings (1 = worst) ===`);
for (const mk of RANK_METRICS) {
    console.log(`\n  ${mk}:`);
    const sorted = [...stations].sort((a, b) => a.ranking[mk] - b.ranking[mk]);
    for (const s of sorted) {
        const star = s.id === 7003 ? ' ⭐' : '';
        console.log(`    #${String(s.ranking[mk]).padStart(2)}  ${s.name.padEnd(18)}  ${s.metrics[mk]}${star}`);
    }
}
