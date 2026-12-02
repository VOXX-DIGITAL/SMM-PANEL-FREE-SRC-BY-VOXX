import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CircleAlert, Dices, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { db, hasUsableQuantityRange, money, type Catalogue, type Service } from "./catalogue";

type Bundle = { id: string; name: string; platform: string; components: { service_id: number; quantity: number }[] };
type Rule = { service_id: number; min_minutes: number; max_minutes: number; max_runs: number; fee_inr: number };
type Policy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number; medium_hourly: number; provider_capacity: number | null; max_duration: number };
type Batch = { offset: number; quantities: Record<number, number> };
type ServicePlan = { total: number; min: number; max: number; maxRuns: number; quantities: number[] };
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
function servicePlan(total: number, min: number, max: number, maxRuns: number): ServicePlan | null {
  if (!Number.isSafeInteger(total) || total < min || total > max * maxRuns) return null;
  const count = Math.max(1, Math.ceil(total / max));
  if (count > maxRuns || total < count * min) return null;
  return { total, min, max, maxRuns, quantities: splitTotal(total, min, max, count) };
}

export function AdminBundleScheduler({ bundles }: { bundles: Bundle[] }) {
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [bundleId, setBundleId] = useState("");
  const [serviceTotals, setServiceTotals] = useState<Record<number, number>>({});
  const [gapMin, setGapMin] = useState("");
  const [gapMax, setGapMax] = useState("");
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
    duration: Math.min(...validServices.map(({ policy }) => policy.max_duration)),
  } : null;
  const totalUnits = plan.reduce((sum, batch) => sum + Object.values(batch.quantities).reduce((subtotal, quantity) => subtotal + quantity, 0), 0);
  const duration = plan.at(-1)?.offset ?? 0;
  const serviceCapacity = validServices.map(({ service, policy, rule, batchMin, batchMax }) => {
    const total = plan.reduce((sum, batch) => sum + (batch.quantities[service.id] ?? 0), 0);
    const runCount = plan.filter((batch) => Number.isInteger(batch.quantities[service.id])).length;
    const serviceDuration = runCount > 1 ? (plan.filter((batch) => Number.isInteger(batch.quantities[service.id])).at(-1)?.offset ?? 0) : 0;
    return { service, limit: Math.min(policy.medium_hourly, policy.provider_capacity ?? policy.medium_hourly), total, runCount, serviceDuration, min: batchMin, max: batchMax, maxRuns: rule.max_runs, required: serviceDuration > 0 ? total * 60 / serviceDuration : 0 };
  });
  const capacityFits = !!common && (duration === 0 || duration <= common.duration) && serviceCapacity.every((row) => row.required <= row.limit);
  const totalValue = plan.reduce((total, batch) => total + validServices.reduce((subtotal, row) => subtotal + row.service.price * (batch.quantities[row.service.id] ?? 0) / 1000, 0), 0);
  const bundleRatePerThousand = validServices.reduce((total, row) => total + row.service.price, 0);
  const scheduleFees = validServices.reduce((total, row) => total + Number(row.rule.fee_inr || 0), 0);
  const fullEstimate = totalValue + scheduleFees;
  const priceBatch = plan[selectedPriceBatch] ?? plan[0];
  const priceBatchValue = priceBatch ? validServices.reduce((total, row) => total + row.service.price * (priceBatch.quantities[row.service.id] ?? 0) / 1000, 0) : 0;
  const serviceTotalFits = validServices.every(({ service, batchMin, batchMax, rule }) => {
    const total = serviceTotals[service.id];
    return !!servicePlan(total, batchMin, batchMax, rule.max_runs);
  });

  useEffect(() => {
    if (!common || common.gapMin > common.gapMax) return;
    setGapMin(String(common.gapMin));
    setGapMax(String(common.gapMax));
    setServiceTotals(Object.fromEntries(validServices.map(({ part, service, batchMin, batchMax, rule }) => [service.id, Math.min(batchMax * rule.max_runs, Math.max(batchMin, part.quantity))])));
    setPlan([]); setToken(""); setResult(null); setIssue(""); setMessage("");
  }, [bundleId, common?.gapMin, common?.gapMax, common?.duration, policies, services]);

  function generatePlan() {
    if (!common || !fullyEligible) return;
    const shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }
    const plans = validServices.map(({ service, batchMin, batchMax, rule }) => ({ service, plan: servicePlan(serviceTotals[service.id], batchMin, batchMax, rule.max_runs) }));
    const invalid = plans.find(({ plan }) => !plan);
    if (invalid) { const row = validServices.find(({ service }) => service.id === invalid.service.id)!; setIssue(`${invalid.service.name}: choose at least ${row.batchMin.toLocaleString()} units. The total must split into provider-valid orders within the ${row.rule.max_runs}-order limit.`); return; }
    const count = Math.max(...plans.map(({ plan }) => plan!.quantities.length));
    const next: Batch[] = [];
    let offset = 0;
    for (let index = 0; index < count; index += 1) {
      if (index > 0) offset += randomInt(shortest, longest);
      next.push({ offset, quantities: Object.fromEntries(plans.flatMap(({ service, plan }) => plan?.quantities[index] === undefined ? [] : [[service.id, plan.quantities[index]]])) });
    }
    setPlan(next); setPlanSource("random"); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue(""); setMessage("");
  }

  function generateSmartPlan() {
    if (!common || !fullyEligible) return;
    const shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }
    const plans = validServices.map(({ service, batchMin, batchMax, rule }) => ({ service, plan: servicePlan(serviceTotals[service.id], batchMin, batchMax, rule.max_runs) }));
    const invalid = plans.find(({ plan }) => !plan);
    if (invalid) { const row = validServices.find(({ service }) => service.id === invalid.service.id)!; setIssue(`${invalid.service.name}: total must split into valid orders between ${row.batchMin.toLocaleString()} and ${row.batchMax.toLocaleString()} units each, within ${row.rule.max_runs} orders.`); return; }
    const count = Math.max(...plans.map(({ plan }) => plan!.quantities.length));
    const minimumSpan = shortest * Math.max(0, count - 1);
    const maximumSpan = Math.min(common.duration, longest * Math.max(0, count - 1));
    const requiredSpan = Math.max(...plans.map(({ plan, service }) => {
      const limit = serviceCapacity.find((row) => row.service.id === service.id)?.limit ?? 0;
      return plan!.quantities.length > 1 ? Math.ceil(serviceTotals[service.id] * 60 / limit) : 0;
    }));
    if (count > 1 && (maximumSpan <= 0 || requiredSpan > maximumSpan)) {
      setIssue("One or more service totals exceed their provider pacing capacity for this time window. Increase the allowed gaps or reduce the total for the service shown in the plan.");
      return;
    }
    const paceDuration = paceIntent === "slow" ? 0.9 : paceIntent === "fast" ? 0.36 : 0.64;
    const preferredSpan = Math.min(maximumSpan, Math.max(minimumSpan, Math.round(minimumSpan + (maximumSpan - minimumSpan) * paceDuration)));
    const finalSpan = Math.max(preferredSpan, requiredSpan);
    const servicePlans = plans.map(({ service, plan }) => ({ service, values: plan!.quantities }));
    const gaps = Array.from({ length: Math.max(0, count - 1) }, () => shortest);
    let remaining = finalSpan - minimumSpan;
    while (remaining > 0) {
      const available = gaps.map((gap, index) => ({ index, room: longest - gap })).filter((item) => item.room > 0);
      if (!available.length) break;
      const chosen = available[Math.floor(Math.random() * available.length)];
      const addition = Math.min(chosen.room, Math.max(1, Math.ceil(remaining / available.length)));
      gaps[chosen.index] += addition;
      remaining -= addition;
    }
    const next: Batch[] = [{ offset: 0, quantities: Object.fromEntries(servicePlans.flatMap(({ service, values }) => values[0] === undefined ? [] : [[service.id, values[0]]])) }];
    for (let index = 1; index < count; index += 1) next.push({ offset: next[index - 1].offset + gaps[index - 1], quantities: Object.fromEntries(servicePlans.flatMap(({ service, values }) => values[index] === undefined ? [] : [[service.id, values[index]]])) });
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
          <div className="admin-bundle-shared-range"><div><small>Per-service quantity</small><b>Set each total directly</b></div><div><small>Shared gap range</small><b>{common.gapMin}–{common.gapMax} minutes</b></div><div><small>Batch count</small><b>Calculated per service</b></div><p>VOXX uses each service’s own total and automatically splits it into valid provider orders. A smaller service can finish before a larger one; matching batch counts are not required.</p></div>
          <div className="admin-bundle-service-targets"><strong>Set each service’s total requested quantity</strong>{validServices.map(({ service, batchMin, batchMax, rule }) => { const estimate = servicePlan(serviceTotals[service.id], batchMin, batchMax, rule.max_runs); const maxTotal = batchMax * rule.max_runs; const belowBatchMin = (serviceTotals[service.id] ?? service.min) < batchMin; return <label key={service.id}><span><b>{service.name}</b><small>Provider per-order min/max {service.min.toLocaleString()}–{service.max.toLocaleString()} · Enabled per-order range {batchMin.toLocaleString()}–{batchMax.toLocaleString()} · {money(service.price)} / 1,000</small></span><span className="admin-bundle-target-input"><input type="number" min={service.min} max={maxTotal} step="1" value={serviceTotals[service.id] ?? service.min} onChange={(event) => { setServiceTotals({ ...serviceTotals, [service.id]: Number(event.target.value) }); setPlan([]); setToken(""); }} /><small>{estimate ? `VOXX will create ${estimate.quantities.length} order${estimate.quantities.length === 1 ? "" : "s"} · each ${batchMin.toLocaleString()}–${batchMax.toLocaleString()}` : belowBatchMin ? `This is below the enabled per-order minimum of ${batchMin.toLocaleString()}` : `Total must split into valid orders within ${rule.max_runs} orders`}</small></span></label>; })}</div>
          <div className="admin-bundle-fields">
            <label>Target URL<input type="url" required placeholder="https://…" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
            <label>Shortest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMin} onChange={(event) => { setGapMin(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Longest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMax} onChange={(event) => { setGapMax(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label className="admin-bundle-keyword">Admin payment-bypass keyword<input type="password" required value={keyword} onChange={(event) => setKeyword(event.target.value)} autoComplete="new-password" /></label>
          </div>
          <div className="admin-bundle-local-planner"><div><strong><Sparkles size={16} /> Local smart planner</strong><p>Builds a plan in this browser using selected service limits. No AI provider or external API receives your catalogue.</p></div><label>Delivery pace<select value={paceIntent} onChange={(event) => { setPaceIntent(event.target.value); setPlan([]); setToken(""); }}><option value="slow">Slow and cautious</option><option value="balanced">Balanced</option><option value="fast">Fastest within limits</option></select></label><div className="admin-bundle-planner-actions"><button type="button" className="admin-bundle-generate" onClick={generateSmartPlan}><Sparkles size={16} /> Create local smart plan</button><button type="button" className="admin-bundle-random" onClick={generatePlan}><Dices size={16} /> Random plan</button></div></div>
          {!!plan.length && <div className="admin-bundle-preview"><div className="admin-bundle-preview-head"><div><small>BUNDLE SCHEDULE PREVIEW</small><strong>{plan.length} dispatch times · up to {validServices.length} services together</strong></div><span>{totalUnits.toLocaleString()} combined units · approx. {money(totalValue)} listed service total</span></div>
            <div className="admin-bundle-price-summary"><div><small>Combined bundle rate</small><strong>{money(bundleRatePerThousand)} / 1,000 units</strong><span>Rates are listed separately per service; the actual total uses each service’s own quantity.</span></div><div><label>Inspect a batch<select value={selectedPriceBatch} onChange={(event) => setSelectedPriceBatch(Number(event.target.value))}>{plan.map((_, index) => <option key={index} value={index}>Batch {String(index + 1).padStart(2, "0")}</option>)}</select></label><strong>{money(priceBatchValue)} selected batch estimate</strong></div><div><small>Full schedule estimate</small><strong>{money(fullEstimate)}</strong><span>{money(totalValue)} listed service subtotal + {money(scheduleFees)} schedule fees, charged once per service.</span></div></div>
            <div className="admin-bundle-price-breakdown"><strong>{priceBatch ? `Batch ${selectedPriceBatch + 1} price details` : "Price details"}{planSource === "smart" ? " · Local smart plan" : " · Random plan"}</strong>{validServices.map(({ service }) => { const quantity = priceBatch?.quantities[service.id] ?? 0; return <div key={service.id}><span>{service.name}</span><small>{quantity.toLocaleString()} units · {money(service.price)} / 1,000</small><b>{money(service.price * quantity / 1000)}</b></div>; })}</div>
            <div className={`admin-bundle-capacity${capacityFits ? " is-valid" : " is-blocked"}`}>{capacityFits ? "Each service is within its own configured hourly capacity and duration limit." : "A service exceeds its pacing capacity or duration limit. Increase the gaps or lower that service’s total."}{serviceCapacity.map((row) => <small key={row.service.id}>{row.service.name}: {row.runCount === 1 ? "1 provider order" : `${row.runCount} orders · ${Math.round(row.required).toLocaleString()} / ${row.limit.toLocaleString()} units/hour`}</small>)}</div>
            <div className="admin-bundle-batch-list">{plan.map((batch, index) => { const included = validServices.filter(({ service }) => batch.quantities[service.id] !== undefined); return <article key={`${batch.offset}-${index}`}><b>Batch {String(index + 1).padStart(2, "0")}</b><span>{index === 0 ? "About 1 minute from confirmation" : `+${batch.offset} minutes`}</span><strong>{included.length} services · {money(included.reduce((sum, row) => sum + row.service.price * (batch.quantities[row.service.id] ?? 0) / 1000, 0))} estimated</strong><div className="admin-bundle-batch-service-details">{included.map(({ service }) => <div key={service.id}><span>{service.name}</span><b>{batch.quantities[service.id].toLocaleString()} units</b></div>)}</div></article>; })}</div>
            <form onSubmit={(event) => void submit(event)}><button disabled={busy || !capacityFits || !serviceTotalFits || !keyword.trim()}><LockKeyhole size={15} />{busy ? "Queueing bundle…" : "Queue service bundle"}</button></form>
          </div>}
        </> : <p className="admin-bundle-alert"><CircleAlert size={16} />This saved bundle has unavailable services or no common quantity and gap range. Edit it above or enable batch policies for every service.</p>}
      </>}
    </>}
  </section>;
}
