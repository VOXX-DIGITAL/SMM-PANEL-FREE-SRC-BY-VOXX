import { useEffect, useState } from "react";
import { db, hasUsableQuantityRange, money, sortCatalogueItems, type CatalogueSort, type Catalogue } from "./catalogue";
import { AdminBundleScheduler } from "./AdminBundleScheduler";
import { PlatformLogo } from "./PlatformLogo";

type Component = { service_id: number; quantity: number };
type Bundle = { id: string; name: string; platform: string; components: Component[] };
type PacingPolicy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number };
type Booking = {
  id: string;
  name: string;
  start_at: string;
  components: { id: string; name: string; state: string }[];
};
type Quote = {
  pace: string;
  minutes: number | null;
  total: number;
  duration: number;
  parts: {
    service_id: number;
    name: string;
    quantity: number;
    plan: { fastFee?: number; batches: { offset: number; quantity: number }[] };
  }[];
};

function platformLabel(value: string) {
  return value === "twitter" ? "Twitter/X" : value === "all" ? "All platforms" : value.split(/\s+/).map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}
function platformSlug(value: string) {
  if (value === "twitter" || value === "twitter/x") return "twitter";
  if (value === "website traffic" || value === "website") return "website";
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
function servicePlatform(service: Catalogue["items"][number]) {
  const text = `${service.category} ${service.name}`.toLowerCase();
  return ["instagram", "youtube", "tiktok", "facebook", "twitter", "spotify", "telegram", "twitch", "discord", "whatsapp", "linkedin", "threads", "soundcloud", "website traffic"]
    .find((name) => text.includes(name) || (name === "twitter" && /\bx\//.test(text))) ?? "other";
}

export function Bundles({ manage, user }: { manage: boolean; user?: string }) {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [pacingPolicies, setPacingPolicies] = useState<PacingPolicy[]>([]);
  const [platform, setPlatform] = useState("all");
  const [priceSort, setPriceSort] = useState<CatalogueSort>("default");
  const [serviceQuery, setServiceQuery] = useState("");
  const [serviceCategory, setServiceCategory] = useState("");
  const [shownServices, setShownServices] = useState(24);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [parts, setParts] = useState<Component[]>([]);
  const [bundleName, setBundleName] = useState("");
  const [editing, setEditing] = useState<Bundle | null>(null);
  const [expandedBundleId, setExpandedBundleId] = useState<string | null>(null);
  const [choice, setChoice] = useState("");
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [pace, setPace] = useState("slow");
  const [seed, setSeed] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [booking, setBooking] = useState("");
  const [history, setHistory] = useState<Booking[]>([]);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    if (!db || !user) return;
    let active = true;
    db.from("voxx_bundles").select("*").order("name").then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(error.message);
      else setBundles(data ?? []);
    });
    if (manage) {
      db.rpc("voxx_catalogue", { manage: true }).then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else setCatalogue(data as Catalogue);
      });
      db.from("voxx_pacing").select("service_id,enabled,batch_min,batch_max").then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else setPacingPolicies(data ?? []);
      });
    }
    if (!manage) {
      db.rpc("voxx_my_bundles").then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else setHistory(data ?? []);
      });
    }
    return () => { active = false; };
  }, [manage, user, revision]);

  if (!user || !db) return <p>Sign in to browse Smart Bundles.</p>;
  if (manage && !location.pathname.startsWith("/admin/")) return <p>Bundle configuration is available only in the administrator workspace.</p>;
  const client = db;
  const services = catalogue?.source === "live" ? catalogue.items : [];
  const bundleServices = services.filter((service) => service.visible && service.type === "Default" && hasUsableQuantityRange(service));
  const availablePlatforms = [...new Set(bundleServices.map(servicePlatform))].sort((a, b) => a.localeCompare(b));
  const platformCounts = [
    { name: "all", count: bundleServices.length },
    ...availablePlatforms.map((name) => ({ name, count: bundleServices.filter((service) => servicePlatform(service) === name).length })),
  ];
  const platformServices = bundleServices.filter((service) => platform === "all" || servicePlatform(service) === platform);
  const categories = [...new Set(platformServices.map((service) => service.category))].sort((a, b) => a.localeCompare(b));
  const filteredAssignable = platformServices.filter((service) =>
    (!serviceCategory || service.category === serviceCategory) &&
    [service.name, service.category, String(service.id), servicePlatform(service)].some((value) => value.toLowerCase().includes(serviceQuery.trim().toLowerCase())),
  );
  const sortedAssignable = sortCatalogueItems(filteredAssignable, priceSort);
  const selectedService = services.find((service) => service.id === selectedServiceId) ?? null;
  const selectedPart = parts.find((part) => part.service_id === selectedService?.id);
  const selectedServicePolicy = selectedService ? pacingPolicies.find((item) => item.service_id === selectedService.id && item.enabled) : undefined;
  const selectedBatchMin = selectedService && selectedServicePolicy ? Math.max(selectedService.min, selectedServicePolicy.batch_min) : null;
  const selectedBatchMax = selectedService && selectedServicePolicy ? Math.min(selectedService.max, selectedServicePolicy.batch_max) : null;
  const selectedBatchBounds = parts.map((part) => {
    const service = bundleServices.find((item) => item.id === part.service_id);
    const policy = pacingPolicies.find((item) => item.service_id === part.service_id && item.enabled);
    return service && policy ? { min: Math.max(service.min, policy.batch_min), max: Math.min(service.max, policy.batch_max) } : null;
  });
  const sharedBatchMin = selectedBatchBounds.length && selectedBatchBounds.every((bounds) => !!bounds) ? Math.max(...selectedBatchBounds.map((bounds) => bounds!.min)) : null;
  const sharedBatchMax = selectedBatchBounds.length && selectedBatchBounds.every((bounds) => !!bounds) ? Math.min(...selectedBatchBounds.map((bounds) => bounds!.max)) : null;
  const quote = quotes[pace];
  const fastFee = quote?.parts.reduce((total, part) => total + (part.plan.fastFee ?? 0), 0) ?? 0;
  const recommended = quotes.slow ? "slow" : quotes.medium ? "medium" : null;

  function toggleService(serviceId: number) {
    const current = parts.find((item) => item.service_id === serviceId);
    const service = services.find((item) => item.id === serviceId);
    if (!service) return;
    setSelectedServiceId(serviceId);
    if (!current && parts.length >= 10) {
      setMessage("A bundle can contain up to ten services. Remove one before adding another.");
      return;
    }
    const policy = pacingPolicies.find((item) => item.service_id === serviceId && item.enabled);
    if (!current && (!policy || Math.max(service.min, policy.batch_min) > Math.min(service.max, policy.batch_max))) return;
    const next = current
      ? parts.filter((item) => item.service_id !== serviceId)
      : [...parts, { service_id: serviceId, quantity: Math.max(1, service.min) }];
    const ranges = next.map((part) => {
      const item = bundleServices.find((entry) => entry.id === part.service_id);
      const itemPolicy = pacingPolicies.find((entry) => entry.service_id === part.service_id && entry.enabled);
      return item && itemPolicy ? { min: Math.max(item.min, itemPolicy.batch_min), max: Math.min(item.max, itemPolicy.batch_max) } : null;
    });
    const commonMin = ranges.length && ranges.every((range) => !!range) ? Math.max(...ranges.map((range) => range!.min)) : null;
    const commonMax = ranges.length && ranges.every((range) => !!range) ? Math.min(...ranges.map((range) => range!.max)) : null;
    if (!current && next.length > 1 && (commonMin === null || commonMax === null || commonMin > commonMax)) {
      setMessage("These services have no shared batch quantity. Every service must allow the same quantity range.");
      return;
    }
    setParts(next);
    setMessage("");
  }

  return (
    <section className="panel form-panel catalog">
      <h2>{manage ? "Bundle services" : "Smart Bundles"}</h2>
      {manage ? (
        <>
          <p className="admin-bulk-intro">Admin-only setup for multi-service bundles. Search the live catalogue, combine services across platforms, and set each service quantity within its provider limits.</p>
          <p className="bundle-phase-note">Phase one uses synchronized batches. Bundle-specific drip-feed customization is planned separately for phase two.</p>
          {message && <p className="admin-bulk-message" role="status">{message}</p>}

          <form className="admin-bulk-panel bundle-builder" key={editing?.id ?? "new"} onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const values = { name: String(data.get("name")).trim(), platform: "mixed", components: parts };
            const result = editing
              ? await client.from("voxx_bundles").update(values).eq("id", editing.id)
              : await client.from("voxx_bundles").insert(values);
            setMessage(result.error?.message ?? "Bundle saved.");
            if (!result.error) { setEditing(null); refresh((value) => value + 1); }
          }}>
            <div className="admin-bulk-section-heading"><span>01</span><div><h3>{editing ? "Edit bundle" : "Build a bundle"}</h3><p>Search the full live catalogue and combine 2–10 services, including different platforms. Click a service to inspect it; use Add to bundle to include it. A synchronized batch must fit every selected service’s provider and enabled batch limits.</p></div></div>
            <div className="bundle-builder-head">
              <label>Bundle name<input name="name" value={bundleName} onChange={(event) => setBundleName(event.target.value)} required maxLength={100} placeholder="e.g. Instagram launch bundle" /></label>
              <div><small>Selected services</small><strong>{parts.length} / 10</strong><small>{parts.length >= 2 && sharedBatchMin !== null && sharedBatchMax !== null && sharedBatchMin <= sharedBatchMax ? `Shared batch: ${sharedBatchMin.toLocaleString()}–${sharedBatchMax.toLocaleString()} units` : "Batch range comes from every selected service"}</small></div>
            </div>
            <div className="admin-bulk-platforms bundle-platforms" role="group" aria-label="Filter bundle services by platform">
              {platformCounts.map(({ name, count }) => {
                const active = platform === name;
                const slug = platformSlug(name);
                return <button type="button" key={name} className={active ? "selected" : ""} aria-pressed={active} onClick={() => {
                  setPlatform(name);
                  setServiceCategory("");
                  setShownServices(24);
                }}><span className={`admin-bulk-platform-logo platform-mark ${slug}`}>{name === "all" ? <span className="bundle-all-platforms">✦</span> : <PlatformLogo name={slug} />}</span><span>{platformLabel(name)}</span><b>{count.toLocaleString()}</b></button>;
              })}
              {!bundleServices.length && <p className="admin-bulk-empty">The live service catalogue is loading or has no available services.</p>}
            </div>
            <div className="admin-bulk-catalog-tools bundle-catalog-tools">
              <label>Search full catalogue<input type="search" value={serviceQuery} onChange={(event) => { setServiceQuery(event.target.value); setShownServices(24); }} placeholder="Search name, platform, category or service ID" /></label>
              <label>Category<select value={serviceCategory} onChange={(event) => { setServiceCategory(event.target.value); setShownServices(24); }}><option value="">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Sort by price<select value={priceSort} onChange={(event) => { setPriceSort(event.target.value as CatalogueSort); setShownServices(24); }}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label>
            </div>
            <p className="admin-bulk-results" aria-live="polite">Showing {sortedAssignable.length.toLocaleString()} matching services from {bundleServices.length.toLocaleString()} live catalogue services · {parts.length} selected</p>
            <div className="admin-bulk-catalog-layout bundle-catalog-layout">
              <div className="admin-bulk-service-list bundle-service-list">
                {sortedAssignable.slice(0, shownServices).map((service) => {
                  const part = parts.find((item) => item.service_id === service.id);
                  const active = selectedServiceId === service.id;
                  const itemPlatform = servicePlatform(service);
                  const slug = platformSlug(itemPlatform);
                  const policy = pacingPolicies.find((item) => item.service_id === service.id && item.enabled);
                  const batchMin = policy ? Math.max(service.min, policy.batch_min) : null;
                  const batchMax = policy ? Math.min(service.max, policy.batch_max) : null;
                  const batchEligible = batchMin !== null && batchMax !== null && batchMin <= batchMax;
                  return <button type="button" key={service.id} className={`admin-bulk-service-card platform-service-${slug}${part ? " selected" : ""}${active ? " is-focused" : ""}${!batchEligible ? " is-unavailable" : ""}`} aria-pressed={active} onClick={() => setSelectedServiceId(service.id)}>
                    <span className={`admin-bulk-service-mark platform-mark ${slug}`}><PlatformLogo name={slug} /></span>
                    <span className="admin-bulk-service-copy"><small>{platformLabel(itemPlatform)} · #{service.id}{part ? " · Selected" : ""}</small><strong>{service.name}</strong><span>Provider {service.min.toLocaleString()}–{service.max.toLocaleString()} · Batch {batchEligible ? `${batchMin.toLocaleString()}–${batchMax.toLocaleString()}` : "not enabled"} · {service.category}</span></span>
                    <span className="admin-bulk-service-rate">{money(service.price)}<small>/ 1,000</small></span>
                  </button>;
                })}
                {!sortedAssignable.length && <p className="admin-bulk-empty">No matching services. Try another search or filter.</p>}
                {sortedAssignable.length > shownServices && <button type="button" className="admin-bulk-show-more" onClick={() => setShownServices((count) => count + 24)}>Show 24 more services</button>}
              </div>
              <aside className="admin-bulk-service-detail bundle-service-detail" aria-live="polite">
                <small className="admin-bulk-detail-kicker">SERVICE DETAILS</small>
                {selectedService ? <>
                  <div className="admin-bulk-detail-brand"><span className={`admin-bulk-service-mark platform-mark ${platformSlug(servicePlatform(selectedService))}`}><PlatformLogo name={platformSlug(servicePlatform(selectedService))} /></span><div><small>{platformLabel(servicePlatform(selectedService))} · SERVICE #{selectedService.id}</small><h4>{selectedService.name}</h4></div></div>
                  <section><h5>About this service</h5><p>{selectedService.description?.trim() || `Live provider catalogue listing for ${selectedService.category}. VOXX uses this service's current name, rate, and quantity limits.`}</p></section>
                  <dl><div><dt>Platform</dt><dd>{platformLabel(servicePlatform(selectedService))}</dd></div><div><dt>Category</dt><dd>{selectedService.category}</dd></div><div><dt>Service type</dt><dd>{selectedService.type}</dd></div><div><dt>Rate</dt><dd>{money(selectedService.price)} / 1,000</dd></div><div><dt>Provider quantity</dt><dd>{selectedService.min.toLocaleString()}–{selectedService.max.toLocaleString()}</dd></div><div><dt>Allowed batch quantity</dt><dd>{selectedBatchMin !== null && selectedBatchMax !== null && selectedBatchMin <= selectedBatchMax ? `${selectedBatchMin.toLocaleString()}–${selectedBatchMax.toLocaleString()}` : "Batch policy not enabled"}</dd></div><div><dt>Refill</dt><dd>{selectedService.refill ? "Available" : "Not available"}</dd></div><div><dt>Cancellation</dt><dd>{selectedService.cancel ? "Available" : "Not available"}</dd></div></dl>
                  <button type="button" className={`bundle-service-toggle${selectedPart ? " selected" : ""}`} aria-pressed={!!selectedPart} disabled={!selectedPart && (parts.length >= 10 || selectedBatchMin === null || selectedBatchMax === null || selectedBatchMin > selectedBatchMax)} onClick={() => toggleService(selectedService.id)}>{selectedPart ? "Remove from bundle" : parts.length >= 10 ? "Bundle limit reached" : selectedBatchMin === null ? "Enable batch policy to add" : selectedBatchMax !== null && selectedBatchMin > selectedBatchMax ? "No valid service batch range" : "Add to bundle"}</button>
                  {selectedPart && <label className="bundle-service-quantity">Bundle total · provider allows {selectedService.min.toLocaleString()}–{selectedService.max.toLocaleString()}<input type="number" min={selectedService.min} max={selectedService.max} required value={selectedPart.quantity} onChange={(event) => setParts(parts.map((item) => item.service_id === selectedService.id ? { ...item, quantity: Number(event.target.value) } : item))} /></label>}
                </> : <p>Select a catalogue service to see its details and add it to the bundle.</p>}
              </aside>
            </div>
            <div className="bundle-builder-actions">
              <button type="submit" disabled={busy || parts.length < 2 || sharedBatchMin === null || sharedBatchMax === null || sharedBatchMin > sharedBatchMax || parts.some((part) => { const service = bundleServices.find((item) => item.id === part.service_id); return !service || !Number.isInteger(part.quantity) || part.quantity < service.min || part.quantity > service.max; })}>{busy ? "Saving…" : editing ? "Save bundle changes" : `Save bundle · ${parts.length} services`}</button>
              {editing && <button type="button" className="admin-bulk-show-more" disabled={busy} onClick={() => { setEditing(null); setBundleName(""); setPlatform("all"); setParts([]); setSelectedServiceId(null); }}>Cancel editing</button>}
            </div>
          </form>
          <section className="admin-bulk-panel saved-bundles">
            <div className="admin-bulk-section-heading"><span>02</span><div><h3>Saved bundle configurations</h3><p>Batch scheduling uses the shared quantity range supported by every selected service. Bundle drip-feed controls are planned as a separate phase.</p></div></div>
            {!bundles.length ? <p className="admin-bulk-empty">No saved bundles yet.</p> : bundles.map((item) => <article className="saved-bundle-entry" key={item.id}><div className="saved-bundle-row"><div><strong>{item.name}</strong><span>{item.platform === "mixed" ? "Multiple platforms" : platformLabel(item.platform)} · {item.components.length} services</span></div><div><button type="button" disabled={busy} onClick={() => { setEditing(item); setExpandedBundleId(expandedBundleId === item.id ? null : item.id); setBundleName(item.name); setPlatform("all"); setParts(item.components); setSelectedServiceId(item.components[0]?.service_id ?? null); }}>Edit</button><button type="button" className="is-secondary" disabled={busy} onClick={async () => { if (!window.confirm(`Delete the bundle “${item.name}”?`)) return; setBusy(true); const result = await client.from("voxx_bundles").delete().eq("id", item.id); setMessage(result.error?.message ?? "Bundle deleted."); if (!result.error) { if (expandedBundleId === item.id) setExpandedBundleId(null); refresh((value) => value + 1); } setBusy(false); }}>Delete</button></div></div>{expandedBundleId === item.id && <div className="saved-bundle-inline-editor">
              <section className="saved-bundle-current-services"><strong>Services currently in this bundle · {parts.length}/10</strong><p>Quantity starts at the provider minimum when a service is added. Adjust each total within its provider range.</p><div>{parts.map((part) => { const service = services.find((entry) => entry.id === part.service_id); const slug = service ? platformSlug(servicePlatform(service)) : "other"; const policy = pacingPolicies.find((entry) => entry.service_id === part.service_id && entry.enabled); const batchMin = service && policy ? Math.max(service.min, policy.batch_min) : null; const batchMax = service && policy ? Math.min(service.max, policy.batch_max) : null; return <article key={part.service_id} className={`saved-bundle-current-card admin-bulk-service-card platform-service-${slug} selected`}><span className={`admin-bulk-service-mark platform-mark ${slug}`}>{service && <PlatformLogo name={slug} />}</span><span className="admin-bulk-service-copy"><small>{service ? `${platformLabel(servicePlatform(service))} · SERVICE #${service.id}` : `SERVICE #${part.service_id}`}</small><strong>{service?.name ?? `Service #${part.service_id}`}</strong><span>{service ? `${service.category} · ${money(service.price)} / 1,000 · Provider allows ${service.min.toLocaleString()}–${service.max.toLocaleString()} total units · Batch ${batchMin !== null && batchMax !== null && batchMin <= batchMax ? `${batchMin.toLocaleString()}–${batchMax.toLocaleString()}` : "pacing not enabled"}` : "No longer available in the live provider catalogue."}</span></span><div className="saved-bundle-card-controls"><label>Bundle total units<input type="number" min={service?.min ?? 1} max={service?.max ?? 2147483647} value={part.quantity} onChange={(event) => setParts(parts.map((entry) => entry.service_id === part.service_id ? { ...entry, quantity: Number(event.target.value) } : entry))} /><small>{service ? `Allowed: ${service.min.toLocaleString()}–${service.max.toLocaleString()}` : "Service unavailable"}</small></label><button type="button" className="is-secondary" onClick={() => { setParts(parts.filter((entry) => entry.service_id !== part.service_id)); setSelectedServiceId(part.service_id); }}>Remove</button></div></article>; })}</div></section>
              <div className="admin-bulk-section-heading"><span>+</span><div><h3>Add or remove services</h3><p>Use the same live catalogue controls and service details as the bundle builder. Select a service, then choose Add to bundle.</p></div></div>
              {message && <p className="admin-bulk-message" role="status">{message}</p>}
              <div className="admin-bulk-platforms bundle-platforms" role="group" aria-label="Filter saved bundle services by platform">{platformCounts.map(({ name, count }) => { const slug = platformSlug(name); return <button type="button" key={name} className={platform === name ? "selected" : ""} aria-pressed={platform === name} onClick={() => { setPlatform(name); setServiceCategory(""); setShownServices(24); }}><span className={`admin-bulk-platform-logo platform-mark ${slug}`}>{name === "all" ? <span className="bundle-all-platforms">✦</span> : <PlatformLogo name={slug} />}</span><span>{platformLabel(name)}</span><b>{count.toLocaleString()}</b></button>; })}</div>
              <div className="admin-bulk-catalog-tools bundle-catalog-tools"><label>Search full catalogue<input type="search" value={serviceQuery} onChange={(event) => { setServiceQuery(event.target.value); setShownServices(24); }} placeholder="Search name, platform, category or service ID" /></label><label>Category<select value={serviceCategory} onChange={(event) => { setServiceCategory(event.target.value); setShownServices(24); }}><option value="">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label><label>Sort by price<select value={priceSort} onChange={(event) => { setPriceSort(event.target.value as CatalogueSort); setShownServices(24); }}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label></div>
              <p className="admin-bulk-results">{sortedAssignable.length.toLocaleString()} matching services · {parts.length} selected</p>
              <div className="admin-bulk-catalog-layout bundle-catalog-layout"><div className="admin-bulk-service-list bundle-service-list">{sortedAssignable.slice(0, shownServices).map((service) => { const part = parts.find((entry) => entry.service_id === service.id); const focused = selectedServiceId === service.id; const slug = platformSlug(servicePlatform(service)); const policy = pacingPolicies.find((entry) => entry.service_id === service.id && entry.enabled); const low = policy ? Math.max(service.min, policy.batch_min) : null; const high = policy ? Math.min(service.max, policy.batch_max) : null; const eligible = low !== null && high !== null && low <= high; return <button type="button" key={service.id} className={`admin-bulk-service-card platform-service-${slug}${part ? " selected" : ""}${focused ? " is-focused" : ""}${!eligible ? " is-unavailable" : ""}`} aria-pressed={focused} onClick={() => setSelectedServiceId(service.id)}><span className={`admin-bulk-service-mark platform-mark ${slug}`}><PlatformLogo name={slug} /></span><span className="admin-bulk-service-copy"><small>{platformLabel(servicePlatform(service))} · #{service.id}{part ? " · Selected" : ""}</small><strong>{service.name}</strong><span>Provider {service.min.toLocaleString()}–{service.max.toLocaleString()} · Batch {eligible ? `${low!.toLocaleString()}–${high!.toLocaleString()}` : "not enabled"} · {service.category}</span></span><span className="admin-bulk-service-rate">{money(service.price)}<small>/ 1,000</small></span></button>; })}{sortedAssignable.length > shownServices && <button type="button" className="admin-bulk-show-more" onClick={() => setShownServices((value) => value + 24)}>Show 24 more services</button>}</div>
              <aside className="admin-bulk-service-detail bundle-service-detail"><small className="admin-bulk-detail-kicker">SERVICE DETAILS</small>{selectedService ? <><div className="admin-bulk-detail-brand"><span className={`admin-bulk-service-mark platform-mark ${platformSlug(servicePlatform(selectedService))}`}><PlatformLogo name={platformSlug(servicePlatform(selectedService))} /></span><div><small>{platformLabel(servicePlatform(selectedService))} · SERVICE #{selectedService.id}</small><h4>{selectedService.name}</h4></div></div><section><h5>About this service</h5><p>{selectedService.description?.trim() || `Live provider catalogue listing for ${selectedService.category}. VOXX uses current catalogue limits and pricing.`}</p></section><dl><div><dt>Platform</dt><dd>{platformLabel(servicePlatform(selectedService))}</dd></div><div><dt>Category</dt><dd>{selectedService.category}</dd></div><div><dt>Rate</dt><dd>{money(selectedService.price)} / 1,000</dd></div><div><dt>Provider quantity</dt><dd>{selectedService.min.toLocaleString()}–{selectedService.max.toLocaleString()}</dd></div><div><dt>Allowed batch</dt><dd>{selectedBatchMin !== null && selectedBatchMax !== null && selectedBatchMin <= selectedBatchMax ? `${selectedBatchMin.toLocaleString()}–${selectedBatchMax.toLocaleString()}` : "Not enabled"}</dd></div></dl><button type="button" className={`bundle-service-toggle${selectedPart ? " selected" : ""}`} disabled={!selectedPart && (parts.length >= 10 || selectedBatchMin === null || selectedBatchMax === null || selectedBatchMin > selectedBatchMax)} onClick={() => toggleService(selectedService.id)}>{selectedPart ? "Remove from bundle" : parts.length >= 10 ? "Bundle limit reached" : selectedBatchMin === null ? "Enable batch policy to add" : "Add to bundle"}</button>{selectedPart && <label className="bundle-service-quantity">Bundle total<input type="number" min={selectedService.min} max={selectedService.max} value={selectedPart.quantity} onChange={(event) => setParts(parts.map((entry) => entry.service_id === selectedService.id ? { ...entry, quantity: Number(event.target.value) } : entry))} /></label>}</> : <p>Select a catalogue service to view its details.</p>}</aside></div>
              <div className="bundle-builder-actions"><button type="button" disabled={busy || parts.length < 2 || parts.length > 10 || parts.some((part) => { const service = bundleServices.find((entry) => entry.id === part.service_id); return !service || !Number.isInteger(part.quantity) || part.quantity < service.min || part.quantity > service.max; }) || sharedBatchMin === null || sharedBatchMax === null || sharedBatchMin > sharedBatchMax} onClick={async () => { setBusy(true); const result = await client.from("voxx_bundles").update({ name: item.name, platform: "mixed", components: parts }).eq("id", item.id); setMessage(result.error?.message ?? "Saved bundle updated."); setBusy(false); if (!result.error) refresh((value) => value + 1); }}>{busy ? "Saving…" : "Save bundle changes"}</button><button type="button" className="admin-bulk-show-more" disabled={busy} onClick={() => { setExpandedBundleId(null); setEditing(null); setMessage(""); }}>Close editor</button></div>
            </div>}</article>)}
          </section>
          <AdminBundleScheduler bundles={bundles} />
        </>
      ) : (
        <>
          <form onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setMessage("");
            setQuotes({});
            setBooking("");
            const form = new FormData(event.currentTarget);
            const minutes = Number(form.get("minutes"));
            const id = crypto.randomUUID();
            const options = minutes > 0 ? ["slow", "medium", "custom"] : ["slow", "medium"];
            try {
              const results = await Promise.all(options.map(async (option) => ({
                option,
                result: await client.rpc("voxx_bundle_quote", {
                  bundle: choice, pace: option, minutes: option === "custom" ? minutes : null, seed: id,
                }),
              })));
              const next = Object.fromEntries(results.flatMap(({ option, result }) =>
                result.error ? [] : [[option, result.data as Quote]],
              ));
              setSeed(id);
              setQuotes(next);
              if (next.slow) setPace("slow");
              else if (next.medium) setPace("medium");
              else if (next.custom) setPace("custom");
              else setMessage(results[0]?.result.error?.message ?? "No valid schedule is available.");
            } finally {
              setBusy(false);
            }
          }}>
            <label>Bundle
              <select value={choice} required disabled={busy} onChange={(event) => {
                setChoice(event.target.value);
                setQuotes({});
                setBooking("");
                setMessage("");
              }}>
                <option value="">Choose a bundle</option>
                {bundles.map((item) => <option key={item.id} value={item.id}>
                  {item.name} ({item.platform})
                </option>)}
              </select>
            </label>
            <label>Custom duration in minutes (optional) <input name="minutes" type="number" min={1} /></label>
            <button disabled={!choice || busy}>Compare paces</button>
          </form>
          {quote && <form onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setBusy(true);
            setMessage("");
            try {
              const { data, error } = await client.rpc("voxx_book_bundle", {
                bundle: choice,
                seed,
                target_url: String(form.get("target")).trim(),
                start_time: new Date(String(form.get("start"))).toISOString(),
                accepted: quote,
              });
              if (error) setMessage(error.message);
              else {
                setBooking(String(data));
                refresh((value) => value + 1);
              }
            } finally {
              setBusy(false);
            }
          }}>
            <label>Pace
              <select value={pace} disabled={busy || !!booking} onChange={(event) => setPace(event.target.value)}>
                {Object.keys(quotes).map((option) => <option key={option} value={option}>
                  {option === "slow" ? "Slow" : option === "medium" ? "Medium" : "Custom"}
                  {option === recommended ? " · System recommended" : ""}
                </option>)}
              </select>
            </label>
            {fastFee > 0 && <p>Includes {money(fastFee)} in faster pace fees.</p>}
            <p>{money(quote.total)} total · {quote.duration} planned minutes</p>
            {quote.parts.map((part) => <details key={part.service_id}>
              <summary>{part.name} · {part.quantity} units · {part.plan.batches.length} batches</summary>
              {part.plan.batches.map((batch, index) => <p key={index}>
                +{batch.offset} min · {batch.quantity} units
              </p>)}
            </details>)}
            <label>Shared target URL <input name="target" type="url" required disabled={busy || !!booking} /></label>
            <label>Shared start time <input name="start" type="datetime-local" required disabled={busy || !!booking} /></label>
            <button disabled={busy || !!booking}>Confirm funded bundle</button>
          </form>}
          {booking && <p role="status">Bundle confirmed. Reference {booking}.</p>}
          {history.length > 0 && (
            <section>
              <h3>My bundles</h3>
              <button type="button" onClick={() => refresh((value) => value + 1)}>
                Refresh bundle status
              </button>
              {history.map((item) => <article key={item.id}>
                <h4>{item.name}</h4>
                <p>Scheduled start {new Date(item.start_at).toLocaleString()}</p>
                <ul>
                  {item.components.map((component) => <li key={component.id}>
                    <a href={"?order=" + component.id}>{component.name}</a> · {component.state}
                  </li>)}
                </ul>
              </article>)}
            </section>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
