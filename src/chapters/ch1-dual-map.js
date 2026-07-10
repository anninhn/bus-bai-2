/**
 * ch1-dual-map.js — Chương 1: 2D TTR choropleth + per-cell column chart.
 *
 * Single flat MapLibre map. H3 cells colored by TTR (bus/moto ratio): green
 * competitive → red uncompetitive. Click any cell (or geolocate / search) to
 * select it; the result panel shows bus/moto/TTR at the current departure step
 * plus an ECharts column chart of the cell's bus time across all 72 departure
 * times, with moto drawn as a dashed reference line and the current step bar
 * highlighted.
 *
 * A destination-station selector picks which of the 14 stations to measure TO;
 * `station_<id>.json` is lazy-loaded on selection. Schema: cells[h3] =
 * { bus[72] (min, null=unreachable), moto (SCALAR min), ttr[72] }.
 *
 * NO i18n — toàn bộ text tiếng Việt inline.
 */
import maplibregl from 'maplibre-gl';
import * as echarts from 'echarts';
import { cellToBoundary, latLngToCell } from 'h3-js';
import { METRO_STATIONS, METRO_LINE_COORDS, MAP_STYLE_DARK } from '../constants.js';

const MAP_CENTER = [106.755, 10.805];
const MAP_ZOOM = 10.8;
const H3_RESOLUTION = 9;

// TTR color ramp (ratio). Same encoding whether 2D or 3D.
const TTR_COLOR_EXPR = [
    'case',
    ['>', ['coalesce', ['get', 'ttr'], -1], -1],
    [
        'interpolate', ['linear'], ['get', 'ttr'],
        1.0, '#22c55e',
        1.5, '#84cc16',
        2.0, '#eab308',
        2.5, '#f97316',
        3.0, '#ef4444',
    ],
    'rgba(0,0,0,0)',
];

