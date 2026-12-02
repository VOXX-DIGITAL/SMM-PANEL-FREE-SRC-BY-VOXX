import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleAlert, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { db, hasUsableQuantityRange, money, type Catalogue, type Service } from "./catalogue";

type Bundle = { id: string; name: string; platform: string; components: { service_id: number; quantity: number }[] };
type Rule = { service_id: number; min_minutes: number; max_minutes: number; max_runs: number; fee_inr: number };
type Policy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number; medium_hourly: number; provider_capacity: number | null; max_duration: number };
type Batch = { offset: number; quantities: Record<number, number> };
type Pace = "slow" | "balanced" | "fast";
type LocalBundleDraft = { version: 1; bundleId: string; serviceTotals: Record<number, number>; gapMin: string; gapMax: string; paceIntent: Pace; targetUrl: string };
type ServicePlan = { total: number; min: number; max: number; maxRuns: number; quantities: number[] };
type BookingResult = { bundle_id: string; campaign_ids: string[] };
const LOCAL_BUNDLE_DRAFT_KEY = "voxx-admin-bundle-draft-v1";
function readLocalBundleDraft(): LocalBundleDraft | null {
  try {
    const saved = localStorage.getItem(LOCAL_BUNDLE_DRAFT_KEY);
    if (!saved) return null;
    const value = JSON.parse(saved) as Partial<LocalBundleDraft>;
    if (value.version !== 1 || typeof value.bundleId !== "string" || !value.bundleId
      || !value.serviceTotals || typeof value.serviceTotals !== "object"
      || !["slow", "balanced", "fast"].includes(String(value.paceIntent))) return null;
    return {
      version: 1,
      bundleId: value.bundleId,
      serviceTotals: value.serviceTotals,
      gapMin: typeof value.gapMin === "string" ? value.gapMin : "",
      gapMax: typeof value.gapMax === "string" ? value.gapMax : "",
      paceIntent: value.paceIntent as Pace,
      targetUrl: typeof value.targetUrl === "string" ? value.targetUrl : "",
    };
  } catch { return null; }
}
const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
function randomPaceGap(min: number, max: number, pace: Pace) {
  const first = randomInt(min, max);
  const second = randomInt(min, max);
  if (pace === "slow") return Math.max(first, second);
  if (pace === "fast") return Math.min(first, second);
  return randomInt(min, max);
}
function feasibleRunCounts(total: number, min: number, max: number, maxRuns: number, maxWaves: number) {
  if (!Number.isSafeInteger(total) || min < 1 || max < min || total < min || total > max * maxRuns) return [];
  const fewest = Math.max(1, Math.ceil(total / max));
  const most = Math.min(maxRuns, maxWaves, Math.floor(total / min));
  const counts: number[] = [];
  for (let count = fewest; count <= most; count += 1) {
    if (count === 1 || (max - min + 1 >= count
      && total >= count * min + count * (count - 1) / 2
      && total <= count * max - count * (count - 1) / 2)) counts.push(count);
  }
  return counts;
}
function chooseRunCount(counts: number[], pace: Pace) {
  if (!counts.length) return null;
  if (pace === "slow") return counts.at(-1)!;
  if (pace === "fast") return counts[0];
  const midpoint = (counts[0] + counts.at(-1)!) / 2;
  return counts.reduce((best, count) => Math.abs(count - midpoint) < Math.abs(best - midpoint) ? count : best);
}
function splitDistinctTotal(total: number, min: number, max: number, count: number) {
  if (count === 1) return [total];
  const upperShifted = max - count + 1;
  const triangular = count * (count - 1) / 2;
  let remainingShiftedTotal = total - triangular;
  let previousShifted = min;
  const ascending = Array.from({ length: count }, (_, index) => {
    const remainingSlots = count - index - 1;
    const low = Math.max(previousShifted, remainingShiftedTotal - remainingSlots * upperShifted);
    const high = Math.min(upperShifted, Math.floor(remainingShiftedTotal / (remainingSlots + 1)));
    const shifted = randomInt(low, high);
    remainingShiftedTotal -= shifted;
    previousShifted = shifted;
    return shifted + index;
  });
  for (let i = ascending.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i);
    [ascending[i], ascending[j]] = [ascending[j], ascending[i]];
  }
  return ascending;
}
function servicePlan(total: number, min: number, max: number, maxRuns: number, count: number): ServicePlan | null {
  if (!feasibleRunCounts(total, min, max, maxRuns, count).includes(count)) return null;
  return { total, min, max, maxRuns, quantities: splitDistinctTotal(total, min, max, count) };
}
function minimumIncreaseForSplit(total: number, min: number, max: number, maxRuns: number, maxWaves: number) {
  let suggestion: { total: number; runs: number } | null = null;
  for (let count = 1; count <= Math.min(maxRuns, maxWaves); count += 1) {
    const smallest = count === 1 ? min : count * min + count * (count - 1) / 2;
    const largest = count === 1 ? max : count * max - count * (count - 1) / 2;
    const candidate = Math.max(total + 1, smallest);
    if (max - min + 1 >= count && candidate <= largest && Number.isSafeInteger(candidate)
      && (!suggestion || candidate < suggestion.total)) suggestion = { total: candidate, runs: count };
  }
  return suggestion;
}
function minimumTotalForRunCount(total: number, min: number, max: number, maxRuns: number, count: number) {
  if (count > maxRuns) return null;
  if (feasibleRunCounts(total, min, max, maxRuns, count).includes(count)) return total;
  const triangular = count * (count - 1) / 2;
  const smallest = count === 1 ? min : count * min + triangular;
  const largest = count === 1 ? max : count * max - triangular;
  const candidate = Math.max(total, smallest);
  return max - min + 1 >= count && candidate <= largest && Number.isSafeInteger(candidate) ? candidate : null;
}
function readableError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const issue = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [issue.message, issue.details, issue.hint]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0);
    if (typeof issue.code === "string" && issue.code) parts.push(`Code ${issue.code}`);
    if (parts.length) return parts.join(" · ");
  }
  return "Bundle could not be queued. Check the bundle rules and database migration status.";
}

