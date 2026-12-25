import { useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import {
  Upload,
  Download,
  FileCode2,
  Sparkles,
  AlertCircle,
  ClipboardPaste,
  Copy,
  Check,
} from 'lucide-react';
import { getWorldTopologyGraph, type CountryNode } from '../../lib/topologyEngine';
import {
  matchCountryRows,
  parseTabularInput,
  SAMPLE_RENEWABLES_CSV,
} from '../../lib/csvParser';
import { COLOR_PALETTES, getPaletteCssGradient, getPaletteLUT } from '../../lib/colormaps';
import { SliderInput } from '../SliderInput';

export function DataMapStudio() {
  const nodes = useMemo(() => getWorldTopologyGraph(), []);

  const [rawText, setRawText] = useState<string>(SAMPLE_RENEWABLES_CSV);
  const [showPaste, setShowPaste] = useState<boolean>(false);
  const [countryCol, setCountryCol] = useState<string>('Country');
  const [valueCol, setValueCol] = useState<string>('Renewable_Pct');
  const [paletteId, setPaletteId] = useState<string>('emerald_relief');
  const [bins, setBins] = useState<number>(0); // 0 = continuous, 2..12 = stepped
  const [unitSuffix, setUnitSuffix] = useState<string>('%');
  const [mapTitle, setMapTitle] = useState<string>('RENEWABLE ELECTRICITY SHARE');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => {
    try {
      setParseError(null);
      return parseTabularInput(rawText);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not parse data');
      return { headers: [], rows: [] };
    }
  }, [rawText]);

  const effectiveCountryCol = parsed.headers.includes(countryCol)
    ? countryCol
    : parsed.headers[0] ?? '';
  const effectiveValueCol = parsed.headers.includes(valueCol)
    ? valueCol
    : parsed.headers[1] ?? parsed.headers[0] ?? '';

  const matched = useMemo(() => {
    if (!effectiveCountryCol || !effectiveValueCol) {
      return {
        valuesByIndex: new Map<number, number>(),
        matchedCount: 0,
        unmatched: [] as string[],
        minVal: 0,
        maxVal: 100,
      };
    }
    return matchCountryRows(nodes, parsed.rows, effectiveCountryCol, effectiveValueCol);
  }, [nodes, parsed.rows, effectiveCountryCol, effectiveValueCol]);

  const lut = useMemo(
    () => getPaletteLUT(paletteId, bins >= 2 ? bins : undefined),
    [paletteId, bins]
  );

  const width = 1040;
  const height = 560;
  const projection = useMemo(
    () => geoNaturalEarth1().scale(190).translate([width / 2, height / 2 + 22]),
    []
  );
  const pathGen = useMemo(() => geoPath(projection), [projection]);

  const getFill = (node: CountryNode): string => {
    const val = matched.valuesByIndex.get(node.index);
    if (val === undefined) return '#1e293b';
    const span = Math.max(1e-6, matched.maxVal - matched.minVal);
    const t = Math.max(0, Math.min(1, (val - matched.minVal) / span));
    const idx = Math.round(t * 255) * 3;
    return `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
  };

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setRawText(text);
      try {
        const p = parseTabularInput(text);
        if (p.headers.length >= 1) {
          const guessCountry =
            p.headers.find((h) => /country|nation|region|iso|name/i.test(h)) ?? p.headers[0];
          const guessVal =
            p.headers.find((h) => h !== guessCountry) ?? p.headers[0];
          setCountryCol(guessCountry);
          setValueCol(guessVal);
          setMapTitle(guessVal.replace(/[_-]+/g, ' ').toUpperCase());
          setUnitSuffix('');
        }
      } catch {
        // handled by memo
      }
    };
    reader.readAsText(file);
  };

  const handleExportSVG = () => {
    if (!svgRef.current) return;
    const svgStr = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `mapinasnap_datamap.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPNG = () => {
    if (!svgRef.current) return;
    const svgStr = new XMLSerializer().serializeToString(svgRef.current);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 3;
      c.height = height * 3;
      const ctx = c.getContext('2d')!;
      ctx.scale(3, 3);
      ctx.drawImage(img, 0, 0);
      const link = document.createElement('a');
      link.download = `mapinasnap_datamap_hd.png`;
      link.href = c.toDataURL('image/png');
      link.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  };

  const handleCopyPNG = () => {
    if (!svgRef.current) return;
    const svgStr = new XMLSerializer().serializeToString(svgRef.current);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 2;
      c.height = height * 2;
      const ctx = c.getContext('2d')!;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      c.toBlob(async (blob) => {
        if (blob && navigator.clipboard && 'ClipboardItem' in window) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            // ignore
          }
        }
      }, 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  };

  const hoveredNode = hoveredIdx !== null ? nodes[hoveredIdx] : null;
  const hoveredVal = hoveredIdx !== null ? matched.valuesByIndex.get(hoveredIdx) : undefined;
  const activePalette = COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[0];

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Compact Upload, Columns & Styling */}
      <aside className="w-72 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-3 space-y-3">
        {/* Upload / Paste */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              1. Dataset (CSV / TSV / JSON)
            </span>
            <button
              onClick={() => {
                setRawText(SAMPLE_RENEWABLES_CSV);
                setCountryCol('Country');
                setValueCol('Renewable_Pct');
                setMapTitle('RENEWABLE ELECTRICITY SHARE');
                setUnitSuffix('%');
              }}
              className="flex items-center gap-1 text-[10px] text-emerald-300 hover:text-emerald-200 cursor-pointer"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Sample
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
            }}
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              Upload File
            </button>
            <button
              onClick={() => setShowPaste((v) => !v)}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md border text-[11px] font-medium cursor-pointer ${
                showPaste
                  ? 'bg-slate-800 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ClipboardPaste className="w-3 h-3" />
              Paste Data
            </button>
          </div>

          {showPaste && (
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={5}
              placeholder="Country,Value&#10;USA,21.4&#10;India,22.4"
              className="w-full p-2 rounded-md bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-200 focus:outline-none focus:border-emerald-500/60"
            />
          )}

          {parseError && (
            <div className="p-2 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-200">
              {parseError}
            </div>
          )}

          <div className="flex items-center justify-between px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono">
            <span className="text-slate-400">Matched Countries</span>
            <span className="text-emerald-300 font-semibold">
              {matched.matchedCount} / {parsed.rows.length}
            </span>
          </div>

          {matched.unmatched.length > 0 && (
            <div className="p-1.5 rounded bg-amber-500/10 border border-amber-500/25 text-[10px] text-amber-200 flex items-start gap-1.5">
              <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
              <span className="truncate">
                Unmatched: {matched.unmatched.slice(0, 4).join(', ')}
                {matched.unmatched.length > 4 ? ` +${matched.unmatched.length - 4}` : ''}
              </span>
            </div>
          )}
        </div>

        {/* Column Mapping */}
        {parsed.headers.length > 0 && (
          <div className="pt-2.5 border-t border-slate-800/80 grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">Country Column</label>
              <select
                value={effectiveCountryCol}
                onChange={(e) => setCountryCol(e.target.value)}
                className="w-full px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
              >
                {parsed.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">Value Column</label>
              <select
                value={effectiveValueCol}
                onChange={(e) => setValueCol(e.target.value)}
                className="w-full px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
              >
                {parsed.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Palette & Binning */}
        <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            2. Color Scheme
          </div>
          <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
            {COLOR_PALETTES.map((pal) => (
              <button
                key={pal.id}
                onClick={() => setPaletteId(pal.id)}
                className={`text-left p-1.5 rounded-md border cursor-pointer ${
                  paletteId === pal.id
                    ? 'bg-slate-800 border-emerald-500/60'
                    : 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] font-medium text-slate-200 truncate mb-0.5">
                  {pal.name}
                </div>
                <div
                  className="h-2 w-full rounded-sm"
                  style={{ background: getPaletteCssGradient(pal) }}
                />
              </button>
            ))}
          </div>

          <SliderInput
            label="Color Bins (0 = Smooth)"
            value={bins}
            min={0}
            max={12}
            onChange={(v) => setBins(v === 1 ? 2 : v)}
          />
        </div>

        {/* Labels */}
        <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            3. Title &amp; Unit
          </div>
          <input
            type="text"
            value={mapTitle}
            onChange={(e) => setMapTitle(e.target.value)}
            placeholder="Map Title"
            className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
          />
          <input
            type="text"
            value={unitSuffix}
            onChange={(e) => setUnitSuffix(e.target.value)}
            placeholder="Unit suffix (e.g. %, USD, km)"
            className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-300"
          />
        </div>
      </aside>

      {/* MAIN WORLD DATA MAP */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-4 overflow-hidden">
        {/* Hover Tooltip Bar */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg bg-slate-900/95 backdrop-blur border border-slate-800 shadow-xl flex items-center gap-3 text-xs">
          {hoveredNode ? (
            <>
              <span className="font-semibold text-slate-100">{hoveredNode.name}</span>
              <span className="font-mono text-emerald-300">
                {hoveredVal !== undefined
                  ? `${hoveredVal.toLocaleString()}${unitSuffix}`
                  : 'No data'}
              </span>
            </>
          ) : (
            <span className="text-slate-400">
              Hover any country to inspect values • Supports CSV, TSV &amp; JSON
            </span>
          )}
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          onMouseLeave={() => setHoveredIdx(null)}
          className="w-full max-w-5xl max-h-[calc(100vh-145px)] rounded-xl border border-slate-800 shadow-2xl bg-[#070d19]"
        >
          <rect width={width} height={height} fill="#070d19" />
          {mapTitle && (
            <text
              x={width / 2}
              y={30}
              textAnchor="middle"
              fill="#f8fafc"
              fontFamily="Inter, sans-serif"
              fontSize="18"
              fontWeight="700"
            >
              {mapTitle}
            </text>
          )}
          <g>
            {nodes.map((node) => {
              const d = pathGen(node.feature);
              if (!d) return null;
              const isHover = hoveredIdx === node.index;
              return (
                <path
                  key={node.id}
                  d={d}
                  fill={getFill(node)}
                  stroke={isHover ? '#ffffff' : '#0b1120'}
                  strokeWidth={isHover ? 1.4 : 0.6}
                  className="transition-colors duration-100 cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(node.index)}
                />
              );
            })}
          </g>
        </svg>

        {/* Legend + Export */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] font-mono text-slate-300">
            <span>
              {matched.minVal.toLocaleString()}
              {unitSuffix}
            </span>
            <div
              className="w-36 h-2.5 rounded-sm border border-slate-700"
              style={{ background: getPaletteCssGradient(activePalette) }}
            />
            <span>
              {matched.maxVal.toLocaleString()}
              {unitSuffix}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export HD PNG
            </button>
            <button
              onClick={handleCopyPNG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-300" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
              Export SVG
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
