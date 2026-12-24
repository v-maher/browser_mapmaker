# MapInASnap

A **100% client-side** browser cartography studio for creating high-resolution terrain maps, global CSV/JSON data choropleths, topology & true-size comparisons, and urban street posters for any area on Earth—with zero backend required.

---

## Studio Modes

### 1. Terrain Studio
- **Define Any Region:** Search any country, state, province, island, or mountain via OpenStreetMap Nominatim (point/peak searches auto-pad to a 20 km × 20 km topographic window), or draw a custom bounding box with live rectangle preview and an expandable precision locator map.
- **Accurate Elevation Engine:** Streams AWS Open Data Mapzen Terrarium tiles (`Draft`, `Standard`, `Print` presets with upfront tile/MB/ground-resolution estimates, live progress, cancel, and IndexedDB caching). Decodes tiles 1:1 into `Float32Array` meters, despikes raw `256×256` tiles before resampling, and runs 2-stage `z12` → `z13` multi-cluster peak & valley refinement for consistent elevations across all presets.
- **OpenFreeMap Vector Water-Masking:** Punches oceans, bays, harbors (e.g., NY Harbor), Great Lakes (e.g., Lake Erie, Lake Ontario), and major rivers cleanly out of terrain masks and border strokes using OpenFreeMap `water` polygons while preserving islands.
- **Styling & Annotations:**
  - **24 curated cartographic palettes** + customizable stepped elevation bands (`Auto` or `2–16` bands).
  - **3 render modes:** Shaded Relief (with Golden Hour `315° / 20°` preset & flood/water-level slider), latitude-aligned Joy Division Ridgelines, and Topographic Contours.
  - **Poster & Labels:** Editable title/subtitle, custom city & landmark search, adjustable label size (`7–24 px`), toggleable **Highest Pt** (`▲`) and **Lowest Pt** (`▼`) markers, and two colorbar modes (**Round Ticks** and **10/50/90% Land-Area Percentiles + Elevation Histogram**).
  - **Exports:** `1× / 2× HD / 4× Print` PNG (including **transparent background**), Vector SVG, and 3D-printable STL.

### 2. Data Map (CSV / TSV / JSON)
- Upload or paste `.csv`, `.tsv`, or `.json` datasets (or load the built-in sample) to plot global choropleth maps.
- Automatically matches country names, common aliases, and ISO-2/ISO-3 codes against Natural Earth world boundaries, with customizable palettes, color binning, hover tooltips, and HD PNG / Vector SVG export.

### 3. Geo & Topology Lab
- Instant offline TopoJSON world analytics:
  - **Degrees of Separation:** Fewest land border crossings from any clicked country.
  - **True-Size Comparator:** Drag any country across the globe at true equal-area spherical scale.
  - **Click-to-Color Map:** Paint countries for travel maps or custom visuals, exportable as HD PNG or SVG.

### 4. Urban & Waterways Posters
- Powered by **OpenFreeMap CDN Vector Tiles** (`@mapbox/vector-tile` + `pbf`) for sub-second loading with zero API rate limits.
- Search any **city, neighborhood, or street address**—grid extent scales from **`0.25 × 0.25 mi` (`0.4 km`)** neighborhood maps (with optional center pin) up to **`25 × 25 mi` (`40 km`)** metro grids, with instant in-memory cropping when shrinking a grid.
- **10 curated poster themes**, editable title, road & waterway color legend, *Major roads only* instant filter, and an optional **Street Orientation Polar Histogram** using Geoff Boeing's published Orientation Order (\(\phi\)) formula.

---

## Data Sources & Privacy
All computation, tile decoding, and CSV parsing happen locally in your browser (detailed in the in-app **About** modal):
- **Elevation:** AWS Open Data — Mapzen Terrarium RGB tiles (USGS 3DEP 10 m, SRTM 30 m, ETOPO1).
- **Roads, Waterways & Water Masks:** OpenFreeMap CDN (`tiles.openfreemap.org/planet`, OpenMapTiles / OpenStreetMap).
- **Search & Boundaries:** OpenStreetMap Nominatim + Natural Earth (`world-atlas` 110m TopoJSON).
- **Local Storage:** Fetched tiles are cached in your browser's IndexedDB for instant revisits; inspect usage or clear anytime via the **Cache** button in the header.
- **Feedback:** Built-in **Contact** modal powered by Web3Forms.

---

## Running Locally
```bash
npm install
npm run dev
```
Open `http://localhost:5173/` in your browser.

To build a static production bundle:
```bash
npm run build
```

## Reference Notebooks
The [`examples/`](./examples) directory contains the original reference Jupyter notebooks that inspired MapInASnap.
