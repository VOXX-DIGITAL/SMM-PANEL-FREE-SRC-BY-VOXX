import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CircleAlert, Dices, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { db, hasUsableQuantityRange, money, type Catalogue, type Service } from "./catalogue";

type Bundle = { id: string; name: string; platform: string; components: { service_id: number; quantity: number }[] };
type Rule = { service_id: number; min_minutes: number; max_minutes: number; max_runs: number; fee_inr: number };
type Policy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number; medium_hourly: number; provider_capacity: number | null; max_duration: number };
type Batch = { offset: number; quantity: number };
type BookingResult = { bundle_id: string; campaign_ids: string[] };
const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;

export function AdminBundleScheduler({ bundles }: { bundles: Bundle[] }) {
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [bundleId, setBundleId] = useState("");
  const [quantityMin, setQuantityMin] = useState("");
  const [quantityMax, setQuantityMax] = useState("");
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
  const validServices = configured.filter((part): part is typeof part & { service: Service; rule: Rule; policy: Policy } => !!part.service && !!part.rule && !!part.policy);
  const fullyEligible = configured.length >= 2 && configured.length === validServices.length && validServices.length <= 10;
  const common = fullyEligible ? {
    min: Math.max(...validServices.map(({ service, policy }) => Math.max(service.min, policy.batch_min))),
    max: Math.min(...validServices.map(({ service, policy }) => Math.min(service.max, policy.batch_max))),
    gapMin: Math.max(...validServices.map(({ rule }) => rule.min_minutes)),
    gapMax: Math.min(...validServices.map(({ rule }) => rule.max_minutes)),
    runs: Math.min(...validServices.map(({ rule }) => rule.max_runs)),
    duration: Math.min(...validServices.map(({ policy }) => policy.max_duration)),
  } : null;
  const totalUnits = plan.reduce((sum, batch) => sum + batch.quantity, 0);
  const duration = plan.at(-1)?.offset ?? 0;
  const serviceCapacity = validServices.map(({ service, policy }) => ({
    service,
    limit: Math.min(policy.medium_hourly, policy.provider_capacity ?? policy.medium_hourly),
    required: duration > 0 ? totalUnits * 60 / duration : Number.POSITIVE_INFINITY,
  }));
  const capacityFits = !!common && duration > 0 && duration <= common.duration && serviceCapacity.every((row) => row.required <= row.limit);
  const totalValue = plan.reduce((total, batch) => total + validServices.reduce((subtotal, row) => subtotal + row.service.price * batch.quantity / 1000, 0), 0);
  const bundleRatePerThousand = validServices.reduce((total, row) => total + row.service.price, 0);
  const scheduleFees = validServices.reduce((total, row) => total + Number(row.rule.fee_inr || 0), 0);
  const fullEstimate = totalValue + scheduleFees;
  const priceBatch = plan[selectedPriceBatch] ?? plan[0];
  const priceBatchValue = priceBatch ? validServices.reduce((total, row) => total + row.service.price * priceBatch.quantity / 1000, 0) : 0;

  useEffect(() => {
    if (!common || common.min > common.max || common.gapMin > common.gapMax) return;
    setQuantityMin(String(common.min));
    setQuantityMax(String(Math.min(common.max, Math.max(common.min, Math.ceil(common.min * 1.1)))));
    setGapMin(String(common.gapMin));
    setGapMax(String(common.gapMax));
    setRuns(Math.min(5, common.runs));
    setPlan([]); setToken(""); setResult(null); setIssue(""); setMessage("");
  }, [bundleId, common?.min, common?.max, common?.gapMin, common?.gapMax, common?.runs, common?.duration]);

  function generatePlan() {
    if (!common || !fullyEligible) return;
    const minQty = Number(quantityMin), maxQty = Number(quantityMax), shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isSafeInteger(minQty) || !Number.isSafeInteger(maxQty) || minQty < common.min || maxQty > common.max || maxQty < minQty) { setIssue(`Use a shared batch quantity between ${common.min.toLocaleString()} and ${common.max.toLocaleString()} for every selected service.`); return; }
    if (!Number.isInteger(runs) || runs < 2 || runs > common.runs) { setIssue(`This bundle supports 2–${common.runs} synchronized batches.`); return; }
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }
    const next: Batch[] = [];
    let offset = 0;
    for (let index = 0; index < runs; index += 1) {
      if (index > 0) offset += randomInt(shortest, longest);
      next.push({ offset, quantity: randomInt(minQty, maxQty) });
    }
    setPlan(next); setPlanSource("random"); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue(""); setMessage("");
  }

  function generateSmartPlan() {
    if (!common || !fullyEligible) return;
    const minQty = Number(quantityMin), maxQty = Number(quantityMax), shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isSafeInteger(minQty) || !Number.isSafeInteger(maxQty) || minQty < common.min || maxQty > common.max || maxQty < minQty) { setIssue(`Use a shared batch quantity between ${common.min.toLocaleString()} and ${common.max.toLocaleString()} for every selected service.`); return; }
    if (!Number.isInteger(runs) || runs < 2 || runs > common.runs) { setIssue(`This bundle supports 2–${common.runs} synchronized batches.`); return; }
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }

    const minimumSpan = shortest * (runs - 1);
    const maximumSpan = Math.min(common.duration, longest * (runs - 1));
    const slowestCapacity = Math.min(...serviceCapacity.map((row) => row.limit));
    const capacityMaxPerBatch = Math.floor(slowestCapacity * maximumSpan / 60 / runs);
    const usableMax = Math.min(maxQty, capacityMaxPerBatch);
    if (maximumSpan <= 0 || usableMax < minQty) {
      setIssue("The selected services cannot fit even the minimum batch quantity within the shared duration and capacity. Lower the quantity or extend the allowed gaps.");
      return;
    }

    const pace = paceIntent === "slow" ? { quantity: 0.22, duration: 0.9, jitter: 0.1 } : paceIntent === "fast" ? { quantity: 0.78, duration: 0.36, jitter: 0.1 } : { quantity: 0.5, duration: 0.64, jitter: 0.18 };
    const targetQuantity = Math.round(minQty + (usableMax - minQty) * pace.quantity);
    const quantitySpread = Math.floor((usableMax - minQty) * pace.jitter);
    const quantities = Array.from({ length: runs }, () => Math.max(minQty, Math.min(usableMax, targetQuantity + randomInt(-quantitySpread, quantitySpread))));
    let total = quantities.reduce((sum, quantity) => sum + quantity, 0);
    const preferredSpan = Math.min(maximumSpan, Math.max(minimumSpan, Math.round(minimumSpan + (maximumSpan - minimumSpan) * pace.duration)));
    const requiredSpan = Math.ceil(total * 60 / slowestCapacity);
    if (requiredSpan > maximumSpan) {
      for (let index = quantities.length - 1; index >= 0 && Math.ceil(total * 60 / slowestCapacity) > maximumSpan; index -= 1) {
        total -= quantities[index] - minQty;
        quantities[index] = minQty;
      }
    }
    const finalRequiredSpan = Math.ceil(total * 60 / slowestCapacity);
    if (finalRequiredSpan > maximumSpan) {
      setIssue("The shared provider capacity cannot fit this plan yet. Lower the quantity or use longer approved gaps.");
      return;
    }
    const finalSpan = Math.max(preferredSpan, finalRequiredSpan);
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
    const next: Batch[] = [{ offset: 0, quantity: quantities[0] }];
    for (let index = 1; index < runs; index += 1) next.push({ offset: next[index - 1].offset + gaps[index - 1], quantity: quantities[index] });
    setPlan(next); setPlanSource("smart"); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue("");
    setMessage(paceIntent === "slow" ? "Local smart plan favors smaller batches and longer approved gaps." : paceIntent === "fast" ? "Local smart plan uses a quicker pattern that fits all selected service limits." : "Local smart plan balances batch size and timing across selected services.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !selectedBundle || !common || !fullyEligible || !plan.length || !capacityFits || !token || busy) return;
    setBusy(true); setIssue(""); setMessage("");
    const booking = {
      token,
      name: selectedBundle.name,
      services: validServices.map(({ service }) => ({ service_id: service.id })),
      target_url: target.trim(),
      quantity_min: Number(quantityMin), quantity_max: Number(quantityMax),
      gap_min: Number(gapMin), gap_max: Number(gapMax), orders: plan,
    };
    try {
      const { data, error } = await db.rpc("voxx_admin_bundle_booking", { booking, keyword });
      if (error) throw error;
      const accepted = data as BookingResult;
      setResult(accepted);
      setMessage(`${accepted.campaign_ids.length} service schedules were queued. Each batch sends one separate order per selected service at the same planned time.`);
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
        {fullyEligible && common && common.min <= common.max && common.gapMin <= common.gapMax ? <>
          <div className="admin-bundle-shared-range"><div><small>Shared quantity range</small><b>{common.min.toLocaleString()}–{common.max.toLocaleString()} units per batch</b></div><div><small>Shared timing range</small><b>{common.gapMin}–{common.gapMax} minutes</b></div><div><small>Maximum synchronized batches</small><b>{common.runs}</b></div><p>These are the overlapping limits accepted by every selected service. One random batch quantity is used for each service at each planned time.</p></div>
          <div className="admin-bundle-fields">
            <label>Target URL<input type="url" required placeholder="https://…" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
            <label>Number of synchronized batches<input type="number" min="2" max={common.runs} step="1" value={runs} onChange={(event) => { setRuns(Number(event.target.value)); setPlan([]); setToken(""); }} /></label>
            <label>Minimum units per service batch<input type="number" min={common.min} max={common.max} step="1" value={quantityMin} onChange={(event) => { setQuantityMin(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Maximum units per service batch<input type="number" min={common.min} max={common.max} step="1" value={quantityMax} onChange={(event) => { setQuantityMax(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Shortest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMin} onChange={(event) => { setGapMin(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Longest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMax} onChange={(event) => { setGapMax(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label className="admin-bundle-keyword">Admin payment-bypass keyword<input type="password" required value={keyword} onChange={(event) => setKeyword(event.target.value)} autoComplete="new-password" /></label>
          </div>
          <div className="admin-bundle-local-planner"><div><strong><Sparkles size={16} /> Local smart planner</strong><p>Builds a plan in this browser using selected service limits. No AI provider or external API receives your catalogue.</p></div><label>Delivery pace<select value={paceIntent} onChange={(event) => { setPaceIntent(event.target.value); setPlan([]); setToken(""); }}><option value="slow">Slow and cautious</option><option value="balanced">Balanced</option><option value="fast">Fastest within limits</option></select></label><div className="admin-bundle-planner-actions"><button type="button" className="admin-bundle-generate" onClick={generateSmartPlan}><Sparkles size={16} /> Create local smart plan</button><button type="button" className="admin-bundle-random" onClick={generatePlan}><Dices size={16} /> Random plan</button></div></div>
          {!!plan.length && <div className="admin-bundle-preview"><div className="admin-bundle-preview-head"><div><small>BUNDLE SCHEDULE PREVIEW</small><strong>{plan.length} times × {validServices.length} services</strong></div><span>{totalUnits.toLocaleString()} units per service · approx. {money(totalValue)} total VOXX listed value</span></div>
            <div className="admin-bundle-price-summary"><div><small>Combined bundle rate</small><strong>{money(bundleRatePerThousand)} / 1,000 units per service</strong><span>Sum of the listed rate for each selected service.</span></div><div><label>Inspect a batch<select value={selectedPriceBatch} onChange={(event) => setSelectedPriceBatch(Number(event.target.value))}>{plan.map((_, index) => <option key={index} value={index}>Batch {String(index + 1).padStart(2, "0")}</option>)}</select></label><strong>{money(priceBatchValue)} selected batch estimate</strong></div><div><small>Full schedule estimate</small><strong>{money(fullEstimate)}</strong><span>{money(totalValue)} listed service subtotal + {money(scheduleFees)} schedule fees, charged once per service.</span></div></div>
            <div className="admin-bundle-price-breakdown"><strong>{priceBatch ? `Batch ${selectedPriceBatch + 1} price details · ${priceBatch.quantity.toLocaleString()} units per service` : "Price details"}{planSource === "smart" ? " · Local smart plan" : " · Random plan"}</strong>{validServices.map(({ service }) => <div key={service.id}><span>{service.name}</span><small>{money(service.price)} / 1,000 × {priceBatch?.quantity.toLocaleString() ?? 0}</small><b>{money(service.price * (priceBatch?.quantity ?? 0) / 1000)}</b></div>)}</div>
            <div className={`admin-bundle-capacity${capacityFits ? " is-valid" : " is-blocked"}`}>{capacityFits ? "Every selected service passes its configured hourly capacity and duration limit." : "This plan exceeds at least one service’s pacing capacity. Reduce quantity, increase gaps, or use fewer batches."}{serviceCapacity.map((row) => <small key={row.service.id}>{row.service.name}: {Number.isFinite(row.required) ? Math.round(row.required).toLocaleString() : "—"} / {row.limit.toLocaleString()} units/hour</small>)}</div>
            <div className="admin-bundle-batch-list">{plan.map((batch, index) => <article key={`${batch.offset}-${index}`}><b>Batch {String(index + 1).padStart(2, "0")}</b><span>{index === 0 ? "About 1 minute from confirmation" : `+${batch.offset} minutes`}</span><strong>{batch.quantity.toLocaleString()} units × {validServices.length} services · {money(validServices.reduce((sum, row) => sum + row.service.price * batch.quantity / 1000, 0))}</strong></article>)}</div>
            <form onSubmit={(event) => void submit(event)}><button disabled={busy || !capacityFits || !keyword.trim()}><LockKeyhole size={15} />{busy ? "Queueing bundle…" : "Queue synchronized bundle"}</button></form>
          </div>}
        </> : <p className="admin-bundle-alert"><CircleAlert size={16} />This saved bundle has unavailable services or no common quantity and gap range. Edit it above or enable batch policies for every service.</p>}
      </>}
    </>}
  </section>;
}
