"use client";

import { useEffect, useRef } from "react";
import { originClass } from "@/lib/origin";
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
const initials = (name: string) =>
  name.replace(/\(.*?\)/g, "").split(/[\s/&.-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function companyIcon(c: Company, selected: boolean) {
  return L.divIcon({
    className: "",
    html: `<span class="mk ${originClass(c.origin)}${selected ? " sel" : ""}">${esc(initials(c.name))}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

export default function MapView({ companies, sites, selectedId, from, fitKey, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const cluster = useRef<L.MarkerClusterGroup | null>(null);
  const siteLayer = useRef<L.LayerGroup | null>(null);
  const fromLayer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const m = L.map(el.current, {
      zoomControl: false,
      minZoom: 11,
      maxZoom: 19,
      maxBounds: SG_BOUNDS,
      maxBoundsViscosity: 1,
      attributionControl: true,
    });
    m.attributionControl.setPrefix(false);
    const tiles = L.tileLayer(TILE_URL, {
      style: dark.matches ? "Night" : "Grey",
      detectRetina: true,
      maxZoom: 19,
      minZoom: 11,
      attribution: ATTRIBUTION,
    } as L.TileLayerOptions & { style: string }).addTo(m);
    const onScheme = () => tiles.setUrl(TILE_URL.replace("{style}", dark.matches ? "Night" : "Grey"));
    dark.addEventListener("change", onScheme);

    m.fitBounds(HOME);
    cluster.current = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 44,
      iconCreateFunction: (c) =>
        L.divIcon({ className: "", html: `<span class="cl">${c.getChildCount()}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] }),
    }).addTo(m);
    siteLayer.current = L.layerGroup().addTo(m);
    fromLayer.current = L.layerGroup().addTo(m);
    map.current = m;

    return () => {
      dark.removeEventListener("change", onScheme);
      m.remove();
      map.current = null;
      markers.current.clear();
    };
  }, []);

  // Company markers.
  useEffect(() => {
    const cl = cluster.current;
    if (!cl) return;
    cl.clearLayers();
    markers.current.clear();
    const list = companies.map((c) => {
      const mk = L.marker([c.lat, c.lng], { icon: companyIcon(c, c.id === selectedId), title: c.name, keyboard: true, riseOnHover: true });
      mk.on("click", () => onSelectRef.current(c.id));
      if (window.matchMedia("(hover: hover)").matches) mk.bindTooltip(esc(c.name), { direction: "top", offset: [0, -14] });
      markers.current.set(c.id, mk);
      return mk;
    });
    cl.addLayers(list);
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
    if (mk && m && cluster.current) {
      cluster.current.zoomToShowLayer(mk, () => {
        if (!m.getBounds().pad(-0.15).contains(mk.getLatLng())) m.panTo(mk.getLatLng());
      });
    }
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
    <div className="mapw">
      <div ref={el} className="leaf" role="region" aria-label="Map of Singapore with company locations" />
      <div className="zoom">
        <button type="button" onClick={() => map.current?.zoomIn()} aria-label="Zoom in"><Icon name="add" /></button>
        <button type="button" onClick={() => map.current?.zoomOut()} aria-label="Zoom out"><Icon name="remove" /></button>
        <button type="button" onClick={() => map.current?.flyToBounds(HOME, { duration: 0.6 })} aria-label="Show whole island"><Icon name="fit" /></button>
      </div>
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
