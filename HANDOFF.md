# HANDOFF — Bài 2: Xe máy và xe buýt

Reference cho dev khi build Bài 1 xong rồi qua Bài 2. Phần **shared infrastructure**
giống hệt Bài 1 — copy/paste pattern. Phần **intentionally different** có lý do riêng.

---

## 1. What this is

**Bài 2** của series 3 phần về Metro Line 1 HCMC. So sánh thời gian di chuyển đến
ga giữa **xe máy** và **xe buýt** (TTR = transit_time / moto_time), kèm personalization
 Planner để reader nhập điểm xuất phát.

**Format**: Single-page app với topbar dots nav + 3 chương:
- **Ch1** — Planner (origin picker + station picker + time slider) + sticky MapLibre map
- **Ch2** — ECharts line chart (TTR theo giờ xuất phát, scroll-triggered)
- **Ch3** — 14 circular isochrone small multiples (SVG) → morph to scatter dot plot

**Language**: Vietnamese only (hardcoded trong HTML/JS). Chưa có i18n architecture.

---

## 2. Shared với Bài 1 — copy/paste pattern

| File / Pattern | Bài 1 (root hoặc visualization/) | Bài 2 | Notes |
|---|---|---|---|
| `vite.config.js` | `vite.config.js` | `vite.config.js` | Identic: `manualChunks` cho `maplibre` + `echarts`, `esbuild.class-field` cho MapLibre workers |
| Design tokens (CSS) | `visualization/src/styles/tokens.css` | `src/styles/article.css` (block `:root`) | **Cùng giá trị, khác tên**: Bài 2 dùng `--bg/--text/--accent`, Bài 1 dùng `--color-bg/--color-text/...`. Đã documented là intentional difference |
| `constants.js` (Metro Line 1 geometry) | `visualization/src/constants.js` | `src/constants.js` | **Identical content** — METRO_STATIONS (14 stations), METRO_LINE_LAT/LNG (173 pts), MAP_STYLE_DARK, H3_CELL_KM2. Source of truth cho toàn series |
| `utils/colors.js` (isochrone gradient) | `visualization/src/utils/colors.js` | `src/utils/colors.js` | **Identical** — 12-stop gradient purple→red, `timeToColor(minutes)` returns `[r,g,b]` 0–1 |
| Geographic raw data | `busStations.js`, `metroLine1.js`, `hcmc.js` (root) | `src/data/{busStations,metroLine1,hcmc}.js` | **Đã vendor** vào bai-2/src/data/ — cùng bytes với Bài 1 root |
| MapLibre basemap | OpenFreeMap "dark" style (no API key) | OpenFreeMap "dark" style | Cùng URL `https://tiles.openfreemap.org/styles/dark` |

---

## 3. Intentionally different — KHÔNG copy Bài 1

| Khía cạnh | Bài 1 | Bài 2 | Lý do |
|---|---|---|---|
| i18n | `src/i18n.js` + `src/locales/vi.json` với `t(key)` helper | Hardcoded VI inline | Bài 2 chưa có yêu cầu EN; nếu thêm sau, port i18n.js từ Bài 1 |
| Deps | `d3@7`, `scrollama@3`, `echarts`, `maplibre-gl`, `h3-js` | `echarts`, `maplibre-gl`, `h3-js` | Bài 2 không dùng D3 (chỉ ECharts) và không dùng Scrollama (dùng IntersectionObserver trực tiếp) |
| 3D rendering | Three.js inside MapLibre CustomLayer | Không có 3D | Bài 2 tập trung 2D + SVG small multiples |
| Scrollytelling engine | Scrollama | IntersectionObserver thuần | Xem `src/main.js` lazy-loader + `chapters/*.js` triggers |
| CSS token naming | `--color-bg`, `--color-text` | `--bg`, `--text` | Bài 2 dùng tên ngắn hơn; rename sẽ đụng toàn bộ chapter files — out of scope |
| Chapter structure | `visualization/src/chapters/ch{1,2,3}*.js` | `src/chapters/ch{1,2,3}-*.js` | Cùng concept nhưng API khác — không thể share trực tiếp |
| Topbar nav | Chapter tabs (anchor links) | Chapter dots (JS-generated buttons) | UX choice cho Bài 2 |

