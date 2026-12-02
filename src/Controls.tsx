import { useEffect, useState } from "react";
import { PacedForm } from "./Pacing";
import { DripFeedAdmin } from "./DripFeedAdmin";
import { db, money, type Catalogue, type Service } from "./catalogue";
import { PlatformLogo } from "./PlatformLogo";
export function Rules({ schedule }: { schedule: boolean }) {
  return schedule ? <DripFeedAdmin /> : <PricingRules />;
}

function rulePlatform(selector: string, services: Service[]) {
  const service = services.find((item) => `live/${item.id}` === selector);
  const text = `${service?.category ?? ""} ${service?.name ?? ""}`.toLowerCase();
  return ["instagram", "youtube", "tiktok", "facebook", "twitter/x", "spotify", "telegram", "whatsapp", "discord", "threads", "linkedin", "twitch", "soundcloud", "reddit", "website traffic"].find((name) => text.includes(name)) ?? "other";
}

function PricingRules() {
  const [rows, setRows] = useState<Record<string, string | number>[]>([]),
    [msg, tell] = useState(""),
    [v, refresh] = useState(0),
    [catalogue, setCatalogue] = useState<Service[]>([]),
    [scope, setScope] = useState("service");
  const table = "voxx_rules";
  useEffect(() => {
    let active = true;
    if (!db) return;
    Promise.all([db.from(table).select("*"), db.rpc("voxx_catalogue", { manage: true })])
      .then(([rules, catalog]) => {
        if (!active) return;
        setRows(rules.data ?? []);
        setCatalogue(((catalog.data as Catalogue | null)?.items ?? []).filter((item) => item.type === "Default"));
        if (rules.error || catalog.error) tell(rules.error?.message ?? catalog.error?.message ?? "Pricing data unavailable.");
      });
    return () => {
      active = false;
    };
  }, [v, table]);
  return (
    <section className="panel form-panel catalog">
      <h3>Pricing rules</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = new FormData(form);
          const data = Object.fromEntries(values);
          data.scope = scope;
          const r = await db!.from(table).upsert(data);
          tell(r.error?.message ?? "Rule saved.");
          if (!r.error) { form.reset(); setScope("service"); }
          refresh(v + 1);
        }}
      >
        <label>
          Rule
          <select name="scope" value={scope} onChange={(event) => setScope(event.target.value)}>
            {["service", "category", "discount", "margin"].map((k) => (
              <option key={k} value={k}>{({ service: "One service", category: "Service category", discount: "Account discount", margin: "Minimum margin" } as Record<string,string>)[k]}</option>
            ))}
          </select>
        </label>
        {scope === "service" ? <label>Choose a catalogue service<select name="selector" required defaultValue=""><option value="" disabled>Select a service</option>{catalogue.map((item) => <option key={item.id} value={`live/${item.id}`}>{item.category} · {item.name} · ID {item.id}</option>)}</select></label>
          : scope === "category" ? <label>Choose a service category<select name="selector" required defaultValue=""><option value="" disabled>Select a category</option>{[...new Set(catalogue.map((item) => item.category))].sort().map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            : <label>{scope === "discount" ? "Account role or pricing tier" : "Minimum margin rule"}<input name="selector" required placeholder={scope === "margin" ? "global" : "customer, reseller, or tier name"} defaultValue={scope === "margin" ? "global" : undefined} /></label>}
        <p>
          Choose the service or category directly. Discounts match an account role or pricing tier; the minimum margin uses the global rule.
        </p>
        <label>
          Percentage
          <input name="value" type="number" step=".01" min="0" max="99.99" required />
        </label>
        <button>Save rule</button>
      </form>
      <p role="status">{msg}</p>
      {rows.map((r) => (
        <article
          className="pricing-rule"
          key={String(r.scope) + "/" + String(r.selector)}
        >
          <div className="pricing-rule-description">{r.scope === "service" && <PlatformLogo name={rulePlatform(String(r.selector), catalogue)} />}<span><strong>{String(r.scope)}</strong><small>{String(r.selector)}{r.scope === "service" && catalogue.find((service) => `live/${service.id}` === r.selector) ? ` · ${catalogue.find((service) => `live/${service.id}` === r.selector)?.name}` : ""}</small></span><b>{r.value}%</b></div>
          <button type="button"
            onClick={async () => {
              const result = await db!.from(table).delete().eq("scope", r.scope).eq("selector", r.selector);
              tell(result.error?.message ?? "Rule removed.");
              refresh(v + 1);
            }}
          >
            Remove rule
          </button>
        </article>
      ))}
    </section>
  );
}
export function Schedule({
  service,
  minimum,
  waived,
  linkPlaceholder = "https://your-public-profile-or-post-link",
}: {
  service: number;
  minimum: number;
  waived: boolean;
  linkPlaceholder?: string;
}) {
  const [adaptive, setAdaptive] = useState<boolean | null | undefined>(
      undefined,
    );
  useEffect(() => {
    let active = true;
    db?.from("voxx_pacing")
      .select("enabled")
      .eq("service_id", service)
      .maybeSingle()
      .then((r) => {
        if (active) setAdaptive(r.error ? false : (r.data?.enabled ?? null));
      });
    return () => {
      active = false;
    };
  }, [service]);
  const [qty, setQty] = useState(String(Math.max(1, minimum)));
  const units = Number(qty);
  const [ruleAvailable, setRuleAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    db?.from("voxx_schedule_rules")
      .select("service_id")
      .eq("service_id", service)
      .maybeSingle()
      .then((r) => {
        if (active) setRuleAvailable(!!r.data && !r.error);
      });
    return () => {
      active = false;
    };
  }, [service]);
  useEffect(() => {
    if (adaptive !== true || ruleAvailable !== true) return;
    requestAnimationFrame(() => document.getElementById("drip-feed-quantity")?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [service, adaptive, ruleAvailable]);
  if (adaptive === undefined) return <p>Loading pacing policy...</p>;
  if (ruleAvailable === null) return <p>Checking Drip Feed settings…</p>;
  if (!ruleAvailable || adaptive === false)
    return <div className="drip-unavailable"><strong>Drip Feed isn’t enabled for this service yet.</strong><p>Choose a service marked “Drip Feed available” or ask an admin to enable this service in Drip Feed settings.</p></div>;
  if (!Number.isSafeInteger(units) || units < minimum)
    return <><label>Total order quantity<input required type="number" step="1" min={minimum} value={qty} onChange={(event) => setQty(event.target.value)} /></label><p>Enter a whole quantity of at least {minimum.toLocaleString()} units.</p></>;
  return (
    <>
      <label id="drip-feed-quantity">Total order quantity<input required type="number" step="1" min={minimum} value={qty} onChange={(event) => setQty(event.target.value)} /></label>
      <PacedForm waived={waived} service={service} units={units} linkPlaceholder={linkPlaceholder} />
    </>
  );
}
type Campaign = {
  wallet_waived: boolean;
  pacing_quote: {
    duration: number;
    total: number;
    pace: string;
    batches: { offset: number; quantity: number }[];
  } | null;
  id: string;
  service_id: number;
  state: string;
  runs: number;
  units: number;
  start_at: string;
  created_at: string;
};
export function Campaigns({ admin, user }: { admin: boolean; user: string }) {
  const [rows, setRows] = useState<Campaign[]>([]),
    [msg, tell] = useState(""),
    [v, refresh] = useState(0),
    [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    if (db && user) {
      let q = db
        .from("voxx_campaigns")
        .select("id,service_id,state,runs,units,start_at,created_at,pacing_quote,wallet_waived")
        .order("created_at", { ascending: false })
        .limit(100);
      if (!admin) q = q.eq("owner_id", user);
      q.then((r) => {
        if (active) {
          setRows(r.data ?? []);
          if (r.error) tell(r.error.message);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [user, admin, v]);
  async function change(campaign: Campaign, action: string) {
    if (!db || busy) return;
    const label = action === "approve" ? "Approve this Drip Feed campaign and allow dispatch?" : action === "cancel" ? "Cancel this Drip Feed campaign? Orders already accepted by the provider may continue." : `${action === "pause" ? "Pause" : "Resume"} this Drip Feed campaign?`;
    if (!window.confirm(label)) return;
    setBusy(campaign.id); tell("");
    try {
      const response = await db.rpc("voxx_campaign_state", { campaign: campaign.id, action });
      if (response.error) throw response.error;
      tell(action === "approve" ? "Campaign approved. Scheduled orders will dispatch when due." : `Campaign ${action === "cancel" ? "cancelled" : action === "pause" ? "paused" : "resumed"}.`);
      refresh((value) => value + 1);
    } catch (error) { tell((error as Error).message || "Campaign could not be updated."); }
    finally { setBusy(""); }
  }
  return <section className="campaign-history">
    <header className="campaign-history-heading"><div><h2>Drip Feed history</h2><p>Review each multi-order delivery plan and manage its status.</p></div><button type="button" onClick={() => refresh((value) => value + 1)}>Refresh history</button></header>
    <p role="status">{msg}</p>
    {!rows.length && <div className="campaign-history-empty"><strong>No Drip Feed plans yet</strong><span>Plans you submit will appear here with their pace, order count, timing and current status.</span></div>}
    {rows.map((c) => {
      const actions = [
        ...(admin && c.state === "Review" ? [["approve", "Approve plan"]] : []),
        ...(c.state === "Active" ? [["pause", "Pause plan"]] : []),
        ...(c.state === "Paused" ? [["resume", "Resume plan"]] : []),
        ...(["Active", "Paused", "Review"].includes(c.state) ? [["cancel", "Cancel plan"]] : []),
      ];
      return <article className="campaign-history-card" key={c.id}>
        <header><div><small>Service ID {c.service_id}</small><h3>{c.pacing_quote?.pace ? `${c.pacing_quote.pace[0].toUpperCase()}${c.pacing_quote.pace.slice(1)} Drip Feed` : "Drip Feed plan"}</h3></div><span className={`campaign-history-state is-${c.state.toLowerCase()}`}>{c.state}</span></header>
        {c.wallet_waived && <p className="campaign-history-admin">Admin plan · wallet charge {money(0)}</p>}
        <dl><div><dt>Total quantity</dt><dd>{c.units.toLocaleString()} units</dd></div><div><dt>Separate provider orders</dt><dd>{c.pacing_quote?.batches.length ?? c.runs}</dd></div><div><dt>Planned duration</dt><dd>{c.pacing_quote ? `${c.pacing_quote.duration} min` : "—"}</dd></div><div><dt>Plan created</dt><dd>{new Date(c.created_at).toLocaleString()}</dd></div><div><dt>First dispatch</dt><dd>{new Date(c.start_at).toLocaleString()}</dd></div><div><dt>Plan total</dt><dd>{c.wallet_waived ? "Admin · " : ""}{money(c.pacing_quote?.total ?? 0)}</dd></div></dl>
        {c.pacing_quote && <details className="campaign-history-batches"><summary>Show planned order times and quantities</summary><ol>{c.pacing_quote.batches.map((batch, index) => <li key={`${batch.offset}-${index}`}><b>Order {String(index + 1).padStart(2, "0")}</b><span>{batch.quantity.toLocaleString()} units</span><time>{index === 0 ? "At start" : `+${batch.offset} min`}</time></li>)}</ol></details>}
        <footer><a href={(admin ? "/admin/orders/" : "/orders/") + c.id}>View live order progress</a>{actions.length > 0 && <div className="campaign-history-actions">{actions.map(([action, text]) => <button type="button" key={action} disabled={!!busy} className={action === "cancel" ? "is-secondary" : ""} onClick={() => void change(c, action)}>{busy === c.id ? "Updating…" : text}</button>)}</div>}</footer>
      </article>;
    })}
  </section>;
}
