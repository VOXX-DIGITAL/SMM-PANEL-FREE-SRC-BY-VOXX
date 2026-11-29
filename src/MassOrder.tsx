import { useEffect, useMemo, useState } from "react";
import { db, money, type Catalogue } from "./catalogue";

type Parsed = { line: number; service: number; url: string; quantity: number };
type Result = { id: string; service: number };

function parseLines(value: string) {
  const parsed: Parsed[] = [];
  const errors: string[] = [];
  value.split(/\r?\n/).forEach((raw, index) => {
    const text = raw.trim();
    if (!text || text.startsWith("#")) return;
    const parts = text.split(/\s*[|,\t]\s*/);
    if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || !/^https:\/\//i.test(parts[1]) || !/^\d+$/.test(parts[2])) {
      errors.push(`Line ${index + 1}: use service ID | https://target | quantity.`);
      return;
    }
    parsed.push({ line: index + 1, service: Number(parts[0]), url: parts[1], quantity: Number(parts[2]) });
  });
  if (parsed.length > 20) errors.push("Submit up to 20 orders at a time.");
  if (!parsed.length && !errors.length) errors.push("Add at least one order line.");
  return { parsed, errors };
}

export function MassOrder() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => {
    let active = true;
    if (!db) { setSourceError("VOXX account connection is not configured."); return () => { active = false; }; }
    db.rpc("voxx_catalogue", { manage: false }).then(({ data, error }) => {
      if (!active) return;
      if (error) setSourceError("VOXX catalogue unavailable. Refresh and try again.");
      else setCatalogue(data as Catalogue);
    });
    return () => { active = false; };
  }, []);
  const { parsed, errors } = useMemo(() => parseLines(value), [value]);
  const quotes = parsed.map((line) => {
    const service = catalogue?.items.find((item) => item.id === line.service);
    const issue = !service ? "Service ID is not in the current VOXX catalogue."
      : service.type !== "Default" ? "This service type cannot be mass ordered."
      : line.quantity < service.min || line.quantity > service.max ? `Quantity must be ${service.min.toLocaleString()}–${service.max.toLocaleString()}.`
      : null;
    return { ...line, service, issue, total: service ? Math.round(service.price * line.quantity) / 1000 : 0 };
  });
  const quoteErrors = quotes.filter((row) => row.issue).map((row) => `Line ${row.line}: ${row.issue}`);
  const total = quotes.reduce((sum, row) => sum + row.total, 0);
  async function submit() {
    setMessage(""); setResults([]);
    if (!db || !catalogue || catalogue.source !== "live") { setMessage("Mass orders require the connected live VOXX catalogue."); return; }
    const issues = [...errors, ...quoteErrors];
    if (issues.length) { setMessage(issues.join(" ")); return; }
    const user = (await db.auth.getSession()).data.session?.user;
    if (!user) { setMessage("Sign in to submit orders."); return; }
    setBusy(true);
    try {
      const signature = JSON.stringify([user.id, quotes.map((row) => [row.service!.id, row.url, row.quantity, Math.round(row.total * 100) / 100])]);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signature));
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const storageKey = `voxx-mass/${user.id}/${hash}`;
      const previous = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as { service: number; target_url: string; units: number; token: string; expected_total: number }[];
      const lines = quotes.map((row, index) => ({
        service: row.service!.id,
        target_url: row.url,
        units: row.quantity,
        token: previous[index]?.service === row.service!.id && previous[index]?.target_url === row.url && previous[index]?.units === row.quantity
          ? previous[index].token : crypto.randomUUID(),
        expected_total: Math.round(row.total * 100) / 100,
      }));
      sessionStorage.setItem(storageKey, JSON.stringify(lines));
      const { data, error } = await db.rpc("voxx_mass_order", { lines });
      if (error) throw error;
      sessionStorage.removeItem(storageKey);
      setResults((data ?? []) as Result[]);
      setMessage(`${(data ?? []).length} orders submitted together for VOXX review.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Mass order could not be submitted.");
    } finally { setBusy(false); }
  }
  return <section className="panel mass-order catalog">
    <div className="workspace-page-heading"><div><small className="eyebrow">VOXX ORDERS</small><h2>Mass order</h2><p>Submit multiple service requests together using the current VOXX catalogue.</p></div><span>{catalogue?.items.length.toLocaleString() ?? "—"} services</span></div>
    <label htmlFor="mass-lines">One order per line · service ID | target URL | quantity</label>
    <textarea id="mass-lines" rows={9} spellCheck={false} placeholder={'# service ID | target URL | quantity\n123 | https://instagram.com/example | 1000'} value={value} onChange={(event) => setValue(event.target.value)} />
    <p className="mass-order-hint">Use a service ID from the catalogue. Links must start with https://. Orders are checked together against live service limits and prices.</p>
    {sourceError && <p role="alert">{sourceError}</p>}
    {parsed.length > 0 && <div className="mass-order-review"><div className="panel-title"><h3>Order review</h3><span>{parsed.length} / 20 lines</span></div>
      {quotes.map((row) => <div className="mass-order-row" key={row.line}><span>Line {row.line}</span><strong>{row.service?.name ?? `Service ${row.service}`}</strong><span>{row.quantity.toLocaleString()} × {money(row.service?.price ?? 0)} / 1,000</span><b>{row.issue ?? money(row.total)}</b></div>)}
      <div className="mass-order-total"><span>Combined estimated total</span><strong>{money(total)}</strong></div>
    </div>}
    <label className="mass-terms"><input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} /> I reviewed the VOXX service limits and terms for every line.</label>
    <button disabled={busy || !accepted || !catalogue || catalogue.source !== "live"} onClick={() => void submit()}>{busy ? "Submitting…" : `Submit ${parsed.length || "mass"} orders`}</button>
    {message && <p role="status">{message}</p>}
    {results.length > 0 && <ul className="mass-order-results">{results.map((item) => <li key={item.id}>Service {item.service} · <a href={`/orders/${item.id}`}>VOXX order {item.id}</a></li>)}</ul>}
  </section>;
}
