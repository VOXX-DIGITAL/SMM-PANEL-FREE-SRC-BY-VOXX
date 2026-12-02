import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CircleAlert, Dices, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { db, hasUsableQuantityRange, money, type Catalogue, type Service } from "./catalogue";

type Bundle = { id: string; name: string; platform: string; components: { service_id: number; quantity: number }[] };
type Rule = { service_id: number; min_minutes: number; max_minutes: number; max_runs: number; fee_inr: number };
type Policy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number; medium_hourly: number; provider_capacity: number | null; max_duration: number };
type Batch = { offset: number; quantities: Record<number, number> };
type BookingResult = { bundle_id: string; campaign_ids: string[] };
const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
function splitTotal(total: number, min: number, max: number, count: number) {
  let remaining = total - min * count;
  const capacity = max - min;
  return Array.from({ length: count }, (_, index) => {
    const minExtra = Math.max(0, remaining - capacity * (count - index - 1));
    const maxExtra = Math.min(capacity, remaining);
    const extra = index === count - 1 ? remaining : randomInt(minExtra, maxExtra);
    remaining -= extra;
    return min + extra;
  });
}

export function AdminBundleScheduler({ bundles }: { bundles: Bundle[] }) {
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [bundleId, setBundleId] = useState("");
  const [serviceTotals, setServiceTotals] = useState<Record<number, number>>({});
  const [gapMin, setGapMin] = useState("");
  const [gapMax, setGapMax] = useState("");
  const [runs, setRuns] = useState(5);
  const [paceIntent, setPaceIntent] = useState("balanced");
  const [target, setTarget] = useState("");
  const [keyword, setKeyword] = useState("");
  const [plan, setPlan] = useState<Batch[]>([]);
  const [planSource, setPlanSource] = useState<"smart" | "random" | "">("");
  const [selectedPriceBatch, setSelectedPriceBatch] = useState(0);
  const [token, setToken] = useState("");
  const [result, setResult] = useState<BookingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    if (!db) { setIssue("VOXX database connection is unavailable."); setLoading(false); return; }
    Promise.all([
      db.rpc("voxx_catalogue", { manage: true }),
      db.from("voxx_schedule_rules").select("service_id,min_minutes,max_minutes,max_runs,fee_inr"),
      db.from("voxx_pacing").select("service_id,enabled,batch_min,batch_max,medium_hourly,provider_capacity,max_duration"),
    ]).then(([catalogue, schedule, pacing]) => {
      if (!active) return;
      const failed = catalogue.error ?? schedule.error ?? pacing.error;
      if (failed) setIssue(failed.message);
      else {
        const live = catalogue.data as Catalogue;
        setServices(live.source === "live" ? live.items.filter((service) => service.type === "Default" && hasUsableQuantityRange(service)) : []);
        setRules((schedule.data ?? []) as Rule[]);
        setPolicies((pacing.data ?? []) as Policy[]);
        setIssue(live.source === "live" ? "" : "Bundle scheduling requires the connected live service catalogue.");
      }
      setLoading(false);
    }).catch((error: unknown) => { if (active) { setIssue((error as Error).message || "Could not load the live catalogue."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const selectedBundle = bundles.find((bundle) => bundle.id === bundleId) ?? null;
  const configured = useMemo(() => selectedBundle?.components.map((part) => {
    const service = services.find((item) => item.id === part.service_id);
    const rule = rules.find((item) => item.service_id === part.service_id);
    const policy = policies.find((item) => item.service_id === part.service_id && item.enabled);
    return { part, service, rule, policy };
  }) ?? [], [selectedBundle, services, rules, policies]);
  const validServices = configured.filter((part): part is typeof part & { service: Service; rule: Rule; policy: Policy } => !!part.service && !!part.rule && !!part.policy).map((part) => ({ ...part, batchMin: Math.max(part.service.min, part.policy.batch_min), batchMax: Math.min(part.service.max, part.policy.batch_max) }));
  const fullyEligible = configured.length >= 2 && configured.length === validServices.length && validServices.length <= 10;
  const common = fullyEligible ? {
    gapMin: Math.max(...validServices.map(({ rule }) => rule.min_minutes)),
    gapMax: Math.min(...validServices.map(({ rule }) => rule.max_minutes)),
    runs: Math.min(...validServices.map(({ rule }) => rule.max_runs)),
    duration: Math.min(...validServices.map(({ policy }) => policy.max_duration)),
  } : null;
  const totalUnits = plan.reduce((sum, batch) => sum + Object.values(batch.quantities).reduce((subtotal, quantity) => subtotal + quantity, 0), 0);
  const duration = plan.at(-1)?.offset ?? 0;
  const serviceCapacity = validServices.map(({ service, policy }) => ({
    service,
    limit: Math.min(policy.medium_hourly, policy.provider_capacity ?? policy.medium_hourly),
    total: plan.reduce((sum, batch) => sum + (batch.quantities[service.id] ?? 0), 0),
    required: duration > 0 ? plan.reduce((sum, batch) => sum + (batch.quantities[service.id] ?? 0), 0) * 60 / duration : Number.POSITIVE_INFINITY,
  }));
  const capacityFits = !!common && duration > 0 && duration <= common.duration && serviceCapacity.every((row) => row.required <= row.limit);
  const totalValue = plan.reduce((total, batch) => total + validServices.reduce((subtotal, row) => subtotal + row.service.price * (batch.quantities[row.service.id] ?? 0) / 1000, 0), 0);
  const bundleRatePerThousand = validServices.reduce((total, row) => total + row.service.price, 0);
  const scheduleFees = validServices.reduce((total, row) => total + Number(row.rule.fee_inr || 0), 0);
  const fullEstimate = totalValue + scheduleFees;
  const priceBatch = plan[selectedPriceBatch] ?? plan[0];
  const priceBatchValue = priceBatch ? validServices.reduce((total, row) => total + row.service.price * (priceBatch.quantities[row.service.id] ?? 0) / 1000, 0) : 0;
  const serviceTotalFits = validServices.every(({ service, batchMin, batchMax }) => {
    const total = serviceTotals[service.id];
    return Number.isSafeInteger(total) && total >= batchMin * runs && total <= batchMax * runs;
  });

  useEffect(() => {
    if (!common || common.gapMin > common.gapMax) return;
    setGapMin(String(common.gapMin));
    setGapMax(String(common.gapMax));
    setRuns(Math.min(5, common.runs));
    const initialRuns = Math.min(5, common.runs);
    setServiceTotals(Object.fromEntries(validServices.map(({ part, service, batchMin, batchMax }) => [service.id, Math.min(batchMax * initialRuns, Math.max(batchMin * initialRuns, part.quantity))])));
    setPlan([]); setToken(""); setResult(null); setIssue(""); setMessage("");
  }, [bundleId, common?.gapMin, common?.gapMax, common?.runs, common?.duration, policies, services]);

  function generatePlan() {
    if (!common || !fullyEligible) return;
    const shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isInteger(runs) || runs < 2 || runs > common.runs) { setIssue(`This bundle supports 2–${common.runs} synchronized batches.`); return; }
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }
    const totals = validServices.map(({ service, batchMin, batchMax }) => ({ service, batchMin, batchMax, total: serviceTotals[service.id] }));
    const invalid = totals.find(({ service, batchMin, batchMax, total }) => !Number.isSafeInteger(total) || total < batchMin * runs || total > batchMax * runs);
    if (invalid) { setIssue(`${invalid.service.name}: total must be ${ (invalid.batchMin * runs).toLocaleString()}–${(invalid.batchMax * runs).toLocaleString()} units for ${runs} batches.`); return; }
    const quantities = totals.map(({ service, batchMin, batchMax, total }) => ({
      id: service.id,
      values: splitTotal(total, batchMin, batchMax, runs),
    }));
    const next: Batch[] = [];
    let offset = 0;
    for (let index = 0; index < runs; index += 1) {
      if (index > 0) offset += randomInt(shortest, longest);
      next.push({ offset, quantities: Object.fromEntries(quantities.map(({ id, values }) => [id, values[index]])) });
    }
    setPlan(next); setPlanSource("random"); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue(""); setMessage("");
  }

  function generateSmartPlan() {
    if (!common || !fullyEligible) return;
    const shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isInteger(runs) || runs < 2 || runs > common.runs) { setIssue(`This bundle supports 2–${common.runs} synchronized batches.`); return; }
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }

    const minimumSpan = shortest * (runs - 1);
    const maximumSpan = Math.min(common.duration, longest * (runs - 1));
    const totals = validServices.map(({ service, batchMin, batchMax }) => ({ service, batchMin, batchMax, total: serviceTotals[service.id], limit: Math.min(serviceCapacity.find((row) => row.service.id === service.id)?.limit ?? 0, Number.POSITIVE_INFINITY) }));
    const invalid = totals.find(({ service, batchMin, batchMax, total }) => !Number.isSafeInteger(total) || total < batchMin * runs || total > batchMax * runs);
    if (invalid) { setIssue(`${invalid.service.name}: total must be ${(invalid.batchMin * runs).toLocaleString()}–${(invalid.batchMax * runs).toLocaleString()} units for ${runs} batches.`); return; }
    const requiredSpan = Math.max(...totals.map(({ total, limit }) => Math.ceil(total * 60 / limit)));
    if (maximumSpan <= 0 || requiredSpan > maximumSpan) {
      setIssue("One or more service totals exceed their provider pacing capacity for this time window. Increase the allowed gaps or reduce the total for the service shown in the plan.");
      return;
    }
    const paceDuration = paceIntent === "slow" ? 0.9 : paceIntent === "fast" ? 0.36 : 0.64;
    const preferredSpan = Math.min(maximumSpan, Math.max(minimumSpan, Math.round(minimumSpan + (maximumSpan - minimumSpan) * paceDuration)));
    const finalSpan = Math.max(preferredSpan, requiredSpan);
    const servicePlans = totals.map(({ service, batchMin, batchMax, total }) => ({ service, values: splitTotal(total, batchMin, batchMax, runs) }));
    const gaps = Array.from({ length: runs - 1 }, () => shortest);
    let remaining = finalSpan - minimumSpan;
    while (remaining > 0) {
      const available = gaps.map((gap, index) => ({ index, room: longest - gap })).filter((item) => item.room > 0);
      if (!available.length) break;
      const chosen = available[Math.floor(Math.random() * available.length)];
      const addition = Math.min(chosen.room, Math.max(1, Math.ceil(remaining / available.length)));
      gaps[chosen.index] += addition;
      remaining -= addition;
    }
    const next: Batch[] = [{ offset: 0, quantities: Object.fromEntries(servicePlans.map(({ service, values }) => [service.id, values[0]])) }];
    for (let index = 1; index < runs; index += 1) next.push({ offset: next[index - 1].offset + gaps[index - 1], quantities: Object.fromEntries(servicePlans.map(({ service, values }) => [service.id, values[index]])) });
    setPlan(next); setPlanSource("smart"); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue("");
    setMessage(paceIntent === "slow" ? "Local smart plan favors smaller batches and longer approved gaps." : paceIntent === "fast" ? "Local smart plan uses a quicker pattern that fits all selected service limits." : "Local smart plan balances batch size and timing across selected services.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !selectedBundle || !common || !fullyEligible || !serviceTotalFits || !plan.length || !capacityFits || !token || busy) return;
    setBusy(true); setIssue(""); setMessage("");
    const booking = {
      token,
      name: selectedBundle.name,
      services: validServices.map(({ service }) => ({ service_id: service.id, quantity: serviceTotals[service.id] })),
      target_url: target.trim(),
      gap_min: Number(gapMin), gap_max: Number(gapMax), orders: plan,
    };
    try {
      const { data, error } = await db.rpc("voxx_admin_bundle_booking", { booking, keyword });
      if (error) throw error;
      const accepted = data as BookingResult;
      setResult(accepted);
      setMessage(`${accepted.campaign_ids.length} service schedules were queued. Each service has its own total and randomized batch quantities; their send times stay synchronized.`);
      setKeyword("");
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Bundle could not be queued.");
    } finally { setBusy(false); }
  }

  return <section className="admin-bundle-scheduler">
    <header><span><ShieldCheck size={16} /> ADMIN ONLY · SYNCHRONIZED SERVICE BATCHES</span><h3>Schedule a service bundle</h3><p>Choose a saved bundle. VOXX reads the live catalogue and each service’s enabled batch rules, finds the shared quantity and timing range, then schedules every selected service together through the Redis worker.</p></header>
    {issue && <p className="admin-bundle-alert" role="alert"><CircleAlert size={16} />{issue}</p>}
    {message && <div className="admin-bundle-success" role="status"><span>{message}</span>{result && <><small>Bundle reference {result.bundle_id}</small><nav aria-label="Bundle service campaign progress">{result.campaign_ids.map((campaignId, index) => <a key={campaignId} href={`/admin/orders/${campaignId}`}>View service campaign {index + 1} progress</a>)}</nav></>}</div>}
    {loading ? <p>Loading live services and pacing limits…</p> : !bundles.length ? <p>Save a bundle configuration above before scheduling it.</p> : <>
      <label>Saved bundle<select value={bundleId} disabled={busy} onChange={(event) => { setBundleId(event.target.value); setPlan([]); setToken(""); setResult(null); }}><option value="">Choose a bundle</option>{bundles.map((bundle) => <option key={bundle.id} value={bundle.id}>{bundle.name} · {bundle.components.length} services</option>)}</select></label>
      {selectedBundle && <>
        <div className="admin-bundle-services"><strong>Live catalogue services in this bundle</strong>{configured.map(({ part, service, rule, policy }) => <article key={part.service_id} className={!service || !rule || !policy ? "is-unavailable" : ""}><div><small>{service?.category ?? "Not in live catalogue"} · #{part.service_id}</small><b>{service?.name ?? `Service ${part.service_id}`}</b><span>{service ? `${money(service.price)} / 1,000 · provider ${service.min.toLocaleString()}–${service.max.toLocaleString()}` : "Refresh or edit this bundle to remove the unavailable service."}</span></div><strong>{service && policy ? `${Math.max(service.min, policy.batch_min).toLocaleString()}–${Math.min(service.max, policy.batch_max).toLocaleString()} / batch` : "Unavailable"}</strong></article>)}</div>
        {fullyEligible && common && common.gapMin <= common.gapMax ? <>
          <div className="admin-bundle-shared-range"><div><small>Per-service totals</small><b>Set each service independently</b></div><div><small>Shared timing range</small><b>{common.gapMin}–{common.gapMax} minutes</b></div><div><small>Maximum synchronized batches</small><b>{common.runs}</b></div><p>Each service has its own target total and provider batch range. VOXX splits each total into randomized valid order sizes while keeping the same schedule times.</p></div>
          <div className="admin-bundle-service-targets"><strong>Set the total quantity for each service</strong>{validServices.map(({ service, batchMin, batchMax }) => <label key={service.id}><span><b>{service.name}</b><small>Provider per-order range {service.min.toLocaleString()}–{service.max.toLocaleString()} · Drip Feed batch {batchMin.toLocaleString()}–{batchMax.toLocaleString()} · {money(service.price)} / 1,000</small></span><span className="admin-bundle-target-input"><input type="number" min={batchMin * runs} max={batchMax * runs} step="1" value={serviceTotals[service.id] ?? batchMin * runs} onChange={(event) => { setServiceTotals({ ...serviceTotals, [service.id]: Number(event.target.value) }); setPlan([]); setToken(""); }} /><small>Allowed total for {runs} orders: {(batchMin * runs).toLocaleString()}–{(batchMax * runs).toLocaleString()}</small></span></label>)}</div>
          <div className="admin-bundle-fields">
            <label>Target URL<input type="url" required placeholder="https://…" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
            <label>Number of synchronized batches<input type="number" min="2" max={common.runs} step="1" value={runs} onChange={(event) => { const nextRuns = Number(event.target.value); setRuns(nextRuns); if (Number.isInteger(nextRuns) && nextRuns >= 2) setServiceTotals(Object.fromEntries(validServices.map(({ part, service, batchMin, batchMax }) => [service.id, Math.min(batchMax * nextRuns, Math.max(batchMin * nextRuns, serviceTotals[service.id] ?? part.quantity))]))); setPlan([]); setToken(""); }} /></label>
            <label>Shortest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMin} onChange={(event) => { setGapMin(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Longest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMax} onChange={(event) => { setGapMax(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label className="admin-bundle-keyword">Admin payment-bypass keyword<input type="password" required value={keyword} onChange={(event) => setKeyword(event.target.value)} autoComplete="new-password" /></label>
          </div>
          <div className="admin-bundle-local-planner"><div><strong><Sparkles size={16} /> Local smart planner</strong><p>Builds a plan in this browser using selected service limits. No AI provider or external API receives your catalogue.</p></div><label>Delivery pace<select value={paceIntent} onChange={(event) => { setPaceIntent(event.target.value); setPlan([]); setToken(""); }}><option value="slow">Slow and cautious</option><option value="balanced">Balanced</option><option value="fast">Fastest within limits</option></select></label><div className="admin-bundle-planner-actions"><button type="button" className="admin-bundle-generate" onClick={generateSmartPlan}><Sparkles size={16} /> Create local smart plan</button><button type="button" className="admin-bundle-random" onClick={generatePlan}><Dices size={16} /> Random plan</button></div></div>
          {!!plan.length && <div className="admin-bundle-preview"><div className="admin-bundle-preview-head"><div><small>BUNDLE SCHEDULE PREVIEW</small><strong>{plan.length} scheduled times × {validServices.length} services</strong></div><span>{totalUnits.toLocaleString()} combined units · approx. {money(totalValue)} listed service total</span></div>
            <div className="admin-bundle-price-summary"><div><small>Combined bundle rate</small><strong>{money(bundleRatePerThousand)} / 1,000 units</strong><span>Rates are listed separately per service; the actual total uses each service’s own quantity.</span></div><div><label>Inspect a batch<select value={selectedPriceBatch} onChange={(event) => setSelectedPriceBatch(Number(event.target.value))}>{plan.map((_, index) => <option key={index} value={index}>Batch {String(index + 1).padStart(2, "0")}</option>)}</select></label><strong>{money(priceBatchValue)} selected batch estimate</strong></div><div><small>Full schedule estimate</small><strong>{money(fullEstimate)}</strong><span>{money(totalValue)} listed service subtotal + {money(scheduleFees)} schedule fees, charged once per service.</span></div></div>
            <div className="admin-bundle-price-breakdown"><strong>{priceBatch ? `Batch ${selectedPriceBatch + 1} price details` : "Price details"}{planSource === "smart" ? " · Local smart plan" : " · Random plan"}</strong>{validServices.map(({ service }) => { const quantity = priceBatch?.quantities[service.id] ?? 0; return <div key={service.id}><span>{service.name}</span><small>{quantity.toLocaleString()} units · {money(service.price)} / 1,000</small><b>{money(service.price * quantity / 1000)}</b></div>; })}</div>
            <div className={`admin-bundle-capacity${capacityFits ? " is-valid" : " is-blocked"}`}>{capacityFits ? "Every selected service passes its configured hourly capacity and duration limit." : "This plan exceeds at least one service’s pacing capacity. Reduce quantity, increase gaps, or use fewer batches."}{serviceCapacity.map((row) => <small key={row.service.id}>{row.service.name}: {Number.isFinite(row.required) ? Math.round(row.required).toLocaleString() : "—"} / {row.limit.toLocaleString()} units/hour</small>)}</div>
            <div className="admin-bundle-batch-list">{plan.map((batch, index) => <article key={`${batch.offset}-${index}`}><b>Batch {String(index + 1).padStart(2, "0")}</b><span>{index === 0 ? "About 1 minute from confirmation" : `+${batch.offset} minutes`}</span><strong>{money(validServices.reduce((sum, row) => sum + row.service.price * (batch.quantities[row.service.id] ?? 0) / 1000, 0))} estimated</strong><div className="admin-bundle-batch-service-details">{validServices.map(({ service }) => <div key={service.id}><span>{service.name}</span><b>{(batch.quantities[service.id] ?? 0).toLocaleString()} units</b></div>)}</div></article>)}</div>
            <form onSubmit={(event) => void submit(event)}><button disabled={busy || !capacityFits || !serviceTotalFits || !keyword.trim()}><LockKeyhole size={15} />{busy ? "Queueing bundle…" : "Queue service bundle"}</button></form>
          </div>}
        </> : <p className="admin-bundle-alert"><CircleAlert size={16} />This saved bundle has unavailable services or no common quantity and gap range. Edit it above or enable batch policies for every service.</p>}
      </>}
    </>}
  </section>;
}