// ──────────────────────────────────────────────────────────────
// Single 2D map. H3 geometry rebuilt when the station changes; the `ttr`
// property per cell is mutated + setData on each time step.
// ──────────────────────────────────────────────────────────────
function createTtrMap(container) {
    let loaded = false;
    let pendingData = null;
    let pendingStep = 0;

    let cellsData = {};
    let cellIds = [];
    let propRefs = [];
    let geojson = { type: 'FeatureCollection', features: [] };

    const highlightFC = { type: 'FeatureCollection', features: [] };

    let resolveReady;
    const ready = new Promise((r) => { resolveReady = r; });

    const map = new maplibregl.Map({
        container,
        style: MAP_STYLE_DARK,
        center: MAP_CENTER,
        zoom: MAP_ZOOM,
        pitch: 0,
        bearing: 0,
        attributionControl: false,
        minZoom: 9,
        maxZoom: 15,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
        map.addSource('h3', { type: 'geojson', data: geojson });
        map.addLayer({
            id: 'h3-fill', type: 'fill', source: 'h3',
            paint: {
                'fill-color': TTR_COLOR_EXPR,
                'fill-opacity': 0.8,
                'fill-outline-color': 'rgba(255,255,255,0.05)',
            },
        });

        // Selected cell — white fill + outline.
        map.addSource('h3-highlight', { type: 'geojson', data: highlightFC });
        map.addLayer({ id: 'h3-highlight-fill', type: 'fill', source: 'h3-highlight', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.18 } });
        map.addLayer({ id: 'h3-highlight-line', type: 'line', source: 'h3-highlight', paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.95 } });

        // Pin (searched/located point)
        map.addSource('pin', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
            id: 'pin-circle', type: 'circle', source: 'pin',
            paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#0891b2', 'circle-stroke-width': 2.5 },
        });

        // Metro line + stations
        map.addSource('metro', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: METRO_LINE_COORDS } } });
        map.addLayer({ id: 'metro-line', type: 'line', source: 'metro', paint: { 'line-color': '#ec4899', 'line-width': 2.5, 'line-opacity': 0.85 } });

        const stFeat = METRO_STATIONS.map(s => ({ type: 'Feature', properties: { name: s.name }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } }));
        map.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: stFeat } });
        map.addLayer({ id: 'station-circle', type: 'circle', source: 'stations', paint: { 'circle-radius': 5, 'circle-color': '#ec4899', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
        map.addLayer({
            id: 'station-label', type: 'symbol', source: 'stations',
            layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-font': ['Open Sans Regular'] },
            paint: { 'text-color': '#e2e8f0', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.5 },
        });

        loaded = true;
        resolveReady();
        if (pendingData) {
            const data = pendingData; pendingData = null;
            setStationData(data);
            setStep(pendingStep);
        }
    });

    // Click + hover on cells.
    map.on('click', 'h3-fill', (e) => {
        const f = e.features?.[0];
        const h3id = f?.properties?.h3id;
        if (h3id && typeof onCellClick === 'function') onCellClick(h3id);
    });
    map.on('mousemove', 'h3-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'h3-fill', () => { map.getCanvas().style.cursor = ''; });

    // Filled in by the orchestrator.
    let onCellClick = null;
    function setCellClickHandler(fn) { onCellClick = fn; }

    function rebuildGeojson() {
        propRefs = [];
        const features = cellIds.map((h3id) => {
            const ring = cellToBoundary(h3id).map(([lat, lng]) => [lng, lat]);
            ring.push(ring[0]);
            const props = { ttr: -1, h3id };
            propRefs.push(props);
            return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [ring] } };
        });
        geojson = { type: 'FeatureCollection', features };
    }

    function setStationData(stationData) {
        if (!loaded) { pendingData = stationData; return; }
        cellsData = stationData.cells || {};
        cellIds = Object.keys(cellsData);
        rebuildGeojson();
        if (map.getSource('h3')) map.getSource('h3').setData(geojson);
    }

    function cellTtr(h3id, step) {
        const cell = cellsData[h3id];
        return cell?.ttr ? (cell.ttr[step] ?? -1) : -1;
    }

    function setStep(step) {
        if (!loaded) { pendingStep = step; return; }
        for (let i = 0; i < cellIds.length; i++) {
            propRefs[i].ttr = cellTtr(cellIds[i], step);
        }
        if (map.getSource('h3')) map.getSource('h3').setData(geojson);
    }

    function getCellBus(h3id, step) {
        const cell = cellsData[h3id];
        return cell?.bus ? (cell.bus[step] ?? null) : null;
    }
    function getCellMoto(h3id) {
        return cellsData[h3id]?.moto ?? null;
    }
    function getCellTtr(h3id, step) {
        const cell = cellsData[h3id];
        return cell?.ttr ? (cell.ttr[step] ?? null) : null;
    }
    function getCell(h3id) {
        return cellsData[h3id] || null;
    }

    function findCell(lat, lng) {
        const h3id = latLngToCell(lat, lng, H3_RESOLUTION);
        return Object.prototype.hasOwnProperty.call(cellsData, h3id) ? { h3id } : null;
    }

    function highlightCell(h3id) {
        const ring = cellToBoundary(h3id).map(([lat, lng]) => [lng, lat]);
        ring.push(ring[0]);
        highlightFC.features = [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }];
        if (map.getSource('h3-highlight')) map.getSource('h3-highlight').setData(highlightFC);
    }
    function clearHighlight() {
        highlightFC.features = [];
        map.getSource('h3-highlight')?.setData(highlightFC);
    }

    function setPin(lat, lng) {
        map.getSource('pin')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lng, lat] } }] });
    }
    function clearPin() {
        map.getSource('pin')?.setData({ type: 'FeatureCollection', features: [] });
    }

    return {
        map, ready, setCellClickHandler,
        setStationData, setStep,
        getCellBus, getCellMoto, getCellTtr, getCell,
        findCell, highlightCell, clearHighlight, setPin, clearPin,
    };
}

