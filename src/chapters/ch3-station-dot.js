/**
 * ch3-station-dot.js — Chương 3: Càng gần nhà ga, xe buýt càng kém cạnh tranh.
 *
 * Hai phase visual trong cùng một section:
 *
 *   Phase maps (beats 0–2): 14 circular SVG isochrone maps trong grid 5×3.
 *     - beat 0: intro — maps neutral
 *     - beat 1: Bến Thành .is-focal, các ga khác .is-dim
 *     - beat 2: bridge — maps neutral (chuẩn bị crossfade sang dotplot)
 *
 *   Phase dotplot (beats 3–5): ECharts scatter (y = 14 ga, x = mean TTR
 *     theo ngưỡng ≤15/30/45/60 phút). Reference line TTR = 1.0 dashed.
 *     - beat 3 → chart 'beat1': chỉ Bến Thành @60 phút sáng (2,02×)
 *     - beat 4 → chart 'beat2': 4 chấm của Bến Thành sáng (4 ngưỡng)
 *     - beat 5 → chart 'beat3': toàn bộ 14 ga sáng (full reveal)
 *
 * Pattern B (CLAUDE.md): IntersectionObserver trên .step__card. Track set
 * của các card đang intersect, apply beat cao nhất. Không intersect →
 * maps neutral (intro state).
 *
 * NO i18n — toàn bộ text tiếng Việt inline.
 */
import * as echarts from 'echarts';
import { METRO_STATIONS } from '../constants.js';

const C = {
    text: '#e2e8f0',
    textMuted: '#64748b',
    border: 'rgba(255, 255, 255, 0.10)',
    accentGreen: '#16a34a',
};

// Threshold colors (cooler = shorter trip threshold).
const THRESHOLD_COLORS = ['#67e8f9', '#16a34a', '#eab308', '#f97316'];
const FAINT = 'rgba(148, 163, 184, 0.16)'; // muted slate, low opacity
const FOCUS_STATION = 'Bến Thành';
const FOCUS_STATION_ID = 7003;
const FOCUS_THRESHOLD = 3; // 60-min index (thresholds = [15,30,45,60])

// Beat threshold: beats ≤ MAPS_PHASE_MAX = grid visible; > = dotplot visible.
const MAPS_PHASE_MAX = 2;

// Motion preferences
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => window.matchMedia('(max-width: 767px)').matches;

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// ── Dot plot series builder ─────────────────────────────────────────────
// Spotlight approach: focal dots bright+sized, non-focal dots faint+small.
function buildSeries(stations, thresholds, state) {
    return thresholds.map((th, ti) => ({
        name: `≤ ${th} phút`,
        type: 'scatter',
        data: stations
            .map(s => {
                const val = s.mean_ttr && s.mean_ttr[ti];
                if (val == null) return null;

                let color, opacity, size;
                if (state === 'neutral') {
                    color = FAINT; opacity = 1; size = 8;
                } else if (state === 'beat1') {
                    const isFocus = s.name === FOCUS_STATION && ti === FOCUS_THRESHOLD;
                    color = isFocus ? THRESHOLD_COLORS[ti] : FAINT;
                    opacity = 1; size = isFocus ? 20 : 8;
                } else if (state === 'beat2') {
                    const isFocus = s.name === FOCUS_STATION;
                    color = isFocus ? THRESHOLD_COLORS[ti] : FAINT;
                    opacity = 1; size = isFocus ? 15 : 8;
                } else { // beat3 — full reveal
                    color = THRESHOLD_COLORS[ti]; opacity = 1; size = 11;
                }

                return {
                    value: [val, s.name],
                    itemStyle: { color, opacity, borderColor: 'rgba(0,0,0,0.4)', borderWidth: 1 },
                    symbolSize: size,
                };
            })
            .filter(Boolean),
    }));
}

