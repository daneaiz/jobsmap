"use client";

import { useEffect, useRef, useState } from "react";
import { originClass } from "@/lib/origin";
import { pinLabel } from "@/lib/names";
import L from "leaflet";
import "leaflet.markercluster";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import type { Company, Site } from "@/lib/types";
import type { Point } from "@/lib/geo";
import Icon from "./Icon";

// OneMap basemap: free to use with this attribution (https://www.onemap.gov.sg/docs/maps/).
const TILE_URL = "https://www.onemap.gov.sg/maps/tiles/{style}/{z}/{x}/{y}.png";
const ATTRIBUTION =
  '<img src="https://www.onemap.gov.sg/web-assets/images/logo/om_logo.png" style="height:20px;width:20px;vertical-align:middle" alt=""/>&nbsp;<a href="https://www.onemap.gov.sg/" target="_blank" rel="noopener noreferrer">OneMap</a>&nbsp;&copy;&nbsp;contributors&nbsp;&#124;&nbsp;<a href="https://www.sla.gov.sg/" target="_blank" rel="noopener noreferrer">Singapore Land Authority</a>';
// Map settings, remembered per device.
type MapStyle = "auto" | "simple" | "simpledark" | "detailed" | "night";
type Settings = { style: MapStyle; fade: boolean; group: boolean };
const DEFAULTS: Settings = { style: "auto", fade: false, group: true };
const SETTINGS_KEY = "jobsmap.mapSettings";
const STYLES: { id: MapStyle; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Simple, or Simple dark in dark mode" },
  { id: "simple", label: "Simple", hint: "Light grey, fewest details" },
  { id: "simpledark", label: "Simple dark", hint: "Dark grey, fewest details" },
  { id: "detailed", label: "Detailed", hint: "Full colour, bus stops and buildings" },
  { id: "night", label: "Night", hint: "OneMap's dark map, full detail" },
];
// OneMap tile set for each style. "Simple dark" is the Grey set with its colours inverted (see .mapw.inv in CSS).
const TILESET: Record<Exclude<MapStyle, "auto">, string> = { simple: "Grey", simpledark: "Grey", detailed: "Default", night: "Night" };

// OneMap draws a "Pedra Branca inset" box in the sea south-east of the island, in a different spot at
// zoom 11 and zoom 12 (not at closer zooms). We paint over both with the sea colour of each tile set
// (raw colours, before the CSS filters in globals.css).
const INSET_PATCHES: L.LatLngBoundsExpression[] = [
  [[1.29559, 103.90594], [1.23243, 104.00208]], // zoom 12 box
  [[1.30451, 103.93066], [1.2949, 103.97461]], // zoom 12 top label
  [[1.24685, 103.96545], [1.13518, 104.10095]], // zoom 11 box
];
const SEA: Record<string, string> = { Grey: "#d1d1d1", Default: "#6da8e4", Night: "#003753" };

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

const SG_BOUNDS = L.latLngBounds([1.144, 103.535], [1.494, 104.502]);
const HOME = L.latLngBounds([1.24, 103.62], [1.47, 104.02]);

