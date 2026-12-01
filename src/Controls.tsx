import { useEffect, useState } from "react";
import { PacedForm } from "./Pacing";
import { DripFeedAdmin } from "./DripFeedAdmin";
import { db, money } from "./catalogue";
export function Rules({ schedule }: { schedule: boolean }) {
  return schedule ? <DripFeedAdmin /> : <PricingRules />;
}

function PricingRules() {
  const [rows, setRows] = useState<Record<string, string | number>[]>([]),
    [msg, tell] = useState(""),
    [v, refresh] = useState(0);
  const table = "voxx_rules";
  useEffect(() => {
    let active = true;
    db?.from(table)
      .select("*")
      .then((r) => {
        if (active) {
          setRows(r.data ?? []);
          if (r.error) tell(r.error.message);
        }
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
          const data = Object.fromEntries(new FormData(form));
          const r = await db!.from(table).upsert(data);
          tell(r.error?.message ?? "Rule saved.");
          if (!r.error) form.reset();
          refresh(v + 1);
        }}
      >
        <label>
          Rule
          <select name="scope">
            {["category", "service", "discount", "margin"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Applies to
          <input name="selector" required />
        </label>
        <p>
          Use the exact category, live/service ID (for example live/42),
          account role or pricing tier, or global for the minimum margin.
        </p>
        <label>
          Percentage
          <input name="value" type="number" step=".01" min="0" required />
        </label>
        <button>Save rule</button>
      </form>
      <p role="status">{msg}</p>
      {rows.map((r) => (
        <article
          className="panel"
          key={String(r.scope) + "/" + String(r.selector)}
        >
          <p>
            {r.scope} · {r.selector} · {r.value}%
          </p>
          <button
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
};
export function Campaigns({ admin, user }: { admin: boolean; user: string }) {
  const [rows, setRows] = useState<Campaign[]>([]),
    [msg, tell] = useState(""),
    [v, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    if (db && user) {
      let q = db
        .from("voxx_campaigns")
        .select("id,service_id,state,runs,units,start_at,pacing_quote,wallet_waived")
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
  return (
    <section className="panel">
      <button onClick={() => refresh(v + 1)}>Refresh Drip Feed history</button>
      <p role="status">{msg}</p>
      {!rows.length && <p>No Drip Feed orders to display.</p>}
      {rows.map((c) => (
        <article key={c.id}>
          <h3>Service #{c.service_id}</h3>
          {c.wallet_waived && <p>Admin Drip Feed · wallet charge {money(0)}</p>}
          <p>
            {c.state} ·{" "}
            {c.pacing_quote
              ? c.units +
                " units over " +
                c.pacing_quote.duration +
                " min  ·  " +
                c.pacing_quote.pace +
                "  ·  " +
                money(c.pacing_quote.total)
              : c.runs + " runs of " + c.units}{" "}
            · {new Date(c.start_at).toLocaleString()}
          </p>
          {c.pacing_quote && (
            <details>
              <summary>Quoted price and planned batches</summary>
              {c.pacing_quote.batches.map((b) => (
                <p key={b.offset}>
                  +{b.offset} min · {b.quantity} units
                </p>
              ))}
            </details>
          )}
          {[
            ...(admin && c.state === "Review" ? ["approve"] : []),
            ...(c.state === "Active" ? ["pause"] : []),
            ...(c.state === "Paused" ? ["resume"] : []),
            ...(["Active", "Paused", "Review"].includes(c.state)
              ? ["cancel"]
              : []),
          ].map((a) => (
            <button
              key={a}
              onClick={async () => {
                const r = await db!.rpc("voxx_campaign_state", {
                  campaign: c.id,
                  action: a,
                });
                tell(r.error?.message ?? "Updated");
                refresh(v + 1);
              }}
            >
              {a}
            </button>
          ))}
        </article>
      ))}
    </section>
  );
}