// ── SVG grid loader ─────────────────────────────────────────────────────
async function loadMaps(mapEl) {
    let manifest;
    try {
        const resp = await fetch('./data/ch3_svgs/manifest.json');
        if (!resp.ok) return;
        manifest = await resp.json();
    } catch (e) {
        console.warn('[ch3] manifest.json load failed', e);
        return;
    }

    // Render slots theo metro-line order (Bến Thành → Suối Tiên) để các ga
    // kề nhau trên tuyến nằm cạnh nhau trong grid.
    const byId = new Map(manifest.stations.map(s => [s.id, s]));
    const ordered = METRO_STATIONS
        .map(m => byId.get(m.id))
        .filter(Boolean);

    // Parallel fetch SVGs — sequential slot insertion để giữ thứ tự.
    const svgTexts = new Map();
    await Promise.all(ordered.map(async (s) => {
        try {
            const r = await fetch(`./data/ch3_svgs/station_${s.id}.svg`);
            if (r.ok) svgTexts.set(s.id, await r.text());
        } catch (e) { /* skip */ }
    }));

    for (const s of ordered) {
        const svg = svgTexts.get(s.id);
        if (!svg) continue;
        const slot = document.createElement('div');
        slot.className = 'ch3-map-slot';
        slot.dataset.stationId = String(s.id);
        slot.dataset.stationName = s.name;
        slot.innerHTML = svg;
        mapEl.appendChild(slot);
    }

    // Populate spotlight overlay with Bến Thành's SVG (enlarged version
    // shown centered when beat 1 highlights). Spotlight div lives last in
    // #ch3-maps so it stacks above the grid in DOM order.
    const spotlight = document.getElementById('ch3-spotlight');
    if (spotlight) {
        const btSvg = svgTexts.get(FOCUS_STATION_ID);
        if (btSvg) spotlight.innerHTML = btSvg;
    }
}

// ── Beat state applier ──────────────────────────────────────────────────
// dotplotInited declared by caller (initCh3) — shared with playMorph so
// either path can perform the one-time chart.resize() when dotplot first
// becomes visible. buildOption also passed in — it's a closure over
// stations/thresholds/stationNames inside initCh3.
function makeBeatApplier(mapEl, dotplotEl, chart, spotlightEl, getInited, markInited, buildOption) {
    return function applyBeat(beat) {
        // beat: 0..5, hoặc null (không có card nào intersect)
        const inMapsPhase = beat === null || beat <= MAPS_PHASE_MAX;

        if (inMapsPhase) {
            // Maps phase
            dotplotEl.style.display = 'none';
            mapEl.style.display = '';

            // beat 1: spotlight overlay on — Bến Thành enlarged to center.
            const spotlight = beat === 1;
            mapEl.classList.toggle('has-spotlight', spotlight);
            if (spotlightEl) {
                spotlightEl.classList.toggle('is-visible', spotlight);
                spotlightEl.setAttribute('aria-hidden', spotlight ? 'false' : 'true');
            }

            // (Legacy per-slot focal/dim classes — kept dim hardware for
            // non-spotlight scenarios. When spotlight is on, .has-spotlight
            // on parent overrides opacity for all slots uniformly.)
            const slots = mapEl.querySelectorAll('.ch3-map-slot');
            slots.forEach(slot => {
                const isFocal = Number(slot.dataset.stationId) === FOCUS_STATION_ID;
                slot.classList.toggle('is-focal', spotlight && isFocal);
                slot.classList.toggle('is-dim', spotlight && !isFocal);
            });
        } else {
            // Dot plot phase: beats 3/4/5 → chart state beat1/beat2/beat3
            mapEl.style.display = 'none';
            mapEl.classList.remove('has-spotlight');
            if (spotlightEl) {
                spotlightEl.classList.remove('is-visible');
                spotlightEl.setAttribute('aria-hidden', 'true');
            }
            dotplotEl.style.display = '';

            // Always resize — defensive against any dimension drift between
            // morph and post-morph applyBeat. Cheap if size unchanged.
            void dotplotEl.offsetWidth;
            chart.resize();
            if (!getInited()) markInited();

            const chartState = beat === 3
                ? 'beat1'
                : beat === 4 ? 'beat2' : 'beat3';
            // notMerge=true forces full option replace — default merge can
            // fail to update per-dot itemStyle when transitioning states.
            chart.setOption(buildOption(chartState), true);
        }
    };
}

