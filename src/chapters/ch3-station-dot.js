/**
 * ch3-station-dot.js — Chương 3: Càng gần nhà ga, xe buýt càng kém cạnh tranh.
 *
 * ECharts scatter (dot plot): y = 14 ga (Bến Thành trên cùng), x = mean TTR
 * theo ngưỡng thời gian (≤15/30/45/60 phút). 4 chấm/ga, mỗi ngưỡng 1 màu.
 * Reference line TTR = 1.0 dashed green. Outlier 1.5×IQR đã được bỏ trong data.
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

// Threshold colors (cooler = shorter trip threshold). Matches time ramp idea.
const THRESHOLD_COLORS = ['#67e8f9', '#16a34a', '#eab308', '#f97316'];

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
    // Bến Thành on top → reverse axis so first station sits at the top.
    const stations = [...(data.stations || [])];
    const stationNames = stations.map(s => s.name);

    // One series per threshold. Each point: [mean_ttr, stationName].
    const series = thresholds.map((th, ti) => ({
        name: `≤ ${th} phút`,
        type: 'scatter',
        symbolSize: 11,
        itemStyle: { color: THRESHOLD_COLORS[ti], borderColor: 'rgba(0,0,0,0.4)', borderWidth: 1 },
        data: stations
            .map(s => (s.mean_ttr && s.mean_ttr[ti] != null) ? [s.mean_ttr[ti], s.name] : null)
            .filter(Boolean),
    }));

    const chart = echarts.init(el);
    chart.setOption({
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
            ...series,
            {
                // Reference line TTR = 1.0 — invisible series carrying a markLine.
                type: 'scatter',
                data: [],
                markLine: {
                    silent: true,
                    symbol: 'none',
                    lineStyle: { color: C.accentGreen, type: 'dashed', width: 1.5 },
                    label: { color: C.accentGreen, formatter: 'TTR 1.0', fontSize: 10, position: 'insideEndTop' },
                    data: [{ xAxis: 1 }],
                },
            },
        ],
    });

    const resize = () => chart.resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    requestAnimationFrame(resize);
}
