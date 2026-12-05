"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Company, Site } from "@/lib/types";
import { distanceKm, formatKm, type Point } from "@/lib/geo";
import Icon from "./Icon";
import { originClass, originLabel } from "@/lib/origin";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="mapw mapLoading">Loading map…</div>,
});

type Origin = "all" | "Local" | "Foreign" | "Public";
type From = Point & { label: string };

const initials = (name: string) =>
  name.replace(/\(.*?\)/g, "").split(/[\s/&.-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function Logo({ c, size = 36 }: { c: Company; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`badge ${originClass(c.origin)}`} style={{ width: size, height: size }}>
      {c.logoUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.logoUrl} alt="" width={size * 0.55} height={size * 0.55} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        initials(c.name)
      )}
    </span>
  );
}

export default function JobsMap({ companies, sites }: { companies: Company[]; sites: Site[] }) {
  const [q, setQ] = useState("");
  const [origin, setOrigin] = useState<Origin>("all");
  const [cat, setCat] = useState("");
  const [area, setArea] = useState("");
  const [showSites, setShowSites] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shownId, setShownId] = useState<string | null>(null); // stays set while the card slides out
  const [from, setFrom] = useState<From | null>(null);
  const [fromQ, setFromQ] = useState("");
  const [fromState, setFromState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sheet = useRef<HTMLElement>(null);

  const categories = useMemo(() => [...new Set(companies.map((c) => c.category))].sort(), [companies]);
  const areas = useMemo(() => [...new Set(companies.map((c) => c.area))].sort(), [companies]);
  const byId = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = companies.filter(
      (c) =>
        (origin === "all" || c.origin === origin) &&
        (!cat || c.category === cat) &&
        (!area || c.area === area) &&
        (!needle || [c.name, c.building, c.address, c.category].some((v) => v.toLowerCase().includes(needle))),
    );
    if (from) return list.map((c) => ({ c, km: distanceKm(from, c) })).sort((a, b) => a.km - b.km);
    return list.map((c) => ({ c, km: null as number | null })).sort((a, b) => a.c.name.localeCompare(b.c.name));
  }, [companies, q, origin, cat, area, from]);

  const visible = useMemo(() => results.map((r) => r.c), [results]);
  const visibleIds = useMemo(() => new Set(visible.map((c) => c.id)), [visible]);
  const mapSites = useMemo(
    () => (showSites ? sites.filter((s) => visibleIds.has(s.companyId) && s.type !== "Data centre") : []),
    [showSites, sites, visibleIds],
  );

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setShownId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("c", id);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }, []);

  // Open a shared link (?c=company-id).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("c");
    if (id && byId.has(id)) select(id);
  }, [byId, select]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      select(null);
      setFiltersOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  async function findFrom(e: React.FormEvent) {
    e.preventDefault();
    const query = fromQ.trim();
    if (!query) return;
    setFromState({ busy: true, error: "" });
    try {
      const res = await fetch(`/api/onemap/search?q=${encodeURIComponent(query)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Search failed.");
      const hit = json.results?.[0];
      if (!hit) throw new Error("No match. Try a 6-digit postcode.");
      setFrom({ lat: hit.lat, lng: hit.lng, label: hit.building || hit.address });
      setFromState({ busy: false, error: "" });
    } catch (err) {
      setFromState({ busy: false, error: err instanceof Error ? err.message : "Search failed." });
    }
  }

  function reset() {
    setQ(""); setOrigin("all"); setCat(""); setArea(""); setShowSites(false);
    setFrom(null); setFromQ(""); setFromState({ busy: false, error: "" });
    select(null);
  }

  useEffect(() => {
    if (filtersOpen) sheet.current?.focus();
  }, [filtersOpen]);

  const shown = shownId ? byId.get(shownId) : undefined;
  const shownSites = shown ? sites.filter((s) => s.companyId === shown.id) : [];
  const filtered = q || origin !== "all" || cat || area || from;
  const activeFilters = [origin !== "all", cat, area, from, showSites].filter(Boolean).length;

  // Each control is rendered twice: inline in the top bars on desktop, and in the Filters sheet on mobile.
  const originSeg = (
    <div className="oseg" role="group" aria-label="Employer type">
      {(["all", "Local", "Foreign", "Public"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={origin === v} onClick={() => setOrigin(v)} title={v === "Public" ? "Ministries and statutory boards" : undefined}>
          {v === "all" ? "All" : v}
        </button>
      ))}
    </div>
  );
  const industrySel = (
    <select className="fsel" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Industry">
      <option value="">All industries</option>
      {categories.map((c) => <option key={c}>{c}</option>)}
    </select>
  );
  const areaSel = (
    <select className="fsel" value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area">
      <option value="">All areas</option>
      {areas.map((a) => <option key={a}>{a}</option>)}
    </select>
  );
  const fromForm = (
    <form className="from" onSubmit={findFrom}>
      <Icon name="pin" />
      {from ? (
        <span className="fromChip">
          Distance from <strong>{from.label}</strong>
          <button type="button" aria-label="Clear distance" onClick={() => { setFrom(null); setFromQ(""); }}><Icon name="close" size={18} /></button>
        </span>
      ) : (
        <>
          <input value={fromQ} onChange={(e) => setFromQ(e.target.value)} placeholder="Your postcode or address" aria-label="Distance from postcode or address" inputMode="search" />
          <button type="submit" className="btn" disabled={fromState.busy || !fromQ.trim()}>{fromState.busy ? "Finding…" : "Sort by distance"}</button>
        </>
      )}
      {fromState.error && <span className="err" role="alert">{fromState.error}</span>}
    </form>
  );
  const sitesChk = (
    <label className="chk">
      <input type="checkbox" checked={showSites} onChange={(e) => setShowSites(e.target.checked)} />
      Other sites
    </label>
  );

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <h1>JobsMap</h1>
          <small>Where Singapore&apos;s most wanted employers work</small>
        </div>
        <label className="search">
          <Icon name="search" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employer or building" aria-label="Search employers" />
        </label>
        <div className="dk">{originSeg}</div>
        <div className="dk">{industrySel}</div>
        <div className="dk">{areaSel}</div>
        <button type="button" className="fbtn mo" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" aria-expanded={filtersOpen}>
          <Icon name="tune" />
          Filters
          {activeFilters > 0 && <b aria-label={`${activeFilters} active`}>{activeFilters}</b>}
        </button>
      </header>

      <div className="subbar">
        <div className="dk">{fromForm}</div>
        <div className="dk">{sitesChk}</div>
        <span className="count" aria-live="polite">{results.length} of {companies.length} employers</span>
        {filtered && <button type="button" className="link" onClick={reset}>Clear all</button>}
      </div>

      <main className="main">
        <MapView companies={visible} sites={mapSites} selectedId={selectedId} from={from} fitKey={area} onSelect={select} />
        <aside className="side" aria-label="Employers">
          {results.length === 0 ? (
            <p className="empty">No employers match. <button type="button" className="link" onClick={reset}>Clear filters</button></p>
          ) : (
            <ul className="list">
              {results.map(({ c, km }) => (
                <li key={c.id}>
                  <button type="button" className={c.id === selectedId ? "sel" : ""} onClick={() => select(c.id)} aria-current={c.id === selectedId}>
                    <Logo c={c} />
                    <span>
                      <strong>{c.name}</strong>
                      <span className="s">{c.category} · {c.building}</span>
                    </span>
                    {km != null ? <span className="km">{formatKm(km)}</span> : c.rankings && <span className="rk" title={c.rankings}>Ranked</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className={`scrim${selectedId ? " on" : ""}`} onClick={() => select(null)} aria-hidden="true" />
        <section
          className={`card${selectedId ? " on" : ""}`}
          aria-label="Company details"
          aria-hidden={!selectedId}
          inert={!selectedId}
          onTransitionEnd={(e) => e.target === e.currentTarget && !selectedId && setShownId(null)}
        >
          {shown && (
            <>
              <div className="ch">
                <Logo c={shown} size={44} />
                <div>
                  <h2>{shown.name}</h2>
                  <p>{shown.category} · {originLabel(shown.origin)}</p>
                </div>
                <button type="button" className="x" onClick={() => select(null)} aria-label="Close details"><Icon name="close" /></button>
              </div>
              <div className="cb">
                <div className="cta">
                  {shown.careersUrl && <a className="p" href={shown.careersUrl} target="_blank" rel="noopener noreferrer">Careers <Icon name="open" size={16} /></a>}
                  {shown.websiteUrl && <a className="g" href={shown.websiteUrl} target="_blank" rel="noopener noreferrer">Website <Icon name="open" size={16} /></a>}
                </div>
                <dl className="dl">
                  <dt>Building</dt><dd>{shown.building}</dd>
                  <dt>Address</dt>
                  <dd>
                    {shown.address}{shown.postcode && `, Singapore ${shown.postcode}`}{" "}
                    {shown.addressStatus === "Check" && <span className="pill ck">To confirm</span>}
                  </dd>
                  {shown.mrt && <><dt>Nearest MRT</dt><dd>{shown.mrt}</dd></>}
                  <dt>Area</dt><dd>{shown.area}</dd>
                  {from && <><dt>Distance</dt><dd>{formatKm(distanceKm(from, shown))} from {from.label}</dd></>}
                  {shown.staff && <><dt>Staff in SG</dt><dd>{shown.staff}</dd></>}
                  {shown.rankings && <><dt>2026 rankings</dt><dd>{shown.rankings}</dd></>}
                </dl>
                {shown.notes && <p className="note">{shown.notes}</p>}
                <a className="dir" href={`https://www.google.com/maps/dir/?api=1&destination=${shown.lat},${shown.lng}&travelmode=transit`} target="_blank" rel="noopener noreferrer">
                  Directions by public transport <Icon name="open" size={16} />
                </a>
                {shownSites.length > 0 && (
                  <>
                    <h3>Other sites in Singapore</h3>
                    <ul className="os">
                      {shownSites.map((s) => (
                        <li key={s.id}>
                          {s.name} <span className="tag">{s.type}</span>
                          <span>{s.address}{s.postcode && `, Singapore ${s.postcode}`}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </main>

      <div className={`scrim mo${filtersOpen ? " on" : ""}`} onClick={() => setFiltersOpen(false)} aria-hidden="true" />
      <section ref={sheet} tabIndex={-1} className={`fsheet mo${filtersOpen ? " on" : ""}`} role="dialog" aria-modal="true" aria-label="Filters" aria-hidden={!filtersOpen} inert={!filtersOpen}>
        <div className="fsh">
          <h2>Filters</h2>
          <button type="button" className="x" onClick={() => setFiltersOpen(false)} aria-label="Close filters"><Icon name="close" /></button>
        </div>
        <div className="fsb">
          <div className="ff"><span>Employer type</span>{originSeg}</div>
          <div className="ff"><span>Industry</span>{industrySel}</div>
          <div className="ff"><span>Area</span>{areaSel}</div>
          <div className="ff"><span>Distance from</span>{fromForm}</div>
          <div className="ff">{sitesChk}</div>
        </div>
        <div className="fsf">
          <button type="button" className="link" onClick={reset} disabled={!filtered && !showSites}>Clear all</button>
          <button type="button" className="go" onClick={() => setFiltersOpen(false)}>
            {results.length === 0 ? "No employers match" : `Show ${results.length} ${results.length === 1 ? "employer" : "employers"}`}
          </button>
        </div>
      </section>

      <footer className="foot">
        Addresses come from company sites, filings and the Singapore Government Directory; rows marked &ldquo;To confirm&rdquo; are still being checked. Not affiliated with any organisation listed.
      </footer>
    </div>
  );
}