// ──────────────────────────────────────────────────────────────
// Orchestrator — wires the map + station selector + controls + chart.
// ──────────────────────────────────────────────────────────────

// Quick-pick landmarks shown when the search input is focused but empty,
// to lower the cold-start cost ("I don't know what to type").
const QUICK_PICKS = [
    { name: 'Chợ Bến Thành, Q1', lat: 10.7723, lng: 106.6980 },
    { name: 'Sân bay Tân Sơn Nhất', lat: 10.8188, lng: 106.6519 },
    { name: 'Chợ Lớn, Q5', lat: 10.7494, lng: 106.6674 },
    { name: 'Phú Mỹ Hưng, Q7', lat: 10.7236, lng: 106.7210 },
    { name: 'ĐHQG TP.HCM, Thủ Đức', lat: 10.8804, lng: 106.8089 },
    { name: 'Suối Tiên, Thủ Đức', lat: 10.8585, lng: 106.8063 },
];

export async function initCh1() {
    const section = document.getElementById('ch1');
    if (!section) return;

    const mapEl = document.getElementById('ch1-map');
    if (!mapEl) return;

    // Anchor the legend to the map container so it sits on the map at every
    // viewport (the stage becomes a flex column on mobile — a stage-anchored
    // legend would drift down into the result panel).
    const legend = section.querySelector('.ch1-legend');
    if (legend) mapEl.appendChild(legend);

    // ── Station list — ordered by ttr_station.json's `order` field ──
    let stations = METRO_STATIONS.map(s => ({ id: s.id, name: s.name }));
    try {
        const resp = await fetch('./data/ttr_station.json');
        if (resp.ok) {
            const ttr = await resp.json();
            stations = [...ttr.stations]
                .sort((a, b) => a.order - b.order)
                .map(s => ({ id: s.id, name: s.name }));
        }
    } catch (e) { console.warn('[ch1] ttr_station.json load failed', e); }

    // ── Map ──
    const ttrMap = createTtrMap(mapEl);

    // ── Station data cache + lazy loader ──
    const stationCache = {};
    async function loadStation(id) {
        if (stationCache[id]) return stationCache[id];
        const resp = await fetch(`./data/station_${id}.json`);
        if (!resp.ok) throw new Error(`station_${id}.json missing`);
        const data = await resp.json();
        stationCache[id] = data;
        return data;
    }

    // ── Station selector (destination) ──
    const trigger = document.getElementById('ch1-station-trigger');
    const triggerName = document.getElementById('ch1-station-trigger-name');
    const popover = document.getElementById('ch1-station-popover');
    const placeholder = document.getElementById('ch1-placeholder-badge');
    let selectedStationId = stations[0].id;
    let selectedStationName = stations[0].name;

    stations.forEach(st => {
        const btn = document.createElement('button');
        btn.className = 'station-btn' + (st.id === selectedStationId ? ' active' : '');
        btn.dataset.stationId = st.id;
        btn.innerHTML = `<span class="station-btn__dot"></span><span class="station-btn__name">${st.name}</span>`;
        btn.addEventListener('click', () => {
            closePopover();
            selectStation(st.id, st.name);
        });
        popover?.appendChild(btn);
    });
    // Portal the popover to <body> so position:fixed isn't trapped by the
    // planner's backdrop-filter containing block (otherwise it renders offset).
    if (popover) document.body.appendChild(popover);
    if (triggerName) triggerName.textContent = selectedStationName;

    function openPopover() {
        if (!trigger || !popover) return;
        const rect = trigger.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - 12;
        popover.style.cssText = `
            display: block; position: fixed;
            top: ${rect.bottom + 6}px;
            left: ${Math.max(8, rect.left)}px;
            min-width: ${Math.min(Math.max(rect.width, 200), 260)}px;
            max-height: ${Math.max(160, Math.min(below, 340))}px;
            width: auto; right: auto; bottom: auto;`;
        trigger.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        const active = popover.querySelector('.station-btn.active');
        if (active) active.scrollIntoView({ block: 'nearest' });
    }
    function closePopover() {
        if (!popover || !trigger) return;
        popover.style.display = 'none';
        trigger.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
    }
    trigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (popover.style.display === 'none' || !popover.style.display) openPopover();
        else closePopover();
    });
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#ch1-station-trigger') && !e.target.closest('#ch1-station-popover')) closePopover();
    });
    // Close the popover on page scroll / resize so it never appears detached
    // from its trigger (the popover's own internal scroll does NOT fire here).
    window.addEventListener('scroll', closePopover, { passive: true });
    window.addEventListener('resize', closePopover);

    // ── Slider + play ──
    const timeInput = document.getElementById('ch1-time-input');
    const playBtn = document.getElementById('ch1-play-btn');
    const iconPlay = document.getElementById('ch1-icon-play');
    const iconPause = document.getElementById('ch1-icon-pause');
    let departures = [];
    let currentStep = 0;
    let isPlaying = false;
    let playTimer = null;

    // Map a "HH:MM" string to the nearest departure step index.
    function timeToStep(hhmm) {
        if (!departures.length) return 0;
        const [h, m] = hhmm.split(':').map(Number);
        const mins = h * 60 + m;
        let best = 0, bestDiff = Infinity;
        for (let i = 0; i < departures.length; i++) {
            const [dh, dm] = departures[i].split(':').map(Number);
            const diff = Math.abs((dh * 60 + dm) - mins);
            if (diff < bestDiff) { bestDiff = diff; best = i; }
        }
        return best;
    }

    function applyStep(step) {
        currentStep = step;
        ttrMap.setStep(step);
        if (timeInput && departures.length) timeInput.value = departures[step];
        updateResultForStep(step);
    }
    function togglePlay() {
        isPlaying = !isPlaying;
        if (iconPlay) iconPlay.style.display = isPlaying ? 'none' : '';
        if (iconPause) iconPause.style.display = isPlaying ? '' : 'none';
        if (isPlaying) {
            if (currentStep >= departures.length - 1) applyStep(0);
            playTimer = setInterval(() => {
                const next = currentStep + 1;
                if (next >= departures.length) { togglePlay(); return; }
                applyStep(next);
            }, 100);
        } else {
            clearInterval(playTimer);
        }
    }
    playBtn?.addEventListener('click', togglePlay);
    timeInput?.addEventListener('change', () => {
        if (isPlaying) togglePlay();
        if (!timeInput.value || !departures.length) return;
        const step = timeToStep(timeInput.value);
        applyStep(step);   // snaps the input back to the exact departure value
    });

    // ── Result panel + column chart ──
    let selectedH3 = null;
    let selectedLoc = null;     // {lat,lng} last located/searched
    let selectedOriginLabel = '';
    let chart = null;

    const rBus = document.getElementById('ch1-r-bus');
    const rMoto = document.getElementById('ch1-r-moto');
    const rTtr = document.getElementById('ch1-r-ttr');
    const rEmpty = document.getElementById('ch1-result-empty');
    const rValues = document.getElementById('ch1-result-values');
    const chartEl = document.getElementById('ch1-chart');

    function ensureChart() {
        if (chart || !chartEl) return;
        chart = echarts.init(chartEl);
        window.addEventListener('resize', () => chart && chart.resize());
    }

    function updateResultForStep(step) {
        if (!selectedH3) return;
        const ttr = ttrMap.getCellTtr(selectedH3, step);

        if (rEmpty) rEmpty.style.display = 'none';
        if (rValues) rValues.style.display = '';
        if (rTtr) rTtr.textContent = (ttr != null && isFinite(ttr)) ? ttr.toFixed(2) : '—';

        ensureChart();
        renderChart(step);
    }

    function renderChart(step) {
        if (!chart || !selectedH3) return;
        const bt = ttrMap.getCellBus(selectedH3, step);
        const mt = ttrMap.getCellMoto(selectedH3);

        chart.setOption({
            grid: { left: 40, right: 16, top: 30, bottom: 38 },
            tooltip: {
                trigger: 'item',
                backgroundColor: 'rgba(15,15,25,0.92)',
                borderColor: 'rgba(255,255,255,0.12)',
                textStyle: { color: '#e2e8f0', fontSize: 11 },
                formatter: (p) => `${p.name}: ${p.value != null ? p.value.toFixed(0) + ' phút' : '—'}`,
            },
            xAxis: {
                type: 'category',
                data: ['Giao thông công cộng', 'Xe máy'],
                axisLabel: {
                    color: '#e2e8f0', fontSize: 11, fontWeight: 500, lineHeight: 13,
                    formatter: (v) => v === 'Giao thông công cộng' ? 'Giao thông\ncông cộng (1)' : 'Xe máy (2)',
                },
                axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
                axisTick: { show: false },
            },
            yAxis: {
                type: 'value', name: 'phút',
                nameTextStyle: { color: '#64748b', fontSize: 9 },
                axisLabel: { color: '#64748b', fontSize: 9 },
                splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
            },
            series: [{
                type: 'bar',
                data: [
                    { value: bt, itemStyle: { color: '#f97316' } },
                    { value: mt, itemStyle: { color: '#22c55e' } },
                ],
                barWidth: '36%',
                label: {
                    show: true, position: 'top',
                    color: '#e2e8f0', fontSize: 12, fontWeight: 600,
                    formatter: (p) => p.value != null ? p.value.toFixed(0) + '′' : '—',
                },
            }],
        });
    }

    function updateRouteLine() {
        const o = document.getElementById('ch1-r-origin');
        const s = document.getElementById('ch1-r-station');
        if (o) o.textContent = selectedOriginLabel || 'vị trí bạn chọn';
        if (s) s.textContent = selectedStationName || '—';
        // Mobile trigger button mirrors the current origin.
        const tl = document.getElementById('ch1-planner-trigger-label');
        if (tl) tl.textContent = selectedOriginLabel || 'Tìm điểm xuất phát';
    }

    function selectOrigin(h3id, label) {
        selectedH3 = h3id;
        if (label) selectedOriginLabel = label;
        ttrMap.highlightCell(h3id);
        updateRouteLine();
        updateResultForStep(currentStep);
    }

    function showEmpty() {
        selectedH3 = null;
        ttrMap.clearHighlight();
        if (rEmpty) rEmpty.style.display = '';
        if (rValues) rValues.style.display = 'none';
    }

    // Click on map → select that cell (clear any prior pin).
    ttrMap.setCellClickHandler((h3id) => {
        ttrMap.clearPin();
        selectedLoc = null;
        selectOrigin(h3id, 'ô bạn chọn');
    });

    function applyLocation(lat, lng, label) {
        selectedLoc = { lat, lng };
        if (label) selectedOriginLabel = label;
        ttrMap.setPin(lat, lng);
        const cell = ttrMap.findCell(lat, lng);
        if (cell) selectOrigin(cell.h3id);
        else showEmpty();
    }

    async function selectStation(id, name) {
        selectedStationId = id;
        selectedStationName = name;
        if (triggerName) triggerName.textContent = name;
        document.querySelectorAll('.station-btn').forEach(b => {
            b.classList.toggle('active', Number(b.dataset.stationId) === id);
        });
        updateRouteLine();
        let data;
        try {
            data = await loadStation(id);
        } catch (e) {
            console.error('[ch1] station load failed', e);
            if (placeholder) placeholder.style.display = '';
            return;
        }
        if (placeholder) placeholder.style.display = 'none';
        departures = data.departures || [];
        if (timeInput && departures.length) {
            timeInput.min = departures[0];
            timeInput.max = departures[departures.length - 1];
        }
        ttrMap.setStationData(data);
        const step = Math.min(currentStep, Math.max(0, departures.length - 1));
        applyStep(step);
        // Re-anchor the origin onto the new station's cell set.
        if (selectedLoc) applyLocation(selectedLoc.lat, selectedLoc.lng);
        else if (selectedH3) {
            // Clicked cell may no longer exist in the new station → drop selection.
            if (!ttrMap.getCell(selectedH3)) showEmpty();
        }
    }

    // ── Geolocation (auto on first user gesture; also a button) ──
    const locateBtn = document.getElementById('ch1-locate-btn');
    const searchField = document.getElementById('ch1-search-field');
    const searchError = document.getElementById('ch1-search-error');
    const searchClear = document.getElementById('ch1-search-clear');

    function showGeoError() { searchField?.classList.add('has-error'); }
    function clearGeoError() { searchField?.classList.remove('has-error'); }

    function geolocate() {
        if (!navigator.geolocation) { showGeoError(); return; }
        locateBtn?.classList.add('is-busy');
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                locateBtn?.classList.remove('is-busy');
                clearGeoError();
                applyLocation(pos.coords.latitude, pos.coords.longitude, 'vị trí của bạn');
            },
            () => {
                locateBtn?.classList.remove('is-busy');
                showGeoError();
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
    }
    locateBtn?.addEventListener('click', () => { geolocate(); enterMapMode(); });
    // Submit: enter map mode, then collapse the mobile planner back to its
    // trigger button (desktop compact hides submit, so this only matters on mobile).
    const plannerEl = document.getElementById('ch1-planner');
    const plannerTrigger = document.getElementById('ch1-planner-trigger');
    function collapsePlanner() { plannerEl?.classList.remove('is-expanded'); }
    plannerTrigger?.addEventListener('click', () => {
        const expanded = plannerEl?.classList.toggle('is-expanded');
        plannerTrigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    });
    document.getElementById('ch1-planner-submit')?.addEventListener('click', () => {
        enterMapMode();
        collapsePlanner();
    });

    // ── Address search (Nominatim) ── floating on map; Enter scrolls to map ──
    const searchInput = document.getElementById('ch1-search-input');
    const searchResults = document.getElementById('ch1-search-results');
    let searchTimer = null;
    let lastResults = [];

    // ── Planner landing → compact transition ──
    // Relocate #ch1-planner from .ch1-landing into .ch1__stage (DOM move keeps
    // all event listeners), collapse the landing, then scroll to the map.
    let mapMode = false;
    function enterMapMode() {
        if (!mapMode) {
            mapMode = true;
            const planner = document.getElementById('ch1-planner');
            const stage = document.querySelector('.ch1__stage');
            if (planner && stage) stage.appendChild(planner);
            section.classList.add('is-active');
        }
        revealMap();
    }

    function revealMap() {
        const stage = document.querySelector('.ch1__stage');
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        const target = window.scrollY + rect.top - 60;   // 60 ≈ topbar + gap
        if (Math.abs(rect.top - 60) < 8) return;          // already in place
        window.scrollTo({ top: target, behavior: 'smooth' });
    }

    function applyResult(r) {
        if (searchInput) searchInput.value = r.shortName;
        searchField?.classList.add('has-value');
        if (searchResults) searchResults.innerHTML = '';
        lastResults = [];
        applyLocation(parseFloat(r.lat), parseFloat(r.lon), r.shortName);
    }

    searchInput?.addEventListener('input', () => {
        const q = searchInput.value.trim();
        searchField?.classList.toggle('has-value', q.length > 0);
        clearGeoError();
        clearTimeout(searchTimer);
        lastResults = [];
        if (q.length < 2) { if (searchResults) searchResults.innerHTML = ''; return; }
        searchTimer = setTimeout(() => geocode(q), 400);
    });

    // On focus with an empty field, surface landmark quick-picks so the reader
    // can start exploring without having to think of a query.
    function renderQuickPicks() {
        if (!searchResults) return;
        searchResults.innerHTML = '';
        lastResults = [];
        const header = document.createElement('li');
        header.className = 'ch1-search-results__header';
        header.textContent = 'Địa danh phổ biến';
        searchResults.appendChild(header);
        QUICK_PICKS.forEach((p) => {
            const li = document.createElement('li');
            li.className = 'ch1-search-results__pick';
            li.innerHTML = '<svg class="ch1-search-results__icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.3-7-11a7 7 0 0 1 14 0c0 4.7-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg><span>' + p.name + '</span>';
            li.addEventListener('mousedown', (e) => {
                e.preventDefault();
                applyResult({ shortName: p.name, lat: p.lat, lon: p.lng });
                enterMapMode();
            });
            searchResults.appendChild(li);
        });
    }
    searchInput?.addEventListener('focus', () => { clearGeoError(); });
    // Quick-picks appear only on an explicit click into the field — not on
    // programmatic focus (desktop autofocus, refocus after clear).
    searchInput?.addEventListener('mousedown', () => {
        if (!searchInput.value.trim()) renderQuickPicks();
    });

    searchInput?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const q = searchInput.value.trim();
        if (lastResults.length) {
            applyResult(lastResults[0]);
        } else if (q.length >= 2) {
            clearTimeout(searchTimer);
            geocode(q);
        }
        enterMapMode();
    });
    document.addEventListener('click', (e) => {
        if (searchResults && !e.target.closest('.ch1-planner__origin')) searchResults.innerHTML = '';
    });

    // Clear (×) — reset origin, pin, highlight; refocus the input.
    searchClear?.addEventListener('click', () => {
        if (searchInput) searchInput.value = '';
        searchField?.classList.remove('has-value');
        if (searchResults) searchResults.innerHTML = '';
        lastResults = [];
        selectedLoc = null;
        selectedOriginLabel = '';
        ttrMap.clearPin();
        ttrMap.clearHighlight();
        showEmpty();
        updateRouteLine();
        searchInput?.focus({ preventScroll: true });
    });

    // Desktop-only autofocus: nudge when the landing card is well in view.
    // Skipped on touch so the keyboard doesn't pop during scroll.
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        const landing = document.getElementById('ch1-landing');
        if (landing && searchInput) {
            let focused = false;
            const afObs = new IntersectionObserver((entries) => {
                if (focused) return;
                const entry = entries[0];
                if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
                    focused = true;
                    afObs.disconnect();
                    searchInput.focus({ preventScroll: true });
                }
            }, { threshold: 0.5 });
            afObs.observe(landing);
        }
    }

    async function geocode(q) {
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=6&countrycodes=vn&accept-language=vi&viewbox=106.3,11.2,107.1,10.3&bounded=1`;
        searchField?.classList.add('is-loading');
        try {
            const res = await fetch(url, { headers: { Accept: 'application/json' } }).then(r => r.json());
            renderResults(res);
        } catch { /* ignore */ }
        searchField?.classList.remove('is-loading');
    }

    function renderResults(results) {
        if (!searchResults) return;
        searchResults.innerHTML = '';
        lastResults = [];
        if (!results.length) {
            const li = document.createElement('li');
            li.className = 'no-result';
            li.textContent = 'Không tìm thấy địa chỉ';
            searchResults.appendChild(li);
            return;
        }
        results.forEach(r => {
            r.shortName = r.display_name.split(',').slice(0, 3).join(', ');
            lastResults.push(r);
            const li = document.createElement('li');
            li.textContent = r.shortName;
            li.title = r.display_name;
            li.addEventListener('mousedown', (e) => {
                e.preventDefault();
                applyResult(r);
                enterMapMode();
            });
            searchResults.appendChild(li);
        });
    }

    // ── Boot: wait for map, then load the default station ──
    await ttrMap.ready;
    await selectStation(stations[0].id, stations[0].name);

    // Auto-geolocation prompt on first interaction with the section.
    let geoStarted = false;
    section.addEventListener('pointerdown', () => {
        if (geoStarted) return;
        geoStarted = true;
        geolocate();
    }, { once: false });
}