export function AdminBundleScheduler({ bundles }: { bundles: Bundle[] }) {
  const [savedDraft] = useState<LocalBundleDraft | null>(readLocalBundleDraft);
  const initializedBundle = useRef("");
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [bundleId, setBundleId] = useState(savedDraft?.bundleId ?? "");
  const [serviceTotals, setServiceTotals] = useState<Record<number, number>>(savedDraft?.serviceTotals ?? {});
  const [gapMin, setGapMin] = useState(savedDraft?.gapMin ?? "");
  const [gapMax, setGapMax] = useState(savedDraft?.gapMax ?? "");
  const [paceIntent, setPaceIntent] = useState<Pace>(savedDraft?.paceIntent ?? "balanced");
  const [target, setTarget] = useState(savedDraft?.targetUrl ?? "");
  const [keyword, setKeyword] = useState("");
  const [plan, setPlan] = useState<Batch[]>([]);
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
  const maxWaves = common && Number(gapMin) > 0 ? Math.min(240, Math.floor(common.duration / Number(gapMin)) + 1) : 1;
  const serviceRunOptions = validServices.map(({ service, batchMin, batchMax, rule }) => ({
    service,
    counts: feasibleRunCounts(serviceTotals[service.id], batchMin, batchMax, rule.max_runs, Math.max(1, maxWaves)),
  }));
  const sharedRunCounts = serviceRunOptions.length
    ? serviceRunOptions[0].counts.filter((count) => serviceRunOptions.every(({ counts }) => counts.includes(count)))
    : [];
  const sharedRunCount = chooseRunCount(sharedRunCounts, paceIntent);
  const paceRunCounts = new Map(serviceRunOptions.map(({ service, counts }) => [
    service.id,
    sharedRunCount ?? chooseRunCount(counts, paceIntent),
  ]));
  const alignmentRunCount = sharedRunCount ?? Math.max(0, ...Array.from(paceRunCounts.values()).filter((count): count is number => count !== null));
  const selectedRunCounts = new Map(serviceRunOptions.map(({ service, counts }) => {
    const preferred = paceRunCounts.get(service.id) ?? null;
    return [service.id, sharedRunCount ?? (counts.includes(alignmentRunCount) ? alignmentRunCount : preferred)] as const;
  }));
  const serviceTotalFits = serviceRunOptions.length > 0 && serviceRunOptions.every(({ counts }) => counts.length > 0);

  useEffect(() => {
    if (!bundleId || !common || common.gapMin > common.gapMax || initializedBundle.current === bundleId) return;
    const defaults = Object.fromEntries(validServices.map(({ part, service, batchMin, batchMax, rule }) => [service.id, Math.min(batchMax * rule.max_runs, Math.max(batchMin, part.quantity))]));
    const restore = savedDraft?.bundleId === bundleId;
    setGapMin(restore && savedDraft.gapMin ? savedDraft.gapMin : String(common.gapMin));
    setGapMax(restore && savedDraft.gapMax ? savedDraft.gapMax : String(common.gapMax));
    setServiceTotals(restore
      ? Object.fromEntries(validServices.map(({ service }) => [service.id, savedDraft.serviceTotals[service.id] ?? defaults[service.id]]))
      : defaults);
    setTarget(restore ? savedDraft.targetUrl : "");
    setPlan([]); setToken(""); setResult(null); setIssue("");
    setMessage(restore ? "Restored your unfinished bundle inputs from this browser. Recalculate to create a fresh randomized batch preview." : "");
    initializedBundle.current = bundleId;
  }, [bundleId, common?.gapMin, common?.gapMax, common?.duration, policies, services, savedDraft]);

  useEffect(() => {
    if (!bundleId || initializedBundle.current !== bundleId) return;
    try {
      if (result) {
        localStorage.removeItem(LOCAL_BUNDLE_DRAFT_KEY);
        return;
      }
      localStorage.setItem(LOCAL_BUNDLE_DRAFT_KEY, JSON.stringify({
        version: 1,
        bundleId,
        serviceTotals,
        gapMin,
        gapMax,
        paceIntent,
        targetUrl: target,
      } satisfies LocalBundleDraft));
    } catch { /* Keep the scheduler usable if browser storage is unavailable. */ }
  }, [bundleId, serviceTotals, gapMin, gapMax, paceIntent, target, result]);

  function generatePacePlan() {
    if (!common || !fullyEligible) return;
    const shortest = Number(gapMin), longest = Number(gapMax);
    if (!Number.isInteger(shortest) || !Number.isInteger(longest) || shortest < common.gapMin || longest > common.gapMax || longest < shortest) { setIssue(`Use a shared interval between ${common.gapMin} and ${common.gapMax} minutes.`); return; }
    const availableWaves = Math.min(240, Math.max(1, Math.floor(common.duration / shortest) + 1));
    const options = validServices.map(({ service, batchMin, batchMax, rule }) => ({
      service,
      counts: feasibleRunCounts(serviceTotals[service.id], batchMin, batchMax, rule.max_runs, availableWaves),
    }));
    const commonCounts = options.length ? options[0].counts.filter((count) => options.every(({ counts }) => counts.includes(count))) : [];
    const sharedCount = chooseRunCount(commonCounts, paceIntent);
    const plans = validServices.map(({ service, batchMin, batchMax, rule }, index) => {
      const count = sharedCount ?? chooseRunCount(options[index].counts, paceIntent);
      return { service, plan: count ? servicePlan(serviceTotals[service.id], batchMin, batchMax, rule.max_runs, count) : null };
    });
    const invalid = plans.find(({ plan }) => !plan);
    if (invalid) {
      const row = validServices.find(({ service }) => service.id === invalid.service.id)!;
      const increase = minimumIncreaseForSplit(serviceTotals[invalid.service.id], row.batchMin, row.batchMax, row.rule.max_runs, availableWaves);
      setIssue(increase
        ? `${invalid.service.name} cannot be split into different provider-valid batches at this total. Increase it from ${serviceTotals[invalid.service.id].toLocaleString()} to at least ${increase.total.toLocaleString()} (+${(increase.total - serviceTotals[invalid.service.id]).toLocaleString()}) to support ${increase.runs} batch${increase.runs === 1 ? "" : "es"}.`
        : `${invalid.service.name} has no valid quantity split within its provider limits and schedule duration. Adjust its total or pacing limits.`);
      return;
    }
    const count = Math.max(...plans.map(({ plan }) => plan!.quantities.length));
    const impossible = plans.find(({ plan, service }) => {
      const runs = plan!.quantities.length;
      const limit = serviceCapacity.find((row) => row.service.id === service.id)?.limit ?? 0;
      const neededMinutes = runs > 1 ? Math.ceil(serviceTotals[service.id] * 60 / limit) : 0;
      return runs > 1 && neededMinutes > Math.min(common.duration, longest * (runs - 1));
    });
    if (impossible) {
      setIssue(`${impossible.service.name} needs more time for its provider capacity than the allowed gaps can provide. Increase the longest gap or lower this service’s total.`);
      return;
    }
    const servicePlans = plans.map(({ service, plan }) => ({ service, values: plan!.quantities }));
    let next: Batch[] | null = null;
    for (let attempt = 0; attempt < 500 && !next; attempt += 1) {
      const offsets = [0];
      for (let index = 1; index < count; index += 1) {
        const remainingGaps = count - 1 - index;
        const latestGap = Math.min(longest, common.duration - offsets[index - 1] - shortest * remainingGaps);
        if (latestGap < shortest) break;
        offsets.push(offsets[index - 1] + randomPaceGap(shortest, latestGap, paceIntent));
      }
      if (offsets.length !== count) continue;
      const fitsCapacity = plans.every(({ plan, service }) => {
        const runs = plan!.quantities.length;
        if (runs <= 1) return true;
        const finalOffset = offsets[runs - 1];
        const limit = serviceCapacity.find((row) => row.service.id === service.id)?.limit ?? 0;
        return finalOffset > 0 && serviceTotals[service.id] * 60 / finalOffset <= limit;
      });
      if (!fitsCapacity) continue;
      next = offsets.map((offset, index) => ({
        offset,
        quantities: Object.fromEntries(servicePlans.flatMap(({ service, values }) => values[index] === undefined ? [] : [[service.id, values[index]]])),
      }));
    }
    if (!next) {
      setIssue("Could not find random gaps that fit every selected service’s provider capacity and schedule duration. Widen the allowed gaps or lower one or more service totals.");
      return;
    }
    setPlan(next); setSelectedPriceBatch(0); setToken(crypto.randomUUID()); setResult(null); setIssue("");
    const bundleShape = sharedCount
      ? `All ${validServices.length} services fit together in every one of the ${sharedCount} batches.`
      : "The plan groups every service first, then keeps 3 or more remaining services together wherever provider limits allow; a final group of 1–2 can finish rather than wait forever.";
    const paceNote = paceIntent === "slow"
      ? "Slow favors more provider-valid batches with random gaps weighted longer."
      : paceIntent === "fast"
        ? "Fast favors fewer provider-valid batches with random gaps weighted shorter."
        : "Balanced uses a middle batch count and random gaps across the allowed range.";
    setMessage(`${bundleShape} ${paceNote} Each service’s next order waits for its own previous provider order to finish.`);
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
      setMessage(`${accepted.campaign_ids.length} service schedules were queued. ${sharedRunCount ? `All ${validServices.length} services are included in each shared batch.` : "The plan keeps 3 or more remaining services together where provider limits allow, with a smaller final group if needed."} Each service’s next order waits for its previous provider order to finish; if the planned gap has already passed, it becomes eligible as soon as completion is confirmed.`);
      setKeyword("");
    } catch (error) {
      setIssue(readableError(error));
    } finally { setBusy(false); }
  }

  return <section className="admin-bundle-scheduler">
    <header><span><ShieldCheck size={16} /> ADMIN ONLY · SYNCHRONIZED SERVICE BATCHES</span><h3>Schedule a service bundle</h3><p>Choose a saved bundle. VOXX reads the live catalogue and each service’s enabled batch rules, finds the shared quantity and timing range, then schedules every selected service together through the Redis worker.</p><p className="admin-bundle-draft-note">Unsubmitted quantities, target URL and pace save automatically in this browser. Your payment keyword is never saved. Recalculate the plan after reopening to refresh its random batches.</p></header>
    {issue && <p className="admin-bundle-alert" role="alert"><CircleAlert size={16} />{issue}</p>}
    {message && <div className="admin-bundle-success" role="status"><span>{message}</span>{result && <><small>Bundle reference {result.bundle_id}</small><nav aria-label="Bundle service campaign progress">{result.campaign_ids.map((campaignId, index) => <a key={campaignId} href={`/admin/orders/${campaignId}`}>View service campaign {index + 1} progress</a>)}</nav></>}</div>}
    {loading ? <p>Loading live services and pacing limits…</p> : !bundles.length ? <p>Save a bundle configuration above before scheduling it.</p> : <>
      <label>Saved bundle<select value={bundleId} disabled={busy} onChange={(event) => { setBundleId(event.target.value); setPlan([]); setToken(""); setResult(null); }}><option value="">Choose a bundle</option>{bundles.map((bundle) => <option key={bundle.id} value={bundle.id}>{bundle.name} · {bundle.components.length} services</option>)}</select></label>
      {selectedBundle && <>
        <div className="admin-bundle-services"><strong>Live catalogue services in this bundle</strong>{configured.map(({ part, service, rule, policy }) => <article key={part.service_id} className={!service || !rule || !policy ? "is-unavailable" : ""}><div><small>{service?.category ?? "Not in live catalogue"} · #{part.service_id}</small><b>{service?.name ?? `Service ${part.service_id}`}</b><span>{service ? `${money(service.price)} / 1,000 · provider ${service.min.toLocaleString()}–${service.max.toLocaleString()}` : "Refresh or edit this bundle to remove the unavailable service."}</span></div><strong>{service && policy ? `${Math.max(service.min, policy.batch_min).toLocaleString()}–${Math.min(service.max, policy.batch_max).toLocaleString()} / batch` : "Unavailable"}</strong></article>)}</div>
        {fullyEligible && common && common.gapMin <= common.gapMax ? <>
          <div className="admin-bundle-shared-range"><div><small>Per-service quantity</small><b>Set each total directly</b></div><div><small>Shared gap range</small><b>{common.gapMin}–{common.gapMax} minutes</b></div><div><small>Batch count</small><b>{sharedRunCount ? `${sharedRunCount} together` : "Fit each service"}</b></div><p>{sharedRunCount ? `The calculator found ${sharedRunCount} valid batches for every service, so all ${validServices.length} services can be sent in each batch.` : "VOXX tries to fit the same batch count across every service first. If provider limits make that impossible, it groups all services first, then keeps 3 or more remaining services together where possible; only a provider-limited final 1–2 are sent alone."} Every service’s next order waits for its own previous order to complete.</p></div>
          <div className="admin-bundle-service-targets"><strong>Set each service’s total requested quantity</strong>{validServices.map(({ service, batchMin, batchMax, rule }) => { const total = serviceTotals[service.id]; const count = selectedRunCounts.get(service.id); const estimate = count ? servicePlan(total, batchMin, batchMax, rule.max_runs, count) : null; const maxTotal = batchMax * rule.max_runs; const belowBatchMin = total < batchMin; const increase = minimumIncreaseForSplit(total, batchMin, batchMax, rule.max_runs, Math.max(1, maxWaves)); const alignedTotal = alignmentRunCount > 0 ? minimumTotalForRunCount(total, batchMin, batchMax, rule.max_runs, alignmentRunCount) : null; const alignmentNote = !sharedRunCount && alignmentRunCount > 0 && count !== alignmentRunCount ? alignedTotal !== null && alignedTotal > total ? `To join all services in ${alignmentRunCount} batches, increase to ${alignedTotal.toLocaleString()} (+${(alignedTotal - total).toLocaleString()}); otherwise this service finishes after ${count ?? 0}.` : `Provider limits keep this service at ${count ?? 0} batches; remaining services continue in valid groups.` : ""; return <label key={service.id}><span><b>{service.name}</b><small>Provider per-order min/max {service.min.toLocaleString()}–{service.max.toLocaleString()} · Enabled per-order range {batchMin.toLocaleString()}–{batchMax.toLocaleString()} · {money(service.price)} / 1,000</small></span><span className="admin-bundle-target-input"><input type="number" min={service.min} max={maxTotal} step="1" value={total ?? service.min} onChange={(event) => { setServiceTotals({ ...serviceTotals, [service.id]: Number(event.target.value) }); setPlan([]); setToken(""); setResult(null); }} /><small>{estimate ? `${sharedRunCount ? "All services" : "This service"}: ${estimate.quantities.length} distinct valid order${estimate.quantities.length === 1 ? "" : "s"} · ${batchMin.toLocaleString()}–${batchMax.toLocaleString()} each` : belowBatchMin ? `Below the enabled per-order minimum of ${batchMin.toLocaleString()}` : increase ? `Increase to ${increase.total.toLocaleString()} (+${(increase.total - total).toLocaleString()}) to allow ${increase.runs} valid distinct batches` : `No valid split within ${rule.max_runs} runs and the allowed duration`}{alignmentNote && <> {alignmentNote}</>}</small></span></label>; })}</div>
          <div className="admin-bundle-fields">
            <label>Target URL<input type="url" required placeholder="https://…" value={target} onChange={(event) => { setTarget(event.target.value); setPlan([]); setToken(""); setResult(null); }} /></label>
            <label>Shortest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMin} onChange={(event) => { setGapMin(event.target.value); setPlan([]); setToken(""); setResult(null); }} /></label>
            <label>Longest gap<input type="number" min={common.gapMin} max={common.gapMax} step="1" value={gapMax} onChange={(event) => { setGapMax(event.target.value); setPlan([]); setToken(""); setResult(null); }} /></label>
            <label className="admin-bundle-keyword">Admin payment-bypass keyword<input type="password" required value={keyword} onChange={(event) => setKeyword(event.target.value)} autoComplete="new-password" /></label>
          </div>
          <div className="admin-bundle-local-planner"><div><strong><Sparkles size={16} /> Local dispatch calculator</strong><p>Slow favors more provider-valid batches and longer random gaps; Balanced uses a middle batch count; Fast favors fewer batches and shorter random gaps. Every service stays within its provider limits.</p></div><label>Delivery pace<select value={paceIntent} onChange={(event) => { setPaceIntent(event.target.value as Pace); setPlan([]); setToken(""); setResult(null); }}><option value="slow">Slow · more batches</option><option value="balanced">Balanced · middle count</option><option value="fast">Fast · fewer batches</option></select></label><div className="admin-bundle-planner-actions"><button type="button" className="admin-bundle-generate" onClick={generatePacePlan}><Sparkles size={16} /> Calculate dispatch plan</button></div></div>
          {!!plan.length && <div className="admin-bundle-preview"><div className="admin-bundle-preview-head"><div><small>BUNDLE SCHEDULE PREVIEW</small><strong>{plan.length} dispatch times · up to {validServices.length} services together</strong></div><span>{totalUnits.toLocaleString()} combined units · approx. {money(totalValue)} listed service total</span></div>
            <div className="admin-bundle-price-summary"><div><small>Combined bundle rate</small><strong>{money(bundleRatePerThousand)} / 1,000 units</strong><span>Rates are listed separately per service; the actual total uses each service’s own quantity.</span></div><div><label>Inspect a batch<select value={selectedPriceBatch} onChange={(event) => setSelectedPriceBatch(Number(event.target.value))}>{plan.map((_, index) => <option key={index} value={index}>Batch {String(index + 1).padStart(2, "0")}</option>)}</select></label><strong>{money(priceBatchValue)} selected batch estimate</strong></div><div><small>Full schedule estimate</small><strong>{money(fullEstimate)}</strong><span>{money(totalValue)} listed service subtotal + {money(scheduleFees)} schedule fees, charged once per service.</span></div></div>
            <div className="admin-bundle-price-breakdown"><strong>{priceBatch ? `Batch ${selectedPriceBatch + 1} price details` : "Price details"} · {paceIntent[0].toUpperCase() + paceIntent.slice(1)} pace</strong>{validServices.map(({ service }) => { const quantity = priceBatch?.quantities[service.id] ?? 0; return <div key={service.id}><span>{service.name}</span><small>{quantity.toLocaleString()} units · {money(service.price)} / 1,000</small><b>{money(service.price * quantity / 1000)}</b></div>; })}</div>
            <div className={`admin-bundle-capacity${capacityFits ? " is-valid" : " is-blocked"}`}>{capacityFits ? "Each service fits its provider capacity. Its next batch stays queued until the previous provider order completes; if the planned gap has passed by then, it can send immediately." : "A service exceeds its pacing capacity or duration limit. Increase the gaps or lower that service’s total."}{serviceCapacity.map((row) => <small key={row.service.id}>{row.service.name}: {row.runCount === 1 ? "1 provider order" : `${row.runCount} orders · ${Math.round(row.required).toLocaleString()} / ${row.limit.toLocaleString()} units/hour`}</small>)}</div>
            <div className="admin-bundle-batch-list">{plan.map((batch, index) => { const included = validServices.filter(({ service }) => batch.quantities[service.id] !== undefined); return <article key={`${batch.offset}-${index}`}><b>Batch {String(index + 1).padStart(2, "0")}</b><span>{index === 0 ? "About 1 minute from confirmation" : `+${batch.offset} minutes`}</span><strong>{included.length} services · {money(included.reduce((sum, row) => sum + row.service.price * (batch.quantities[row.service.id] ?? 0) / 1000, 0))} estimated{index > 0 && included.length < 3 ? " · provider-limited final group" : ""}</strong><div className="admin-bundle-batch-service-details">{included.map(({ service }) => <div key={service.id}><span>{service.name}</span><b>{batch.quantities[service.id].toLocaleString()} units</b></div>)}</div></article>; })}</div>
            <form onSubmit={(event) => void submit(event)}><button disabled={busy || !capacityFits || !serviceTotalFits || !keyword.trim()}><LockKeyhole size={15} />{busy ? "Queueing bundle…" : "Queue service bundle"}</button></form>
          </div>}
        </> : <p className="admin-bundle-alert"><CircleAlert size={16} />This saved bundle has unavailable services or no common quantity and gap range. Edit it above or enable batch policies for every service.</p>}
      </>}
    </>}
  </section>;
}
