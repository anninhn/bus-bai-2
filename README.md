# Bài 2 — Xe máy và xe buýt (TTR comparison + personalization)

Bài 2 trong series data journalism 3 phần về Metro Line 1 HCMC. So sánh thời
gian di chuyển đến ga giữa xe máy và xe buýt (TTR = transit_time / moto_time).
Bài 1 nằm ở `../visualization/` (repo `bus-metro`).

## Raw data

Raw CSVs + thesis + spatial data (`busStations.js`, `metroLine1.js`, `hcmc.js`) nằm ở
`../` (parent `VNExpress/`). KHÔNG copy vào repo này — dùng preprocessing scripts
để xuất JSON compact vào `public/data/`.

## Dev

```bash
npm install
npm run dev
```

## Stack

Vite 6 + MapLibre GL + Three.js + ECharts + Scrollama. Xem `../visualization/HANDOFF.md`
cho canonical pattern (MapLibre CustomLayer + Three.js, scrollama triggers, design tokens).
