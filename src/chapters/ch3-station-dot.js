/**
 * ch3-station-dot.js — Chương 3: Càng gần nhà ga, xe buýt càng kém cạnh tranh.
 *
 * ECharts scatter (dot plot): y = 14 ga (Bến Thành trên cùng), x = mean TTR
 * theo ngưỡng thời gian (≤15/30/45/60 phút). 4 chấm/ga, mỗi ngưỡng 1 màu.
 * Reference line TTR = 1.0 dashed green. Outlier 1.5×IQR đã được bỏ trong data.
 *
 * Progressive reveal (spotlight) theo 3 beats (Pattern B, CLAUDE.md):
 *   neutral → tất cả chấm faint (không highlight)
 *   beat 1  → chỉ Bến Thành @60 phút sáng nổi (1 chấm, 2,02×)
 *   beat 2  → 4 chấm của Bến Thành sáng (4 ngưỡng), rest faint
 *   beat 3  → toàn bộ 14 ga sáng (full reveal)
 *
 * NO i18n — toàn bộ text tiếng Việt inline.
 */
import * as echarts from 'echarts';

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
const FOCUS_THRESHOLD = 3; // 60-min index (thresholds = [15,30,45,60])

// Build per-state series. Spotlight approach: focal dots bright+sized,
// non-focal dots faint+small. Neutral = all faint.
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

export async function initCh3() {
    const el = document.getElementById('ch3-chart');
    if (!el) return;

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

    const chart = echarts.init(el);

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
                // cạnh tranh tốt với phương tiện cá nhân. Vertical band trên xAxis.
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

    // ── Pattern B: IntersectionObserver trên .step__card ──────────
    // Robust multi-card: track set of intersecting cards, apply the highest
    // beat number (the card the reader is currently focused on). When none
    // intersect, reset to neutral. Avoids flash-of-neutral between cards.
    const steps = document.querySelectorAll('#ch3-steps .step');
    const intersecting = new Set();
    const cardObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            const beat = entry.target.dataset.beat;
            if (entry.isIntersecting) intersecting.add(beat);
            else intersecting.delete(beat);
        });
        if (intersecting.size === 0) {
            chart.setOption(buildOption('neutral'));
        } else {
            const max = Math.max(...[...intersecting].map(Number));
            chart.setOption(buildOption(`beat${max}`));
        }
    }, { threshold: 0.05 });
    steps.forEach(step => cardObserver.observe(step));

    const resize = () => chart.resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    requestAnimationFrame(resize);
}
