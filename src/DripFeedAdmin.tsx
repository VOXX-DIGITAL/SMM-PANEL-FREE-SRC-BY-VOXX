import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, ChevronDown, CircleAlert, Clock3, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { db, hasUsableQuantityRange, money, quantityRangeLabel, sortCatalogueItems, type CatalogueSort, type Catalogue, type Service } from "./catalogue";
import { PlatformLogo } from "./PlatformLogo";
import { PaceAdmin } from "./Pacing";

type ScheduleRule = {
  service_id: number;
  min_minutes: number;
  max_minutes: number;
  max_runs: number;
  fee_inr: number;
  evidence: string;
};
type Policy = {
  service_id: number;
  enabled: boolean;
  slow_hourly: number;
  medium_hourly: number;
  batch_min: number;
  batch_max: number;
  target_gap: number;
  qty_variation: number;
  time_variation: number;
  max_duration: number;
  hourly_fee: number;
  fast_pace_fee: number;
  provider_capacity: number | null;
};
type Quote = { duration: number; quantity: number; pace: string; batches: { offset: number; quantity: number; amount: number }[] };
const platforms = ["All", "Instagram", "YouTube", "TikTok", "Facebook", "Twitter/X", "Spotify", "Telegram", "Other"];

function platformFor(service: Service) {
  const text = `${service.category} ${service.name}`.toLowerCase();
  return ["Instagram", "YouTube", "TikTok", "Facebook", "Twitter/X", "Spotify", "Telegram"].find((name) =>
    text.includes(name.toLowerCase()) || (name === "Twitter/X" && /\btwitter\b|\bx\//.test(text)),
  ) ?? "Other";
}

function platformSlug(name: string) {
  return name === "Twitter/X" ? "twitter" : name.toLowerCase();
}

export function DripFeedAdmin() {
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState("All");
  const [shown, setShown] = useState(12);
  const [priceSort, setPriceSort] = useState<CatalogueSort>("default");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  const [paceFocusId, setPaceFocusId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      db!.rpc("voxx_catalogue", { manage: true }),
      db!.from("voxx_schedule_rules").select("service_id,min_minutes,max_minutes,max_runs,fee_inr,evidence"),
      db!.from("voxx_pacing").select("*"),
    ]).then(([catalogue, schedule, pacing]) => {
      if (!active) return;
      if (catalogue.error || schedule.error || pacing.error) {
        setError(catalogue.error?.message ?? schedule.error?.message ?? pacing.error?.message ?? "Could not load Drip Feed settings.");
        setServices([]);
      } else {
        const items = ((catalogue.data as Catalogue | null)?.items ?? []).filter((service) => service.type === "Default");
        setServices(items);
        setRules((schedule.data ?? []) as ScheduleRule[]);
        setPolicies((pacing.data ?? []) as Policy[]);
        setSelected((current) => current ?? items[0]?.id ?? null);
        setError("");
      }
      setLoading(false);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError((reason as Error).message || "Could not load Drip Feed settings.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [revision]);

  const ruleById = useMemo(() => new Map(rules.map((rule) => [rule.service_id, rule])), [rules]);
  const policyById = useMemo(() => new Map(policies.map((policy) => [policy.service_id, policy])), [policies]);
  const selectedService = services.find((service) => service.id === selected) ?? null;
  const filtered = services.filter((service) =>
    (platform === "All" || platformFor(service) === platform) &&
    [service.name, service.category, String(service.id)].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const sortedServices = sortCatalogueItems(filtered, priceSort);
  const activeCount = rules.filter((rule) => policyById.get(rule.service_id)?.enabled).length;
  const applied = rules.map((rule) => services.find((service) => service.id === rule.service_id)).filter((service): service is Service => !!service);

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService || saving) return;
    const form = new FormData(event.currentTarget);
    const values = {
      service_id: selectedService.id,
      min_minutes: Number(form.get("min_minutes")),
      max_minutes: Number(form.get("max_minutes")),
      max_runs: Number(form.get("max_runs")),
      fee_inr: Number(form.get("fee_inr")),
      evidence: String(form.get("evidence") ?? "").trim(),
    };
    if (values.max_minutes < values.min_minutes) {
      setError("The longest interval must be at least the shortest interval.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    const result = await db!.from("voxx_schedule_rules").upsert(values).select().single();
    if (result.error) setError(result.error.message);
    else {
      setMessage(`${selectedService.name} is now enabled for Drip Feed setup. Review its timing and batch controls below.`);
      reload((value) => value + 1);
    }
    setSaving(false);
  }

  async function removeRule(service: Service) {
    const result = await db!.from("voxx_schedule_rules").delete().eq("service_id", service.id);
    if (result.error) setError(result.error.message);
    else {
      setMessage(`${service.name} was removed from customer Drip Feed.`);
      reload((value) => value + 1);
    }
  }

  async function reusePacing(target: Service, sourceId: number) {
    const source = policyById.get(sourceId);
    const targetPolicy = policyById.get(target.id);
    if (!source || !hasUsableQuantityRange(target)) { setError("A saved source and valid provider quantity limits are required."); return; }
    const clamp = (value: number) => Math.max(target.min, Math.min(target.max, value));
    const batchMin = clamp(source.batch_min);
    const batchMax = Math.max(batchMin, clamp(source.batch_max));
    setSaving(true); setError(""); setMessage("");
    const result = await db!.from("voxx_pacing").upsert({
      service_id: target.id,
      enabled: targetPolicy?.enabled ?? false,
      slow_hourly: source.slow_hourly,
      medium_hourly: source.medium_hourly,
      target_gap: source.target_gap,
      batch_min: batchMin,
      batch_max: batchMax,
      qty_variation: source.qty_variation,
      time_variation: source.time_variation,
      max_duration: source.max_duration,
      hourly_fee: targetPolicy?.hourly_fee ?? source.hourly_fee,
      fast_pace_fee: targetPolicy?.fast_pace_fee ?? source.fast_pace_fee,
      provider_capacity: targetPolicy?.provider_capacity ?? null,
    });
    if (result.error) setError(result.error.message);
    else { setMessage(`Pacing settings copied to ${target.name}. Batch quantities were fitted to its ${quantityRangeLabel(target)} provider range. Enable the service separately if needed.`); reload((value) => value + 1); }
    setSaving(false);
  }

  async function saveBulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !bulkSelected.size) return;
    const form = new FormData(event.currentTarget);
    const min = Number(form.get("bulk_min_minutes"));
    const max = Number(form.get("bulk_max_minutes"));
    const runs = Number(form.get("bulk_max_runs"));
    const fee = Number(form.get("bulk_fee_inr"));
    const evidence = String(form.get("bulk_evidence") ?? "").trim();
    if (max < min) { setError("The longest interval must be at least the shortest interval."); return; }
    if (evidence.length < 20) { setError("Add a provider approval reference of at least 20 characters before enabling services."); return; }
    setSaving(true); setError(""); setMessage("");
    const rows = [...bulkSelected].map((service_id) => ({ service_id, min_minutes: min, max_minutes: max, max_runs: runs, fee_inr: fee, evidence }));
    const result = await db!.from("voxx_schedule_rules").upsert(rows, { onConflict: "service_id" });
    if (result.error) setError(result.error.message);
    else {
      setMessage(`${rows.length} services added to Drip Feed with the shared limits. Review each service’s timing and variation below before customers place a schedule.`);
      setBulkSelected(new Set()); setBulkMode(false); reload((value) => value + 1);
    }
    setSaving(false);
  }

  return <div className="drip-admin">
    <section className="drip-admin-intro">
      <div>
        <span className="drip-admin-kicker">DELIVERY CONTROL</span>
        <h2>Drip Feed settings</h2>
        <p>Choose a live catalogue service, set safe delivery limits, then tune the timing and batch pattern. Only services with an enabled policy appear in the customer Drip Feed catalogue.</p>
      </div>
      <div className="drip-admin-stats" aria-label="Drip Feed status">
        <div><strong>{services.length.toLocaleString()}</strong><span>catalogue services</span></div>
        <div><strong>{rules.length}</strong><span>selected services</span></div>
        <div><strong>{activeCount}</strong><span>enabled for customers</span></div>
      </div>
    </section>
    <aside className="drip-dispatch-policy"><strong>How same-link delivery works</strong><span>VOXX sends one order at a time for the same service and target. If an order is still active, the next waits; after completion it sends when its planned gap is due, or immediately if that time has already passed. A provider-confirmed cancellation releases the next order immediately.</span></aside>

    {error && <p className="drip-admin-alert" role="alert"><CircleAlert size={17} />{error}</p>}
    {message && <p className="drip-admin-success" role="status"><Check size={17} />{message}</p>}

    <section className="drip-admin-section" aria-labelledby="drip-catalogue-title">
      <div className="drip-section-heading"><div><span>01 · SELECT A SERVICE</span><h3 id="drip-catalogue-title">Live service catalogue</h3></div><small>{sortedServices.length.toLocaleString()} results</small></div>
      <div className="drip-catalogue-tools">
        <label className="drip-search"><Search size={17} /><input value={query} onChange={(event) => { setQuery(event.target.value); setShown(12); }} placeholder="Search service name, platform or ID" aria-label="Search live services" /></label>
        <label className="drip-price-sort">Sort by price<select value={priceSort} onChange={(event) => { setPriceSort(event.target.value as CatalogueSort); setShown(12); }}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label>
        <div className="drip-platform-filters" aria-label="Filter by platform">{platforms.map((name) => <button key={name} type="button" className={platform === name ? "selected" : ""} onClick={() => { setPlatform(name); setShown(12); }}>{name !== "All" && <PlatformLogo name={platformSlug(name)} />}{name}</button>)}</div>
      </div>
      <div className="drip-bulk-toolbar"><div><strong>Bulk add services</strong><span>Select multiple catalogue entries and apply the same interval, run limit and fee.</span></div><button type="button" className={bulkMode ? "selected" : ""} onClick={() => { setBulkMode((value) => !value); setBulkSelected(new Set()); }}>{bulkMode ? "Exit bulk selection" : "Select services"}</button>{bulkMode && <span className="drip-bulk-count">{bulkSelected.size} selected</span>}</div>
      {bulkMode && <form className="drip-bulk-form" onSubmit={(event) => void saveBulk(event)}>
        <label>Shortest gap · minutes<input name="bulk_min_minutes" type="number" min="1" defaultValue="15" required /></label>
        <label>Longest gap · minutes<input name="bulk_max_minutes" type="number" min="1" defaultValue="65" required /></label>
        <label>Maximum runs<input name="bulk_max_runs" type="number" min="2" max="240" defaultValue="100" required /></label>
        <label>One-time fee · INR<input name="bulk_fee_inr" type="number" min="0" step=".01" defaultValue="0" required /></label>
        <label className="drip-bulk-evidence">Provider approval reference <small>At least 20 characters</small><input name="bulk_evidence" minLength={20} required placeholder="Verified provider policy or approval reference" /></label>
        <button className="drip-primary-button" disabled={saving || !bulkSelected.size}>{saving ? "Adding services…" : `Add ${bulkSelected.size || "selected"} services`}</button>
      </form>}
      {loading ? <p className="drip-loading">Loading live service catalogue…</p> : !sortedServices.length ? <p className="drip-loading">No matching services. Try another search or platform.</p> : <div className="drip-service-grid">
        {sortedServices.slice(0, shown).map((service) => {
          const isSelected = bulkMode ? bulkSelected.has(service.id) : selected === service.id;
          const rule = ruleById.get(service.id);
          const enabled = !!rule && !!policyById.get(service.id)?.enabled;
          return <button type="button" key={service.id} className={`drip-service-card platform-service-${platformSlug(platformFor(service))}${isSelected ? " is-selected" : ""}`} aria-pressed={isSelected} onClick={() => bulkMode ? setBulkSelected((current) => { const next = new Set(current); next.has(service.id) ? next.delete(service.id) : next.add(service.id); return next; }) : setSelected(service.id)}>
            <span className="drip-service-logo"><PlatformLogo name={platformSlug(platformFor(service))} /></span>
            <span className="drip-service-copy"><small>{service.category} · ID {service.id}</small><strong>{service.name}</strong><span>{hasUsableQuantityRange(service) ? `${quantityRangeLabel(service)} units` : "Quantity limits unavailable"} · {money(service.price)} / 1,000</span></span>
            <span className={`drip-service-state${enabled ? " enabled" : rule ? " paused" : ""}`}>{enabled ? "Enabled" : rule ? "Paused" : "Not selected"}</span>
          </button>;
        })}
      </div>}
      {sortedServices.length > shown && <button type="button" className="drip-more" onClick={() => setShown((value) => value + 12)}>Show 12 more services <ChevronDown size={16} /></button>}
    </section>

    {selectedService && <section className="drip-admin-section drip-editor" aria-labelledby="drip-editor-title">
      <div className="drip-section-heading"><div><span>02 · SET SERVICE LIMITS</span><h3 id="drip-editor-title">Selected service details</h3></div><small>{ruleById.has(selectedService.id) ? "Currently applied" : "New Drip Feed service"}</small></div>
      <div className="drip-selected-service"><span className="drip-service-logo large"><PlatformLogo name={platformSlug(platformFor(selectedService))} /></span><div><small>{selectedService.category} · Service ID {selectedService.id}</small><h4>{selectedService.name}</h4><p>{hasUsableQuantityRange(selectedService) ? `${quantityRangeLabel(selectedService)} units per run` : "Provider quantity limits unavailable"} · {money(selectedService.price)} per 1,000</p></div></div>
      {policyById.get(selectedService.id) && <button type="button" className="drip-open-pacing" onClick={() => { setPaceFocusId(selectedService.id); const card = document.getElementById(`drip-pacing-${selectedService.id}`); card?.scrollIntoView({ behavior: "smooth", block: "center" }); requestAnimationFrame(() => { const controls = card?.querySelector("details"); if (controls) controls.open = true; }); }}>Open this service’s pace settings</button>}
      <form key={`${selectedService.id}-${revision}`} className="drip-limits-form" onSubmit={saveRule}>
        <label>Shortest time between runs <span>minutes</span><input name="min_minutes" required type="number" min="1" defaultValue={ruleById.get(selectedService.id)?.min_minutes ?? 15} /></label>
        <label>Longest time between runs <span>minutes</span><input name="max_minutes" required type="number" min="1" defaultValue={ruleById.get(selectedService.id)?.max_minutes ?? 65} /></label>
        <label>Maximum runs per schedule<input name="max_runs" required type="number" min="2" max="240" defaultValue={ruleById.get(selectedService.id)?.max_runs ?? 100} /></label>
        <label>One-time schedule fee <span>INR</span><input name="fee_inr" required type="number" min="0" step=".01" defaultValue={ruleById.get(selectedService.id)?.fee_inr ?? 0} /></label>
        <label className="drip-reference">Provider confirmation reference <span>Use the provider’s real approval or policy reference. It must be at least 20 characters.</span><input name="evidence" required minLength={20} defaultValue={ruleById.get(selectedService.id)?.evidence ?? ""} placeholder="Paste verified provider reference" /></label>
        <div className="drip-limit-note"><Clock3 size={17} /><span>Suggested starting values are prefilled. Confirm repeated orders are allowed by the provider before enabling this service.</span></div>
        <button className="drip-primary-button" disabled={saving}>{saving ? "Saving limits…" : ruleById.has(selectedService.id) ? "Update service limits" : "Add service to Drip Feed"}</button>
      </form>
    </section>}

    <section className="drip-admin-section drip-applied" aria-labelledby="drip-applied-title">
      <div className="drip-section-heading"><div><span>03 · CUSTOMER AVAILABILITY</span><h3 id="drip-applied-title">Applied Drip Feed services</h3></div><small>{applied.length} selected</small></div>
      <p className="drip-applied-intro">This list is separate from the catalogue above. Only enabled services are offered to customers. Open a service to adjust its speed presets and batch variation.</p>
      {!applied.length ? <div className="drip-empty"><SlidersHorizontal size={20} /><strong>No services selected yet</strong><span>Choose a service above, set its limits, and save it to start configuring Drip Feed.</span></div> : <div className="drip-applied-grid">{applied.map((service) => {
        const rule = ruleById.get(service.id)!;
        const policy = policyById.get(service.id);
        return <article className="drip-applied-card" id={`drip-pacing-${service.id}`} key={service.id}>
          <header><span className="drip-service-logo"><PlatformLogo name={platformSlug(platformFor(service))} /></span><div><small>{service.category} · ID {service.id}</small><h4>{service.name}</h4></div><span className={`drip-service-state${policy?.enabled ? " enabled" : " paused"}`}>{policy?.enabled ? "Customer enabled" : "Paused"}</span></header>
          <div className="drip-applied-facts"><span><small>Provider allows per order</small><b>{quantityRangeLabel(service)} units</b></span><span><small>Allowed gap</small><b>{rule.min_minutes}–{rule.max_minutes} min</b></span><span><small>Max runs</small><b>{rule.max_runs}</b></span><span><small>Schedule fee</small><b>{money(Number(rule.fee_inr))}</b></span><span><small>Rate</small><b>{money(service.price)} / 1,000</b></span></div>
          <div className="drip-policy-summary">{policy ? <><span>Smallest batch order {Math.max(service.min, policy.batch_min).toLocaleString()}</span><span>Largest batch order {Math.min(service.max, policy.batch_max).toLocaleString()}</span><span>Slow target {policy.slow_hourly.toLocaleString()} units / hr</span><span>Fastest target {policy.medium_hourly.toLocaleString()} units / hr</span><span>Batch size changes up to {policy.qty_variation}%</span><span>Timing changes up to {policy.time_variation}%</span></> : <span>Timing policy is being created…</span>}</div>
          {policy && <PacingReuse target={service} sources={applied.filter((candidate) => candidate.id !== service.id && policyById.has(candidate.id))} onCopy={(sourceId) => void reusePacing(service, sourceId)} busy={saving} />}
          {policy && <DripQuotePreview service={service} rule={rule} policy={policy} />}
          <div className="drip-applied-actions" id={`drip-pacing-${service.id}`}><PaceAdmin service={service.id} providerMin={service.min} providerMax={service.max} open={paceFocusId === service.id} /><button type="button" className="drip-remove-button" onClick={() => void removeRule(service)}>Remove from customer Drip Feed</button></div>
        </article>;
      })}</div>}
    </section>
    <section className="drip-admin-footnote"><Sparkles size={17} /><p>Slow, Balanced and Fast are presets, not delivery promises. VOXX still applies provider capacity and recent completion limits. The graph preview is generated by the live VOXX quote function using a new pattern each time.</p></section>
  </div>;
}

function PacingReuse({ target, sources, onCopy, busy }: { target: Service; sources: Service[]; onCopy: (serviceId: number) => void; busy: boolean }) {
  const [sourceId, setSourceId] = useState("");
  useEffect(() => { setSourceId(""); }, [target.id]);
  if (!sources.length) return <p className="drip-pacing-reuse-note">Save Drip Feed settings for another service first; you can reuse its speed, timing and variation here.</p>;
  return <form className="drip-pacing-reuse" onSubmit={(event) => { event.preventDefault(); if (sourceId) onCopy(Number(sourceId)); }}>
    <div><strong>Reuse saved settings</strong><span>Copy speed, timing and variation from another saved service. Batch quantities are adjusted to this service’s provider limits. Fees and customer availability stay as they are.</span></div>
    <label>Copy settings from<select required value={sourceId} onChange={(event) => setSourceId(event.target.value)}><option value="">Choose a saved service</option>{sources.map((service) => <option key={service.id} value={service.id}>{service.category} · {service.name} · ID {service.id}</option>)}</select></label>
    <button type="submit" disabled={busy || !sourceId}>{busy ? "Copying…" : "Copy settings to this service"}</button>
  </form>;
}

function DripQuotePreview({ service, rule, policy }: { service: Service; rule: ScheduleRule; policy: Policy }) {
  const batchMin = Math.max(service.min, policy.batch_min);
  const batchMax = Math.min(service.max, policy.batch_max);
  const limitsReady = batchMin <= batchMax;
  const minimum = limitsReady ? Math.max(2, batchMin * 2) : 2;
  const maximum = limitsReady ? Math.max(minimum, Math.min(Number.MAX_SAFE_INTEGER, batchMax * rule.max_runs)) : minimum;
  const [units, setUnits] = useState(String(Math.min(maximum, Math.max(minimum, policy.batch_min * 8))));
  const [pace, setPace] = useState("medium");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function previewPattern() {
    setBusy(true);
    setError("");
    setQuote(null);
    const result = await db!.rpc("voxx_paced_quote_editable", {
      service_number: service.id,
      total_units: Number(units),
      pace,
      requested_minutes: null,
      seed: crypto.randomUUID(),
      quantity_variation: policy.qty_variation,
      time_variation: policy.time_variation,
    });
    if (result.error) setError(result.error.message);
    else setQuote(result.data as Quote);
    setBusy(false);
  }

  const cumulative = quote?.batches.reduce<number[]>((values, batch, index) => [
    ...values,
    (values[index - 1] ?? 0) + batch.quantity,
  ], []) ?? [];
  const points = quote?.batches.map((batch, index) => {
    const x = 30 + (quote.duration ? batch.offset / quote.duration : 0) * 580;
    const y = 176 - ((cumulative[index] ?? 0) / Math.max(1, quote.quantity)) * 144;
    return { x, y, batch, total: cumulative[index] ?? 0 };
  }) ?? [];
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const area = points.length ? `M${points[0].x},176 L${line} L${points[points.length - 1].x},176 Z` : "";

  return <details className="drip-live-graph">
    <summary>Preview randomized batch orders</summary>
    <p>Each batch is one provider order. VOXX splits the total into random amounts between the allowed per-order limits below. The total must fit whole orders inside the range.</p>
    <div className="drip-batch-rule"><span>Provider allows <b>{service.min.toLocaleString()}–{service.max.toLocaleString()}</b> units per order</span><span>This Drip Feed uses <b>{limitsReady ? `${batchMin.toLocaleString()}–${batchMax.toLocaleString()}` : "no valid range"}</b> per batch</span></div>
    {!limitsReady && <p className="drip-admin-alert" role="alert"><CircleAlert size={16} />The saved batch range does not overlap the provider’s current limits. Update the batch settings to enable preview.</p>}
    <div className="drip-graph-controls">
      <label>Total quantity to test<input type="number" min={minimum} max={maximum} step="1" value={units} onChange={(event) => setUnits(event.target.value)} /></label>
      <label>Preset<select value={pace} onChange={(event) => setPace(event.target.value)}><option value="slow">Slow &amp; safe</option><option value="medium">Balanced</option><option value="fast">Fast</option></select></label>
      <button type="button" className="drip-primary-button" disabled={busy || !limitsReady || !policy.enabled || Number(units) < minimum || Number(units) > maximum} onClick={() => void previewPattern()}>{busy ? "Building preview…" : quote ? "Try another random pattern" : "Preview batch plan"}</button>
    </div>
    {error && <p className="drip-admin-alert" role="alert"><CircleAlert size={16} />{error}</p>}
    {quote && <div className="drip-graph-result">
      <div className="drip-graph-meta"><span><b>{quote.batches.length}</b> delivery runs</span><span><b>{quote.duration}</b> total minutes</span><span><b>{quote.quantity.toLocaleString()}</b> total units</span></div>
      <svg viewBox="0 0 640 215" role="img" aria-label={`Live Drip Feed graph with ${quote.batches.length} delivery batches over ${quote.duration} minutes`}>
        {[32, 104, 176].map((y) => <line key={y} className="drip-graph-gridline" x1="30" x2="610" y1={y} y2={y} />)}
        <path className="drip-graph-area" d={area} />
        <polyline className="drip-graph-line" points={line} />
        {points.map(({ x, y, batch, total }, index) => <g key={`${batch.offset}-${index}`}>
          <line className="drip-graph-marker" x1={x} x2={x} y1={y} y2="176" />
          <circle className="drip-graph-dot" cx={x} cy={y} r="4.5"><title>{`Run ${index + 1}: +${batch.quantity} units at ${batch.offset} minutes; ${total} cumulative`}</title></circle>
        </g>)}
      </svg>
      <div className="drip-graph-ends"><span>ORDER PLACED · 0 min</span><span>FINISH · {quote.duration} min</span></div>
      <ol className="drip-graph-run-list">{quote.batches.slice(0, 6).map((batch, index) => <li key={`${batch.offset}-${index}`}><span>RUN {String(index + 1).padStart(2, "0")}</span><time>{batch.offset === 0 ? "Order placed" : `+${batch.offset} min`}</time><b>+{batch.quantity.toLocaleString()}</b></li>)}</ol>
    </div>}
  </details>;
}
