import React, { useState, useEffect } from 'react';
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Polyline,
  Pane,
  Popup,
  Tooltip,
  useMapEvents,
  ZoomControl,
  useMap,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import axios from 'axios';
import {
  NeighborhoodData,
  LayerType,
  PoiCategory,
  PoiItem,
  ScoreWeights,
  TravelEstimate,
} from '../types';
import {
  ANKARA_RAIL_LINES,
  ANKARA_POI_FALLBACKS,
  POI_CATEGORY_META,
  ReferencePoint,
  FilterState,
  calculateDistanceKm,
  estimateFallbackTravelMinutes,
  getLayerValue,
  getScoreColor,
  isDangerousNeighborhood,
} from '../data/ankaraData';
import { FilterControls } from './FilterControls';
import { Legend } from './Legend';
import {
  AlertTriangle,
  FileText,
  Scale,
  TrainFront,
  Navigation,
  MapPin,
  Car,
  Hospital,
  BookOpen,
  Trees,
  Shield,
  PawPrint,
  ChevronDown,
  ChevronUp,
  Compass,
} from 'lucide-react';

interface AnkaraMapProps {
  neighborhoods: NeighborhoodData[];
  selectedNeighborhood: NeighborhoodData | null;
  onSelectNeighborhood: (n: NeighborhoodData) => void;
  activeLayer: LayerType;
  onLayerChange: (l: LayerType) => void;
  selectedDistrict: string;
  onSelectDistrict: (d: string) => void;
  onAddToCompare: (n: NeighborhoodData) => void;
  referencePoint?: ReferencePoint | null;
  travelTimes?: Record<string, TravelEstimate>;
  // Integrated floating FilterControls props
  filter: FilterState;
  onFilterChange: (newFilter: FilterState) => void;
  onResetFilters: () => void;
  totalCount: number;
  filteredCount: number;
  scoreWeights: ScoreWeights;
  onWeightsChange: (newWeights: ScoreWeights) => void;
  onResetWeights: () => void;
  onResetViewFocus: () => void;
}

const AnkaraBounds = { minLat: 39.35, maxLat: 40.65, minLng: 31.65, maxLng: 33.65 };
const ANKARA_MAP_MAX_BOUNDS: [[number, number], [number, number]] = [
  [39.35, 31.65],
  [40.65, 33.65],
];
const ANKARA_CENTER: [number, number] = [39.9255, 32.8662];

const nominatimGeocodeCache = new Map<string, { province?: string; state?: string }>();
const poiClientCache = new Map<PoiCategory, PoiItem[]>();
let lastNominatimClientCall = 0;

const OVERPASS_QUERY_BY_CATEGORY: Record<PoiCategory, string> = {
  hospital: `node["amenity"="hospital"](39.75,32.55,40.08,33.05);way["amenity"="hospital"](39.75,32.55,40.08,33.05);`,
  library: `node["amenity"="library"](39.75,32.55,40.08,33.05);way["amenity"="library"](39.75,32.55,40.08,33.05);`,
  park: `way["leisure"="park"]["name"](39.77,32.57,40.06,33.02);`,
  police: `node["amenity"="police"](39.75,32.55,40.08,33.05);way["amenity"="police"](39.75,32.55,40.08,33.05);`,
  veterinary: `node["amenity"="veterinary"](39.75,32.55,40.08,33.05);node["amenity"="animal_shelter"](39.75,32.55,40.08,33.05);`,
};

function MapCameraController({
  target,
  resetTrigger,
}: {
  target: NeighborhoodData | null;
  resetTrigger: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (target && typeof target.lat === 'number' && typeof target.lng === 'number') {
      map.flyTo([target.lat, target.lng], 14, { duration: 0.9 });
    }
  }, [target, map]);

  useEffect(() => {
    if (resetTrigger > 0) {
      map.closePopup();
      map.flyTo(ANKARA_CENTER, 10, { duration: 1.0 });
    }
  }, [resetTrigger, map]);

  return null;
}

