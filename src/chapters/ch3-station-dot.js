/**
 * ch3-station-dot.js — Chương 3: Càng gần nhà ga, xe buýt càng kém cạnh tranh.
 *
 * Hai phase visual trong cùng một section:
 *
 *   Phase maps (beats 0–3): 14 circular SVG isochrone maps trong grid 5×3.
 *     - beat 0: intro — maps neutral, reader tự quan sát pattern
 *     - beat 1: spotlight 1 panel Bến Thành + stat 49,47%
 *     - beat 2: spotlight 3 panel (BT + NHTP + Ba Son) + 3 stats
 *     - beat 3: bridge — maps neutral (chuẩn bị morph sang dotplot)
 *
 *   Phase dotplot (beats 4–6): ECharts scatter (y = 14 ga, x = mean TTR
 *     theo ngưỡng ≤15/30/45/60 phút). Reference line TTR = 1.0 dashed.
 *     - beat 4 → chart 'beat1': chỉ Bến Thành @60 phút sáng (2,02×)
 *     - beat 5 → chart 'beat2': 4 chấm của Bến Thành sáng (4 ngưỡng)
 *     - beat 6 → chart 'beat3': toàn bộ 14 ga sáng (full reveal)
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

// TTR-band colors — same 4 hues as the circular maps (config buckets) so the
// grid and the dot plot read as one legend. Blue = transit faster than xe máy,
// orange = transit ≥ 3× slower.
const TTR_BANDS = [
    { lt: 1, label: '< 1×', color: '#67e8f9' },
    { gte: 1, lt: 2, label: '1–2×', color: '#16a34a' },
    { gte: 2, lt: 3, label: '2–3×', color: '#eab308' },
    { gte: 3, label: '≥ 3×', color: '#f97316' },
];
// Map a TTR value to its band color. Boundaries mirror aggregate_isochrone's
// bucketFor (m < max) so morph flights land on dots of the same color.
function ttrBandColor(v) {
    if (v == null) return '#f97316';
    if (v < 1) return '#67e8f9';
    if (v < 2) return '#16a34a';
    if (v < 3) return '#eab308';
    return '#f97316';
}
const FOCUS_STATION = 'Bến Thành';
const FOCUS_STATION_ID = 7003;
const FOCUS_THRESHOLD = 3; // 60-min index (thresholds = [15,30,45,60])

// Trio spotlight: 3 ga trung tâm có % diện tích TTR ≥ 2× cao nhất (pct_orange_2x
// from manifest.json). Stats hiển thị bên dưới mỗi panel spotlight.
const TRIO_STATIONS = [
    { id: 7003, name: 'Bến Thành', stat: 49.47 },
    { id: 7004, name: 'Nhà hát TP', stat: 47.26 },
    { id: 7005, name: 'Ba Son', stat: 45.94 },
];

// Beat threshold: beats ≤ MAPS_PHASE_MAX = grid visible; > = dotplot visible.
const MAPS_PHASE_MAX = 3;

// SVG text cache (stationId → svg string). Populated by loadMaps, reused by
// renderSpotlight to avoid re-fetching when switching between 1-panel & 3-panel.
const svgCache = new Map();

// Motion preferences
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => window.matchMedia('(max-width: 767px)').matches;

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// ── Dot plot series builder ─────────────────────────────────────────────
// Spotlight approach: focal dots bright+sized, non-focal dots faint+small.
// Dot FILL color is NOT set here — the chart-level visualMap maps each dot's
// TTR value (dimension 0) to one of the 4 band colors, keeping the dot plot
// in lockstep with the circular maps. Per-dot itemStyle only controls opacity
// (spotlight dimming) + border.
function buildSeries(stations, thresholds, state) {
    return thresholds.map((th, ti) => ({
        name: `≤ ${th} phút`,
        type: 'scatter',
        data: stations
            .map(s => {
                const val = s.mean_ttr && s.mean_ttr[ti];
                if (val == null) return null;

                let opacity, size;
                if (state === 'neutral') {
                    opacity = 0.14; size = 8;
                } else if (state === 'beat1') {
                    const isFocus = s.name === FOCUS_STATION && ti === FOCUS_THRESHOLD;
                    opacity = isFocus ? 1 : 0.14;
                    size = isFocus ? 20 : 8;
                } else if (state === 'beat2') {
                    const isFocus = s.name === FOCUS_STATION;
                    opacity = isFocus ? 1 : 0.14;
                    size = isFocus ? 15 : 8;
                } else { // beat3 — full reveal
                    opacity = 1; size = 11;
                }

                return {
                    value: [val, s.name],
                    itemStyle: { opacity, borderColor: 'rgba(0,0,0,0.4)', borderWidth: 1 },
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
    await Promise.all(ordered.map(async (s) => {
        try {
            const r = await fetch(`./data/ch3_svgs/station_${s.id}.svg`);
            if (r.ok) {
                const text = await r.text();
                svgCache.set(s.id, text);
            }
        } catch (e) { /* skip */ }
    }));

    for (const s of ordered) {
        const svg = svgCache.get(s.id);
        if (!svg) continue;
        const slot = document.createElement('div');
        slot.className = 'ch3-map-slot';
        slot.dataset.stationId = String(s.id);
        slot.dataset.stationName = s.name;
        slot.innerHTML = svg;
        mapEl.appendChild(slot);
    }
    // Spotlight overlay content is injected on demand by renderSpotlight()
    // using svgCache — không preload ở đây nữa.
}

