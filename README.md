# MapInASnap

A **100% client-side** browser cartography studio for creating high-resolution terrain, global CSV/JSON data choropleths, topology/true-size comparisons, and urban street posters for any area on Earth—with zero backend required.

## Studio Modes
1. **Terrain Studio** — Mask AWS Terrarium elevation tiles to any country, US state, searched place/mountain, or custom drawn box. Features 16 curated cartographic palettes, stepped elevation bands, ocean bathymetry masking, real-time hillshade (with Golden Hour `315° / 20°` preset), Joy Division ridgelines, topographic contours, flood slider, and **HD PNG / Vector SVG / 3D STL** exports.
2. **Data Map (CSV / TSV / JSON)** — Upload or paste tabular datasets to plot global choropleth maps with automatic country name & ISO code matching, customizable palettes & binning, interactive hover tooltips, and HD PNG / SVG exports.
3. **Geo & Topology Lab** — Instant client-side TopoJSON world analytics: **Degrees of Separation** (fewest border crossings), draggable **True-Size Comparator**, and **Click-to-Color** custom maps.
4. **Urban & Waterways Posters** — Fetch OpenStreetMap road & river networks up to `25 × 25 mi` (`40 × 40 km`) with instant local grid cropping, curated poster themes, road legends, and optional **Street Orientation Polar Histograms**.

## Running Locally
```bash
npm install
npm run dev
```
Open `http://localhost:5173/` in your browser.
