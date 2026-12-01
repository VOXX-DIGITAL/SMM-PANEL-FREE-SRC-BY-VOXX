import { BalanceAfter } from "./WalletDisplay";
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { bookOrder, WaiverField } from "./booking";
import { ConfirmedProgress } from "./ProgressGraph";
import { db, money, type Catalogue } from "./catalogue";
type Policy = {
  provider_capacity: number | null;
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
};
const fields: [
  Exclude<keyof Policy, "enabled" | "service_id" | "provider_capacity" | "hourly_fee">,
  string,
  number,
  number,
][] = [
  ["slow_hourly", "Slow delivery target · units per hour", 1, 1000000000],
  ["medium_hourly", "Fastest allowed target · units per hour", 2, 1000000000],
  ["batch_min", "Smallest order in a batch · units", 1, 2147483647],
  ["batch_max", "Largest order in a batch · units", 1, 2147483647],
  ["target_gap", "Usual time between orders · minutes", 1, 10080],
  ["qty_variation", "Batch size randomization · %", 0, 90],
  ["time_variation", "Timing randomization · %", 0, 90],
  ["max_duration", "Maximum total delivery time · minutes", 1, 525600],
  ["fast_pace_fee", "Extra fee for Fast · INR", 0, 99999999],
];
type EditablePolicyKey = (typeof fields)[number][0];
export function PaceAdmin({ service, providerMin, providerMax, open = false }: { service: number; providerMin: number; providerMax: number; open?: boolean }) {
  const [config, setConfig] = useState<Policy | null>(null),
    [message, tell] = useState(""),
    [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<EditablePolicyKey, number>>>({});
  const [activePreset, setActivePreset] = useState("");
  const [expanded, setExpanded] = useState(open);
  const validProviderRange = Number.isSafeInteger(providerMin) && Number.isSafeInteger(providerMax) && providerMin >= 1 && providerMax >= providerMin;
  useEffect(() => { if (open) setExpanded(true); }, [open]);
  useEffect(() => {
    let active = true;
    db!
      .from("voxx_pacing")
      .select("*")
      .eq("service_id", service)
      .maybeSingle()
      .then((r) => {
        if (active) {
          setConfig(r.data);
          setDraft({});
          setReady(!r.error);
          if (r.error) tell(r.error.message);
        }
      });
    return () => {
      active = false;
    };
  }, [service]);

  function applyPreset(name: "safe" | "balanced" | "fast") {
    if (!config) return;
    const safe = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)));
    const slow = name === "safe"
      ? safe(config.slow_hourly * .75, 1, 999999999)
      : name === "fast"
        ? safe(config.slow_hourly * 1.15, 1, 999999999)
        : config.slow_hourly;
    const medium = name === "safe"
      ? safe(config.medium_hourly * .8, slow + 1, 1000000000)
      : name === "fast"
        ? safe(config.medium_hourly * 1.25, slow + 1, 1000000000)
        : Math.max(slow + 1, config.medium_hourly);
    const next: Partial<Record<EditablePolicyKey, number>> = name === "safe"
      ? {
          slow_hourly: slow,
          medium_hourly: medium,
          target_gap: safe(Math.max(config.target_gap, 30), 1, 10080),
          qty_variation: 5,
          time_variation: 8,
        }
      : name === "fast"
        ? {
            slow_hourly: slow,
            medium_hourly: medium,
            target_gap: safe(config.target_gap * .8, 1, 10080),
            qty_variation: Math.max(config.qty_variation, 45),
            time_variation: Math.max(config.time_variation, 40),
          }
        : {
            slow_hourly: config.slow_hourly,
            medium_hourly: config.medium_hourly,
            target_gap: config.target_gap,
            qty_variation: Math.max(config.qty_variation, 30),
            time_variation: Math.max(config.time_variation, 25),
          };
    setDraft((current) => ({ ...current, ...next }));
    setActivePreset(name);
    tell(`${name === "safe" ? "Slow & safe" : name === "fast" ? "Fast" : "Balanced"} values filled in. Review them and save to apply.`);
  }
  return (
    <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>Set batch size, speed and timing</summary>
      {ready && (
        <form
          className="pace-admin-form"
          key={String(config?.service_id)}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const data = Object.fromEntries(
              fields.map(([key]) => [key, Number(form.get(key))]),
            );
            if (
              data.medium_hourly <= data.slow_hourly ||
              data.batch_max < data.batch_min ||
              !validProviderRange ||
              data.batch_min < providerMin ||
              data.batch_max > providerMax
            ) {
              tell(!validProviderRange
                ? "The provider’s min/max order limits are unavailable for this service. Refresh the catalogue before saving."
                : data.batch_min < providerMin || data.batch_max > providerMax || data.batch_max < data.batch_min
                  ? `Set each batch order between ${providerMin.toLocaleString()} and ${providerMax.toLocaleString()} units, and keep the minimum below the maximum.`
                  : "Set the fastest allowed target above the Slow target.");
              return;
            }
            const r = await db!
              .from("voxx_pacing")
              .upsert({
                ...data,
                service_id: service,
                enabled: form.has("enabled"),
                provider_capacity: form.get("capacity")
                  ? Number(form.get("capacity"))
                  : null,
              })
              .select()
              .single();
            if (!r.error) setConfig(r.data);
            if (!r.error) {
              setDraft({});
              setActivePreset("");
            }
            tell(r.error?.message ?? "Pacing policy saved.");
          }}
        >
          <p className="pace-admin-description">
            Each batch is a separate provider order. VOXX randomly splits the total across batches, while keeping every order inside the range below and the provider’s current limits. Slow, Balanced and Fast only change the pace within the service’s speed and timing limits.
          </p>
          <div className="pace-admin-presets" aria-label="Fill timing preset values">
            <span><Sparkles size={15} /> Fill a starting preset</span>
            <button type="button" className={activePreset === "safe" ? "selected" : ""} onClick={() => applyPreset("safe")}>Slow &amp; safe</button>
            <button type="button" className={activePreset === "balanced" ? "selected" : ""} onClick={() => applyPreset("balanced")}>Balanced</button>
            <button type="button" className={activePreset === "fast" ? "selected" : ""} onClick={() => applyPreset("fast")}>Fast</button>
            <small>Slow uses smaller changes; Balanced uses moderate changes; Fast uses wider changes and may add the Fast fee. Presets fill the fields—save to apply them.</small>
          </div>
          <label className="pace-enable-row">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={config?.enabled ?? true}
            />
            <span>Enable Smart Drip Feed and dispatch</span>
          </label>
          <label className="pace-admin-capacity">
            Provider speed limit (units/hour, optional)
            <input
              name="capacity"
              type="number"
              min="1"
              max="1000000000"
              defaultValue={config?.provider_capacity ?? ""}
            />
          </label>
          <section className="pace-admin-batch-range" aria-label="Allowed quantity in each provider order">
            <div><strong>Quantity in each batch order</strong><span>Provider allows {providerMin.toLocaleString()}–{providerMax.toLocaleString()} units per order. VOXX randomizes between the limits you set here.</span></div>
            <label>Smallest order · units<input required type="number" name="batch_min" min={providerMin} max={providerMax} step="1" value={draft.batch_min ?? config?.batch_min ?? ""} onChange={(event) => { setDraft((current) => ({ ...current, batch_min: Number(event.target.value) })); setActivePreset(""); }} /></label>
            <label>Largest order · units<input required type="number" name="batch_max" min={providerMin} max={providerMax} step="1" value={draft.batch_max ?? config?.batch_max ?? ""} onChange={(event) => { setDraft((current) => ({ ...current, batch_max: Number(event.target.value) })); setActivePreset(""); }} /></label>
            {validProviderRange && config && (config.batch_min < providerMin || config.batch_max > providerMax || config.batch_min > config.batch_max) && <p role="alert">The saved batch range no longer fits this provider’s current limits. Adjust it before saving.</p>}
          </section>
          {fields.filter(([key]) => key !== "batch_min" && key !== "batch_max").map(([key, label, min, max]) => (
            <label key={key}>
              {label}
              <input
                required
                type="number"
                name={key}
                min={min}
                max={max}
                step={key === "fast_pace_fee" ? ".01" : "1"}
                value={draft[key] ?? config?.[key] ?? ""}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, [key]: Number(event.target.value) }));
                  setActivePreset("");
                }}
              />
            </label>
          ))}
          <button>Save pacing policy</button>
        </form>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