// ── Spotlight renderer ──────────────────────────────────────────────────
// Flexible: 1 panel (Bến Thành solo) hoặc 3 panel (trio BT + NHTP + BS).
// Truyền null/[] để tắt spotlight.
//
// Performance: SVGs are ~4.2MB each. Injecting via innerHTML re-parses the
// entire string synchronously, blocking the main thread for hundreds of ms.
// During that freeze, momentum scrolling advances past the beat and the next
// observer callback hides the spotlight → "appears then disappears" bug.
//
// Fix: clone already-parsed SVG DOM from grid slots (cloneNode is nearly
// free vs string→DOM parse). Cache by stationKey so we only build once per
// station set. Don't clear innerHTML on hide — let the opacity transition
// handle the fade, content stays in DOM for instant re-show.
function renderSpotlight(spotlightEl, stationIds, mapEl) {
    if (!spotlightEl) return;

    if (!stationIds || stationIds.length === 0) {
        // Hide — keep content in DOM, just fade out via CSS transition.
        spotlightEl.classList.remove('is-visible');
        spotlightEl.setAttribute('aria-hidden', 'true');
        return;
    }

    // Rebuild panels only when the station set actually changes.
    const key = stationIds.join(',');
    if (spotlightEl.dataset.stationKey !== key) {
        spotlightEl.dataset.stationKey = key;

        const panelsContainer = document.createElement('div');
        panelsContainer.className = 'ch3-spotlight__panels';
        panelsContainer.dataset.count = String(stationIds.length);

        for (const id of stationIds) {
            const trio = TRIO_STATIONS.find(s => s.id === id);
            const meta = trio || METRO_STATIONS.find(s => s.id === id);

            const panel = document.createElement('div');
            panel.className = 'ch3-spotlight__panel';
            panel.dataset.stationId = String(id);

            const svgWrap = document.createElement('div');
            svgWrap.className = 'ch3-spotlight__svg';
            const gridSlot = mapEl.querySelector(
                `.ch3-map-slot[data-station-id="${id}"]`
            );
            const svg = gridSlot?.querySelector('svg');
            if (svg) svgWrap.appendChild(svg.cloneNode(true));
            panel.appendChild(svgWrap);

            const caption = document.createElement('div');
            caption.className = 'ch3-spotlight__caption';
            const nameEl = document.createElement('div');
            nameEl.className = 'ch3-spotlight__name';
            nameEl.textContent = meta?.name || '';
            caption.appendChild(nameEl);
            if (trio?.stat != null) {
                const v = document.createElement('div');
                v.className = 'ch3-spotlight__stat-value';
                v.textContent = trio.stat.toFixed(2).replace('.', ',') + '%';
                caption.appendChild(v);
                const lbl = document.createElement('div');
                lbl.className = 'ch3-spotlight__stat-label';
                lbl.textContent = 'diện tích — xe buýt chậm gấp đôi+ xe máy';
                caption.appendChild(lbl);
            }
            panel.appendChild(caption);
            panelsContainer.appendChild(panel);
        }

        spotlightEl.innerHTML = '';
        spotlightEl.appendChild(panelsContainer);
    }

    spotlightEl.classList.add('is-visible');
    spotlightEl.setAttribute('aria-hidden', 'false');
}

