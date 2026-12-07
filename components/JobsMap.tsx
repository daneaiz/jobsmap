"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Company, Site } from "@/lib/types";
import { distanceKm, formatKm, type Point } from "@/lib/geo";
import Icon from "./Icon";
import { originClass, originLabel } from "@/lib/origin";
import { LINES, lineColor, linesOf, stationCodes, stationName, type LineCode } from "@/lib/mrt";
import type { Commute, CommutePlace } from "@/lib/onemap";
import { longName, pinLabel, rankBadge, shortName } from "@/lib/names";

// When the employer list was last refreshed. Change this after each data update.
const UPDATED = "Dec 2026";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="mapw mapLoading">Loading map…</div>,
});

type Origin = "all" | "Local" | "Foreign" | "Public";
type From = Point & { label: string; postcode: string };
/** Commute for one employer: a route, null when OneMap finds none, or a fetch state. */
type CommuteState = Commute | null | "loading" | "error";
const COMMUTE_FOR = 20; // nearest employers that get a real commute time
const SAVED_KEY = "jobsmap.saved";
const TYPES: Record<string, Origin> = { local: "Local", foreign: "Foreign", public: "Public" };
const minutesOf = (s: CommuteState | undefined) => (s && typeof s === "object" ? s.minutes : null);

function StationChips({ mrt }: { mrt: string }) {
  return (
    <>
      {stationCodes(mrt).map((code) => (
        <span key={code} className="chip" style={{ background: lineColor(code) }}>{code}</span>
      ))}
    </>
  );
}

function Stop({ p }: { p?: CommutePlace }) {
  if (!p) return null;
  return (
    <>
      {p.code && <span className="chip" style={{ background: lineColor(p.code) }}>{p.code}</span>} {p.name}
    </>
  );
}

