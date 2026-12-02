import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, CircleAlert, Dices, ExternalLink, Layers3, LockKeyhole, ShieldCheck } from "lucide-react";
import { db, hasUsableQuantityRange, money, sortCatalogueItems, type CatalogueSort, type Catalogue, type Service } from "./catalogue";
import { PlatformLogo } from "./PlatformLogo";

type Rule = { service_id: number; min_minutes: number; max_minutes: number; max_runs: number; fee_inr: number };
type Policy = { service_id: number; enabled: boolean; batch_min: number; batch_max: number; medium_hourly: number; provider_capacity: number | null; max_duration: number };
type PlannedOrder = { offset: number; quantity: number; amount: number };

function platformFor(service: Service) {
  const text = `${service.category} ${service.name}`.toLowerCase();
  return ["Instagram", "YouTube", "TikTok", "Facebook", "Twitter/X", "Spotify", "Telegram", "Twitch", "Discord", "WhatsApp", "LinkedIn", "Threads", "SoundCloud"]
    .find((platform) => text.includes(platform.toLowerCase()) || (platform === "Twitter/X" && /\btwitter\b|\bx\//.test(text))) ?? "Other";
}
function platformSlug(platform: string) { return platform === "Twitter/X" ? "twitter" : platform.toLowerCase(); }
function randomInt(min: number, max: number) { return Math.floor(Math.random() * (max - min + 1)) + min; }
const bulkPlatforms = ["All", "Instagram", "YouTube", "TikTok", "Facebook", "Twitter/X", "Spotify", "Telegram", "Twitch", "Discord", "WhatsApp", "LinkedIn", "Threads", "SoundCloud", "Website traffic", "Other"];

export function AdminBulkOrders() {
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");
  const [servicePlatform, setServicePlatform] = useState("All");
  const [serviceCategory, setServiceCategory] = useState("");
  const [shownServices, setShownServices] = useState(24);
  const [priceSort, setPriceSort] = useState<CatalogueSort>("default");
  const [loading, setLoading] = useState(true);
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [ordersCount, setOrdersCount] = useState(5);
  const [quantityMin, setQuantityMin] = useState("");
  const [quantityMax, setQuantityMax] = useState("");
  const [gapMin, setGapMin] = useState("");
  const [gapMax, setGapMax] = useState("");
  const [target, setTarget] = useState("");
  const [keyword, setKeyword] = useState("");
  const [plan, setPlan] = useState<PlannedOrder[]>([]);
  const [token, setToken] = useState("");
  const [campaignId, setCampaignId] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      db!.rpc("voxx_catalogue", { manage: true }),
      db!.from("voxx_schedule_rules").select("service_id,min_minutes,max_minutes,max_runs,fee_inr"),
      db!.from("voxx_pacing").select("service_id,enabled,batch_min,batch_max,medium_hourly,provider_capacity,max_duration"),
    ]).then(([catalogue, schedule, pacing]) => {
      if (!active) return;
      if (catalogue.error || schedule.error || pacing.error) {
        setIssue(catalogue.error?.message ?? schedule.error?.message ?? pacing.error?.message ?? "Could not load services.");
      } else {
        const items = ((catalogue.data as Catalogue | null)?.items ?? []).filter((service) => service.type === "Default");
        const scheduleRows = (schedule.data ?? []) as Rule[];
        const pacingRows = (pacing.data ?? []) as Policy[];
        setServices(items);
        setRules(scheduleRows);
        setPolicies(pacingRows);
        const requested = new URLSearchParams(location.search).get("service");
        const requestedIsEnabled = items.some((item) => {
          const pacingRule = pacingRows.find((entry) => entry.service_id === item.id);
          return String(item.id) === requested && hasUsableQuantityRange(item) &&
            !!scheduleRows.find((entry) => entry.service_id === item.id) && !!pacingRule?.enabled &&
            Math.max(item.min, pacingRule.batch_min) <= Math.min(item.max, pacingRule.batch_max);
        });
        setServiceId(requestedIsEnabled ? requested! : "");
        setIssue("");
      }
      setLoading(false);
    }).catch((reason: unknown) => {
      if (active) { setIssue((reason as Error).message || "Could not load services."); setLoading(false); }
    });
    return () => { active = false; };
  }, []);

  const ruleMap = useMemo(() => new Map(rules.map((rule) => [rule.service_id, rule])), [rules]);
  const policyMap = useMemo(() => new Map(policies.map((policy) => [policy.service_id, policy])), [policies]);
  const service = services.find((item) => String(item.id) === serviceId) ?? null;
  const rule = service ? ruleMap.get(service.id) : undefined;
  const policy = service ? policyMap.get(service.id) : undefined;
  const available = services.filter((item) => {
    const itemPolicy = policyMap.get(item.id);
    return hasUsableQuantityRange(item) && !!ruleMap.get(item.id) && !!itemPolicy?.enabled &&
      Math.max(item.min, itemPolicy.batch_min) <= Math.min(item.max, itemPolicy.batch_max);
  });
  const categories = [...new Set(available.filter((item) => servicePlatform === "All" || platformFor(item) === servicePlatform).map((item) => item.category))].sort((a, b) => a.localeCompare(b));
  const filteredServices = available.filter((item) =>
    (servicePlatform === "All" || platformFor(item) === servicePlatform) &&
    (!serviceCategory || item.category === serviceCategory) &&
    [item.name, item.category, String(item.id), platformFor(item)].some((value) => value.toLowerCase().includes(serviceSearch.trim().toLowerCase())),
  );
  const sortedServices = sortCatalogueItems(filteredServices, priceSort);
  const plannedTotal = plan.reduce((sum, item) => sum + item.amount, 0);
  const plannedUnits = plan.reduce((sum, item) => sum + item.quantity, 0);
  const chartDuration = plan.at(-1)?.offset ?? 0;
  const capacityLimit = policy ? Math.min(policy.medium_hourly, policy.provider_capacity ?? policy.medium_hourly) : 0;
  const requiredHourly = chartDuration > 0 ? plannedUnits * 60 / chartDuration : Number.POSITIVE_INFINITY;
  const planFitsCapacity = !!policy && chartDuration > 0 && chartDuration <= policy.max_duration && plannedUnits * 60 <= capacityLimit * chartDuration;
  let chartCumulative = 0;
  const chartRows = plan.map((row, index) => {
    chartCumulative += row.quantity;
    return {
      ...row,
      index,
      cumulative: chartCumulative,
      x: 54 + (chartDuration ? row.offset / chartDuration : index / Math.max(1, plan.length - 1)) * 528,
      y: 142 - (plannedUnits ? chartCumulative / plannedUnits : 0) * 116,
    };
  });
  const chartLine = [{ x: 54, y: 142 }, ...chartRows].map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const chartArea = `${chartLine} 582,142`;

  useEffect(() => {
    if (!service || !rule || !policy) return;
    const allowedMin = Math.max(service.min, policy.batch_min);
    const allowedMax = Math.min(service.max, policy.batch_max);
    setQuantityMin(String(allowedMin));
    setQuantityMax(String(Math.min(allowedMax, Math.max(allowedMin, Math.ceil(allowedMin * 1.1)))));
    setGapMin(String(rule.min_minutes));
    setGapMax(String(rule.max_minutes));
    setOrdersCount(Math.min(5, rule.max_runs));
    setPlan([]); setToken(""); setCampaignId(""); setMessage(""); setIssue("");
  }, [service?.id, rule?.min_minutes, rule?.max_minutes, rule?.max_runs, policy?.batch_min, policy?.batch_max]);

  function generatePlan() {
    if (!service || !rule || !policy) return;
    const minQty = Number(quantityMin), maxQty = Number(quantityMax);
    const minGap = Number(gapMin), maxGap = Number(gapMax);
    if (!Number.isInteger(ordersCount) || ordersCount < 2 || ordersCount > rule.max_runs) { setIssue(`Choose 2–${rule.max_runs} separate orders.`); return; }
    if (!Number.isSafeInteger(minQty) || !Number.isSafeInteger(maxQty) || minQty < Math.max(service.min, policy.batch_min) || maxQty > Math.min(service.max, policy.batch_max) || maxQty < minQty) { setIssue("Choose a quantity range inside both the provider limits and the Drip Feed policy."); return; }
    if (!Number.isInteger(minGap) || !Number.isInteger(maxGap) || minGap < rule.min_minutes || maxGap > rule.max_minutes || maxGap < minGap) { setIssue(`Choose gaps within the approved ${rule.min_minutes}–${rule.max_minutes} minute range.`); return; }
    const next: PlannedOrder[] = [];
    let offset = 0;
    for (let index = 0; index < ordersCount; index += 1) {
      if (index > 0) offset += randomInt(minGap, maxGap);
      const quantity = randomInt(minQty, maxQty);
      next.push({ offset, quantity, amount: Math.round(service.price * quantity / 10) / 100 });
    }
    setPlan(next); setToken(crypto.randomUUID()); setCampaignId(""); setMessage(""); setIssue("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!service || !rule || !policy || plan.length < 2 || busy || !token) return;
    if (!planFitsCapacity) {
      setIssue(`This plan needs about ${Number.isFinite(requiredHourly) ? requiredHourly.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "an invalid"} units/hour, while the service limit is ${capacityLimit.toLocaleString()} units/hour. Add more time between orders, lower the per-order quantities, or reduce the order count.`);
      return;
    }
    setBusy(true); setIssue(""); setMessage("");
    const booking = {
      token,
      service_number: service.id,
      target_url: target.trim(),
      quantity_min: Number(quantityMin),
      quantity_max: Number(quantityMax),
      gap_min: Number(gapMin),
      gap_max: Number(gapMax),
      orders: plan,
    };
    try {
      const result = await db!.rpc("voxx_admin_bulk_booking", { booking, keyword });
      if (result.error) throw result.error;
      if (!result.data) throw Error("The bulk order response was empty.");
      setCampaignId(String(result.data));
      setMessage(`${plan.length} separate orders were queued for ${service.name}. The first order is planned for about one minute from now.`);
      setKeyword("");
    } catch (reason) {
      setIssue((reason as Error).message || "Bulk order could not be submitted.");
    } finally { setBusy(false); }
  }

  return <div className="admin-bulk-orders">
    <section className="admin-bulk-hero">
      <span className="admin-bulk-kicker"><ShieldCheck size={15} /> ADMIN ONLY · SEPARATE ORDERS</span>
      <h2>Bulk order scheduler</h2>
      <p>Send the same service as multiple full-size orders. VOXX creates a separate provider order for each row and spaces them across your approved Drip Feed timing window.</p>
      <div className="admin-bulk-points"><span><Layers3 size={16} /> Each row is its own order</span><span><Dices size={16} /> Random quantity and send gap</span><span><LockKeyhole size={16} /> Admin role and keyword required</span></div>
    </section>

    {issue && <p className="admin-bulk-message is-error" role="alert"><CircleAlert size={17} />{issue}</p>}
    {message && <p className="admin-bulk-message is-success" role="status"><Check size={17} />{message}{campaignId && <a href={`/admin/campaigns?detail=${campaignId}`}>View Drip Feed history <ExternalLink size={14} /></a>}</p>}

    <section className="admin-bulk-panel">
      <div className="admin-bulk-section-heading"><span>01</span><div><h3>Choose service and order pattern</h3><p>Only live services enabled for Drip Feed appear here.</p></div></div>
      {loading ? <p>Loading eligible services…</p> : !available.length ? <p>No valid, enabled services are available. Enable Drip Feed for a service with valid provider limits first.</p> : <>
        <div className="admin-bulk-platforms" role="group" aria-label="Filter services by platform">
          {bulkPlatforms.map((platform) => {
            const count = platform === "All" ? available.length : available.filter((item) => platformFor(item) === platform).length;
            if (platform !== "All" && count === 0) return null;
            const active = servicePlatform === platform;
            return <button type="button" key={platform} className={active ? "selected" : ""} aria-pressed={active} onClick={() => { setServicePlatform(platform); setServiceCategory(""); setShownServices(24); }}>
              {platform !== "All" && <span className={`admin-bulk-platform-logo platform-mark ${platformSlug(platform)}`}><PlatformLogo name={platformSlug(platform)} /></span>}
              <span>{platform}</span><b>{count.toLocaleString()}</b>
            </button>;
          })}
        </div>
        <div className="admin-bulk-catalog-tools">
          <label>Search services<input type="search" value={serviceSearch} onChange={(event) => { setServiceSearch(event.target.value); setShownServices(24); }} placeholder="Name, platform or service ID" /></label>
          <label>Category<select value={serviceCategory} onChange={(event) => { setServiceCategory(event.target.value); setShownServices(24); }}><option value="">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          <label>Sort by price<select value={priceSort} onChange={(event) => { setPriceSort(event.target.value as CatalogueSort); setShownServices(24); }}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label>
        </div>
        <p className="admin-bulk-results" aria-live="polite">{sortedServices.length.toLocaleString()} matching enabled services</p>
        <div className="admin-bulk-catalog-layout">
          <div className="admin-bulk-service-list">
            {sortedServices.slice(0, shownServices).map((item) => {
              const active = String(item.id) === serviceId;
              return <button type="button" key={item.id} className={`admin-bulk-service-card platform-service-${platformSlug(platformFor(item))}${active ? " selected" : ""}`} aria-pressed={active} onClick={() => setServiceId(String(item.id))}>
                <span className={`admin-bulk-service-mark platform-mark ${platformSlug(platformFor(item))}`}><PlatformLogo name={platformSlug(platformFor(item))} /></span>
                <span className="admin-bulk-service-copy"><small>{platformFor(item)} · #{item.id}</small><strong>{item.name}</strong><span>{item.min.toLocaleString()}–{item.max.toLocaleString()} units · Drip Feed enabled</span></span>
                <span className="admin-bulk-service-rate">{money(item.price)}<small>/ 1,000</small></span>
              </button>;
            })}
            {!filteredServices.length && <p className="admin-bulk-empty">No matching enabled services. Try another platform or search.</p>}
            {sortedServices.length > shownServices && <button type="button" className="admin-bulk-show-more" onClick={() => setShownServices((count) => count + 24)}>Show 24 more services</button>}
          </div>
          <aside className="admin-bulk-service-detail" aria-live="polite">
            <small className="admin-bulk-detail-kicker">SERVICE DETAILS</small>
            {service && rule && policy ? <>
              <div className="admin-bulk-detail-brand"><span className={`admin-bulk-service-mark platform-mark ${platformSlug(platformFor(service))}`}><PlatformLogo name={platformSlug(platformFor(service))} /></span><div><small>{platformFor(service)} · SERVICE #{service.id}</small><h4>{service.name}</h4></div></div>
              <section><h5>About this service</h5><p>{service.description?.trim() || `Provider catalogue service for ${service.category}. This service is enabled for VOXX Bulk Order scheduling.`}</p></section>
              <dl><div><dt>Platform</dt><dd>{platformFor(service)}</dd></div><div><dt>Type</dt><dd>{service.type}</dd></div><div><dt>Rate</dt><dd>{money(service.price)} / 1,000</dd></div><div><dt>Provider quantity</dt><dd>{service.min.toLocaleString()}–{service.max.toLocaleString()}</dd></div><div><dt>Per-order policy</dt><dd>{Math.max(service.min, policy.batch_min).toLocaleString()}–{Math.min(service.max, policy.batch_max).toLocaleString()}</dd></div><div><dt>Allowed gap</dt><dd>{rule.min_minutes}–{rule.max_minutes} min</dd></div><div><dt>Max orders</dt><dd>{rule.max_runs}</dd></div></dl>
            </> : <p>Select a service card to see its details and enable the order settings.</p>}
          </aside>
        </div>
        {service && rule && policy && <>
          <div className="admin-bulk-fields">
            <label>Separate orders<input type="number" min="2" max={rule.max_runs} step="1" value={ordersCount} onChange={(event) => { setOrdersCount(Number(event.target.value)); setPlan([]); setToken(""); }} /><small>Maximum for this service: {rule.max_runs}</small></label>
            <label>Minimum quantity per order<input type="number" min={Math.max(service.min, policy.batch_min)} max={Math.min(service.max, policy.batch_max)} step="1" value={quantityMin} onChange={(event) => { setQuantityMin(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Maximum quantity per order<input type="number" min={Math.max(service.min, policy.batch_min)} max={Math.min(service.max, policy.batch_max)} step="1" value={quantityMax} onChange={(event) => { setQuantityMax(event.target.value); setPlan([]); setToken(""); }} /></label>
            <label>Shortest gap<input type="number" min={rule.min_minutes} max={rule.max_minutes} step="1" value={gapMin} onChange={(event) => { setGapMin(event.target.value); setPlan([]); setToken(""); }} /><small>Approved: {rule.min_minutes}–{rule.max_minutes} min</small></label>
            <label>Longest gap<input type="number" min={rule.min_minutes} max={rule.max_minutes} step="1" value={gapMax} onChange={(event) => { setGapMax(event.target.value); setPlan([]); setToken(""); }} /><small>Each actual gap is randomized inside your chosen range.</small></label>
          </div>
          <button type="button" className="admin-bulk-generate" onClick={generatePlan}><Dices size={17} /> Generate random plan</button>
        </>}
      </>}
    </section>

    {!!plan.length && service && rule && <section className="admin-bulk-panel admin-bulk-preview">
      <div className="admin-bulk-section-heading"><span>02</span><div><h3>Review separate provider orders</h3><p>Quantities are individual orders—not slices of one total. Times are offsets from the first order.</p></div></div>
      <div className="admin-bulk-summary"><span><small>Separate orders</small><b>{plan.length}</b></span><span><small>Total units</small><b>{plannedUnits.toLocaleString()}</b></span><span><small>VOXX listed value</small><b>{money(plannedTotal)}</b></span><span><small>First send</small><b>About 1 min</b></span></div>
      <div className={`admin-bulk-capacity${planFitsCapacity ? " is-valid" : " is-blocked"}`} role="status">
        <div><strong>{planFitsCapacity ? "Pacing capacity check passed" : "This plan exceeds the service pacing limit"}</strong><span>Adding separate full orders increases the combined delivery rate even when every order uses the same Drip Feed quantity and gap rules.</span></div>
        <dl><div><dt>Plan average</dt><dd>{Number.isFinite(requiredHourly) ? `${requiredHourly.toLocaleString(undefined, { maximumFractionDigits: 2 })} units/hour` : "—"}</dd></div><div><dt>Service limit</dt><dd>{capacityLimit.toLocaleString()} units/hour</dd></div><div><dt>Planned span</dt><dd>{chartDuration} / {policy?.max_duration ?? 0} min</dd></div></dl>
        {!planFitsCapacity && <p>Generate another random plan with wider gaps, or reduce the order quantity or number of separate orders.</p>}
      </div>
      <section className="admin-bulk-chart" aria-label="Separate order quantities over planned time">
        <div className="admin-bulk-chart-heading"><div><small>BULK ORDER PREVIEW</small><strong>Separate orders over elapsed time</strong></div><span>{plan.length} orders · {chartDuration} min span</span></div>
        <svg viewBox="0 0 600 160" role="img" aria-label={`${plan.length} separate orders reach ${plannedUnits.toLocaleString()} total units over ${chartDuration} minutes.`} preserveAspectRatio="none">
          <path d="M54 142 H582 M54 84 H582 M54 26 H582" className="drip-chart-grid" />
          <text x="2" y="145" className="drip-chart-axis-label">0</text>
          <text x="2" y="88" className="drip-chart-axis-label">{Math.round(plannedUnits / 2).toLocaleString()}</text>
          <text x="2" y="29" className="drip-chart-axis-label">{plannedUnits.toLocaleString()}</text>
          <polygon points={chartArea} className="drip-chart-area" />
          <polyline points={chartLine} className="drip-chart-line" />
          {chartRows.map((point) => <g key={`bulk-graph-${point.index}`}>
            <line className="drip-chart-marker" x1={point.x} y1={point.y} x2={point.x} y2="142" />
            <circle cx={point.x} cy={point.y} r="4" className="drip-chart-dot"><title>Order {point.index + 1} · about {point.offset} min after first · +{point.quantity.toLocaleString()} units · {point.cumulative.toLocaleString()} cumulative</title></circle>
          </g>)}
        </svg>
        <div className="admin-bulk-chart-axis"><span>FIRST ORDER · ABOUT 1 MIN</span><span>LAST ORDER · +{chartDuration} MIN</span></div>
      </section>
      <div className="admin-bulk-table-wrap"><table><thead><tr><th>Order</th><th>Planned send</th><th>Quantity</th><th>Listed value</th></tr></thead><tbody>{plan.map((row, index) => <tr key={`${row.offset}-${index}`}><td>#{String(index + 1).padStart(2, "0")}</td><td>{index === 0 ? "About 1 min" : `About ${row.offset} min`}</td><td>{row.quantity.toLocaleString()}</td><td>{money(row.amount)}</td></tr>)}</tbody></table></div>
      <p className="admin-bulk-cost-note">VOXX wallet charge: ₹0 for an approved admin booking. SMMXPERT may charge your provider balance for each accepted order; this preview uses VOXX listed rates.</p>
      <form className="admin-bulk-submit" onSubmit={(event) => void submit(event)}>
        <label>Target URL for these orders<input type="url" name="target_url" required pattern="https://.*" placeholder="https://www.instagram.com/p/your-post/" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
        <label>Admin payment-bypass keyword<input type="password" name="keyword" required autoComplete="off" value={keyword} onChange={(event) => setKeyword(event.target.value)} /></label>
        <button type="submit" disabled={busy || !!campaignId || !target || !keyword || !planFitsCapacity}>{busy ? "Queueing separate orders…" : campaignId ? "Orders queued" : `Queue ${plan.length} separate orders`}</button>
      </form>
    </section>}
  </div>;
}