---

## 4. Repository layout

```
bai-2/
├── index.html                    # Single page — topbar + 3 chương
├── package.json                  # Vite 6 + ECharts + MapLibre + h3-js (no d3, no scrollama)
├── vite.config.js                # manualChunks: maplibre + echarts
├── HANDOFF.md                    # ← bạn ở đây
├── README.md                     # Project intro ngắn
├── .gitignore
├── public/
│   └── data/                     # Pre-aggregated JSON (regenerate via scripts/)
│       ├── isochrone_per_station.json    3.5 MB  Ch3 aggregation
│       ├── station_{7003..7016}.json     14× ~2MB  Per-station TTR by departure time
│       ├── ttr_station.json              2.5 KB  Ch2 summary
│       ├── ttr_temporal.json             2.2 KB  Ch2 temporal
│       └── ch3_svgs/                     14 SVG ~4MB each — Ch3 small multiples
├── scripts/                      # Node.js .mjs preprocessing
│   ├── aggregate_isochrone.mjs   # station_*.json → isochrone_per_station.json
│   ├── extract_basemap.mjs       # Basemap geometry extraction
│   ├── render_ch3_svgs.mjs       # Generate 14 SVGs từ isochrone data
│   └── render_ch3_svgs.config.json
└── src/
    ├── main.js                   # Entry: scroll-hint, chapter dots, lazy-load chapters
    ├── constants.js              # Metro Line 1 geometry + tokens (shared với Bài 1)
    ├── styles/
    │   └── article.css           # Design tokens + chapter styling
    ├── data/                     # Vendored geographic raw data
    │   ├── busStations.js        477 KB  4,605 bus stops (cùng source Bài 1)
    │   ├── metroLine1.js         2 KB   14 metro stations (cùng source Bài 1)
    │   └── hcmc.js               113 KB  HCMC boundary polygon (cùng source Bài 1)
    ├── utils/
    │   └── colors.js             # Isochrone gradient (shared với Bài 1)
    └── chapters/
        ├── ch1-dual-map.js       # Planner + MapLibre map
        ├── ch2-ttr-line.js       # ECharts line chart, scroll-triggered
        └── ch3-station-dot.js    # 14 SVG small multiples + morph to scatter
```

---

## 5. Install & run

```bash
npm install
npm run dev              # http://localhost:5173
npm run build            # → dist/ (static, deployable to CDN)
npm run preview          # serve built dist/

# Regenerate data (optional — JSON đã committed)
npm run aggregate:ch3    # Tạo lại isochrone_per_station.json
npm run render:ch3       # Render lại 14 SVGs (cần hcmc.js đã vendored vào src/data/)
npm run extract:basemap  # Extract basemap geometry
```

Requires Node 18+.

---

## 6. Dev handoff checklist

Khi build Bài 1 xong rồi qua Bài 2:

1. **Đừng copy** `src/i18n.js` + `src/locales/` từ Bài 1 — Bài 2 hardcoded VI theo spec
2. **Đừng thêm** `d3` hay `scrollama` vào deps trừ khi rewriting scroll engine
3. **Reuse pattern** từ `src/constants.js` + `src/utils/colors.js` — đã aligned với Bài 1
4. **MapLibre setup** giống Bài 1: `MAP_STYLE_DARK` từ `constants.js`, class-field esbuild config, manualChunks
5. **CSS tokens**: Bài 2 dùng `--bg/--text/--accent` (không `--color-` prefix) — consistent trong toàn bai-2, không cần đổi
6. Nếu thêm EN language cho Bài 2 sau: port nguyên vẹn `src/i18n.js` + tạo `src/locales/{vi,en}.json`, thay hardcoded strings bằng `t('key')` — giống Bài 1 pattern

---

## 7. Reference

- **Bài 1 source**: `../visualization/` (hoặc `../` root cho raw data)
- **Bài 1 HANDOFF**: `../visualization/HANDOFF.md` — canonical pattern cho MapLibre + Three.js
- **Thesis data dictionary**: `../CLAUDE.md` (project root)
