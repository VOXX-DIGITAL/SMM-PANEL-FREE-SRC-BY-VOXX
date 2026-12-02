import { useEffect, useState } from "react";
import { db, money, sortCatalogueItems, type CatalogueSort, type Catalogue } from "./catalogue";
import { AdminBundleScheduler } from "./AdminBundleScheduler";
import { PlatformLogo } from "./PlatformLogo";

type Component = { service_id: number; quantity: number };
type Bundle = { id: string; name: string; platform: string; components: Component[] };
type Platform = { category: string; platform: string };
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
  return value === "twitter" ? "Twitter/X" : value.split(/\s+/).map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}
function platformSlug(value: string) {
  if (value === "twitter" || value === "twitter/x") return "twitter";
  if (value === "website traffic" || value === "website") return "website";
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function Bundles({ manage, user }: { manage: boolean; user?: string }) {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [platform, setPlatform] = useState("");
  const [priceSort, setPriceSort] = useState<CatalogueSort>("default");
  const [serviceQuery, setServiceQuery] = useState("");
  const [serviceCategory, setServiceCategory] = useState("");
  const [shownServices, setShownServices] = useState(24);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [parts, setParts] = useState<Component[]>([]);
  const [bundleName, setBundleName] = useState("");
  const [editing, setEditing] = useState<Bundle | null>(null);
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
      db.from("voxx_bundle_categories").select("*").then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else setPlatforms(data ?? []);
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
  const mappedServices = services.filter((service) => service.visible && service.type === "Default" && platforms.some((item) => item.category === service.category));
  const availablePlatforms = [...new Set(platforms.map((item) => item.platform))].sort();
  const platformCounts = availablePlatforms.map((item) => ({
    name: item,
    count: mappedServices.filter((service) => platforms.some((mapping) => mapping.platform === item && mapping.category === service.category)).length,
  })).filter((item) => item.count > 0);
  const assignable = mappedServices.filter((service) => platform && platforms.some((item) => item.category === service.category && item.platform === platform));
  const categories = [...new Set(assignable.map((service) => service.category))].sort((a, b) => a.localeCompare(b));
  const filteredAssignable = assignable.filter((service) =>
    (!serviceCategory || service.category === serviceCategory) &&
    [service.name, service.category, String(service.id), platform].some((value) => value.toLowerCase().includes(serviceQuery.trim().toLowerCase())),
  );
  const sortedAssignable = sortCatalogueItems(filteredAssignable, priceSort);
  const selectedService = services.find((service) => service.id === selectedServiceId) ?? null;
  const selectedPart = parts.find((part) => part.service_id === selectedService?.id);
  const quote = quotes[pace];
  const fastFee = quote?.parts.reduce((total, part) => total + (part.plan.fastFee ?? 0), 0) ?? 0;
  const recommended = quotes.slow ? "slow" : quotes.medium ? "medium" : null;

  async function draftBundle() {
    setBusy(true);
    setMessage("");
    try {
      const selected: Component[] = [];
      for (const service of assignable) {
        const { data, error } = await client.from("voxx_pacing")
          .select("batch_min")
          .eq("service_id", service.id)
          .eq("enabled", true)
          .maybeSingle();
        if (error) throw error;
        if (!data) continue;
        const quantity = 2 * Math.max(1, service.min, data.batch_min);
        const { error: quoteError } = await client.rpc("voxx_paced_quote", {
          service_number: service.id,
          total_units: quantity,
          pace: "medium",
          requested_minutes: null,
          seed: crypto.randomUUID(),
        });
        if (quoteError) continue;
        selected.push({ service_id: service.id, quantity });
        if (selected.length === 2) break;
      }
      if (selected.length < 2) {
        setMessage("This platform needs at least two listed services with a valid Smart schedule.");
        return;
      }
      setParts(selected);
      setSelectedServiceId(selected[0]?.service_id ?? null);
      if (!bundleName.trim()) setBundleName(platform + " Smart Bundle");
      setMessage("Bundle draft created. Review the services and quantities before saving.");
    } catch {
      setMessage("Could not check schedule eligibility. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function toggleService(serviceId: number) {
    const current = parts.find((item) => item.service_id === serviceId);
    if (!current && parts.length >= 6) return;
    const service = services.find((item) => item.id === serviceId);
    if (!service) return;
    setParts(current
      ? parts.filter((item) => item.service_id !== serviceId)
      : [...parts, { service_id: serviceId, quantity: Math.max(1, service.min) }]);
    setSelectedServiceId(serviceId);
  }

  return (
    <section className="panel form-panel catalog">
      <h2>{manage ? "Bundle services" : "Smart Bundles"}</h2>
      {manage ? (
        <>
          <p className="admin-bulk-intro">Admin-only setup for multi-service bundles. Pick live services from the catalogue, set the reference quantity for each, then save a reusable bundle.</p>
          {message && <p className="admin-bulk-message" role="status">{message}</p>}

          <section className="admin-bulk-panel bundle-platform-mapping">
            <div className="admin-bulk-section-heading"><span>01</span><div><h3>Map provider categories</h3><p>Map a provider category to the platform it belongs to. Only mapped services are available in bundle setup.</p></div></div>
            <form className="bundle-mapping-form" onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const result = await client.from("voxx_bundle_categories").upsert({
                category: String(data.get("category")),
                platform: String(data.get("platform")).trim().toLowerCase(),
              });
              setMessage(result.error?.message ?? "Provider category mapped to platform.");
              if (!result.error) refresh((value) => value + 1);
            }}>
              <label>Provider category<select name="category" required defaultValue=""><option value="">Choose a category</option>{[...new Set(services.map((service) => service.category))].sort().map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Platform<select name="platform" required defaultValue=""><option value="">Choose a platform</option>{["instagram", "youtube", "tiktok", "facebook", "twitter", "spotify", "telegram", "twitch", "discord", "whatsapp", "linkedin", "threads", "soundcloud", "website traffic", "other"].map((item) => <option key={item} value={item}>{platformLabel(item)}</option>)}</select></label>
              <button type="submit">Assign category</button>
            </form>
          </section>

          <form className="admin-bulk-panel bundle-builder" key={editing?.id ?? "new"} onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const values = { name: String(data.get("name")).trim(), platform, components: parts };
            const result = editing
              ? await client.from("voxx_bundles").update(values).eq("id", editing.id)
              : await client.from("voxx_bundles").insert(values);
            setMessage(result.error?.message ?? "Bundle saved.");
            if (!result.error) { setEditing(null); refresh((value) => value + 1); }
          }}>
            <div className="admin-bulk-section-heading"><span>02</span><div><h3>{editing ? "Edit bundle" : "Build a bundle"}</h3><p>Choose 2–6 services from the live catalogue. The right panel shows the selected service and its current limits.</p></div></div>
            <div className="bundle-builder-head">
              <label>Bundle name<input name="name" value={bundleName} onChange={(event) => setBundleName(event.target.value)} required maxLength={100} placeholder="e.g. Instagram launch bundle" /></label>
              <div><small>Selected services</small><strong>{parts.length} / 6</strong></div>
              {!editing && platform && <button type="button" className="admin-bulk-show-more" disabled={busy || assignable.length < 2} onClick={draftBundle}>{busy ? "Finding eligible services…" : "Auto-create draft"}</button>}
            </div>
            <div className="admin-bulk-platforms bundle-platforms" role="group" aria-label="Filter bundle services by platform">
              {platformCounts.map(({ name, count }) => {
                const active = platform === name;
                const slug = platformSlug(name);
                return <button type="button" key={name} className={active ? "selected" : ""} aria-pressed={active} onClick={() => {
                  setPlatform(name);
                  setParts([]);
                  setServiceCategory("");
                  setServiceQuery("");
                  setShownServices(24);
                  setSelectedServiceId(null);
                }}><span className={`admin-bulk-platform-logo platform-mark ${slug}`}><PlatformLogo name={slug} /></span><span>{platformLabel(name)}</span><b>{count.toLocaleString()}</b></button>;
              })}
              {!platformCounts.length && <p className="admin-bulk-empty">No provider categories are mapped yet. Add a mapping above to load bundle services.</p>}
            </div>
            <div className="admin-bulk-catalog-tools bundle-catalog-tools">
              <label>Search services<input type="search" value={serviceQuery} onChange={(event) => { setServiceQuery(event.target.value); setShownServices(24); }} placeholder="Name, platform or service ID" /></label>
              <label>Category<select value={serviceCategory} onChange={(event) => { setServiceCategory(event.target.value); setShownServices(24); }}><option value="">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Sort by price<select value={priceSort} onChange={(event) => { setPriceSort(event.target.value as CatalogueSort); setShownServices(24); }}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label>
            </div>
            <p className="admin-bulk-results" aria-live="polite">{sortedAssignable.length.toLocaleString()} matching live services · {parts.length} selected</p>
            <div className="admin-bulk-catalog-layout bundle-catalog-layout">
              <div className="admin-bulk-service-list bundle-service-list">
                {sortedAssignable.slice(0, shownServices).map((service) => {
                  const part = parts.find((item) => item.service_id === service.id);
                  const active = selectedServiceId === service.id;
                  const slug = platformSlug(platform);
                  return <button type="button" key={service.id} className={`admin-bulk-service-card platform-service-${slug}${part ? " selected" : ""}${active ? " is-focused" : ""}`} aria-pressed={!!part} onClick={() => toggleService(service.id)}>
                    <span className={`admin-bulk-service-mark platform-mark ${slug}`}><PlatformLogo name={slug} /></span>
                    <span className="admin-bulk-service-copy"><small>{platformLabel(platform)} · #{service.id}{part ? " · Selected" : ""}</small><strong>{service.name}</strong><span>{service.min.toLocaleString()}–{service.max.toLocaleString()} units · {service.category}</span></span>
                    <span className="admin-bulk-service-rate">{money(service.price)}<small>/ 1,000</small></span>
                  </button>;
                })}
                {!sortedAssignable.length && <p className="admin-bulk-empty">{platform ? "No matching services. Try another search or category." : "Choose a platform above to browse its mapped live services."}</p>}
                {sortedAssignable.length > shownServices && <button type="button" className="admin-bulk-show-more" onClick={() => setShownServices((count) => count + 24)}>Show 24 more services</button>}
              </div>
              <aside className="admin-bulk-service-detail bundle-service-detail" aria-live="polite">
                <small className="admin-bulk-detail-kicker">SERVICE DETAILS</small>
                {selectedService ? <>
                  <div className="admin-bulk-detail-brand"><span className={`admin-bulk-service-mark platform-mark ${platformSlug(platform)}`}><PlatformLogo name={platformSlug(platform)} /></span><div><small>{platformLabel(platform)} · SERVICE #{selectedService.id}</small><h4>{selectedService.name}</h4></div></div>
                  <section><h5>About this service</h5><p>{selectedService.description?.trim() || `Live provider catalogue listing for ${selectedService.category}. VOXX uses this service's current name, rate, and quantity limits.`}</p></section>
                  <dl><div><dt>Platform</dt><dd>{platformLabel(platform)}</dd></div><div><dt>Category</dt><dd>{selectedService.category}</dd></div><div><dt>Service type</dt><dd>{selectedService.type}</dd></div><div><dt>Rate</dt><dd>{money(selectedService.price)} / 1,000</dd></div><div><dt>Provider quantity</dt><dd>{selectedService.min.toLocaleString()}–{selectedService.max.toLocaleString()}</dd></div><div><dt>Refill</dt><dd>{selectedService.refill ? "Available" : "Not available"}</dd></div><div><dt>Cancellation</dt><dd>{selectedService.cancel ? "Available" : "Not available"}</dd></div></dl>
                  <button type="button" className={`bundle-service-toggle${selectedPart ? " selected" : ""}`} aria-pressed={!!selectedPart} disabled={!selectedPart && parts.length >= 6} onClick={() => toggleService(selectedService.id)}>{selectedPart ? "Remove from bundle" : "Add to bundle"}</button>
                  {selectedPart && <label className="bundle-service-quantity">Reference quantity · {selectedService.min.toLocaleString()}–{selectedService.max.toLocaleString()} allowed<input type="number" min={selectedService.min} max={selectedService.max} required value={selectedPart.quantity} onChange={(event) => setParts(parts.map((item) => item.service_id === selectedService.id ? { ...item, quantity: Number(event.target.value) } : item))} /></label>}
                </> : <p>Select a catalogue service to see its details and add it to the bundle.</p>}
              </aside>
            </div>
            <div className="bundle-builder-actions">
              <button type="submit" disabled={busy || parts.length < 2 || parts.some((part) => { const service = assignable.find((item) => item.id === part.service_id); return !service || !Number.isInteger(part.quantity) || part.quantity < service.min || part.quantity > service.max; })}>{busy ? "Saving…" : editing ? "Save bundle changes" : `Save bundle · ${parts.length} services`}</button>
              {editing && <button type="button" className="admin-bulk-show-more" disabled={busy} onClick={() => { setEditing(null); setBundleName(""); setPlatform(""); setParts([]); setSelectedServiceId(null); }}>Cancel editing</button>}
            </div>
          </form>
          <section className="admin-bulk-panel saved-bundles">
            <div className="admin-bulk-section-heading"><span>03</span><div><h3>Saved bundle configurations</h3><p>Select Edit to change the service list or remove an unused configuration.</p></div></div>
            {!bundles.length ? <p className="admin-bulk-empty">No saved bundles yet.</p> : bundles.map((item) => <article className="saved-bundle-row" key={item.id}><div><strong>{item.name}</strong><span>{platformLabel(item.platform)} · {item.components.length} services</span></div><div><button type="button" disabled={busy} onClick={() => { setEditing(item); setBundleName(item.name); setPlatform(item.platform); setParts(item.components); setSelectedServiceId(item.components[0]?.service_id ?? null); }}>Edit</button><button type="button" className="is-secondary" disabled={busy} onClick={async () => { if (!window.confirm(`Delete the bundle “${item.name}”?`)) return; setBusy(true); const result = await client.from("voxx_bundles").delete().eq("id", item.id); setMessage(result.error?.message ?? "Bundle deleted."); if (!result.error) refresh((value) => value + 1); setBusy(false); }}>Delete</button></div></article>)}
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
