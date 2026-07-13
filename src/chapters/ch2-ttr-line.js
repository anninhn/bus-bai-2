/**
 * ch2-ttr-line.js — Chương 2: TTR trung bình theo giờ trong ngày.
 *
 * ECharts line: x = 72 giờ xuất phát (05:00–22:45), y = avg TTR.
 * Peak shading (markArea) cho AM 07:00–08:45 + PM 17:00–18:45.
 * Reference line TTR = 1.0 — ngưỡng GTCC = xe máy (dashed green).
 *
 * Pattern B (CLAUDE.md): chart sticky 64vh, IntersectionObserver trên
 * .step__card để trigger highlight đồng bộ với narrative.
 *   Beat 1 → đường TTR nổi bật, well above 1.0 (~2× story)
 *   Beat 2 → markArea cao điểm sáng/chiều được nhấn mạnh
 *
 * NO i18n — toàn bộ text tiếng Việt inline.
 */
import * as echarts from 'echarts';

const C = {
    text: '#e2e8f0',
    textMuted: '#64748b',
    border: 'rgba(255, 255, 255, 0.10)',
    accent: '#0891b2',
    accentWarm: '#f97316',
    accentGreen: '#16a34a',
};

// Per-state visual presets. Neutral = init (no highlight). beat1/beat2 = on
// card enter. Rebuilds the series each state switch (markArea is part of
// series, so partial updates are fragile — full setOption is cleaner).
const STATES = {
    neutral: {
        line: 'rgba(148, 163, 184, 0.75)',
        areaTop: 'rgba(148, 163, 184, 0.16)',
        areaBottom: 'rgba(148, 163, 184, 0)',
        peak: 'rgba(245, 158, 11, 0.05)',
        peakLabel: 'rgba(245, 158, 11, 0.4)',
        lineWidth: 2.5,
    },
    beat1: {
        line: C.accentWarm,
        areaTop: 'rgba(249, 115, 22, 0.34)',
        areaBottom: 'rgba(249, 115, 22, 0)',
        peak: 'rgba(245, 158, 11, 0.06)',
        peakLabel: 'rgba(245, 158, 11, 0.45)',
        lineWidth: 3.5,
    },
    beat2: {
        line: C.accentWarm,
        areaTop: 'rgba(249, 115, 22, 0.20)',
        areaBottom: 'rgba(249, 115, 22, 0)',
        peak: 'rgba(245, 158, 11, 0.26)',
        peakLabel: '#f59e0b',
        lineWidth: 3,
    },
};

export async function initCh2() {
    const el = document.getElementById('ch2-chart');
    if (!el) return;

    let data = { times: [], avg_ttr: [] };
    try {
        const resp = await fetch('./data/ttr_temporal.json');
        if (resp.ok) data = await resp.json();
    } catch (e) { console.warn('[ch2] ttr_temporal.json load failed', e); }

    const placeholder = data._placeholder;
    const badge = document.getElementById('ch2-placeholder-badge');
    if (badge) badge.style.display = placeholder ? '' : 'none';

    const times = data.times || [];
    const avg = data.avg_ttr || [];

    const chart = echarts.init(el);

    const buildOption = (s) => ({
        backgroundColor: 'transparent',
        textStyle: { fontFamily: "'Inter', -apple-system, sans-serif" },
        grid: { top: 50, bottom: 48, left: 56, right: 28, containLabel: true },
        tooltip: {
            trigger: 'axis',
            backgroundColor: 'rgba(15, 15, 25, 0.92)',
            borderColor: C.border,
            textStyle: { color: C.text },
            formatter: (p) => {
                const t = p[0];
                const v = t.value;
                return `<b>${t.axisValue}</b><br/>TTR trung bình: <b style="color:${C.accentWarm}">${v != null ? v.toFixed(2) : '—'}</b>`;
            },
        },
        xAxis: {
            type: 'category',
            data: times,
            boundaryGap: false,
            axisLabel: { color: C.textMuted, interval: 8 },
            axisLine: { lineStyle: { color: C.border } },
            splitLine: { show: false },
            name: 'Giờ xuất phát',
            nameLocation: 'middle',
            nameGap: 30,
            nameTextStyle: { color: C.textMuted, fontSize: 11 },
        },
        yAxis: {
            type: 'value',
            name: 'TTR (lần)',
            min: 0.9,
            max: 2.5,
            nameTextStyle: { color: C.textMuted, fontSize: 11 },
            axisLabel: { color: C.textMuted, formatter: (v) => v.toFixed(1) },
            axisLine: { show: false },
            splitLine: { lineStyle: { color: C.border, type: 'dashed' } },
        },
        series: [
            {
                name: 'TTR trung bình',
                type: 'line',
                smooth: true,
                symbol: 'none',
                data: avg,
                lineStyle: { width: s.lineWidth, color: s.line },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: s.areaTop },
                        { offset: 1, color: s.areaBottom },
                    ]),
                },
                markArea: {
                    silent: true,
                    itemStyle: { color: s.peak, borderColor: 'transparent' },
                    label: { color: s.peakLabel, fontSize: 10, fontWeight: 600 },
                    data: [
                        [{ coord: ['06:00'] }, { coord: ['08:00'], label: { formatter: 'CAO ĐIỂM SÁNG' } }],
                        [{ coord: ['16:00'] }, { coord: ['18:00'], label: { formatter: 'CAO ĐIỂM CHIỀU' } }],
                    ],
                },
                markLine: {
                    silent: true,
                    symbol: 'none',
                    lineStyle: { color: C.accentGreen, type: 'dashed', width: 1.5 },
                    label: {
                        color: C.accentGreen,
                        fontSize: 10,
                        position: 'insideEndTop',
                        formatter: 'Thời gian GTCC = xe máy',
                    },
                    data: [{ yAxis: 1.0 }],
                },
            },
        ],
    });

    // Init neutral — reader hasn't reached a card yet.
    chart.setOption(buildOption(STATES.neutral));

    // ── Pattern B: IntersectionObserver trên .step__card ──────────
    // Observe the CARD itself (not the 180vh .step container) so the
    // highlight fires when the reader actually sees the card — not ~125vh
    // earlier when the step first peeks into the viewport. Cards are
    // ~180vh apart while the viewport is only 100vh, leaving a gap where
    // no card is visible: a card scrolled past the top stays 'past' so its
    // beat persists through that gap until the next card arrives, avoiding
    // a flash back to neutral between cards.
    const cards = document.querySelectorAll('#ch2-steps .step__card');
    const cardStates = new Map(); // beat -> 'active' | 'past' | 'below'
    cards.forEach(card => {
        cardStates.set(Number(card.parentElement.dataset.beat), 'below');
    });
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
        if (beat === null) {
            chart.setOption(buildOption(STATES.neutral));
        } else {
            chart.setOption(buildOption(STATES[`beat${beat}`] || STATES.neutral));
        }
    }, { threshold: 0.05 });
    cards.forEach(card => cardObserver.observe(card));

    const resize = () => chart.resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    requestAnimationFrame(resize);
}
