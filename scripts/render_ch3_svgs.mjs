/**
 * render_ch3_svgs.mjs — Phase 2: render 14 circular SVG isochrone maps from
 * isochrone_per_station.json (Phase 1 output). All visual params live in
 * render_ch3_svgs.config.json — re-run with new config = new SVGs, no other
 * code changes.
 *
 * Shared projection: ALL 14 SVGs use the SAME projection_bounds (computed in
 * Phase 1 as union of all cells). Independent per-station bounds = misleading
 * small multiples.
 *
 * CLI:
 *   node render_ch3_svgs.mjs                        # render all 14 + preview.html
 *   node render_ch3_svgs.mjs --single-station 7003  # iterate one station
 *   node render_ch3_svgs.mjs --stats-only           # no file write
 *   node render_ch3_svgs.mjs --config path.json     # override config
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cellToBoundary } from 'h3-js';
import { METRO_STATIONS, METRO_LINE_COORDS } from '../src/constants.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_DIR = join(ROOT, 'public', 'data');

// ── CLI ──────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
function argFlag(name) {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : null;
}
const SINGLE = argFlag('--single-station') ? Number(argFlag('--single-station')) : null;
const STATS_ONLY = argv.includes('--stats-only');
const CONFIG_PATH = argFlag('--config') || join(__dirname, 'render_ch3_svgs.config.json');

// ── Load config + data ───────────────────────────────────────────────────
const cfg = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
// Strip _comment if present
delete cfg._comment;

// HCMC boundary vendored into src/data/ (same source as Bài 1 root hcmc.js).
let hcmcBoundary = null;
if (cfg.hcmc_boundary_enabled) {
    try {
        const hcmcUrl = pathToFileURL(join(ROOT, 'src', 'data', 'hcmc.js'));
        ({ hcmcBoundary } = await import(hcmcUrl.href));
        console.log(`[render] Loaded HCMC boundary: ${hcmcBoundary.coordinates.length} points`);
    } catch (e) {
        console.warn('[render] hcmc.js not available — boundary layer disabled');
    }
}

const iso = JSON.parse(readFileSync(join(DATA_DIR, 'isochrone_per_station.json'), 'utf8'));

// ── Basemap (streets + rivers) — optional, built by `npm run extract:basemap` ─
let basemap = null;
const basemapPath = join(DATA_DIR, 'ch3_svgs', 'basemap.json');
try {
    basemap = JSON.parse(readFileSync(basemapPath, 'utf8'));
    console.log(`[render] Loaded basemap: ${basemap.street_count} streets, ${basemap.river_count} rivers`);
} catch (e) {
    console.warn(`[render] basemap.json not found at ${basemapPath} — streets/rivers layers disabled. Run \`npm run extract:basemap\`.`);
}

// Resolve projection bounds
let bounds;
if (cfg.projection_bounds === 'auto') {
    bounds = iso.projection_bounds;
} else {
    bounds = cfg.projection_bounds;
}

// ── Projection (equirectangular, aspect-corrected) ───────────────────────
// Preserve geographic aspect ratio: multiply lng by cos(latMid) so 1° lng
// and 1° lat represent equal distances. Fit the LARGER dimension into the
// circle diameter, center the rest.
const latMid = (bounds.min_lat + bounds.max_lat) / 2;
const cosLat = Math.cos(latMid * Math.PI / 180);
const latExtent = bounds.max_lat - bounds.min_lat;
const lngExtent = (bounds.max_lng - bounds.min_lng) * cosLat;

const SVG_SIZE = cfg.size_px;
const CIRCLE_R = (SVG_SIZE / 2) - cfg.circle_padding_px;
const CIRCLE_CX = SVG_SIZE / 2;
const CIRCLE_CY = SVG_SIZE / 2;
const DIAMETER = 2 * CIRCLE_R;
const SCALE = DIAMETER / Math.max(latExtent, lngExtent);  // SVG units per degree

function project(lat, lng) {
    const dLat = lat - latMid;
    const dLng = (lng - (bounds.min_lng + bounds.max_lng) / 2) * cosLat;
    return [
        CIRCLE_CX + dLng * SCALE,
        CIRCLE_CY - dLat * SCALE,  // y inverted (lat up = y down)
    ];
}

// ── SVG helpers ──────────────────────────────────────────────────────────
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function polygonPoints(h3) {
    // h3-js cellToBoundary returns [lat, lng] pairs — opposite of GeoJSON.
    const ring = cellToBoundary(h3);
    return ring.map(([lat, lng]) => {
        const [x, y] = project(lat, lng);
        return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(' ');
}

// Build a single <path> SVG string for a basemap LINE layer.
// filterFn: optional feature predicate (for tiered rendering by highway/waterway class).
function basemapLinesPath(features, filterFn, color, width, opacity) {
    if (!features || !features.length || width <= 0 || opacity <= 0) return '';
    let d = '';
    for (const f of features) {
        if (filterFn && !filterFn(f)) continue;
        const coords = f.coords;
        if (!coords || coords.length < 2) continue;
        for (let i = 0; i < coords.length; i++) {
            const [lng, lat] = coords[i];
            const [x, y] = project(lat, lng);
            d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
        }
    }
    if (!d) return '';
    return `    <path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linejoin="round" stroke-linecap="round"/>`;
}

// Build a single <path> for a basemap POLYGON layer (filled).
// Each feature is a closed ring; we emit M..L..L..Z per ring.
function basemapPolygonsPath(features, color, opacity) {
    if (!features || !features.length || opacity <= 0) return '';
    let d = '';
    for (const f of features) {
        const coords = f.coords;
        if (!coords || coords.length < 3) continue;
        for (let i = 0; i < coords.length; i++) {
            const [lng, lat] = coords[i];
            const [x, y] = project(lat, lng);
            d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
        }
        d += 'Z';
    }
    if (!d) return '';
    return `    <path d="${d}" fill="${color}" fill-opacity="${opacity}" stroke="none"/>`;
}

// Classify streets into 3 width tiers (primary/trunk = widest, tertiary = narrowest).
const STREET_TIER_PRIMARY = new Set(['primary', 'trunk', 'primary_link', 'trunk_link']);
const STREET_TIER_SECONDARY = new Set(['secondary', 'secondary_link']);
// tertiary + tertiary_link fall through to the narrowest tier.

// ── Precompute basemap path strings (same projection for all 14 stations) ─
let bgFillCircle = '';
let waterFillPath = '';
let waterRiverPath = '';
let waterCanalPath = '';
let waterStreamPath = '';
let streetsPrimaryPath = '';
let streetsSecondaryPath = '';
let streetsTertiaryPath = '';

if (basemap) {
    if (cfg.water_fill_enabled) {
        waterFillPath = basemapPolygonsPath(basemap.water_polygons, cfg.water_fill_color, cfg.water_fill_opacity);
    }
    if (cfg.water_line_enabled) {
        waterRiverPath  = basemapLinesPath(basemap.water_lines, f => f.waterway === 'river',  cfg.water_line_color, cfg.water_line_width_river,  cfg.water_line_opacity);
        waterCanalPath  = basemapLinesPath(basemap.water_lines, f => f.waterway === 'canal',  cfg.water_line_color, cfg.water_line_width_canal,  cfg.water_line_opacity);
        waterStreamPath = basemapLinesPath(basemap.water_lines, f => f.waterway === 'stream', cfg.water_line_color, cfg.water_line_width_stream, cfg.water_line_opacity);
    }
    if (cfg.streets_enabled) {
        streetsPrimaryPath   = basemapLinesPath(basemap.streets, f => STREET_TIER_PRIMARY.has(f.class),   cfg.streets_color, cfg.streets_width_primary,   cfg.streets_opacity);
        streetsSecondaryPath = basemapLinesPath(basemap.streets, f => STREET_TIER_SECONDARY.has(f.class), cfg.streets_color, cfg.streets_width_secondary, cfg.streets_opacity);
        streetsTertiaryPath  = basemapLinesPath(basemap.streets, f => !STREET_TIER_PRIMARY.has(f.class) && !STREET_TIER_SECONDARY.has(f.class), cfg.streets_color, cfg.streets_width_tertiary, cfg.streets_opacity);
    }
    if (cfg.bg_fill_enabled) {
        bgFillCircle = `    <circle cx="${CIRCLE_CX}" cy="${CIRCLE_CY}" r="${CIRCLE_R}" fill="${cfg.bg_fill_color}"/>\n`;
    }
    console.log(`[render] basemap paths: water_fill ${waterFillPath ? basemap.water_polygons.length + ' polys' : 'off'}, water_lines ${[waterRiverPath, waterCanalPath, waterStreamPath].filter(Boolean).length + ' tiers'}, streets ${[streetsPrimaryPath, streetsSecondaryPath, streetsTertiaryPath].filter(Boolean).length + ' tiers'}`);
}

function buildSvg(station) {
    const id = station.id;
    const labelH = cfg.label_in_svg && cfg.label_position === 'below' ? cfg.label_padding_px : 0;
    const vbW = SVG_SIZE;
    const vbH = SVG_SIZE + labelH;

    // HCMC boundary polyline (orientation layer)
    let boundaryLine = '';
    if (hcmcBoundary && cfg.hcmc_boundary_enabled) {
        const stride = Math.max(1, cfg.hcmc_boundary_simplify_stride || 1);
        // hcmcBoundary.coordinates is [[lng, lat], ...] (GeoJSON convention)
        const pts = hcmcBoundary.coordinates
            .filter((_, i) => i % stride === 0)
            .map(([lng, lat]) => {
                const [x, y] = project(lat, lng);
                return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
        boundaryLine = `<polyline points="${pts}" fill="none" stroke="${cfg.hcmc_boundary_color}" stroke-width="${cfg.hcmc_boundary_width}" stroke-opacity="${cfg.hcmc_boundary_opacity}" stroke-linejoin="round"/>`;
    }

    // Metro line polyline
    let metroLine = '';
    if (cfg.metro_line_width > 0 && cfg.metro_line_opacity > 0) {
        const pts = METRO_LINE_COORDS.map(([lng, lat]) => {
            const [x, y] = project(lat, lng);
            return `${x.toFixed(2)},${y.toFixed(2)}`;
        }).join(' ');
        metroLine = `<polyline points="${pts}" fill="none" stroke="${cfg.metro_line_color}" stroke-width="${cfg.metro_line_width}" stroke-opacity="${cfg.metro_line_opacity}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    // Cell polygons (bottom layer)
    const polygons = [];
    let counts = [0, 0, 0, 0, 0]; // by bucket, index 4 = unreachable
    for (const c of station.cells) {
        const bucket = c.bucket;
        let fill, opacity;
        if (bucket === -1) {
            fill = cfg.unreachable_color;
            opacity = cfg.polygon_opacity * 0.5;
            counts[4]++;
        } else {
            fill = cfg.buckets[bucket].color;
            opacity = cfg.polygon_opacity;
            counts[bucket]++;
        }
        polygons.push(`<polygon points="${polygonPoints(c.h3)}" fill="${fill}" fill-opacity="${opacity}" stroke="${fill}" stroke-width="${cfg.polygon_stroke_width}"/>`);
    }

    // Station marker: halo + dot, drawn on top
    const stMeta = METRO_STATIONS.find(s => s.id === id);
    let stationMarker = '';
    if (stMeta) {
        const [sx, sy] = project(stMeta.lat, stMeta.lng);
        const halo = cfg.metro_dot_halo_radius > 0
            ? `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${cfg.metro_dot_halo_radius}" fill="${cfg.metro_dot_halo_color}" fill-opacity="${cfg.metro_dot_halo_opacity}"/>`
            : '';
        stationMarker = halo + `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${cfg.metro_dot_radius}" fill="${cfg.metro_dot_color}" stroke="${cfg.metro_dot_stroke}" stroke-width="${cfg.metro_dot_stroke_width}"/>`;
    }

    const clipId = `clip-${id}`;
    // z-order (bottom → top): bg fill → water fill → water lines (thin→thick)
    // → streets (thin→thick) → boundary → hex polygons (data) → metro → station.
    // Variable widths give the "real map" hierarchy vs the previous single-stroke sketch.
    const layer = (...paths) => paths.filter(Boolean).map(p => p + '\n').join('');
    const body = `  <defs>
    <clipPath id="${clipId}"><circle cx="${CIRCLE_CX}" cy="${CIRCLE_CY}" r="${CIRCLE_R}"/></clipPath>
  </defs>
  <g clip-path="url(#${clipId})">
${bgFillCircle}${waterFillPath ? waterFillPath + '\n' : ''}${layer(waterStreamPath, waterCanalPath, waterRiverPath, streetsTertiaryPath, streetsSecondaryPath, streetsPrimaryPath)}${polygons.map(p => '    ' + p).join('\n')}
    ${boundaryLine}
    ${metroLine}
    ${stationMarker}
  </g>
  <circle cx="${CIRCLE_CX}" cy="${CIRCLE_CY}" r="${CIRCLE_R}" fill="none" stroke="${cfg.circle_stroke_color}" stroke-width="${cfg.circle_stroke_width}" stroke-opacity="${cfg.circle_stroke_opacity}"/>`;

    let label = '';
    if (cfg.label_in_svg && cfg.label_position === 'below') {
        const ly = SVG_SIZE + cfg.label_padding_px - 5;
        label = `\n  <text x="${CIRCLE_CX}" y="${ly}" text-anchor="middle" fill="${cfg.label_color}" font-size="${cfg.label_font_size}" font-family="Inter, -apple-system, sans-serif">${esc(station.name)}</text>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" data-station-id="${id}" data-station-name="${esc(station.name)}">
${body}${label}
</svg>`;
}

// ── Render ───────────────────────────────────────────────────────────────
const outDir = join(ROOT, cfg.output_dir);
if (!STATS_ONLY) mkdirSync(outDir, { recursive: true });

const manifest = [];
const selectedStations = SINGLE
    ? iso.stations.filter(s => s.id === SINGLE)
    : iso.stations;

console.log(`[render] config: ${CONFIG_PATH}`);
console.log(`[render] projection_bounds: ${JSON.stringify(bounds)}`);
console.log(`[render] lat extent ${latExtent.toFixed(3)}°, lng extent ${lngExtent.toFixed(3)}° (cos-corrected), aspect ${(lngExtent/latExtent).toFixed(3)}`);
console.log(`[render] scale: ${SCALE.toFixed(1)} SVG units/degree, circle r=${CIRCLE_R.toFixed(1)}px`);
console.log(`[render] stations: ${selectedStations.length}${SINGLE ? ` (single: ${SINGLE})` : ''}\n`);

for (const station of selectedStations) {
    const svg = buildSvg(station);
    const bytes = Buffer.byteLength(svg, 'utf8');

    if (!STATS_ONLY) {
        const path = join(outDir, `station_${station.id}.svg`);
        writeFileSync(path, svg);
    }

    const counts = [0,0,0,0,0];
    for (const c of station.cells) counts[c.bucket === -1 ? 4 : c.bucket]++;

    manifest.push({
        id: station.id,
        name: station.name,
        svg_path: `${cfg.output_dir}/station_${station.id}.svg`,
        byte_size: bytes,
        total_cells: station.total_cells,
        pct_orange_2x: station.metrics.pct_orange_2x,
        mean_ttr: station.metrics.mean_ttr,
        ranking: station.ranking,
        bucket_counts: {
            under_1x: counts[0],
            '1_to_2x': counts[1],
            '2_to_3x': counts[2],
            'over_3x': counts[3],
            unreachable: counts[4],
        },
    });

    console.log(`[render] ${station.name.padEnd(18)} (${station.id}) | ${bytes.toLocaleString().padStart(7)} B | cells: <1× ${counts[0]}, 1-2× ${counts[1]}, 2-3× ${counts[2]}, ≥3× ${counts[3]}, unreach ${counts[4]}`);
}

if (!STATS_ONLY && !SINGLE) {
    const manifestPath = join(outDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify({
        generated_at: new Date().toISOString(),
        config_snapshot: cfg,
        projection_bounds: bounds,
        stations: manifest,
    }, null, 2));
    console.log(`\n[render] Wrote manifest: ${manifestPath}`);

    // ── Preview HTML (for CHECKPOINT 1 visual review only) ──────────────
    const previewCells = manifest.map(m => {
        const svgBasename = m.svg_path.split('/').pop();
        return `
    <figure class="cell" data-station-id="${m.id}">
      <div class="cell__rank rank-${m.ranking.pct_orange_2x}">#${m.ranking.pct_orange_2x}</div>
      <img src="${svgBasename}" alt="${m.name}"/>
      <figcaption>
        <div class="cell__name">${m.name}</div>
        <div class="cell__metric">TTR ≥ 2×: <b>${m.pct_orange_2x}%</b></div>
        <div class="cell__metric">Mean TTR: <b>${m.mean_ttr}</b></div>
      </figcaption>
    </figure>`;
    }).join('');

    const previewHtml = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"/>
<title>Ch3 SVG Preview — CHECKPOINT 1</title>
<style>
  body { background: #15151f; color: #e2e8f0; font-family: Inter, -apple-system, sans-serif; margin: 24px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .meta { color: #64748b; font-size: 12px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 28px; }
  .cell { margin: 0; position: relative; text-align: center; }
  .cell img { width: 100%; height: auto; display: block; }
  .cell__rank { position: absolute; top: -8px; left: -8px; background: #0891b2; color: white; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; z-index: 1; }
  .rank-1 { background: #f97316 !important; }
  .rank-2, .rank-3 { background: #0891b2; }
  .cell figcaption { margin-top: 8px; }
  .cell__name { font-size: 13px; font-weight: 600; }
  .cell__metric { font-size: 11px; color: #94a3b8; margin-top: 2px; }
  .cell__metric b { color: #e2e8f0; }
</style></head>
<body>
<h1>Ch3 SVG preview — CHECKPOINT 1</h1>
<div class="meta">14 circular isochrones. Rank by % area TTR ≥ 2×. Generated ${new Date().toISOString()}</div>
<div class="grid">${previewCells}
</div>
</body></html>`;
    const previewPath = join(outDir, 'preview.html');
    writeFileSync(previewPath, previewHtml);
    console.log(`[render] Wrote preview: ${previewPath}`);
    console.log(`\n[render] → Open ${join(outDir, 'preview.html')} in browser for visual review.`);
}
