import { useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoOrthographic, geoPath } from 'd3-geo';
import {
  Download,
  Network,
  GitBranch,
  Maximize2,
  FlipVertical,
  PaintBucket,
  FileCode2,
} from 'lucide-react';
import {
  antipodeFeature,
  computeBorderHops,
  getWorldTopologyGraph,
  type CountryNode,
} from '../../lib/topologyEngine';

type TopologyTool = 'borders' | 'hops' | 'truesize' | 'antipode' | 'custom';

const BORDER_BINS = [
  { label: '0 (Island)', max: 0, color: '#475569' },
  { label: '1 – 2', max: 2, color: '#38bdf8' },
  { label: '3 – 4', max: 4, color: '#34d399' },
  { label: '5 – 6', max: 6, color: '#facc15' },
  { label: '7 – 8', max: 8, color: '#fb923c' },
  { label: '9 – 10', max: 10, color: '#f43f5e' },
  { label: '11+', max: 99, color: '#a855f7' },
];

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

function borderBinColor(count: number): string {
  for (const bin of BORDER_BINS) {
    if (count <= bin.max) return bin.color;
  }
  return BORDER_BINS[BORDER_BINS.length - 1].color;
}

export function GeoTopologyLab() {
  const nodes = useMemo(() => getWorldTopologyGraph(), []);
  const [tool, setTool] = useState<TopologyTool>('borders');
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

  // Antipode feature path
  const antipodePath = useMemo(() => {
    if (tool !== 'antipode') return null;
    const anti = antipodeFeature(selectedNode.feature);
    return pathGen(anti);
  }, [tool, selectedNode, pathGen]);

  // Top 8 border sharers for leaderboard
  const topBorderCountries = useMemo(
    () => [...nodes].sort((a, b) => b.borderCount - a.borderCount).slice(0, 8),
    [nodes]
  );

  const getFillColor = (node: CountryNode): string => {
    if (tool === 'borders') return borderBinColor(node.borderCount);
    if (tool === 'hops') {
      const d = hopsMap.get(node.index);
      if (d === undefined) return '#1e293b';
      return HOP_COLORS[Math.min(HOP_COLORS.length - 1, d)];
    }
    if (tool === 'antipode') {
      return node.index === selectedIdx ? '#10b981' : '#1e293b';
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
    link.download = `mapnerd_${tool}.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPNG = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 2;
      c.height = height * 2;
      const ctx = c.getContext('2d')!;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      const link = document.createElement('a');
      link.download = `mapnerd_${tool}.png`;
      link.href = c.toDataURL('image/png');
      link.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  };

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Lab Tools */}
      <aside className="w-76 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-4 space-y-5">
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Topology &amp; Geo Modes
          </div>
          {[
            { id: 'borders', label: 'Shared Borders Count', icon: Network, desc: 'Count land neighbors per country' },
            { id: 'hops', label: 'Degrees of Separation', icon: GitBranch, desc: 'Fewest border crossings from a country' },
            { id: 'truesize', label: 'True-Size Comparator', icon: Maximize2, desc: 'Drag any country at true spherical scale' },
            { id: 'antipode', label: 'Antipode Explorer', icon: FlipVertical, desc: 'Opposite side of the Earth overlay' },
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
                    : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 pl-5.5">{item.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Context panel per tool */}
        {tool === 'borders' && (
          <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Top Border Sharers
            </div>
            <div className="space-y-1">
              {topBorderCountries.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedIdx(c.index)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-xs cursor-pointer"
                >
                  <span className="text-slate-200 truncate">{c.name}</span>
                  <span className="font-mono text-emerald-300 font-semibold">{c.borderCount}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {(tool === 'hops' || tool === 'truesize' || tool === 'antipode') && (
          <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Active Country
            </div>
            <select
              value={selectedIdx}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            >
              {[...nodes]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((n) => (
                  <option key={n.id} value={n.index}>
                    {n.name}
                  </option>
                ))}
            </select>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>Land Neighbors</span>
                <span className="text-slate-100">{selectedNode.borderCount}</span>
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
            {tool === 'antipode' && (
              <p className="text-[11px] text-sky-300/90 leading-relaxed">
                Green = <strong>{selectedNode.name}</strong>. Glowing Coral = its exact antipode on
                the opposite side of Earth.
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

      {/* MAIN WORLD SVG CANVAS */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-6 overflow-hidden">
        {/* Live Hover Info Bar */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-xl bg-slate-900/95 backdrop-blur border border-slate-800 shadow-xl flex items-center gap-4 text-xs">
          {hoveredNode ? (
            <>
              <span className="font-semibold text-slate-100">{hoveredNode.name}</span>
              <span className="font-mono text-emerald-300">
                {hoveredNode.borderCount} land border{hoveredNode.borderCount === 1 ? '' : 's'}
              </span>
              <span className="font-mono text-slate-400">
                {hoveredNode.areaKm2.toLocaleString()} km²
              </span>
              {tool === 'hops' && (
                <span className="font-mono text-sky-300">
                  {hopsMap.has(hoveredNode.index)
                    ? `${hopsMap.get(hoveredNode.index)} hops from ${selectedNode.name}`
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
            <span className="text-slate-400">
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
          className="w-full max-w-5xl max-h-[calc(100vh-180px)] rounded-2xl border border-slate-800 shadow-2xl bg-[#070d19]"
        >
          {/* Ocean backdrop */}
          <rect width={width} height={height} fill="#070d19" />

          {/* Countries */}
          <g>
            {nodes.map((node) => {
              const d = pathGen(node.feature);
              if (!d) return null;
              const isHover = hoveredIdx === node.index;
              return (
                <path
                  key={node.id}
                  d={d}
                  fill={getFillColor(node)}
                  stroke={isHover ? '#ffffff' : '#0b1120'}
                  strokeWidth={isHover ? 1.4 : 0.6}
                  className="transition-colors duration-100 cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(node.index)}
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

          {/* Antipode glowing overlay */}
          {tool === 'antipode' && antipodePath && (
            <path
              d={antipodePath}
              fill="rgba(244, 63, 94, 0.52)"
              stroke="#fb7185"
              strokeWidth={1.6}
              pointerEvents="none"
            />
          )}
        </svg>

        {/* Bottom Legend + Export Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
          {tool === 'borders' && (
            <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px]">
              {BORDER_BINS.map((b) => (
                <div key={b.label} className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: b.color }} />
                  <span className="text-slate-300 font-mono">{b.label}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PNG
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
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
