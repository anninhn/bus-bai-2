# Bài 2 — Xe máy và xe buýt (TTR comparison + personalization)

Bài 2 trong series data journalism 3 phần về Metro Line 1 HCMC. So sánh thời
gian di chuyển đến ga giữa xe máy và xe buýt (TTR = transit_time / moto_time).
Bài 1 nằm ở `../visualization/` (repo `bus-metro`).

## Raw data

Raw CSVs + thesis `.docx` nằm ở `../` (parent `VNExpress/`) và được `.gitignore`
trừ away. Spatial data (`busStations.js`, `metroLine1.js`, `hcmc.js`) **đã vendor**
vào `src/data/` để repo self-contained — cùng source với Bài 1 root. Preprocessing
scripts (`scripts/*.mjs`) xuất JSON compact vào `public/data/`.

## Dev

```bash
npm install
npm run dev
```

## Stack

Vite 6 + MapLibre GL + ECharts + h3-js. Xem `HANDOFF.md` trong repo này cho
mapping với Bài 1, và `../visualization/HANDOFF.md` cho canonical pattern
(MapLibre layers, ECharts config, design tokens).