// ── Beat state applier ──────────────────────────────────────────────────
// dotplotInited declared by caller (initCh3) — shared with playMorph so
// either path can perform the one-time chart.resize() when dotplot first
// becomes visible. buildOption also passed in — it's a closure over
// stations/thresholds/stationNames inside initCh3.
function makeBeatApplier(mapEl, dotplotEl, chart, spotlightEl, getInited, markInited, buildOption) {
    return function applyBeat(beat) {
        // beat: 0..6, hoặc null (không có card nào intersect)
        const inMapsPhase = beat === null || beat <= MAPS_PHASE_MAX;

        if (inMapsPhase) {
            // Maps phase
            dotplotEl.style.display = 'none';
            mapEl.style.display = '';

            // Spotlight overlay: beat 1 = 1 panel (Bến Thành), beat 2 = 3
            // panel (trio). Beat 0 và 3 = neutral (no spotlight).
            let spotlightIds = null;
            if (beat === 1) spotlightIds = [FOCUS_STATION_ID];
            else if (beat === 2) spotlightIds = TRIO_STATIONS.map(s => s.id);

            mapEl.classList.toggle('has-spotlight', spotlightIds !== null);
            renderSpotlight(spotlightEl, spotlightIds, mapEl);
        } else {
            // Dot plot phase: beats 4/5/6 → chart state beat1/beat2/beat3
            mapEl.style.display = 'none';
            mapEl.classList.remove('has-spotlight');
            renderSpotlight(spotlightEl, null, mapEl);
            dotplotEl.style.display = '';

            // Always resize — defensive against any dimension drift between
            // morph and post-morph applyBeat. Cheap if size unchanged.
            void dotplotEl.offsetWidth;
            chart.resize();
            if (!getInited()) markInited();

            const chartState = beat === 4
                ? 'beat1'
                : beat === 5 ? 'beat2' : 'beat3';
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
        visualMap: {
            // Maps each dot's TTR value (dimension 0) to one of 4 band colors,
            // matching the circular maps. Doubles as the chart legend.
            type: 'piecewise',
            dimension: 0,
            pieces: TTR_BANDS,
            orient: 'horizontal',
            bottom: 8,
            right: 12,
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

        // 4. Spawn flight circles at slot centers. Each flight is colored by
        // its station's TTR at the focal (60-min) threshold, so it matches the
        // landing dot's visualMap-assigned color.
        const flightColors = new Map();
        stations.forEach(s => {
            flightColors.set(s.id, ttrBandColor(s.mean_ttr?.[FOCUS_THRESHOLD]));
        });
        const flights = [];
        slotCenters.forEach((center, stationId) => {
            const target = dotPositions.get(stationId);
            if (!target) return;
            const el = document.createElement('div');
            el.className = 'ch3-flight-circle';
            el.style.backgroundColor = flightColors.get(stationId) || '#f97316';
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

    // ── Pattern B: IntersectionObserver trên .step__card ─────────────
    // Observe the CARD itself (not the 180vh .step container) so beat
    // changes fire when the reader actually sees the card — not ~125vh
    // earlier when the step first peeks into the viewport. Cards are
    // ~180vh apart while the viewport is only 100vh, leaving a gap where
    // no card is visible: a card scrolled past the top stays 'past' so
    // its beat persists through the gap until the next card arrives.
    const applyBeat = makeBeatApplier(mapEl, dotplotEl, chart, spotlightEl, getInited, markInited, buildOption);
    const cards = document.querySelectorAll('#ch3-steps .step__card');
    const cardStates = new Map(); // beat -> 'active' | 'past' | 'below'
    cards.forEach(card => {
        cardStates.set(Number(card.parentElement.dataset.beat), 'below');
    });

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
            beat !== null && beat >= 4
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
            const beat = Number(entry.target.parentElement.dataset.beat);
            if (entry.isIntersecting) {
                cardStates.set(beat, 'active');
            } else {
                // top<0 = scrolled past above viewport; top>0 = still below
                cardStates.set(beat, entry.boundingClientRect.top < 0 ? 'past' : 'below');
            }
        });
        let active = null, pastMax = null;
        cardStates.forEach((st, beat) => {
            if (st === 'active') active = Math.max(active ?? -1, beat);
            else if (st === 'past') pastMax = Math.max(pastMax ?? -1, beat);
        });
        const beat = active ?? pastMax;
        if (beat === null) onBeatChange(null);
        else onBeatChange(beat);
    }, { threshold: 0.05 });
    cards.forEach(card => cardObserver.observe(card));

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