type Props = {
  companies: Company[];
  sites: Site[];
  selectedId: string | null;
  from: (Point & { label: string }) | null;
  fitKey: string;
  onSelect: (id: string) => void;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Which kind of employer each pin is, so a numbered bubble can show its mix.
const originOf = new WeakMap<L.Marker, Company["origin"]>();

// Numbered bubble ringed with the local / foreign / public mix of the pins inside it.
function clusterIcon(cluster: L.MarkerCluster) {
  const kids = cluster.getAllChildMarkers();
  const n = kids.length;
  const count = (o: Company["origin"]) => kids.filter((k) => originOf.get(k) === o).length;
  const local = (count("Local") / n) * 100;
  const foreign = local + (count("Foreign") / n) * 100;
  const size = n >= 100 ? 46 : n >= 10 ? 40 : 36;
  return L.divIcon({
    className: "",
    html: `<span class="cl" style="--l:${local.toFixed(1)}%;--f:${foreign.toFixed(1)}%;width:${size}px;height:${size}px"><b>${n}</b></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function companyIcon(c: Company, selected: boolean) {
  const label = pinLabel(c);
  return L.divIcon({
    className: "",
    html: `<span class="mk ${originClass(c.origin)}${label.length > 3 ? " s4" : ""}${selected ? " sel" : ""}">${esc(label)}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

export default function MapView({ companies, sites, selectedId, from, fitKey, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const group = useRef<L.FeatureGroup | null>(null); // clustered or plain, per settings
  const tiles = useRef<L.TileLayer | null>(null);
  const insetMask = useRef<L.Rectangle[]>([]);
  const siteLayer = useRef<L.LayerGroup | null>(null);
  const fromLayer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [panelOpen, setPanelOpen] = useState(false);
  const [isDark, setIsDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const style = settings.style === "auto" ? (isDark ? "simpledark" : "simple") : settings.style;
  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => setIsDark(dark.matches);
    dark.addEventListener("change", onScheme);
    const m = L.map(el.current, {
      zoomControl: false,
      minZoom: 11,
      maxZoom: 19,
      maxBounds: SG_BOUNDS,
      maxBoundsViscosity: 1,
      attributionControl: true,
    });
    m.attributionControl.setPrefix(false);
    tiles.current = L.tileLayer(TILE_URL.replace("{style}", "Grey"), {
      detectRetina: true,
      maxZoom: 19,
      minZoom: 11,
      attribution: ATTRIBUTION,
    }).addTo(m);
    m.createPane("mask").style.zIndex = "250"; // above tiles, below pins
    insetMask.current = INSET_PATCHES.map((b) =>
      L.rectangle(b, { pane: "mask", stroke: false, fillColor: SEA.Grey, fillOpacity: 1, interactive: false }).addTo(m),
    );

    m.fitBounds(HOME);
    siteLayer.current = L.layerGroup().addTo(m);
    fromLayer.current = L.layerGroup().addTo(m);
    map.current = m;

    return () => {
      dark.removeEventListener("change", onScheme);
      m.remove();
      map.current = null;
      group.current = null;
      tiles.current = null;
      markers.current.clear();
    };
  }, []);

  // Map style.
  useEffect(() => {
    tiles.current?.setUrl(TILE_URL.replace("{style}", TILESET[style]));
    // Fill any gap around the tiles with the map's own sea colour instead of the app's green.
    el.current?.style.setProperty("--tilebg", SEA[TILESET[style]]);
    insetMask.current.forEach((r) => r.setStyle({ fillColor: SEA[TILESET[style]] }));
  }, [style]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPanelOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  // Pin layer: grouped into numbered bubbles, or every pin on its own.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const old = group.current;
    if (old && old instanceof L.MarkerClusterGroup === settings.group) return;
    old?.remove();
    const g = settings.group
      ? L.markerClusterGroup({
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          maxClusterRadius: 44,
          iconCreateFunction: clusterIcon,
        })
      : L.featureGroup();
    g.addTo(m);
    markers.current.forEach((mk) => g.addLayer(mk));
    group.current = g;
  }, [settings.group]);

  // Company markers.
  useEffect(() => {
    const cl = group.current;
    if (!cl) return;
    cl.clearLayers();
    markers.current.clear();
    const list = companies.map((c) => {
      const mk = L.marker([c.lat, c.lng], { icon: companyIcon(c, c.id === selectedId), title: c.name, keyboard: true, riseOnHover: true });
      originOf.set(mk, c.origin);
      mk.on("click", () => onSelectRef.current(c.id));
      if (window.matchMedia("(hover: hover)").matches) mk.bindTooltip(esc(c.name), { direction: "top", offset: [0, -14] });
      markers.current.set(c.id, mk);
      return mk;
    });
    if (cl instanceof L.MarkerClusterGroup) cl.addLayers(list);
    else list.forEach((mk) => cl.addLayer(mk));
    // selectedId handled by the next effect; only rebuild when the list changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies]);

  // Highlight and reveal the selected company.
  useEffect(() => {
    const byId = new Map(companies.map((c) => [c.id, c]));
    markers.current.forEach((mk, id) => {
      const c = byId.get(id);
      if (c) mk.setIcon(companyIcon(c, id === selectedId));
      mk.setZIndexOffset(id === selectedId ? 1000 : 0);
    });
    const mk = selectedId ? markers.current.get(selectedId) : undefined;
    const m = map.current;
    const reveal = () => mk && m && !m.getBounds().pad(-0.15).contains(mk.getLatLng()) && m.panTo(mk.getLatLng());
    const g = group.current;
    if (mk && m && g instanceof L.MarkerClusterGroup) g.zoomToShowLayer(mk, reveal);
    else reveal();
  }, [selectedId, companies]);

  // Other sites: hollow rings, linked to their company.
  useEffect(() => {
    const layer = siteLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const s of sites) {
      if (s.lat == null || s.lng == null) continue;
      const ring = L.circleMarker([s.lat, s.lng], {
        radius: 7,
        weight: 3,
        color: s.companyId === selectedId ? "#facc15" : "#00463c",
        fillColor: "#ffffff",
        fillOpacity: 0.9,
      });
      ring.on("click", () => onSelectRef.current(s.companyId));
      ring.bindTooltip(esc(s.name), { direction: "top", offset: [0, -8] });
      layer.addLayer(ring);
    }
  }, [sites, selectedId]);

  // "Distance from" point.
  useEffect(() => {
    const layer = fromLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (!from) return;
    L.marker([from.lat, from.lng], {
      icon: L.divIcon({ className: "", html: '<span class="fromPin"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 2000,
      title: from.label,
    })
      .bindTooltip(esc(from.label), { direction: "top", offset: [0, -10] })
      .addTo(layer);
    map.current?.flyTo([from.lat, from.lng], Math.max(map.current.getZoom(), 13), { duration: 0.6 });
  }, [from]);

  // Fit to the current results when the area filter changes.
  useEffect(() => {
    const m = map.current;
    if (!m || !fitKey) return;
    const pts = companies.map((c) => L.latLng(c.lat, c.lng));
    if (pts.length) m.flyToBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 16, duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return (
    <div className={`mapw${style === "simpledark" ? " inv" : ""}${style === "simpledark" || style === "night" ? " dkmap" : ""}${settings.fade ? " fade" : ""}`}>
      <div ref={el} className="leaf" role="region" aria-label="Map of Singapore with company locations" />
      <div className="zoom">
        <button type="button" onClick={() => map.current?.zoomIn()} aria-label="Zoom in"><Icon name="add" /></button>
        <button type="button" onClick={() => map.current?.zoomOut()} aria-label="Zoom out"><Icon name="remove" /></button>
        <button type="button" onClick={() => map.current?.flyToBounds(HOME, { duration: 0.6 })} aria-label="Show whole island"><Icon name="fit" /></button>
        <button type="button" onClick={() => setPanelOpen((o) => !o)} aria-label="Map settings" aria-expanded={panelOpen} aria-controls="mapset" className={panelOpen ? "on" : ""}><Icon name="layers" /></button>
      </div>
      {panelOpen && (
        <div id="mapset" className="mapset" role="dialog" aria-label="Map settings">
          <div className="msh">
            <strong>Map settings</strong>
            <button type="button" onClick={() => setPanelOpen(false)} aria-label="Close map settings"><Icon name="close" size={18} /></button>
          </div>
          <fieldset>
            <legend>Map style</legend>
            {STYLES.map((s) => (
              <label key={s.id} className="msr">
                <input type="radio" name="mapstyle" checked={settings.style === s.id} onChange={() => update({ style: s.id })} />
                <span><b>{s.label}</b><small>{s.hint}</small></span>
              </label>
            ))}
          </fieldset>
          <label className="mst">
            <span><b>Fade map</b><small>Dim the map so pins stand out</small></span>
            <input type="checkbox" role="switch" checked={settings.fade} onChange={(e) => update({ fade: e.target.checked })} />
          </label>
          <label className="mst">
            <span><b>Group nearby pins</b><small>Show numbered bubbles when zoomed out</small></span>
            <input type="checkbox" role="switch" checked={settings.group} onChange={(e) => update({ group: e.target.checked })} />
          </label>
        </div>
      )}
      <div className="legend">
        <span><i className="L" />Local</span>
        <span><i className="F" />Foreign</span>
        <span><i className="G" />Public sector</span>
        {sites.length > 0 && <span><i className="S" />Other site</span>}
        {from && <span><i className="P" />Your point</span>}
      </div>
    </div>
  );
}