function Legs({ commute }: { commute: Commute }) {
  return (
    <ol className="legs">
      {commute.legs.map((l, i) => (
        <li key={i} className={`leg ${l.mode.toLowerCase()}`}>
          {l.mode === "WALK" ? (
            <>Walk {l.minutes} min</>
          ) : (
            <>
              {l.mode === "BUS" && <span className="chip bus">Bus {l.route}</span>}
              {l.mode !== "BUS" && l.mode !== "SUBWAY" && <span className="chip bus">{l.route || "LRT"}</span>}
              {" "}
              {l.from ? (
                <>
                  <Stop p={l.from} /> <span className="arr" aria-label="to">→</span> <Stop p={l.to} />
                </>
              ) : (
                l.mode === "SUBWAY" && <span className="chip" style={{ background: lineColor(l.route) }}>{l.route}</span>
              )}
              <span className="lm">
                {" "}· {l.minutes} min{l.stops ? `, ${l.stops} ${l.stops === 1 ? "stop" : "stops"}` : ""}
              </span>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function Logo({ c, size = 36 }: { c: Company; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`badge ${originClass(c.origin)}`} style={{ width: size, height: size }}>
      {c.logoUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.logoUrl} alt="" width={size * 0.55} height={size * 0.55} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        pinLabel(c)
      )}
    </span>
  );
}

export default function JobsMap({ companies, sites }: { companies: Company[]; sites: Site[] }) {
  const [q, setQ] = useState("");
  const [origin, setOrigin] = useState<Origin>("all");
  const [cat, setCat] = useState("");
  const [area, setArea] = useState("");
  const [line, setLine] = useState<LineCode | "">("");
  const [commutes, setCommutes] = useState<Record<string, CommuteState>>({});
  const fromRef = useRef<From | null>(null);
  const [showSites, setShowSites] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shownId, setShownId] = useState<string | null>(null); // stays set while the card slides out
  const [from, setFrom] = useState<From | null>(null);
  const [fromQ, setFromQ] = useState("");
  const [fromState, setFromState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  // Shortlist: kept in this browser. A shared list (?list=…) is shown on its own without touching it.
  const [saved, setSaved] = useState<string[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [shared, setShared] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const loaded = useRef(false); // true once the link and shortlist have been read

  const categories = useMemo(() => [...new Set(companies.map((c) => c.category))].sort(), [companies]);
  const areas = useMemo(() => [...new Set(companies.map((c) => c.area))].sort(), [companies]);
  const byId = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const linesById = useMemo(() => new Map(companies.map((c) => [c.id, linesOf(c.mrt)])), [companies]);

  // Employers matching the filters. Kept apart from the sort so the map doesn't redraw when commute times arrive.
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const listSet = useMemo(() => (shared ? new Set(shared) : savedOnly ? savedSet : null), [shared, savedOnly, savedSet]);

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return companies.filter(
      (c) =>
        (!listSet || listSet.has(c.id)) &&
        (origin === "all" || c.origin === origin) &&
        (!cat || c.category === cat) &&
        (!area || c.area === area) &&
        (!line || linesById.get(c.id)!.includes(line)) &&
        (!needle || [c.name, c.building, c.address, c.category].some((v) => v.toLowerCase().includes(needle))),
    );
  }, [companies, q, origin, cat, area, line, linesById, listSet]);

  const results = useMemo(() => {
    const list = matches;
    if (from) {
      // Employers with a commute time come first, quickest first; the rest follow by distance.
      return list
        .map((c) => ({ c, km: distanceKm(from, c) as number | null, commute: commutes[c.id] }))
        .sort((a, b) => {
          const ma = minutesOf(a.commute), mb = minutesOf(b.commute);
          if (ma != null && mb != null) return ma - mb || a.km! - b.km!;
          if (ma != null) return -1;
          if (mb != null) return 1;
          return a.km! - b.km!;
        });
    }
    return list
      .map((c) => ({ c, km: null as number | null, commute: undefined as CommuteState | undefined }))
      .sort((a, b) => (shortName(a.c) ?? a.c.name).localeCompare(shortName(b.c) ?? b.c.name));
  }, [matches, from, commutes]);

  const visible = matches;
  const visibleIds = useMemo(() => new Set(visible.map((c) => c.id)), [visible]);
  const mapSites = useMemo(
    () => (showSites ? sites.filter((s) => visibleIds.has(s.companyId) && s.type !== "Data centre") : []),
    [showSites, sites, visibleIds],
  );

  // Commute times: fetched for the nearest employers on the list, and for whichever one is open.
  const loadCommutes = useCallback(async (list: Company[]) => {
    const start = fromRef.current;
    if (!start || list.length === 0) return;
    setCommutes((m) => ({ ...m, ...Object.fromEntries(list.map((c) => [c.id, "loading" as const])) }));
    let next: Record<string, CommuteState>;
    try {
      const to = list.map((c) => `${c.lat},${c.lng}`).join(";");
      const res = await fetch(`/api/onemap/commute?from=${start.lat},${start.lng}&to=${to}`);
      if (!res.ok) throw new Error();
      const { results } = (await res.json()) as { results: (Commute | null)[] };
      next = Object.fromEntries(list.map((c, i) => [c.id, results[i]]));
    } catch {
      next = Object.fromEntries(list.map((c) => [c.id, "error" as const]));
    }
    if (fromRef.current === start) setCommutes((m) => ({ ...m, ...next })); // ignore answers for an old start point
  }, []);

  useEffect(() => {
    fromRef.current = from;
    setCommutes({});
  }, [from]);

  useEffect(() => {
    if (!from) return;
    const missing = [...visible]
      .sort((a, b) => distanceKm(from, a) - distanceKm(from, b))
      .slice(0, COMMUTE_FOR)
      .filter((c) => commutes[c.id] === undefined);
    if (missing.length) loadCommutes(missing);
  }, [from, visible, commutes, loadCommutes]);

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setShownId(id);
  }, []);

  // Open a shared link: every filter, the commute postcode and the open employer live in the address.
  useEffect(() => {
    if (loaded.current) return; // React may run this twice while developing; the address is only read once
    const p = new URLSearchParams(window.location.search);
    const v = (k: string) => p.get(k) ?? "";
    setQ(v("q"));
    setOrigin(TYPES[v("type")] ?? "all");
    if (categories.includes(v("ind"))) setCat(v("ind"));
    if (areas.includes(v("area"))) setArea(v("area"));
    if (LINES.some((l) => l.code === v("line"))) setLine(v("line") as LineCode);
    setShowSites(p.get("sites") === "1");
    const c = v("c");
    if (byId.has(c)) select(c);
    const list = v("list").split(",").filter((id) => byId.has(id));
    if (list.length) setShared(list);
    else setSavedOnly(p.get("saved") === "1");
    try {
      const mine = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
      if (Array.isArray(mine)) setSaved(mine.filter((id) => byId.has(id)));
    } catch {}
    loaded.current = true;
    if (/^\d{6}$/.test(v("from"))) lookupFrom(v("from"));
    // Runs once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the address in step with what's on screen, so it can be shared or bookmarked.
  useEffect(() => {
    if (!loaded.current) return;
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (origin !== "all") p.set("type", origin.toLowerCase());
    if (cat) p.set("ind", cat);
    if (area) p.set("area", area);
    if (line) p.set("line", line);
    if (from?.postcode) p.set("from", from.postcode);
    if (showSites) p.set("sites", "1");
    if (shared) p.set("list", shared.join(","));
    else if (savedOnly) p.set("saved", "1");
    if (selectedId) p.set("c", selectedId);
    const qs = p.toString().replace(/%2C/g, ",");
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [q, origin, cat, area, line, from, showSites, shared, savedOnly, selectedId]);

  useEffect(() => {
    if (loaded.current) localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
  }, [saved]);

  const toggleSaved = (id: string) => setSaved((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  async function share() {
    const url = new URL(window.location.href);
    // "Saved" only means something in this browser, so the link carries the list itself.
    if (savedOnly && !shared) {
      url.searchParams.delete("saved");
      url.searchParams.set("list", saved.join(","));
    }
    const link = url.toString().replace(/%2C/g, ",");
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: "JobsMap", url: link }); } catch {}
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", link);
    }
  }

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
    lookupFrom(fromQ.trim());
  }

  async function lookupFrom(query: string) {
    if (!query) return;
    setFromQ(query);
    setFromState({ busy: true, error: "" });
    try {
      const res = await fetch(`/api/onemap/search?q=${encodeURIComponent(query)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Search failed.");
      const hit = json.results?.[0];
      if (!hit) throw new Error("No match. Try a 6-digit postcode.");
      setFrom({ lat: hit.lat, lng: hit.lng, label: hit.building || hit.address, postcode: hit.postcode });
      setFromState({ busy: false, error: "" });
    } catch (err) {
      setFromState({ busy: false, error: err instanceof Error ? err.message : "Search failed." });
    }
  }

  function reset() {
    setQ(""); setOrigin("all"); setCat(""); setArea(""); setLine(""); setShowSites(false);
    setFrom(null); setFromQ(""); setFromState({ busy: false, error: "" });
    setSavedOnly(false); setShared(null);
    select(null);
  }

  useEffect(() => {
    if (filtersOpen) sheet.current?.focus();
  }, [filtersOpen]);

  const shown = shownId ? byId.get(shownId) : undefined;
  const shownSites = shown ? sites.filter((s) => s.companyId === shown.id) : [];

  useEffect(() => {
    if (from && shown && commutes[shown.id] === undefined) loadCommutes([shown]);
  }, [from, shown, commutes, loadCommutes]);
  const filtered = q || origin !== "all" || cat || area || line || from || savedOnly || shared;
  const activeFilters = [origin !== "all", cat, area, line, from, showSites].filter(Boolean).length;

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
  const lineSel = (
    <select className="fsel" value={line} onChange={(e) => setLine(e.target.value as LineCode | "")} aria-label="MRT line">
      <option value="">All MRT lines</option>
      {LINES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
    </select>
  );
  const fromForm = (
    <form className="from" onSubmit={findFrom}>
      <Icon name="pin" />
      {from ? (
        <span className="fromChip">
          <span className="fcl">Commute from </span><strong title={from.label}>{from.label}</strong>
          <button type="button" aria-label="Clear distance" onClick={() => { setFrom(null); setFromQ(""); }}><Icon name="close" size={18} /></button>
        </span>
      ) : (
        <>
          <input value={fromQ} onChange={(e) => setFromQ(e.target.value)} placeholder="Your postcode or address" aria-label="Distance from postcode or address" inputMode="search" />
          <button type="submit" className="btn" disabled={fromState.busy || !fromQ.trim()}>{fromState.busy ? "Finding…" : "Sort by commute"}</button>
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
        <div className="dk">{lineSel}</div>
        <div className="dk">{sitesChk}</div>
        <span className="count" aria-live="polite">{results.length} of {companies.length} employers</span>
        {shared ? (
          <span className="shl">
            <Icon name="starFill" size={16} />
            Shared list
            <button type="button" className="link" onClick={() => { setSaved((s) => [...new Set([...s, ...shared])]); setShared(null); setSavedOnly(true); }}>
              Save all
            </button>
            <button type="button" className="shx" onClick={() => setShared(null)} aria-label="Close shared list"><Icon name="close" size={16} /></button>
          </span>
        ) : (
          <button type="button" className="tgl" aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}>
            <Icon name={savedOnly ? "starFill" : "star"} size={18} />
            Saved{saved.length > 0 && ` (${saved.length})`}
          </button>
        )}
        <button type="button" className="tgl" onClick={share} disabled={savedOnly && !shared && saved.length === 0}>
          <Icon name="share" size={18} />
          {copied ? "Link copied" : "Share"}
        </button>
        {filtered && <button type="button" className="link" onClick={reset}>Clear all</button>}
      </div>

      <main className="main">
        <MapView companies={visible} sites={mapSites} selectedId={selectedId} from={from} fitKey={[area, line, shared ? "shared" : savedOnly ? "saved" : ""].filter(Boolean).join("|")} onSelect={select} />
        <aside className="side" aria-label="Employers">
          {results.length === 0 ? (
            savedOnly && !shared && saved.length === 0 ? (
              <p className="empty">No saved employers yet. Tap the star next to any employer to save it here.</p>
            ) : (
              <p className="empty">No employers match. <button type="button" className="link" onClick={reset}>Clear filters</button></p>
            )
          ) : (
            <ul className="list">
              {results.map(({ c, km, commute }) => (
                <li key={c.id}>
                  <button type="button" className={`row${c.id === selectedId ? " sel" : ""}`} onClick={() => select(c.id)} aria-current={c.id === selectedId}>
                    <Logo c={c} />
                    <span>
                      <strong>{shortName(c) ?? c.name}</strong>
                      <span className="s">{shortName(c) ? longName(c) : `${c.category} · ${c.building}`}</span>
                    </span>
                    {km != null ? (
                      minutesOf(commute) != null ? (
                        <span className="km">{minutesOf(commute)} min<small>{formatKm(km)}</small></span>
                      ) : commute === "loading" ? (
                        <span className="km"><span className="pend" aria-label="Working out commute" /><small>{formatKm(km)}</small></span>
                      ) : (
                        <span className="km">{formatKm(km)}</span>
                      )
                    ) : (
                      c.rankings && <span className="rk" title={c.rankings}>{rankBadge(c.rankings)}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`star${savedSet.has(c.id) ? " on" : ""}`}
                    onClick={() => toggleSaved(c.id)}
                    aria-pressed={savedSet.has(c.id)}
                    aria-label={`Save ${c.name}`}
                  >
                    <Icon name={savedSet.has(c.id) ? "starFill" : "star"} />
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
                  <button type="button" className={`g sv${savedSet.has(shown.id) ? " on" : ""}`} onClick={() => toggleSaved(shown.id)} aria-pressed={savedSet.has(shown.id)}>
                    <Icon name={savedSet.has(shown.id) ? "starFill" : "star"} size={18} />
                    {savedSet.has(shown.id) ? "Saved" : "Save"}
                  </button>
                </div>
                <dl className="dl">
                  <dt>Building</dt><dd>{shown.building}</dd>
                  <dt>Address</dt>
                  <dd>
                    {shown.address}{shown.postcode && `, Singapore ${shown.postcode}`}{" "}
                    {shown.addressStatus === "Check" && <span className="pill ck">To confirm</span>}
                  </dd>
                  {shown.mrt && <><dt>Nearest MRT</dt><dd>{stationName(shown.mrt)} <StationChips mrt={shown.mrt} /></dd></>}
                  <dt>Area</dt><dd>{shown.area}</dd>
                  {shown.staff && <><dt>Staff in SG</dt><dd>{shown.staff}</dd></>}
                  {shown.rankings && <><dt>2026 rankings</dt><dd>{shown.rankings}</dd></>}
                </dl>
                {from && (
                  <section className="cbox" aria-label="Commute">
                    <h3>Commute from {from.postcode || from.label}</h3>
                    <div className="cm">
                      {(() => {
                        const cm = commutes[shown.id];
                        const km = formatKm(distanceKm(from, shown));
                        if (cm && typeof cm === "object")
                          return (
                            <>
                              <b>{cm.minutes} min</b> by public transport · {km}
                              <Legs commute={cm} />
                              <small>From {from.label}, leaving 8:30am on a weekday</small>
                            </>
                          );
                        if (cm === "loading" || cm === undefined) return <>Working out commute… · {km}</>;
                        if (cm === null) return <>No public transport route found · {km} from {from.label}</>;
                        return <>Commute time unavailable right now · {km} from {from.label}</>;
                      })()}
                    </div>
                  </section>
                )}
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
          <div className="ff"><span>MRT line</span>{lineSel}</div>
          <div className="ff"><span>Commute from</span>{fromForm}</div>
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
        Addresses come from company sites, filings and the Singapore Government Directory; rows marked &ldquo;To confirm&rdquo; are still being checked. Not affiliated with any organisation listed. Updated {UPDATED}.
      </footer>
    </div>
  );
}
