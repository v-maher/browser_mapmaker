import { useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoOrthographic, geoPath } from 'd3-geo';
import {
  Download,
  GitBranch,
  Maximize2,
  PaintBucket,
  FileCode2,
  Copy,
  Check,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  computeBorderHops,
  getWorldTopologyGraph,
  type CountryNode,
} from '../../lib/topologyEngine';
import { useToast } from '../Toast';

type TopologyTool = 'hops' | 'truesize' | 'custom';

const HOP_COLORS = [
  '#10b981', // 0 (origin)
  '#34d399', // 1
  '#38bdf8', // 2
  '#818cf8', // 3
  '#c084fc', // 4
  '#f472b6', // 5
  '#fb7185', // 6
  '#fb923c', // 7
  '#facc15', // 8+
];

const CUSTOM_SWATCHES = ['#10b981', '#38bdf8', '#f59e0b', '#f43f5e', '#a855f7', '#334155'];

export function GeoTopologyLab() {
  const { showToast } = useToast();
  const nodes = useMemo(() => getWorldTopologyGraph(), []);
  const [leftOpen, setLeftOpen] = useState(true);
  const [countrySearch, setCountrySearch] = useState('');
  const [tool, setTool] = useState<TopologyTool>('hops');
  const [selectedIdx, setSelectedIdx] = useState<number>(() => {
    const idx = nodes.findIndex((n) => n.name === 'Austria' || n.name === 'France');
    return idx >= 0 ? idx : 0;
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // True-size drag state (SVG coordinates)
  const [overlayPos, setOverlayPos] = useState<{ x: number; y: number }>({ x: 520, y: 260 });
  const [dragging, setDragging] = useState(false);

  // Custom click-to-color map state
  const [brushColor, setBrushColor] = useState<string>('#10b981');
  const [customColors, setCustomColors] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const width = 1040;
  const height = 540;

  const projection = useMemo(
    () => geoNaturalEarth1().scale(190).translate([width / 2, height / 2 + 15]),
    []
  );
  const pathGen = useMemo(() => geoPath(projection), [projection]);

  const hopsMap = useMemo(
    () => (tool === 'hops' ? computeBorderHops(nodes, selectedIdx) : new Map<number, number>()),
    [nodes, selectedIdx, tool]
  );

  const selectedNode: CountryNode = nodes[selectedIdx] ?? nodes[0];
  const hoveredNode: CountryNode | null = hoveredIdx !== null ? nodes[hoveredIdx] : null;

  // True-size spherical projection centered on selected country so it renders with zero distortion
  const trueSizePath = useMemo(() => {
    if (tool !== 'truesize') return null;
    const [lon, lat] = selectedNode.centroid;
    const ortho = geoOrthographic()
      .rotate([-lon, -lat])
      .scale(190)
      .translate([overlayPos.x, overlayPos.y]);
    return geoPath(ortho)(selectedNode.feature);
  }, [tool, selectedNode, overlayPos]);

  const getFillColor = (node: CountryNode): string => {
    if (tool === 'hops') {
      const d = hopsMap.get(node.index);
      if (d === undefined) return '#1e293b';
      return HOP_COLORS[Math.min(HOP_COLORS.length - 1, d)];
    }
    if (tool === 'truesize') {
      return node.index === selectedIdx ? '#10b981' : '#1e293b';
    }
    if (tool === 'custom') {
      return customColors[node.index] ?? '#1e293b';
    }
    return '#1e293b';
  };

  const handleCountryClick = (idx: number) => {
    if (tool === 'truesize') return; // In True-Size mode, use dropdown so placing/moving doesn't accidentally switch countries
    if (tool === 'custom') {
      setCustomColors((prev) => ({
        ...prev,
        [idx]: prev[idx] === brushColor ? '#1e293b' : brushColor,
      }));
    } else {
      setSelectedIdx(idx);
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragging || tool !== 'truesize' || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    const y = ((e.clientY - rect.top) / rect.height) * height;
    setOverlayPos({ x, y });
  };

  const handleExportSVG = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `mapinasnap_${tool}.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Exported Vector SVG');
  };

  const handleExportPNG = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 3;
      c.height = height * 3;
      const ctx = c.getContext('2d')!;
      ctx.scale(3, 3);
      ctx.drawImage(img, 0, 0);
      const link = document.createElement('a');
      link.download = `mapinasnap_${tool}.png`;
      link.href = c.toDataURL('image/png');
      link.click();
      showToast('Exported HD PNG');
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
            showToast('Copied PNG to clipboard');
            setTimeout(() => setCopied(false), 1800);
          } catch {
            showToast('Clipboard copy failed', 'warn');
          }
        }
      }, 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  };

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    return [...nodes]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((n) => (!q ? true : n.name.toLowerCase().includes(q)));
  }, [nodes, countrySearch]);

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden relative">
      {/* LEFT SIDEBAR: Lab Tools */}
      {leftOpen && (
      <aside className="w-72 shrink-0 border-r studio-panel overflow-y-auto p-3.5 space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between mb-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              Topology &amp; Geo Modes
            </div>
            <button
              onClick={() => setLeftOpen(false)}
              title="Collapse sidebar"
              className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          </div>
          {[
            { id: 'hops', label: 'Degrees of Separation', icon: GitBranch, desc: 'Fewest border crossings from a country' },
            { id: 'truesize', label: 'True-Size Comparator', icon: Maximize2, desc: 'Drag any country at true spherical scale' },
            { id: 'custom', label: 'Click-to-Color Map', icon: PaintBucket, desc: 'Paint countries for travel or custom data' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTool(item.id as TopologyTool)}
                className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : 'bg-white/[0.025] border-white/[0.07] text-zinc-300 hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5 pl-5.5">{item.desc}</p>
              </button>
            );
          })}
        </div>

        {(tool === 'hops' || tool === 'truesize') && (
          <div className="pt-3.5 border-t border-white/[0.07] space-y-2.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              Active Country
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Filter countries..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <div className="max-h-36 overflow-y-auto rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.05]">
              {filteredCountries.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setSelectedIdx(n.index)}
                  className={`w-full text-left px-2.5 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                    n.index === selectedIdx
                      ? 'bg-emerald-500/15 text-emerald-200 font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="truncate">{n.name}</span>
                  <span className="text-[10px] font-mono text-zinc-500 shrink-0 ml-2">
                    {n.borderCount}b
                  </span>
                </button>
              ))}
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.025] border border-white/[0.07] text-[11px] font-mono text-zinc-400 space-y-1">
              <div className="flex justify-between">
                <span>Land Neighbors</span>
                <span className="text-zinc-100">{selectedNode.borderCount}</span>
              </div>
              <div className="flex justify-between">
                <span>True Area</span>
                <span className="text-emerald-300">
                  {selectedNode.areaKm2.toLocaleString()} km²
                </span>
              </div>
            </div>
            {tool === 'truesize' && (
              <p className="text-[11px] text-amber-300/90 leading-relaxed">
                Drag the glowing amber silhouette anywhere on the world map to compare its true
                spherical size without distortion.
              </p>
            )}
          </div>
        )}

        {tool === 'custom' && (
          <div className="pt-4 border-t border-slate-800/80 space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Brush Color
            </div>
            <div className="flex gap-2">
              {CUSTOM_SWATCHES.map((c) => (
                <button
                  key={c}
                  onClick={() => setBrushColor(c)}
                  className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                    brushColor === c ? 'border-white scale-110' : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Click countries on the map to paint them ({Object.keys(customColors).length} painted).
            </p>
            <button
              onClick={() => setCustomColors({})}
              className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              Reset Map Colors
            </button>
          </div>
        )}
      </aside>
      )}

      {/* MAIN WORLD SVG CANVAS */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-6 overflow-hidden">
        {!leftOpen && (
          <button
            onClick={() => setLeftOpen(true)}
            title="Show Topology Controls"
            className="absolute top-3 left-3 z-20 studio-dock px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tools</span>
          </button>
        )}

        {/* Live Hover Info Bar */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 studio-dock px-4 py-1.5 rounded-xl flex items-center gap-4 text-xs">
          {hoveredNode ? (
            <>
              <span className="font-semibold text-zinc-100">{hoveredNode.name}</span>
              <span className="font-mono text-zinc-400">
                {hoveredNode.areaKm2.toLocaleString()} km²
              </span>
              {tool === 'hops' && (
                <span className="font-mono text-sky-300">
                  {hopsMap.has(hoveredNode.index)
                    ? `${hopsMap.get(hoveredNode.index)} border hop${hopsMap.get(hoveredNode.index) === 1 ? '' : 's'} from ${selectedNode.name}`
                    : 'Not reachable by land'}
                </span>
              )}
              {tool === 'truesize' && selectedNode.areaKm2 > 0 && (
                <span className="font-mono text-amber-300">
                  {(hoveredNode.areaKm2 / selectedNode.areaKm2).toFixed(2)}× size of {selectedNode.name}
                </span>
              )}
            </>
          ) : (
            <span className="text-zinc-400">
              Hover or click any country • Instant client-side TopoJSON calculation
            </span>
          )}
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          onMouseMove={handleSvgMouseMove}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => {
            setDragging(false);
            setHoveredIdx(null);
          }}
          className="w-full max-w-5xl max-h-[calc(100vh-160px)] rounded-xl ring-1 ring-white/10 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] bg-[#070d19]"
        >
          {/* Ocean backdrop */}
          <rect width={width} height={height} fill="#070d19" />

          {/* Countries */}
          <g>
            {nodes.map((node) => {
              const d = pathGen(node.feature);
              if (!d) return null;
              const isHover = tool !== 'truesize' && hoveredIdx === node.index;
              return (
                <path
                  key={node.id}
                  d={d}
                  fill={getFillColor(node)}
                  stroke={isHover ? '#ffffff' : '#0b1120'}
                  strokeWidth={isHover ? 1.4 : 0.6}
                  className={tool === 'truesize' ? 'transition-colors duration-100' : 'transition-colors duration-100 cursor-pointer'}
                  onMouseEnter={() => {
                    if (tool !== 'truesize') setHoveredIdx(node.index);
                  }}
                  onClick={() => handleCountryClick(node.index)}
                />
              );
            })}
          </g>

          {/* True-Size draggable overlay */}
          {tool === 'truesize' && trueSizePath && (
            <path
              d={trueSizePath}
              fill="rgba(245, 158, 11, 0.55)"
              stroke="#fbbf24"
              strokeWidth={1.8}
              className="cursor-grab active:cursor-grabbing"
              onMouseDown={() => setDragging(true)}
            />
          )}
        </svg>

        {/* Unified Floating Legend + Export Dock */}
        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 studio-dock flex items-center gap-2.5 px-3 py-1.5 rounded-2xl whitespace-nowrap max-w-[96%]">
          {tool === 'hops' && (
            <>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-zinc-400">Hops:</span>
                {['0', '1', '2', '3', '4', '5', '6', '7', '8+'].map((lbl, idx) => (
                  <div key={lbl} className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: HOP_COLORS[idx] }} />
                    <span className="text-zinc-300 font-mono text-[10.5px]">{lbl}</span>
                  </div>
                ))}
              </div>
              <div className="w-px h-4 bg-white/10 shrink-0" />
            </>
          )}

          <div className="flex items-center gap-1.5">
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-[11.5px] font-semibold text-white cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </button>
            <button
              onClick={handleCopyPNG}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 cursor-pointer transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-zinc-300" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 cursor-pointer transition-colors"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
              SVG
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
