/**
 * ch2-ttr-line.js — Chương 2: TTR trung bình theo giờ trong ngày.
 *
 * ECharts line: x = 72 giờ xuất phát (05:00–22:45), y = avg TTR.
 * Peak shading (markArea) cho AM 07:00–08:45 + PM 17:00–18:45.
 * Reference line TTR = 1.0 (ngưỡng cạnh tranh) dashed green.
 *
 * Pattern B (CLAUDE.md): chart sticky 64vh, IntersectionObserver trên
 * .step__card để trigger highlight đồng bộ với narrative.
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
    peak: 'rgba(245, 158, 11, 0.10)',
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
    chart.setOption({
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
                lineStyle: { width: 3, color: C.accentWarm },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: 'rgba(249, 115, 22, 0.32)' },
                        { offset: 1, color: 'rgba(249, 115, 22, 0)' },
                    ]),
                },
                markArea: {
                    silent: true,
                    itemStyle: { color: C.peak, borderColor: 'transparent' },
                    label: { color: C.accentWarm, fontSize: 10, fontWeight: 600 },
                    data: [
                        [{ coord: ['07:00'] }, { coord: ['08:45'], label: { formatter: 'CAO ĐIỂM SÁNG' } }],
                        [{ coord: ['17:00'] }, { coord: ['18:45'], label: { formatter: 'CAO ĐIỂM CHIỀU' } }],
                    ],
                },
                markLine: {
                    silent: true,
                    symbol: 'none',
                    lineStyle: { color: C.accentGreen, type: 'dashed', width: 1.5 },
                    label: { color: C.accentGreen, formatter: 'TTR 1.0 (cạnh tranh)', fontSize: 10, position: 'insideEndTop' },
                    data: [{ yAxis: 1 }],
                },
            },
        ],
    });

    const resize = () => chart.resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    requestAnimationFrame(resize);
}