type Pace = "slow" | "medium" | "fast";
type Quote = {
  pace: Pace;
  duration: number;
  quantity: number;
  hourly: number;
  rate: number;
  subtotal: number;
  baseFee: number;
  hourFee: number;
  samples: number;
  capacity: number | null;
  qtyVariation: number;
  timeVariation: number;
  maxQtyVariation: number;
  maxTimeVariation: number;
  fee: number;
  total: number;
  batches: { offset: number; quantity: number; amount: number }[];
};
function duration(minutes: number) {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return (
    [h ? h + " h" : "", m ? m + " min" : ""].filter(Boolean).join(" ") ||
    "0 min"
  );
}
export function PacedForm({
  service,
  waived,
  units,
  linkPlaceholder = "https://your-public-profile-or-post-link",
}: {
  service: number;
  units: number;
  waived: boolean;
  linkPlaceholder?: string;
}) {
  const [pace, setPace] = useState<Pace>("slow"),
    [quantityVariation, setQuantityVariation] = useState<number | null>(null),
    [timeVariation, setTimeVariation] = useState<number | null>(null),
    [seed, newSeed] = useState(() => crypto.randomUUID());
  const [quotes, setQuotes] = useState<Partial<Record<Pace, Quote>>>({}),
    [status, tell] = useState(""),
    [issue, setIssue] = useState(""),
    [loading, load] = useState(true),
    [updating, setUpdating] = useState(false),
    [busy, setBusy] = useState(false),
    [booked, setBooked] = useState(false),
    [rev, reload] = useState(0);
  const [batchLimits, setBatchLimits] = useState<{ providerMin: number; providerMax: number; min: number; max: number } | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all([
      db!.rpc("voxx_catalogue", { manage: false }),
      db!.from("voxx_pacing").select("batch_min,batch_max").eq("service_id", service).maybeSingle(),
    ]).then(([catalogue, policy]) => {
      if (!active) return;
      const item = ((catalogue.data as Catalogue | null)?.items ?? []).find((entry) => entry.id === service);
      if (catalogue.error || policy.error || !item || !policy.data) {
        setBatchLimits(null);
        return;
      }
      setBatchLimits({
        providerMin: item.min,
        providerMax: item.max,
        min: Math.max(item.min, policy.data.batch_min),
        max: Math.min(item.max, policy.data.batch_max),
      });
    }).catch(() => { if (active) setBatchLimits(null); });
    return () => { active = false; };
  }, [service]);
  useEffect(() => {
    let active = true;
    setIssue("");
    tell("");
    setUpdating(true);
    setBooked(false);
    if (!Object.keys(quotes).length) load(true);
    const modes: Pace[] = ["slow", "medium", "fast"];
    const timer = setTimeout(async () => {
      try {
        const next: Partial<Record<Pace, Quote>> = {};
        let why = "";
        await Promise.all(
          modes.map(async (key) => {
            const r = await db!.rpc("voxx_paced_quote_editable", {
              service_number: service,
              total_units: units,
              pace: key,
              requested_minutes: null,
              seed,
              quantity_variation: quantityVariation,
              time_variation: timeVariation,
            });
            if (!r.error) next[key] = r.data;
            else if (key === pace) why = r.error.message;
          }),
        );
        if (active) {
          setQuotes((current) => ({ ...current, ...next }));
          setIssue(why);
        }
      } catch {
        if (active) setIssue("Could not retrieve a quote.");
      } finally {
        if (active) { load(false); setUpdating(false); }
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [service, units, pace, seed, rev, quantityVariation, timeVariation]);
  const q = quotes[pace];
  let cumulative = 0;
  const curve = q?.batches.map((batch, index) => {
    cumulative += batch.quantity;
    return {
      x: 54 + (q.duration ? (batch.offset / q.duration) * 528 : (index / Math.max(1, q.batches.length - 1)) * 528),
      y: 142 - (q.quantity ? (cumulative / q.quantity) * 124 : 0),
      offset: batch.offset,
      uplift: batch.quantity,
      upliftPercent: q.quantity ? (batch.quantity / q.quantity) * 100 : 0,
      total: cumulative,
    };
  }) ?? [];
  const curvePoints = [{ x: 54, y: 142 }, ...curve].map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const ranked = (["slow", "medium", "fast"] as const)
    .filter((p) => quotes[p])
    .sort((a, b) => {
      return ({ slow: 0, medium: 1, fast: 2 })[a] - ({ slow: 0, medium: 1, fast: 2 })[b];
    });
  const recommended = ranked[0];
  return (
    <section className="paced-form" aria-label="Variable order pacing">
      <section className="drip-about" aria-labelledby="drip-about-title">
        <div className="drip-about-heading"><small>ABOUT VOXX DRIP FEED</small><h3 id="drip-about-title">How paced delivery works</h3><p>VOXX splits one order into smaller batches and spaces them over time. The plan starts after you submit and uses this service’s enabled limits.</p></div>
        <ol className="drip-about-steps">
          <li><b>Choose a pace</b><span>Slow &amp; safe, Balanced, or Fast adjusts the plan within provider limits.</span></li>
          <li><b>Personalize</b><span>Adjust quantity and time variation where the service allows it.</span></li>
          <li><b>Review and submit</b><span>Check the price, batch times, quantities, and graph before confirming.</span></li>
        </ol>
        <p className="drip-organic-note"><strong>Organic-style delivery:</strong> VOXX sends the order in a gradual flow using smaller, time-spaced batches. “Organic-style” describes the pacing; actual delivery and engagement depend on the selected service and platform.</p>
      </section>
      <h3>Choose your Drip Feed pace</h3>
      <p>Each option updates the quote and batch graph together. All times are measured from the first batch.</p>
      <div className="pace-presets" role="group" aria-label="Drip Feed pace">
        <button type="button" aria-pressed={pace === "slow"} className={pace === "slow" ? "selected" : ""} onClick={() => setPace("slow")}>Slow and safe</button>
        <button type="button" aria-pressed={pace === "medium"} className={pace === "medium" ? "selected" : ""} onClick={() => setPace("medium")}>Balanced</button>
        <button type="button" aria-pressed={pace === "fast"} className={pace === "fast" ? "selected" : ""} onClick={() => setPace("fast")}>Fast</button>
      </div>
      {(loading || updating) && <p role="status">{loading ? "Calculating Drip Feed options…" : "Updating the Drip Feed preview…"}</p>}
      {!loading && (
        <>
          {(["slow", "medium", "fast"] as const).map((p) => {
            const option = quotes[p];
            return (
              option && (
                <p key={p}>
                  <strong>
                    {{ slow: "Slow & safe", medium: "Balanced", fast: "Fast" }[p]}
                    {p === recommended
                      ? " · recommended"
                      : ""}
                  </strong>{" "}
                  · {duration(option.duration)} · {option.hourly} units/hour ·{" "}
                  {money(option.total)}
                </p>
              )
            );
          })}
          {issue && <p role="alert">{issue}</p>}
          {q && (
            <>
              <section className="jitter-controls" aria-label="Personalize delivery variation">
                <h4>Adjust batch size and timing</h4>
                <p>VOXX splits your total into separate provider orders and creates a new random pattern for this quote.</p>
                <p className="drip-batch-range-note">{batchLimits && batchLimits.min <= batchLimits.max
                  ? <>Provider allows <b>{batchLimits.providerMin.toLocaleString()}–{batchLimits.providerMax.toLocaleString()}</b> units per order. This Drip Feed uses <b>{batchLimits.min.toLocaleString()}–{batchLimits.max.toLocaleString()}</b> per batch; every batch stays within that range.</>
                  : "Each batch stays within the provider and admin quantity limits. The quote checks that the total can be split into valid orders."}</p>
                <label>
                  How much can each batch size vary? <strong>{quantityVariation ?? q.qtyVariation}%</strong>
                  <input type="range" min="0" max={q.maxQtyVariation} step="1" value={quantityVariation ?? q.qtyVariation} onChange={(e) => setQuantityVariation(Number(e.target.value))} />
                  <small>0% makes batch sizes as even as possible. Higher values allow more random change, while keeping every order inside its quantity limits. Maximum for this service: {q.maxQtyVariation}%.</small>
                </label>
                <label>
                  How much can the gap between orders vary? <strong>{timeVariation ?? q.timeVariation}%</strong>
                  <input type="range" min="0" max={q.maxTimeVariation} step="1" value={timeVariation ?? q.timeVariation} onChange={(e) => setTimeVariation(Number(e.target.value))} />
                  <small>Admin service limit: up to {q.maxTimeVariation}%.</small>
                </label>
              </section>
              <h4>
                {q.quantity.toLocaleString()} units across {q.batches.length}{" "}
                batches
              </h4>
              <p>
                {duration(q.duration)} planned · {q.hourly} units/hour average
              </p>
              <p>
                Service rate {money(q.rate)} per 1,000 · service subtotal{" "}
                {money(q.subtotal)}. Drip Feed fee {money(q.baseFee)} +{" "}
                {money(q.hourFee)}/hour = {money(q.fee)}.
              </p>
              <BalanceAfter charge={waived ? 0 : q.total} />
              <strong>{waived ? "Wallet charge " + money(0) + " (retail value " + money(q.total) + ")" : "Total " + money(q.total)}</strong>
              <p>
                {q.capacity
                  ? "Verified provider ceiling: " + q.capacity + " units/hour. "
                  : ""}
                {q.samples >= 3
                  ? "Pacing uses recent verified completion times."
                  : "Pacing uses the configured service limits."}
              </p>
              <section className="drip-delivery-preview" aria-label="Delivery curve preview">
                <div className="drip-chart-heading"><div><small>DRIP FEED PREVIEW</small><strong>Planned delivery over time</strong></div><span>{q.batches.length} runs · {duration(q.duration)}</span><button type="button" className="drip-shuffle-button" disabled={updating || busy} onClick={() => newSeed(crypto.randomUUID())}>Shuffle pattern</button></div>
                <svg viewBox="0 0 600 160" role="img" aria-label={`Planned delivery reaches ${q.quantity.toLocaleString()} units over ${duration(q.duration)}.`} preserveAspectRatio="none">
                  <path d="M54 142 H582 M54 80 H582 M54 18 H582" className="drip-chart-grid" />
                  <text x="2" y="154" className="drip-chart-axis-label">0</text><text x="2" y="88" className="drip-chart-axis-label">{Math.round(q.quantity / 2).toLocaleString()}</text><text x="2" y="14" className="drip-chart-axis-label">{q.quantity.toLocaleString()}</text>
                  <polygon points={`${curvePoints} 582,142`} className="drip-chart-area" />
                  <polyline points={curvePoints} className="drip-chart-line" />
                  {curve.map((point, index) => <g key={`${point.offset}-${index}`}><line className="drip-chart-marker" x1={point.x} y1={point.y} x2={point.x} y2="142" /><circle cx={point.x} cy={point.y} r="4" className="drip-chart-dot"><title>{duration(point.offset)} from order placement · +{point.uplift.toLocaleString()} units (+{point.upliftPercent.toFixed(1)}%) · {point.total.toLocaleString()} cumulative</title></circle></g>)}
                </svg>
                <div className="drip-chart-axis"><span>START</span><span>{q.quantity.toLocaleString()} planned units</span><span>FINISH</span></div>
                <div className="drip-chart-timeline" aria-label="Batch times and quantity increases from order placement">{curve.filter((_, index) => index === 0 || index === curve.length - 1 || index % Math.max(1, Math.ceil(curve.length / 4)) === 0).map((point, index) => <span key={`${point.offset}-${index}`}><time>{point.offset === 0 ? "Order placed" : `+${duration(point.offset)}`}</time><b>+{point.uplift.toLocaleString()} <small>+{point.upliftPercent.toFixed(1)}%</small></b></span>)}</div>
              </section>
              <div className="drip-run-preview"><strong>Drip Feed batch plan</strong><ol>{q.batches.slice(0, 5).map((batch, index) => <li key={`${batch.offset}-${index}`}><span>RUN {String(index + 1).padStart(2, "0")}</span><time>{duration(batch.offset)} from start</time><b>+{batch.quantity.toLocaleString()}</b></li>)}</ol>{q.batches.length > 5 && <small>+ {q.batches.length - 5} more batches</small>}</div>
              <details>
                <summary>View batch times and quantities</summary>
                <table>
                  <thead>
                    <tr>
                      <th>From start</th>
                      <th>Units</th>
                      <th>Charge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.batches.map((b) => (
                      <tr key={b.offset}>
                        <td>{duration(b.offset)}</td>
                        <td>{b.quantity}</td>
                        <td>{money(b.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (booked || busy) return;
                  const f = new FormData(e.currentTarget);
                  setBusy(true);
                  try {
                    const r = await bookOrder("voxx_book_paced_editable", {
                      service_number: service,
                      total_units: units,
                      pace,
                      requested_minutes:
                        null,
                      seed,
                      quantity_variation: quantityVariation,
                      time_variation: timeVariation,
                      target_url: String(f.get("url")),
                      start_time: new Date(Date.now() + 60_000).toISOString(),
                      accepted: q,
                    }, f, waived);
                    if (r.error) throw r.error;
                    if (!r.data) throw Error("Drip Feed response was empty.");
                    setBooked(true);
                    tell(r.sandbox
                      ? "Sandbox preview complete. No payment, database order, or provider request was created."
                      : waived
                      ? "Admin Drip Feed " + r.data + " submitted. VOXX wallet charge skipped; connected provider balance may be used."
                      : "Drip Feed " + r.data + " is awaiting approval.");
                  } catch (e) {
                    tell((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label id="order-entry">
                  Target URL
                  <input required name="url" type="url" pattern="https://.*" placeholder={linkPlaceholder} />
                </label>
                <p className="drip-start-note">VOXX starts Drip Feed automatically when you place the order. No date or start time is needed.</p>
                {waived && <WaiverField />}
                <div className="drip-actions"><button disabled={busy || booked || updating || !!issue}>
                  {waived ? "Submit admin Drip Feed · skip wallet" : "Confirm " + money(q.total) + " Drip Feed"}
                </button></div>
              </form>
            </>
          )}
          {!booked && q && (
            <div className="drip-actions">
            <button disabled={busy} onClick={() => reload((v) => v + 1)}>
              Refresh quote
            </button>
            </div>
          )}
          {booked && (
            <ConfirmedProgress key={seed} id={seed} requested={units} />
          )}
          {booked && (
            <div className="drip-actions">
            <button onClick={() => newSeed(crypto.randomUUID())}>
              Create another Drip Feed order
            </button>
            </div>
          )}
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
