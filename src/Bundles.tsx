import { useEffect, useState } from "react";
import { db, money, sortCatalogueItems, type CatalogueSort, type Catalogue } from "./catalogue";
import { AdminBundleScheduler } from "./AdminBundleScheduler";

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

export function Bundles({ manage, user }: { manage: boolean; user?: string }) {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [platform, setPlatform] = useState("");
  const [priceSort, setPriceSort] = useState<CatalogueSort>("default");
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
  const assignable = services.filter((service) =>
    service.visible && service.type === "Default" &&
    platforms.some((item) => item.category === service.category && item.platform === platform),
  );
  const sortedAssignable = sortCatalogueItems(assignable, priceSort);
  const availablePlatforms = [...new Set(platforms.map((item) => item.platform))].sort();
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
      if (!bundleName.trim()) setBundleName(platform + " Smart Bundle");
      setMessage("Bundle draft created. Review the services and quantities before saving.");
    } catch {
      setMessage("Could not check schedule eligibility. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel form-panel catalog">
      <h2>{manage ? "Bundle services" : "Smart Bundles"}</h2>
      {manage ? (
        <>
          <p>Admin-only configuration for multi-service bundles. Choose listed services, set a quantity for each, and save a reusable bundle. Customers cannot change these configurations.</p>
          <form onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const result = await client.from("voxx_bundle_categories").upsert({
              category: String(data.get("category")),
              platform: String(data.get("platform")).trim().toLowerCase(),
            });
            setMessage(result.error?.message ?? "Category assigned.");
            if (!result.error) refresh((value) => value + 1);
          }}>
            <h3>Platform mapping</h3>
            <label>Provider category
              <select name="category" required>
                <option value="">Choose a category</option>
                {[...new Set(services.map((service) => service.category))].sort().map((category) =>
                  <option key={category}>{category}</option>,
                )}
              </select>
            </label>
            <label>Platform <input name="platform" placeholder="youtube" required maxLength={50} /></label>
            <button>Assign category</button>
          </form>
          <form key={editing?.id ?? "new"} onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const values = { name: String(data.get("name")).trim(), platform, components: parts };
            const result = editing
              ? await client.from("voxx_bundles").update(values).eq("id", editing.id)
              : await client.from("voxx_bundles").insert(values);
            setMessage(result.error?.message ?? "Bundle saved.");
            if (!result.error) refresh((value) => value + 1);
          }}>
            <h3>{editing ? "Edit bundle" : "New bundle"}</h3>
            <label>Name <input name="name" value={bundleName} onChange={(event) => setBundleName(event.target.value)} required maxLength={100} /></label>
            <label>Platform
              <select required value={platform} disabled={busy} onChange={(event) => {
                setPlatform(event.target.value);
                setParts([]);
              }}>
                <option value="">Choose a platform</option>
                {availablePlatforms.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>Sort services by price<select value={priceSort} onChange={(event) => setPriceSort(event.target.value as CatalogueSort)}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label>
            {!editing && platform && (
              <button type="button" disabled={busy || assignable.length < 2} onClick={draftBundle}>
                {busy ? "Finding services…" : "Auto-create bundle draft"}
              </button>
            )}
            {sortedAssignable.map((service) => {
              const part = parts.find((item) => item.service_id === service.id);
              return <div key={service.id}>
                <label>
                  <input type="checkbox" checked={!!part} disabled={busy || (!part && parts.length >= 6)}
                    onChange={(event) => setParts(event.target.checked
                      ? [...parts, { service_id: service.id, quantity: service.min }]
                      : parts.filter((item) => item.service_id !== service.id))} />
                  {service.name}
                </label>
                {part && <label>Quantity for {service.name} ({service.min.toLocaleString()}–{service.max.toLocaleString()} allowed)
                  <input type="number" min={service.min} max={service.max} required value={part.quantity}
                    onChange={(event) => setParts(parts.map((item) => item.service_id === service.id
                      ? { ...item, quantity: Number(event.target.value) } : item))} />
                </label>}
              </div>;
            })}
            <button disabled={busy || parts.length < 2 || parts.some((part) => {
              const service = assignable.find((item) => item.id === part.service_id);
              return !service || !Number.isInteger(part.quantity) || part.quantity < service.min || part.quantity > service.max;
            })}>Save bundle</button>
            {editing && <button type="button" onClick={() => {
              setEditing(null);
              setBundleName("");
              setPlatform("");
              setParts([]);
            }}>New bundle</button>}
          </form>
          {bundles.map((item) => <p key={item.id}>
            {item.name} · {item.platform} · {item.components.length} services{" "}
            <button disabled={busy} onClick={() => {
              setEditing(item);
              setBundleName(item.name);
              setPlatform(item.platform);
              setParts(item.components);
            }}>Edit</button>
            <button type="button" disabled={busy} onClick={async () => {
              if (!window.confirm(`Delete the bundle “${item.name}”?`)) return;
              setBusy(true);
              const result = await client.from("voxx_bundles").delete().eq("id", item.id);
              setMessage(result.error?.message ?? "Bundle deleted.");
              if (!result.error) refresh((value) => value + 1);
              setBusy(false);
            }}>Delete</button>
          </p>)}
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