// ── Init ────────────────────────────────────────────────────────────────
export async function initCh3() {
    const mapEl = document.getElementById('ch3-maps');
    const dotplotEl = document.getElementById('ch3-dotplot');
    const spotlightEl = document.getElementById('ch3-spotlight');
    if (!mapEl || !dotplotEl) return;

    // Phase 1: load SVG grid (maps phase visible by default).
    await loadMaps(mapEl);

    // Phase 2: load dot plot data + init ECharts trên #ch3-dotplot (ẩn sẵn).
    let data = { thresholds_min: [], stations: [] };
    try {
        const resp = await fetch('./data/ttr_station.json');
        if (resp.ok) data = await resp.json();
    } catch (e) { console.warn('[ch3] ttr_station.json load failed', e); }

    const placeholder = data._placeholder;
    const badge = document.getElementById('ch3-placeholder-badge');
    if (badge) badge.style.display = placeholder ? '' : 'none';

    const thresholds = data.thresholds_min || [15, 30, 45, 60];
    const stations = [...(data.stations || [])];
    const stationNames = stations.map(s => s.name);

    const chart = echarts.init(dotplotEl);

    // Shared between applyBeat and playMorph: tracks whether chart.resize()
    // has been called once after dotplot first became visible.
    let dotplotInited = false;
    const getInited = () => dotplotInited;
    const markInited = () => { dotplotInited = true; };

    const buildOption = (state) => ({
        backgroundColor: 'transparent',
        textStyle: { fontFamily: "'Inter', -apple-system, sans-serif" },
        grid: { top: 40, bottom: 64, left: 120, right: 28, containLabel: false },
        legend: {
            bottom: 8,
            right: 12,
            orient: 'horizontal',
            icon: 'circle',
            itemWidth: 9,
            itemHeight: 9,
            textStyle: { color: C.textMuted, fontSize: 11 },
        },
        tooltip: {
            backgroundColor: 'rgba(15, 15, 25, 0.92)',
            borderColor: C.border,
            textStyle: { color: C.text },
            formatter: (p) => {
                return `<b>Ga ${p.value[1]}</b><br/>${p.seriesName}<br/>Mean TTR: <b style="color:${C.accentGreen}">${p.value[0].toFixed(2)}</b> lần`;
            },
        },
        xAxis: {
            type: 'value',
            name: 'Mean TTR (đã bỏ outlier 1.5×IQR)',
            nameLocation: 'middle',
            nameGap: 32,
            nameTextStyle: { color: C.textMuted, fontSize: 11 },
            min: 0.8,
            axisLabel: { color: C.textMuted, formatter: (v) => v.toFixed(1) },
            axisLine: { lineStyle: { color: C.border } },
            splitLine: { lineStyle: { color: C.border, type: 'dashed' } },
        },
        yAxis: {
            type: 'category',
            data: stationNames,
            inverse: true,
            axisLabel: { color: C.text, fontSize: 11 },
            axisLine: { lineStyle: { color: C.border } },
            axisTick: { show: false },
        },
        series: [
            ...buildSeries(stations, thresholds, state),
            {
                // Competitiveness zone band (1,2–1,5×) — vùng GTCC bắt đầu
                // cạnh tranh tốt với phương tiện cá nhân.
                type: 'scatter',
                data: [],
                markArea: {
                    silent: true,
                    itemStyle: { color: 'rgba(22, 163, 74, 0.10)', borderColor: 'rgba(22, 163, 74, 0.5)', borderWidth: 1, borderType: 'dashed' },
                    label: { color: C.accentGreen, formatter: 'Vùng cạnh tranh 1,2–1,5×', fontSize: 10, position: 'insideTop' },
                    data: [[{ xAxis: 1.2 }, { xAxis: 1.5 }]],
                },
            },
        ],
    });

    // Init neutral — reader hasn't reached a card yet.
    chart.setOption(buildOption('neutral'));

    // ── Morph: 14 maps → 14 dots @60-min (one-shot, beat 3 first entry) ──
    // Sequence: maps fade out → 14 orange flight circles fly from slot
    // centers → land on @60-min dot positions in dot plot → dot plot fade
    // in, flights fade out. ~900ms total.
    const containerEl = document.getElementById('ch3-chart');
    const FLIGHT_RADIUS = 11; // half of 22px diameter

    async function playMorph() {
        if (!containerEl) throw new Error('no container');

        const containerRect = containerEl.getBoundingClientRect();
        const relX = (cx) => cx - containerRect.left;
        const relY = (cy) => cy - containerRect.top;

        // 1. Capture slot centers while maps still visible.
        const slotCenters = new Map();
        mapEl.querySelectorAll('.ch3-map-slot').forEach(slot => {
            const id = Number(slot.dataset.stationId);
            const r = slot.getBoundingClientRect();
            slotCenters.set(id, {
                x: relX(r.left + r.width / 2),
                y: relY(r.top + r.height / 2),
            });
        });
        if (slotCenters.size === 0) throw new Error('no slot centers');

        // 2. Reveal dot plot underneath (invisible initially).
        dotplotEl.style.transition = 'opacity 320ms ease';
        dotplotEl.style.opacity = '0';
        dotplotEl.style.display = '';
        // Force synchronous layout so chart.resize() reads correct dimensions.
        void dotplotEl.offsetWidth;
        void dotplotEl.offsetHeight;

        if (!getInited()) { chart.resize(); markInited(); }
        else chart.resize();
        chart.setOption(buildOption('neutral'), true);

        // Wait for ECharts to settle. 'finished' fires after animations; we
        // race it against a 400ms timeout so we don't wait for full anim.
        await Promise.race([
            new Promise(r => {
                const h = () => { chart.off('finished', h); r(); };
                chart.on('finished', h);
            }),
            wait(400),
        ]);

        // 3. Compute @60-min dot positions via ECharts coordinate bridge.
        // Use gridIndex finder + category INDEX (not name) — deterministic.
        const dotPositions = new Map();
        for (let si = 0; si < stations.length; si++) {
            const s = stations[si];
            const ttr = s.mean_ttr?.[FOCUS_THRESHOLD];
            if (ttr == null) continue;
            const px = chart.convertToPixel({ gridIndex: 0 }, [ttr, si]);
            if (!px || !isFinite(px[0]) || !isFinite(px[1])) continue;
            dotPositions.set(s.id, { x: px[0], y: px[1] });
        }
        if (dotPositions.size === 0) throw new Error('no dot positions computed');

        // 4. Spawn flight circles at slot centers.
        const flightColor = THRESHOLD_COLORS[FOCUS_THRESHOLD];
        const flights = [];
        slotCenters.forEach((center, stationId) => {
            const target = dotPositions.get(stationId);
            if (!target) return;
            const el = document.createElement('div');
            el.className = 'ch3-flight-circle';
            el.style.backgroundColor = flightColor;
            el.style.transform = `translate(${center.x - FLIGHT_RADIUS}px, ${center.y - FLIGHT_RADIUS}px)`;
            containerEl.appendChild(el);
            flights.push({ el, from: center, to: target });
        });
        if (flights.length === 0) throw new Error('no flights spawned');

        // 5. Maps fade out (flights already visible on top).
        mapEl.style.transition = 'opacity 220ms ease';
        mapEl.style.opacity = '0';
        await wait(220);
        mapEl.style.display = 'none';

        // 6. Flight animation: slot center → dot position (550ms).
        const flightAnims = flights.map(({ el, from, to }) => {
            return el.animate([
                { transform: `translate(${from.x - FLIGHT_RADIUS}px, ${from.y - FLIGHT_RADIUS}px)` },
                { transform: `translate(${to.x - FLIGHT_RADIUS}px, ${to.y - FLIGHT_RADIUS}px)` },
            ], {
                duration: 550,
                easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
                fill: 'forwards',
            });
        });

        // 7. Dot plot fade-in starts 300ms into flight (overlap last 250ms).
        // Use await (not setTimeout) so it's part of the morph timeline —
        // if anything throws earlier, this won't fire after cleanup.
        await wait(300);
        dotplotEl.style.opacity = '1';

        await Promise.all(flightAnims.map(a => a.finished));

        // 8. Flight circles fade out (landed).
        flights.forEach(({ el }) => {
            el.style.transition = 'opacity 200ms ease';
            el.style.opacity = '0';
        });
        await wait(200);

        // 9. Cleanup.
        flights.forEach(({ el }) => el.remove());
        mapEl.style.opacity = '';
        mapEl.style.transition = '';
        dotplotEl.style.transition = '';
        dotplotEl.style.opacity = '';
    }

    // ── Pattern B: IntersectionObserver trên .step ──────────────────
    // Track set các card đang intersect, apply beat cao nhất. Khi không
    // còn card nào intersect → maps neutral (intro state).
    const applyBeat = makeBeatApplier(mapEl, dotplotEl, chart, spotlightEl, getInited, markInited, buildOption);
    const steps = document.querySelectorAll('#ch3-steps .step');
    const intersecting = new Set();

    let morphPlayed = false;
    let morphInProgress = false;
    let lastBeat = null;

    async function onBeatChange(beat) {
        lastBeat = beat;

        // During morph, ignore beat changes — applyBeat fires after morph
        // completes with whatever beat is current by then.
        if (morphInProgress) return;

        // Reset morph flag when back in maps phase — allows replay on next
        // entry to dot plot phase. Without this, morph is strictly one-shot.
        if (beat === null || beat <= MAPS_PHASE_MAX) {
            morphPlayed = false;
        }

        // Trigger morph once per entry into dot plot phase (non-mobile,
        // no reduced-motion). Otherwise normal crossfade applyBeat.
        if (
            !morphPlayed && !prefersReducedMotion && !isMobile() &&
            beat !== null && beat >= 3
        ) {
            morphPlayed = true;
            morphInProgress = true;
            try {
                await playMorph();
            } catch (e) {
                console.warn('[ch3] morph failed, falling back to crossfade', e);
                // Ensure clean end state on failure
                mapEl.style.opacity = '';
                mapEl.style.transition = '';
                mapEl.style.display = 'none';
                dotplotEl.style.opacity = '';
                dotplotEl.style.transition = '';
                dotplotEl.style.display = '';
                chart.resize();
            } finally {
                morphInProgress = false;
            }
            applyBeat(lastBeat);
            return;
        }

        applyBeat(beat);
    }

    const cardObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            const beat = entry.target.dataset.beat;
            if (entry.isIntersecting) intersecting.add(beat);
            else intersecting.delete(beat);
        });
        if (intersecting.size === 0) {
            onBeatChange(null);
        } else {
            const max = Math.max(...[...intersecting].map(Number));
            onBeatChange(max);
        }
    }, { threshold: 0.05 });
    steps.forEach(step => cardObserver.observe(step));

    // Init state: maps neutral (phase maps, no focal).
    applyBeat(null);

    const resize = () => {
        // Only resize chart when dotplot is visible — resize trên container
        // ẩn sẽ set kích thước = 0.
        if (dotplotEl.style.display !== 'none') chart.resize();
    };
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
}