function MapClickHandler({
  onLocationClick,
}: {
  onLocationClick: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(e) {
      onLocationClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

interface NeighborhoodMarkerProps {
  neighborhood: NeighborhoodData;
  activeLayer: LayerType;
  isSelected: boolean;
  travelEstimate: TravelEstimate | null;
  onSelectNeighborhood: (n: NeighborhoodData) => void;
  onAddToCompare: (n: NeighborhoodData) => void;
}

const NeighborhoodMarker: React.FC<NeighborhoodMarkerProps> = ({
  neighborhood: n,
  activeLayer,
  isSelected,
  travelEstimate,
  onSelectNeighborhood,
  onAddToCompare,
}) => {
  const map = useMap();
  const score = getLayerValue(activeLayer, n);
  const isDangerous = isDangerousNeighborhood(n);
  const fillColor = getScoreColor(score, isDangerous);
  const haloColor = isDangerous ? '#dc2626' : fillColor;

  // Dynamic marker radius proportional to active score
  const baseRadius = Math.max(5.5, Math.min(12, 4.5 + (score / 100) * 6.5));
  const primaryRadius = isSelected ? baseRadius + 3 : baseRadius;
  const haloRadius = isSelected ? baseRadius + 10 : isDangerous ? baseRadius + 9 : baseRadius + 7;

  return (
    <React.Fragment>
      {/* Lower translucent outer halo */}
      <CircleMarker
        center={[n.lat, n.lng]}
        radius={haloRadius}
        interactive={false}
        pathOptions={{
          stroke: false,
          fillColor: haloColor,
          fillOpacity: isSelected ? 0.36 : isDangerous ? 0.28 : 0.22,
        }}
      />

      {/* Upper crisp primary point */}
      <CircleMarker
        center={[n.lat, n.lng]}
        radius={primaryRadius}
        pathOptions={{
          color: '#ffffff',
          weight: isSelected ? 3 : 2,
          fillColor,
          fillOpacity: 0.95,
        }}
      >
        <Tooltip direction="top" offset={[0, -8]} className="cyber-leaflet-tooltip" opacity={1}>
          <div className="min-w-[180px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-xs text-white leading-tight">
                {n.name}
              </span>
              <span
                className="px-1.5 py-0.5 rounded font-mono text-[11px] font-extrabold text-slate-950 shrink-0"
                style={{ backgroundColor: fillColor }}
              >
                {score}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] text-teal-200/75">
              <span>{n.district}</span>
              <span>Skor: {score}/100</span>
            </div>
            {travelEstimate && (
              <div className="text-[10px] font-mono text-[#f3c1cd] flex items-center gap-2">
                <span>{travelEstimate.distanceKm.toFixed(1)} km</span>
                <span>·</span>
                <span>🚗 {travelEstimate.drivingMinutes} dk</span>
                <span>·</span>
                <span>🚶 {travelEstimate.walkingMinutes} dk</span>
              </div>
            )}
            {isDangerous && (
              <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/50 text-red-300 text-[10px] font-bold">
                <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
                <span>Yüksek Risk</span>
              </div>
            )}
          </div>
        </Tooltip>

        <Popup className="cyber-leaflet-popup">
          <div className="min-w-[230px] space-y-2 p-1 text-teal-50">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-teal-200/70">
                  {n.district}
                </span>
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-slate-950"
                  style={{ backgroundColor: fillColor }}
                >
                  {score}/100
                </span>
              </div>
              <p className="font-display font-bold text-sm text-white mt-0.5 leading-snug">
                {n.name}
              </p>
            </div>

            {isDangerous && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-red-500/20 border border-red-500/40 text-red-300 text-[11px] font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Tehlikeli / Yüksek Riskli Bölge</span>
              </div>
            )}

            <div className="space-y-1 text-xs text-teal-100/85 border-t border-teal-900/70 pt-1.5">
              <div className="flex justify-between">
                <span className="text-teal-200/70">Ortalama Kira:</span>
                <span className="font-mono font-semibold text-white">
                  {(n.averageRent ?? 0).toLocaleString('tr-TR')} ₺
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-200/70">Güvenlik Puanı:</span>
                <span className={`font-mono font-bold ${isDangerous ? 'text-red-400' : 'text-emerald-400'}`}>
                  {n.safetyScore}/100
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-200/70">Suç Riski:</span>
                <span
                  className={`font-semibold ${
                    isDangerous
                      ? 'text-red-400'
                      : n.crimeRateCategory === 'Orta'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                  }`}
                >
                  {n.crimeRateCategory} Risk
                </span>
              </div>
              {travelEstimate && (
                <div className="pt-1 border-t border-teal-900/50 space-y-0.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-teal-200/70">Kuş Uçuşu Mesafe:</span>
                    <span className="font-mono font-semibold text-[#f3c1cd]">
                      {travelEstimate.distanceKm.toFixed(1)} km
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-teal-200/70 flex items-center gap-1">
                      <Car className="w-3 h-3 text-teal-300" />
                      Araç / Yürüyüş:
                    </span>
                    <span className="font-mono font-semibold text-teal-200">
                      ~{travelEstimate.drivingMinutes} dk / ~{travelEstimate.walkingMinutes} dk
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  map.closePopup();
                  onSelectNeighborhood(n);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-gradient-to-r from-[#f3c1cd] to-[#d8839a] hover:brightness-105 text-slate-950 font-bold text-[11px] rounded-lg transition-all cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                <span>Karnesi</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddToCompare(n);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#0b1f26] hover:bg-[#e8a0b2]/15 text-teal-50 border border-[#e8a0b2]/35 font-semibold text-[11px] rounded-lg transition-colors cursor-pointer"
              >
                <Scale className="w-3 h-3 text-teal-300" />
                <span>Karşılaştır</span>
              </button>
            </div>
          </div>
        </Popup>
      </CircleMarker>
    </React.Fragment>
  );
};

export const AnkaraMap: React.FC<AnkaraMapProps> = ({
  neighborhoods,
  selectedNeighborhood,
  onSelectNeighborhood,
  activeLayer,
  onLayerChange,
  onAddToCompare,
  referencePoint,
  travelTimes = {},
  filter,
  onFilterChange,
  onResetFilters,
  totalCount,
  filteredCount,
  scoreWeights,
  onWeightsChange,
  onResetWeights,
  onResetViewFocus,
}) => {
  const [warning, setWarning] = useState<string | null>(null);
  const [showRailLines, setShowRailLines] = useState<boolean>(false);
  const [poiMenuOpen, setPoiMenuOpen] = useState<boolean>(false);
  const [activePoiCategories, setActivePoiCategories] = useState<PoiCategory[]>([]);
  const [poiDataByCategory, setPoiDataByCategory] = useState<Partial<Record<PoiCategory, PoiItem[]>>>({});
  const [resetTrigger, setResetTrigger] = useState<number>(0);

  const togglePoiCategory = async (cat: PoiCategory) => {
    const isCurrentlyActive = activePoiCategories.includes(cat);
    if (isCurrentlyActive) {
      setActivePoiCategories((prev) => prev.filter((c) => c !== cat));
      return;
    }

    setActivePoiCategories((prev) => [...prev, cat]);
    if (!poiDataByCategory[cat]) {
      const cachedPois = poiClientCache.get(cat);
      if (cachedPois) {
        setPoiDataByCategory((prev) => ({
          ...prev,
          [cat]: cachedPois,
        }));
        return;
      }

      // Immediately seed curated Ankara POIs so markers render without waiting
      setPoiDataByCategory((prev) => ({
        ...prev,
        [cat]: ANKARA_POI_FALLBACKS[cat],
      }));

      try {
        const overpassQl = `[out:json][timeout:6];(${OVERPASS_QUERY_BY_CATEGORY[cat]});out center 25;`;
        const res = await axios.post<{ elements?: Array<Record<string, unknown>> }>(
          'https://overpass-api.de/api/interpreter',
          `data=${encodeURIComponent(overpassQl)}`,
          {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            timeout: 4500,
          }
        );

        const elements = Array.isArray(res.data?.elements) ? res.data.elements : [];
        const osmItems: PoiItem[] = [];
        for (const el of elements) {
          const center = el.center as { lat?: number; lon?: number } | undefined;
          const lat = typeof el.lat === 'number' ? el.lat : center?.lat;
          const lng = typeof el.lon === 'number' ? el.lon : center?.lon;
          const tags = (el.tags as Record<string, string>) || {};
          const name = tags.name || tags['name:tr'];
          if (!lat || !lng || !name) continue;
          osmItems.push({
            id: `osm-${cat}-${el.id}`,
            name,
            category: cat,
            lat,
            lng,
            district: tags['addr:district'] || tags['addr:suburb'] || undefined,
          });
          if (osmItems.length >= 25) break;
        }

        const merged = [...ANKARA_POI_FALLBACKS[cat]];
        for (const item of osmItems) {
          const existsNear = merged.some(
            (m) =>
              Math.abs(m.lat - item.lat) < 0.002 && Math.abs(m.lng - item.lng) < 0.002
          );
          if (!existsNear) {
            merged.push(item);
          }
        }
        poiClientCache.set(cat, merged);
        setPoiDataByCategory((prev) => ({
          ...prev,
          [cat]: merged,
        }));
      } catch {
        // Curated POIs already loaded
      }
    }
  };

  const handleMapClick = async (lat: number, lng: number) => {
    if (
      lat < AnkaraBounds.minLat ||
      lat > AnkaraBounds.maxLat ||
      lng < AnkaraBounds.minLng ||
      lng > AnkaraBounds.maxLng
    ) {
      setWarning('Burası Ankara değil!');
      setTimeout(() => setWarning(null), 3000);
      return;
    }

    const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cachedAddress = nominatimGeocodeCache.get(cacheKey);
    if (cachedAddress) {
      const region = cachedAddress.province || cachedAddress.state;
      if (region && region !== 'Ankara') {
        setWarning(`Burası Ankara değil! (${region})`);
        setTimeout(() => setWarning(null), 3000);
      }
      return;
    }

    try {
      const now = Date.now();
      const elapsed = now - lastNominatimClientCall;
      if (elapsed < 1050) {
        await new Promise((r) => setTimeout(r, 1050 - elapsed));
      }
      lastNominatimClientCall = Date.now();

      const res = await axios.get<{ address?: { province?: string; state?: string } }>(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=tr`,
        {
          headers: { Accept: 'application/json' },
          timeout: 4500,
        }
      );

      const address = res.data?.address ?? {};
      nominatimGeocodeCache.set(cacheKey, address);
      const region = address.province || address.state;
      if (region && region !== 'Ankara') {
        setWarning(`Burası Ankara değil! (${region})`);
        setTimeout(() => setWarning(null), 3000);
      }
    } catch {
      // Silent ignore if Nominatim fails transiently
    }
  };

  const handleResetView = (e: React.MouseEvent) => {
    e.stopPropagation();
    onResetViewFocus();
    setResetTrigger((prev) => prev + 1);
  };

  const layerOptions: { id: LayerType; label: string }[] = [
    { id: 'livability', label: 'Yaşanabilirlik' },
    { id: 'safety', label: 'Güvenlik' },
    { id: 'transport', label: 'Ulaşım' },
    { id: 'education', label: 'Eğitim' },
    { id: 'entertainment', label: 'Sosyal Yaşam' },
    { id: 'economy', label: 'Ekonomi' },
  ];

  const poiOptions: { id: PoiCategory; icon: React.ReactNode }[] = [
    { id: 'hospital', icon: <Hospital className="w-3 h-3" /> },
    { id: 'library', icon: <BookOpen className="w-3 h-3" /> },
    { id: 'park', icon: <Trees className="w-3 h-3" /> },
    { id: 'police', icon: <Shield className="w-3 h-3" /> },
    { id: 'veterinary', icon: <PawPrint className="w-3 h-3" /> },
  ];

  const hasValidReferencePoint = Boolean(referencePoint && referencePoint.id !== 'none');

  const activePoiItems: PoiItem[] = activePoiCategories.flatMap(
    (cat) => poiDataByCategory[cat] || ANKARA_POI_FALLBACKS[cat] || []
  );

  return (
    <div className="relative z-0 isolate w-full h-[510px] sm:h-[550px] rounded-2xl overflow-hidden shadow-2xl border border-[#e8a0b2]/30 bg-[#061317]">
      {/* Floating Collapsible Top FilterControls Bar */}
      <div className="absolute top-3 left-3 right-3 z-[520]">
        <FilterControls
          filter={filter}
          onFilterChange={onFilterChange}
          onReset={onResetFilters}
          totalCount={totalCount}
          filteredCount={filteredCount}
          scoreWeights={scoreWeights}
          onWeightsChange={onWeightsChange}
          onResetWeights={onResetWeights}
          isFloating
        />
      </div>

      {/* Floating Right Controls: "Tüm Ankara'yı Gör" button with Harita Skala & Risk Table directly below */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className="absolute top-[68px] sm:top-[72px] right-3 z-[500] flex flex-col items-end gap-2 pointer-events-none"
      >
        <button
          type="button"
          onClick={handleResetView}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0b1f26]/92 hover:bg-[#e8a0b2]/20 backdrop-blur-md border border-[#e8a0b2]/45 text-xs font-bold text-[#f3c1cd] hover:text-white shadow-xl transition-all cursor-pointer shrink-0"
          title="Haritayı Ankara geneline döndür ve odak seçimini sıfırla"
        >
          <Compass className="w-3.5 h-3.5 text-[#e8a0b2]" />
          <span>Tüm Ankara&apos;yı Gör</span>
        </button>
        <Legend className="pointer-events-auto" />
      </div>

      {/* Floating Left Control Stack: Layer Selector + Prominent Rail Lines + POI Layers */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-[68px] sm:top-[72px] left-3 z-[500] max-w-[calc(100%-15rem)] flex flex-col gap-1.5"
      >
        <div className="bg-[#0b1f26]/90 backdrop-blur-md border border-[#e8a0b2]/30 p-1.5 rounded-xl flex flex-wrap sm:flex-col gap-1 shadow-xl">
          {layerOptions.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => onLayerChange(l.id)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg text-left transition-all cursor-pointer ${
                activeLayer === l.id
                  ? 'bg-gradient-to-r from-[#f3c1cd] to-[#d8839a] text-slate-950 shadow-sm'
                  : 'bg-[#061317]/80 text-teal-50 hover:bg-[#e8a0b2]/15 border border-teal-900/70'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>

        {/* Prominent Rail Lines Toggle */}
        <button
          type="button"
          onClick={() => setShowRailLines((prev) => !prev)}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[11px] font-bold border-2 shadow-xl backdrop-blur-md transition-all cursor-pointer ${
            showRailLines
              ? 'bg-gradient-to-r from-teal-500/30 to-[#e8a0b2]/25 text-white border-[#f3c1cd] shadow-[0_0_18px_rgba(45,212,191,0.35)]'
              : 'bg-[#0b1f26]/95 text-teal-50 border-teal-400/55 hover:border-[#f3c1cd] hover:bg-teal-950/95 shadow-[0_0_12px_rgba(45,212,191,0.18)]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span
              className={`p-1 rounded-lg shrink-0 ${
                showRailLines
                  ? 'bg-[#f3c1cd] text-slate-950'
                  : 'bg-teal-500/20 text-teal-300 border border-teal-400/40'
              }`}
            >
              <TrainFront className="w-3.5 h-3.5" />
            </span>
            <span className="flex flex-col items-start leading-tight truncate">
              <span className="truncate">Raylı Sistem Hatları</span>
              <span className="text-[9px] font-mono font-normal text-teal-200/80">
                M1–M4 · Ankaray · Başkentray
              </span>
            </span>
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold shrink-0 ${
              showRailLines
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-[#061317] text-[#f3c1cd] border border-[#e8a0b2]/40'
            }`}
          >
            {showRailLines ? 'AÇIK' : 'GÖSTER'}
          </span>
        </button>

        {showRailLines && (
          <div className="bg-[#0b1f26]/95 backdrop-blur-md border border-teal-400/40 rounded-xl p-2 text-[10px] text-teal-50 space-y-1 shadow-xl max-w-[235px]">
            {ANKARA_RAIL_LINES.map((line) => (
              <div key={line.id} className="flex items-center gap-2">
                <span
                  className="w-4 h-1.5 rounded-full shrink-0 border border-white/40"
                  style={{ backgroundColor: line.color }}
                />
                <span className="truncate font-medium text-teal-50">{line.name}</span>
              </div>
            ))}
          </div>
        )}

        {/* Collapsible Environment POI Layers */}
        <div className="bg-[#0b1f26]/92 backdrop-blur-md border border-[#e8a0b2]/30 rounded-xl shadow-xl overflow-hidden max-w-[235px]">
          <button
            type="button"
            onClick={() => setPoiMenuOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-teal-50 hover:bg-[#e8a0b2]/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#f3c1cd]" />
              <span>Çevre POI Katmanları</span>
              {activePoiCategories.length > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-[#e8a0b2] text-slate-950 text-[10px] font-mono font-bold">
                  {activePoiCategories.length}
                </span>
              )}
            </span>
            {poiMenuOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {poiMenuOpen && (
            <div className="px-2 pb-2 pt-1 border-t border-teal-900/60 flex flex-col gap-1">
              {poiOptions.map(({ id, icon }) => {
                const meta = POI_CATEGORY_META[id];
                const isActive = activePoiCategories.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => togglePoiCategory(id)}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#e8a0b2]/20 text-white border border-[#e8a0b2]/50'
                        : 'bg-[#061317]/75 text-teal-100/80 border border-teal-900/60 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      {icon}
                      <span>{meta.label}</span>
                    </span>
                    <span className="text-[9px] font-mono opacity-80">
                      {isActive ? 'Açık' : 'Kapalı'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <MapContainer
        center={ANKARA_CENTER}
        zoom={11}
        minZoom={10}
        maxZoom={18}
        maxBounds={ANKARA_MAP_MAX_BOUNDS}
        maxBoundsViscosity={1.0}
        zoomControl={false}
        className="w-full h-full z-0"
      >
        <ZoomControl position="bottomright" />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={18}
        />

        <MapCameraController target={selectedNeighborhood} resetTrigger={resetTrigger} />
        <MapClickHandler onLocationClick={handleMapClick} />

        {/* Toggleable Rail Lines placed in a prominent dual-layer pane beneath neighborhood pins */}
        {showRailLines && (
          <Pane name="rail-lines" style={{ zIndex: 350 }}>
            {ANKARA_RAIL_LINES.map((line) => (
              <React.Fragment key={line.id}>
                {/* Dark outer casing so rail lines pop sharply over map streets */}
                <Polyline
                  positions={line.coordinates}
                  interactive={false}
                  pathOptions={{
                    color: '#061317',
                    weight: 8.5,
                    opacity: 0.72,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
                <Polyline
                  positions={line.coordinates}
                  pathOptions={{
                    color: line.color,
                    weight: 4.75,
                    opacity: 0.96,
                    lineCap: 'round',
                    lineJoin: 'round',
                    dashArray: line.type === 'Başkentray' ? '9 6' : undefined,
                  }}
                >
                  <Tooltip sticky className="cyber-leaflet-tooltip">
                    <div className="max-w-[230px] space-y-1">
                      <div className="font-display font-bold text-xs text-white flex items-center gap-1.5">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: line.color }}
                        />
                        <span>{line.name}</span>
                      </div>
                      <p className="text-[10px] text-teal-200/80 leading-snug">{line.stations}</p>
                    </div>
                  </Tooltip>
                </Polyline>
              </React.Fragment>
            ))}
          </Pane>
        )}

        {/* Toggleable POI Markers Pane */}
        {activePoiItems.length > 0 && (
          <Pane name="poi-markers" style={{ zIndex: 420 }}>
            {activePoiItems.map((poi) => {
              const meta = POI_CATEGORY_META[poi.category];
              return (
                <CircleMarker
                  key={poi.id}
                  center={[poi.lat, poi.lng]}
                  radius={5}
                  pathOptions={{
                    color: '#061317',
                    weight: 1.5,
                    fillColor: meta.color,
                    fillOpacity: 0.92,
                  }}
                >
                  <Tooltip direction="top" offset={[0, -5]} className="cyber-leaflet-tooltip" opacity={1}>
                    <div className="text-[11px] space-y-0.5">
                      <span
                        className="font-mono text-[9px] uppercase font-bold block"
                        style={{ color: meta.color }}
                      >
                        {meta.shortLabel}
                      </span>
                      <span className="font-semibold text-white block">{poi.name}</span>
                      {poi.district && (
                        <span className="text-[10px] text-teal-200/75 block">{poi.district}</span>
                      )}
                    </div>
                  </Tooltip>
                  <Popup className="cyber-leaflet-popup">
                    <div className="min-w-[160px] p-1 text-xs text-teal-50 space-y-1">
                      <span
                        className="text-[10px] font-mono font-bold uppercase block"
                        style={{ color: meta.color }}
                      >
                        {meta.label}
                      </span>
                      <p className="font-bold text-white">{poi.name}</p>
                      {poi.district && (
                        <p className="text-[11px] text-teal-200/75">{poi.district}, Ankara</p>
                      )}
                    </div>
                  </Popup>
                </CircleMarker>
              );
            })}
          </Pane>
        )}

        {/* Selected Reference Point Pin */}
        {hasValidReferencePoint && referencePoint && (
          <CircleMarker
            center={[referencePoint.lat, referencePoint.lng]}
            radius={9}
            pathOptions={{
              color: '#e8a0b2',
              weight: 3,
              fillColor: '#14b8a6',
              fillOpacity: 0.95,
            }}
          >
            <Tooltip direction="top" offset={[0, -8]} className="cyber-leaflet-tooltip" opacity={1}>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Navigation className="w-3.5 h-3.5 text-[#e8a0b2]" />
                <span>Referans Noktanız: {referencePoint.label}</span>
              </div>
            </Tooltip>
          </CircleMarker>
        )}

        {neighborhoods.map((n) => {
          let travelEstimate: TravelEstimate | null = null;
          if (hasValidReferencePoint && referencePoint) {
            if (travelTimes[n.id]) {
              travelEstimate = travelTimes[n.id];
            } else {
              const dist = calculateDistanceKm(referencePoint.lat, referencePoint.lng, n.lat, n.lng);
              travelEstimate = estimateFallbackTravelMinutes(dist);
            }
          }

          return (
            <NeighborhoodMarker
              key={n.id}
              neighborhood={n}
              activeLayer={activeLayer}
              isSelected={selectedNeighborhood?.id === n.id}
              travelEstimate={travelEstimate}
              onSelectNeighborhood={onSelectNeighborhood}
              onAddToCompare={onAddToCompare}
            />
          );
        })}
      </MapContainer>

      {warning && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[500] bg-red-950/95 text-red-100 px-4 py-2 rounded-xl border border-red-500 font-bold text-xs shadow-2xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{warning}</span>
        </div>
      )}
    </div>
  );
};
