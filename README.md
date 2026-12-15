# Browser Mapmaker (MapNerd)

A **100% client-side** browser-based cartography studio for creating high-resolution terrain, comparison collage, geography/topology, and urban street maps for any area on Earth—with zero backend required.

## Studio Modes
1. **Terrain Studio** — Mask AWS Terrarium elevation tiles to any country, US state, searched place, or custom drawn box. Includes continuous & stepped hypsometric palettes, real-time hillshade (with Golden Hour `315° / 20°` preset), Joy Division ridgelines, topographic contours, sea-level/flood slider, city labels, and **PNG / Vector SVG / 3D STL** exports.
2. **Comparison Collage (Small Multiples)** — Compare 2–20 peaks, volcanoes, calderas, or islands side-by-side at identical latitude-corrected km² footprints, with a toggle between **Net Local Relief** (local baseline = 0) and **Absolute Elevation**.
3. **Geo & Topology Lab** — Instant client-side TopoJSON world analytics: **Shared Border Counts**, **Degrees of Separation** (fewest border crossings), **True-Size Drag Comparator**, **Antipode Explorer**, and **Click-to-Color** custom maps (PNG & SVG export).
4. **Urban & Waterways Posters** — Fetch OpenStreetMap street & river networks for any city slice with curated poster themes (*Midnight Gold*, *Blueprint*, *Minimalist Ink*, *Obsidian Emerald*) and live **Street Orientation Polar Histograms**.

## Client-Side Storage & Download Transparency
- **Upfront Estimates**: Resolution presets (*Draft*, *Standard*, *Print*) show exact tile count, zoom level, output dimensions, and estimated MB before downloading.
- **Live Progress & Cancel**: Concurrent tile downloads show live progress (`tiles`, `cached hits`, `bytes`, `ETA`) with instant cancel.
- **Browser Cache**: Downloaded elevation tiles and OSM slices are cached locally in **IndexedDB** so revisiting a region is instant; inspect usage or clear cache anytime from the header's **Browser Cache** button.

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
The [`examples/`](./examples) directory contains the original reference Jupyter notebooks that inspired MapNerd.
