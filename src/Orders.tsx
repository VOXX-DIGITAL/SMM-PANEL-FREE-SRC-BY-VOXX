import { useEffect, useId, useRef, useState } from "react";
import { bookOrder, WaiverField } from "./booking";
import { Reconcile, OrderCredit } from "./Reconcile";
import {
  ProgressGraph,
  ConfirmedProgress,
  readProgress,
} from "./ProgressGraph";
import type { History } from "./progress";
import { db, money } from "./catalogue";
import { requestAftercare } from "./aftercare";
export async function operation(action: string, id?: string) {
  const session = await db?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token) throw Error("Sign in required");
  const res = await fetch("/api/operations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ action, id }),
  });
  if (!res.ok)
    throw Error(
      "Operation unavailable. Check the order record and configuration.",
    );
  return res.json();
}
type Order = {
  id: string;
  service_name: string;
  total_inr: number;
  wallet_waived: boolean;
  state: string;
  provider_status: string | null;
  target: string;
  quantity: number;
  aftercare: string | null;
  campaign_id: string | null;
  campaign_state?: string | null;
  campaign_minutes?: number | null;
  due_at: string | null;
  gap_minutes: number | null;
  dispatched_at: string | null;
  updated_at: string;
  created_at: string;
};
const ORDER_HISTORY_PAGE_SIZE = 1000;
const ORDER_HISTORY_MAX = 10000;
function hasActiveSameLinkOrder(order: Order, campaignOrders: Order[]) {
  const terminal = ["completed", "partial", "canceled", "cancelled", "failed"];
  return campaignOrders.some((candidate) =>
    candidate.id !== order.id &&
    candidate.target === order.target &&
    candidate.state === "Submitted" &&
    !terminal.includes((candidate.provider_status ?? "").toLowerCase()),
  );
}
function visibleOrderStatus(order: Order, campaignOrders: Order[] = [order]) {
  if (order.campaign_id && order.wallet_waived && order.state === "Needs reconciliation")
    return "Result unknown · not retried";
  if (order.campaign_id && order.wallet_waived && order.state === "Submitting")
    return "Submission result pending";
  if (order.campaign_id && order.state === "Awaiting review") {
    if (order.campaign_state && order.campaign_state !== "Active")
      return `Campaign ${order.campaign_state.toLowerCase()}`;
    if (hasActiveSameLinkOrder(order, campaignOrders) || order.provider_status === "Waiting for previous provider order")
      return "Waiting for previous same-link order";
    const dueAt = Date.parse(order.due_at ?? "");
    return Number.isFinite(dueAt) && dueAt <= Date.now()
      ? "Due · dispatch pending"
      : "Scheduled";
  }
  return order.provider_status ?? order.state;
}
function dispatchTime(value: string | null) {
  if (!value) return "Dispatch time unavailable";
  const date = new Date(value);
  const difference = date.getTime() - Date.now();
  const minutes = Math.ceil(Math.abs(difference) / 60000);
  const local = date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const relative = difference > 60_000
    ? `in about ${minutes} min`
    : difference < -60_000
      ? `overdue by ${minutes} min`
      : difference > 0
        ? "due now"
        : difference < 0
          ? "due just now"
          : "due now";
  return `${local} · ${relative}`;
}
function orderTone(order: Order, campaignOrders: Order[] = [order]) {
  const status = (order.provider_status ?? "").toLowerCase();
  if (["canceled", "cancelled", "failed"].includes(status) || ["Voided", "Canceled"].includes(order.state)) return "cancelled";
  if (status === "completed") return "completed";
  if (order.state === "Needs reconciliation" || order.state === "Submitting") return "uncertain";
  if (order.state === "Submitted" || ["in progress", "processing", "partial"].includes(status)) return "processing";
  if (order.state === "Awaiting review" && order.campaign_state && order.campaign_state !== "Active") return "blocked";
  if (order.state === "Awaiting review" && (hasActiveSameLinkOrder(order, campaignOrders) || order.provider_status === "Waiting for previous provider order")) return "waiting";
  if (order.state === "Awaiting review" && Date.parse(order.due_at ?? "") <= Date.now()) return "due";
  return "scheduled";
}
function canArchiveOrder(order: Order) {
  const status = (order.provider_status ?? "").toLowerCase();
  return order.state === "Voided" || (order.state === "Closed" && ["completed", "partial", "canceled", "cancelled", "failed"].includes(status));
}
function CampaignTimeline({ orders, manage, busy, act, archive, refresh }: {
  orders: Order[];
  manage: boolean;
  busy: boolean;
  act: (action: string, id?: string) => void;
  archive: (order: Order) => void;
  refresh: () => void;
}) {
  const graphId = useId().replace(/:/g, "");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);
  const sorted = [...orders].sort((a, b) => Date.parse(a.due_at ?? "") - Date.parse(b.due_at ?? ""));
  const total = sorted.reduce((sum, order) => sum + order.quantity, 0);
  const first = Date.parse(sorted[0]?.due_at ?? "");
  const last = Date.parse(sorted[sorted.length - 1]?.due_at ?? "");
  const span = Number.isFinite(first) && Number.isFinite(last) ? Math.max(1, last - first) : 1;
  const graphWidth = graphOpen ? 1180 : 590;
  const graphHeight = graphOpen ? 430 : 210;
  const plotLeft = 58;
  const plotRight = graphWidth - 20;
  const plotTop = 28;
  const plotBottom = graphHeight - 34;
  useEffect(() => {
    if (!graphOpen) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGraphOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [graphOpen]);
  let accumulated = 0;
  const points = sorted.map((order, index) => {
    accumulated += order.quantity;
    const date = Date.parse(order.due_at ?? "");
    return {
      order,
      index,
      x: plotLeft + (Number.isFinite(date) ? ((date - first) / span) * (plotRight - plotLeft) : 0),
      y: plotBottom - (accumulated / Math.max(1, total)) * (plotBottom - plotTop),
      cumulative: accumulated,
    };
  });
  const curvePoints = [{ x: plotLeft, y: plotBottom }, ...points];
  let line = curvePoints.length ? `M ${curvePoints[0].x.toFixed(1)} ${curvePoints[0].y.toFixed(1)}` : "";
  for (let index = 0; index < curvePoints.length - 1; index++) {
    const start = curvePoints[index];
    const end = curvePoints[index + 1];
    const distance = end.x - start.x;
    line += ` C ${(start.x + distance / 3).toFixed(1)} ${start.y.toFixed(1)}, ${(end.x - distance / 3).toFixed(1)} ${end.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  }
  const area = `${line} L ${plotRight} ${plotBottom} L ${plotLeft} ${plotBottom} Z`;
  const unresolved = sorted.filter((order) => order.state === "Needs reconciliation").length;
  const adminBulk = sorted.length > 0 && sorted.every((order) => order.wallet_waived);
  const totals = sorted.reduce((all, order) => {
    all[orderTone(order, sorted)]++;
    return all;
  }, { due: 0, waiting: 0, scheduled: 0, processing: 0, completed: 0, cancelled: 0, uncertain: 0, blocked: 0 });
  const selectedGraphOrder = points.find((point) => point.order.id === selectedOrderId);
  return <section className="campaign-delivery-timeline" aria-label="Campaign dispatch schedule and progress">
    <div className="campaign-timeline-heading"><div><small>DRIP FEED DELIVERY</small><h4>Order-by-order progress</h4></div><span><b className={`campaign-state is-${(sorted[0]?.campaign_state ?? "unknown").toLowerCase()}`}>{sorted[0]?.campaign_state ?? "State unavailable"}</b> · {sorted.length} orders · {total.toLocaleString()} units requested</span></div>
    <div className="campaign-timeline-totals" aria-live="polite">
      <span><b>{totals.completed}</b><small>Completed</small></span><span><b>{totals.processing}</b><small>In progress</small></span><span><b>{totals.due}</b><small>Due · dispatch pending</small></span><span><b>{totals.waiting}</b><small>Waiting for provider gap</small></span><span><b>{totals.scheduled}</b><small>Scheduled</small></span><span><b>{totals.cancelled}</b><small>Voided / cancelled / failed</small></span>{totals.uncertain > 0 && <span><b>{totals.uncertain}</b><small>{adminBulk ? "Unknown · not resent" : "Needs checking"}</small></span>}{totals.blocked > 0 && <span><b>{totals.blocked}</b><small>Campaign inactive</small></span>}
    </div>
    {points.length > 0 && <div className={"campaign-timeline-chart" + (graphOpen ? " is-full-view" : "")} role={graphOpen ? "dialog" : undefined} aria-modal={graphOpen || undefined} aria-label={graphOpen ? "Full view of batch delivery graph" : undefined}>
      <div className="campaign-timeline-chart-heading"><strong>Planned delivery curve</strong><button type="button" onClick={() => setGraphOpen((open) => !open)}>{graphOpen ? "Close full view" : "Open full view"}</button></div>
      <svg viewBox={"0 0 " + graphWidth + " " + graphHeight} role="group" aria-label={sorted.length + " planned dispatches cumulatively deliver " + total.toLocaleString() + " units. Select a dot for order details."} preserveAspectRatio="none">
        <defs><linearGradient id={"batchTimelineFill-" + graphId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#ff8738" stopOpacity=".2"/><stop offset="100%" stopColor="#ff8738" stopOpacity="0"/></linearGradient></defs>
        {[plotTop, plotTop + (plotBottom - plotTop) / 2, plotBottom].map((gridY, index) => <path key={index} d={"M" + plotLeft + " " + gridY + " H" + plotRight} className="campaign-timeline-grid" />)}
        <text x="4" y={plotBottom + 4} className="campaign-timeline-axis-label">0</text>
        <text x="4" y={plotTop + (plotBottom - plotTop) / 2 + 4} className="campaign-timeline-axis-label">{Math.round(total / 2).toLocaleString()}</text>
        <text x="4" y={plotTop + 4} className="campaign-timeline-axis-label">{total.toLocaleString()}</text>
        <path d={area} fill={"url(#batchTimelineFill-" + graphId + ")"} className="campaign-timeline-area" />
        <path d={line} className="campaign-timeline-line" />
        {points.map((point) => <g key={point.order.id} className="campaign-timeline-point" role="button" tabIndex={0} aria-label={`Show details for order ${point.index + 1}: ${visibleOrderStatus(point.order, sorted)}, ${point.order.quantity.toLocaleString()} units`} aria-pressed={selectedOrderId === point.order.id} onClick={() => setSelectedOrderId(point.order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedOrderId(point.order.id); } }}>
          <line x1={point.x} y1={point.y} x2={point.x} y2={plotBottom} className="campaign-timeline-marker" />
          <circle cx={point.x} cy={point.y} r={selectedOrderId === point.order.id ? "7" : "5"} className={`campaign-timeline-dot is-${orderTone(point.order, sorted)}`}><title>{`Order ${point.index + 1}: ${visibleOrderStatus(point.order, sorted)}, ${point.order.quantity.toLocaleString()} units, ${dispatchTime(point.order.due_at)}`}</title></circle>
        </g>)}
      </svg>
      <div className="campaign-timeline-axis"><span>FIRST · {sorted[0]?.due_at ? new Date(sorted[0].due_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span><span>LAST · {sorted.at(-1)?.due_at ? new Date(sorted.at(-1)!.due_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span></div>
      {graphOpen && <div className="campaign-full-legend"><span><i className="is-scheduled"/>Scheduled</span><span><i className="is-due"/>Due</span><span><i className="is-processing"/>In progress</span><span><i className="is-completed"/>Completed</span><span><i className="is-cancelled"/>Cancelled / failed</span><span><i className="is-uncertain"/>Needs checking</span></div>}
      {graphOpen && selectedGraphOrder && <div className="campaign-full-selected"><b>Order {String(selectedGraphOrder.index + 1).padStart(2, "0")}</b><strong>{visibleOrderStatus(selectedGraphOrder.order, sorted)}</strong><span>{selectedGraphOrder.order.quantity.toLocaleString()} units · {dispatchTime(selectedGraphOrder.order.due_at)}</span><span>{selectedGraphOrder.order.provider_status || selectedGraphOrder.order.state}</span></div>}
    </div>}
    {!graphOpen && selectedOrderId && (() => {
      const point = points.find((item) => item.order.id === selectedOrderId);
      if (!point) return null;
      const order = point.order;
      return <section className={`campaign-selected-order is-${orderTone(order, sorted)}`} aria-live="polite" aria-label={`Order ${point.index + 1} details`}>
        <div><small>SELECTED GRAPH POINT · ORDER {String(point.index + 1).padStart(2, "0")}</small><strong>{visibleOrderStatus(order, sorted)}</strong></div>
        <span><small>Quantity</small><b>{order.quantity.toLocaleString()} units</b></span>
        <span><small>Planned</small><b>{dispatchTime(order.due_at)}</b></span>
        <span><small>Provider update</small><b>{order.provider_status || (order.state === "Submitted" ? "Waiting for provider status" : order.state)}</b></span>
        {order.dispatched_at && <span><small>Sent to provider</small><b>{new Date(order.dispatched_at).toLocaleString()}</b></span>}
        {order.aftercare && <p>{order.aftercare}</p>}
      </section>;
    })()}
    <div className="campaign-timeline-summary"><span><small>First dispatch</small><b>{dispatchTime(sorted[0]?.due_at ?? null)}</b></span><span><small>Last planned dispatch</small><b>{dispatchTime(sorted.at(-1)?.due_at ?? null)}</b></span><span><small>Order totals</small><b>{totals.completed} completed · {totals.cancelled} voided/cancelled · {sorted.filter((order) => ["Submitted", "Closed"].includes(order.state)).length} sent</b></span></div>
    <div className="campaign-timeline-legend" aria-label="Graph status colors"><span><i className="is-scheduled"/>Scheduled</span><span><i className="is-due"/>Due · pending send</span><span><i className="is-waiting"/>Pacing gap</span><span><i className="is-processing"/>In progress</span><span><i className="is-completed"/>Completed</span><span><i className="is-cancelled"/>Voided / cancelled</span>{totals.uncertain > 0 && <span><i className="is-uncertain"/>{adminBulk ? "Unknown · not resent" : "Needs checking"}</span>}{totals.blocked > 0 && <span><i className="is-blocked"/>Campaign inactive</span>}</div>
    <ol className="campaign-timeline-list">{points.map((point) => <li key={point.order.id}>
      <span className={`campaign-timeline-state is-${orderTone(point.order, sorted)}`} />
      <div className="campaign-timeline-main"><strong>Order {String(point.index + 1).padStart(2, "0")}</strong><small>{dispatchTime(point.order.due_at)}{(point.order.gap_minutes ?? point.order.campaign_minutes) ? ` · ${point.order.gap_minutes ?? point.order.campaign_minutes} min planned gap` : " · first dispatch"}</small></div>
      <b>{point.order.quantity.toLocaleString()} units</b><span className={`campaign-timeline-badge is-${orderTone(point.order, sorted)}`}>{visibleOrderStatus(point.order, sorted)}</span>
      <details className="campaign-order-more"><summary>Details</summary><div className="campaign-order-details"><p><b>Service</b>{point.order.service_name}</p><p><b>Order value</b>{point.order.wallet_waived ? "Admin order · " : ""}{money(point.order.total_inr)}</p><p><b>Target link</b><a href={point.order.target} target="_blank" rel="noreferrer">Open target</a></p>{point.order.dispatched_at && <p><b>Last sent to provider</b>{new Date(point.order.dispatched_at).toLocaleString()}</p>}{point.order.aftercare && <p><b>Latest update</b>{point.order.aftercare}</p>}
        {!point.order.aftercare && point.order.state === "Submitted" && <button disabled={busy} onClick={() => act("cancel", point.order.id)}>Request cancellation</button>}
        {!point.order.aftercare && ["Completed", "Partial"].includes(point.order.provider_status ?? "") && <button disabled={busy} onClick={() => act("refill", point.order.id)}>Request refill</button>}
        {manage && ["Submitting", "Needs reconciliation"].includes(point.order.state) && (adminBulk
          ? <p className="campaign-outcome-note" role="status">{point.order.state === "Submitting" ? "Waiting for the provider response. This batch will not be sent twice." : "Provider result unknown. This batch will not be resent; later batches continue after the safe gap."}</p>
          : <div className="campaign-reconcile"><p role="alert">This result is unclear, so later orders are paused. Check provider history for this service, target, quantity and time before resolving this order.</p><Reconcile id={point.order.id} refresh={refresh} /></div>)}
        {manage && !point.order.wallet_waived && point.order.state === "Closed" && ["partial", "canceled", "cancelled"].includes((point.order.provider_status ?? "").toLowerCase()) && <OrderCredit id={point.order.id} />}
        {!manage && canArchiveOrder(point.order) && <button className="order-history-delete" type="button" disabled={busy} onClick={() => archive(point.order)}>Delete from my history</button>}
      </div></details>
    </li>)}</ol>
    <p className="campaign-timeline-note">The chart refreshes with provider updates. Tap a graph dot for its order details. Same-link orders wait until the provider marks the active order complete; if that takes past the next planned time, the next batch becomes due immediately. A provider-confirmed cancellation skips the remaining gap and releases the next batch now. {unresolved ? adminBulk ? ` ${unresolved} unclear order${unresolved === 1 ? " will not be resent" : "s will not be resent"}; the provider result remains protected against duplicate sends.` : ` ${unresolved} unclear result${unresolved === 1 ? " is" : "s are"} paused until checked.` : ""}</p>
  </section>;
}
export function Orders({
  manage,
  user,
  detail,
  compact = false,
}: {
  manage: boolean;
  user?: string;
  detail?: string;
  compact?: boolean;
}) {
  const [orders, setOrders] = useState<Order[]>([]),
    [message, setMessage] = useState(""),
    [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false);
  const [graphs, setGraphs] = useState<Record<string, History>>({});
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const historyInitialized = useRef(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    if (!user || !db) return;
    async function tick() {
      try {
        let q = db!
          .from("voxx_orders")
          .select(
            "id,service_name,total_inr,wallet_waived,state,provider_status,target,quantity,aftercare,campaign_id,due_at,gap_minutes,dispatched_at,updated_at,created_at",
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(detail ? 240 : compact ? 10 : ORDER_HISTORY_PAGE_SIZE);
        if (detail) {
          if (!/^[a-f0-9-]{36}$/i.test(detail)) throw Error("Invalid order ID");
          q = q.or("id.eq." + detail + ",campaign_id.eq." + detail);
        }
        if (!manage) q = q.eq("owner_id", user);
        if (!manage) q = q.eq("hidden_from_history", false);
        const r = await q;
        if (r.error) throw r.error;
        const rows = r.data ?? [];
        const campaignIds = [...new Set(rows.map((o) => o.campaign_id).filter((id): id is string => !!id))];
        let campaigns: Record<string, { state: string; minutes: number }> = {};
        if (campaignIds.length) {
          const stateRows = await db!.from("voxx_campaigns").select("id,state,minutes").in("id", campaignIds);
          if (!stateRows.error) campaigns = Object.fromEntries((stateRows.data ?? []).map((c) => [c.id, { state: c.state, minutes: c.minutes }]));
        }
        const ordersWithCampaignState = rows.map((order) => ({ ...order, campaign_state: order.campaign_id ? campaigns[order.campaign_id]?.state ?? null : null, campaign_minutes: order.campaign_id ? campaigns[order.campaign_id]?.minutes ?? null : null }));
        const ids = [
          ...new Set(rows.map((o) => detail ?? o.campaign_id ?? o.id)),
        ];
        const histories = await readProgress(ids.slice(0, 100));
        if (active) {
          setOrders((current) => {
            if (detail) return ordersWithCampaignState;
            const refreshedIds = new Set(ordersWithCampaignState.map((order) => order.id));
            return [...ordersWithCampaignState, ...current.filter((order) => !refreshedIds.has(order.id))].slice(0, ORDER_HISTORY_MAX);
          });
          if (!detail && !compact && !historyInitialized.current) {
            setHasMoreHistory(rows.length === ORDER_HISTORY_PAGE_SIZE);
            historyInitialized.current = true;
          }
          setGraphs((current) => ({ ...current, ...histories }));
          setMessage("");
        }
      } catch {
        if (active)
          setMessage(
            "Order history could not refresh. Showing the last available records.",
          );
      } finally {
        if (active) timer = setTimeout(tick, 10000);
      }
    }
    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [user, manage, detail, compact, revision]);
  const groups = new Map<string, Order[]>();
  for (const order of orders) {
    const id = detail ?? order.campaign_id ?? order.id;
    const group = groups.get(id) ?? [];
    group.push(order);
    groups.set(id, group);
  }
  async function act(action: string, id?: string) {
    if (
      id &&
      !window.confirm(
        action === "dispatch"
          ? orders.find((o) => o.id === id)?.wallet_waived
            ? "Submit this admin order to VOXX SMM with a zero wallet charge?"
            : "Charge the customer wallet and submit this order to VOXX SMM?"
          : "Send this " + action + " request to VOXX SMM?",
      )
    )
      return;
    setBusy(true);
    try {
      if (!manage && id && (action === "refill" || action === "cancel"))
        await requestAftercare(id, action);
      else await operation(action, id);
      refresh((v) => v + 1);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function loadOlderHistory() {
    if (!db || loadingHistory || detail || compact || orders.length >= ORDER_HISTORY_MAX) return;
    const cursor = orders.at(-1);
    if (!cursor) return;
    setLoadingHistory(true);
    try {
      const pageSize = Math.min(ORDER_HISTORY_PAGE_SIZE, ORDER_HISTORY_MAX - orders.length);
      let query = db.from("voxx_orders")
        .select("id,service_name,total_inr,wallet_waived,state,provider_status,target,quantity,aftercare,campaign_id,due_at,gap_minutes,dispatched_at,updated_at,created_at")
        .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(pageSize);
      if (!manage) query = query.eq("owner_id", user);
      if (!manage) query = query.eq("hidden_from_history", false);
      const response = await query;
      if (response.error) throw response.error;
      const rows = response.data ?? [];
      const campaignIds = [...new Set(rows.map((order) => order.campaign_id).filter((id): id is string => !!id))];
      let campaigns: Record<string, { state: string; minutes: number }> = {};
      if (campaignIds.length) {
        const result = await db.from("voxx_campaigns").select("id,state,minutes").in("id", campaignIds);
        if (!result.error) campaigns = Object.fromEntries((result.data ?? []).map((campaign) => [campaign.id, { state: campaign.state, minutes: campaign.minutes }]));
      }
      const loaded = rows.map((order) => ({ ...order, campaign_state: order.campaign_id ? campaigns[order.campaign_id]?.state ?? null : null, campaign_minutes: order.campaign_id ? campaigns[order.campaign_id]?.minutes ?? null : null }));
      const ids = [...new Set(loaded.map((order) => order.campaign_id ?? order.id))];
      const histories = await readProgress(ids.slice(0, 100));
      setOrders((current) => {
        const known = new Set(current.map((order) => order.id));
        return [...current, ...loaded.filter((order) => !known.has(order.id))].slice(0, ORDER_HISTORY_MAX);
      });
      setGraphs((current) => ({ ...current, ...histories }));
      setHasMoreHistory(rows.length === pageSize && orders.length + rows.length < ORDER_HISTORY_MAX);
    } catch {
      setMessage("Older order history could not load. Your existing orders are still saved; try again.");
    } finally {
      setLoadingHistory(false);
    }
  }
  async function archiveOrder(order: Order) {
    if (!db || manage || archiving || !canArchiveOrder(order)) return;
    if (!window.confirm("Remove this finished order from your history? Its provider and payment records will remain saved.")) return;
    setArchiving(true);
    setMessage("");
    try {
      const result = await db.rpc("voxx_archive_order", { order_id: order.id });
      if (result.error) throw result.error;
      setOrders((current) => current.filter((item) => item.id !== order.id));
      setMessage("Order removed from your history. Provider and payment records remain saved.");
    } catch (error) {
      setMessage((error as Error).message || "Order could not be removed from your history.");
    } finally {
      setArchiving(false);
    }
  }
  if (!user) return <p>Sign in to view your orders.</p>;
  return (
    <div className="catalog">
      <p role="status">{message}</p>
      <button onClick={() => refresh((v) => v + 1)}>
        Refresh history
      </button>{" "}
      {manage && (
        <button disabled={busy} onClick={() => act("poll")}>
          Sync provider statuses
        </button>
      )}
      {!orders.length && <p>No orders to display.</p>}
      {[...groups].map(([id, items]) => (
        <article className="panel" key={id}>
          <h3>{items[0].service_name}</h3>
          {items[0].wallet_waived && <p>Admin order · wallet charge {money(0)}</p>}
          {graphs[id] && (
            <ProgressGraph history={graphs[id]} expanded={!!detail} batchDetails={items.map((order) => ({ id: order.id, quantity: order.quantity, service_name: order.service_name, target: order.target, dispatched_at: order.dispatched_at }))} />
          )}
          {detail && items[0]?.campaign_id && <CampaignTimeline orders={items} manage={manage} busy={busy || archiving} act={act} archive={(order) => void archiveOrder(order)} refresh={() => refresh((v) => v + 1)} />}
          {!detail && (
            <p>
              <a href={(manage ? "/admin/orders/" : "/orders/") + id}>Full order details</a>
            </p>
          )}
          {(detail || items.length === 1 ? [...items].filter((o) => !detail || !o.campaign_id).sort((a, b) => Date.parse(a.due_at ?? "") - Date.parse(b.due_at ?? "")) : []).map((o) => (
            <section key={o.id}>
              {detail && o.campaign_id && <p><strong>Planned dispatch:</strong> {dispatchTime(o.due_at)} · gap after prior order: {o.gap_minutes == null || o.gap_minutes === 0 ? "First order" : `${o.gap_minutes} min`}</p>}
              <p>
                {o.quantity} units · {o.wallet_waived ? "Retail value " + money(o.total_inr) : money(o.total_inr)} ·{" "}
                {visibleOrderStatus(o)}
              </p>
              <small>
                {o.target} · {o.id}
              </small>
              {o.aftercare && <p>{o.aftercare}</p>}
              {!manage && canArchiveOrder(o) && <button className="order-history-delete" type="button" disabled={archiving} onClick={() => void archiveOrder(o)}>Delete from my history</button>}
              {!o.aftercare && o.state === "Submitted" && (
                <button disabled={busy} onClick={() => act("cancel", o.id)}>
                  Request cancellation
                </button>
              )}
              {!o.aftercare &&
                ["Completed", "Partial"].includes(o.provider_status ?? "") && (
                  <button disabled={busy} onClick={() => act("refill", o.id)}>
                    Request refill
                  </button>
                )}
              {manage &&
                ["Submitting", "Needs reconciliation"].includes(o.state) && (
                  <>
                    {o.campaign_id && <p role="alert">Drip Feed has paused later orders until this provider result is checked. Search provider order history for this service, target, quantity and send time. Enter its provider order ID if found; mark it absent only after confirming no provider order exists.</p>}
                    <Reconcile id={o.id} refresh={() => refresh((v) => v + 1)} />
                  </>
                )}
              {manage &&
                !o.wallet_waived && o.state === "Closed" &&
                ["partial", "canceled", "cancelled"].includes(
                  (o.provider_status ?? "").toLowerCase(),
                ) && <OrderCredit id={o.id} />}
              {manage && !o.wallet_waived && !o.campaign_id && o.state === "Awaiting review" && (
                <button disabled={busy} onClick={() => act("dispatch", o.id)}>
                  Approve provider spend
                </button>
              )}
            </section>
          ))}
        </article>
      ))}
      {!detail && !compact && orders.length > 0 && <div className="order-history-more"><span>Showing {orders.length.toLocaleString()} {manage ? "orders" : "of your orders"}. Order records remain saved in your account.</span>{hasMoreHistory && orders.length < ORDER_HISTORY_MAX && <button type="button" disabled={loadingHistory} onClick={() => void loadOlderHistory()}>{loadingHistory ? "Loading older orders…" : `Load older orders · up to ${Math.min(ORDER_HISTORY_PAGE_SIZE, ORDER_HISTORY_MAX - orders.length).toLocaleString()}`}</button>}{orders.length >= ORDER_HISTORY_MAX && <small>Reached the 10,000 order history view limit.</small>}</div>}
    </div>
  );
}
export function OrderForm({
  service,
  units,
  price,
  waived,
  linkPlaceholder = "https://your-public-profile-or-post-link",
}: {
  service: number;
  units: number;
  price: number;
  waived: boolean;
  linkPlaceholder?: string;
}) {
  const [link, setLink] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  return (
    <>
      <form id="order-entry"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!db || busy || done) return;
          const f = new FormData(e.currentTarget);
          setBusy(true);
          try {
            const user = (await db.auth.getSession()).data.session?.user;
            if (!user) throw Error("Sign in before requesting an order.");
            const storageKey = JSON.stringify([
              "voxx-request", waived,
              user.id,
              service,
              units,
              link,
              price,
            ]);
            const token =
              sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
            sessionStorage.setItem(storageKey, token);
            const { data, error, sandbox } = await bookOrder("voxx_request_order", {
              service_number: service,
              target_url: link,
              units,
              token,
              expected_total: Math.round((price * units) / 10) / 100,
            }, f, waived);
            if (error) throw error;
            sessionStorage.removeItem(storageKey);
            setDone(true);
            if (sandbox) {
              setMessage("Sandbox preview complete. No payment, database order, or provider request was created.");
            } else {
              if (!data) throw Error("Order response was empty.");
              setConfirmed(data);
              setMessage(waived
                ? "Admin order " + data + " submitted. VOXX wallet charge skipped; connected provider balance may be used."
                : "Order " + data + " is awaiting administrator review.");
            }
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Target link
          <input
            type="url"
            required
            pattern="https://.*"
            placeholder={linkPlaceholder}
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setDone(false);
              setConfirmed("");
            }}
          />
        </label>
        {waived && <WaiverField />}
        <button disabled={busy || done}>{waived ? "Submit admin order · skip wallet" : "Request order for review"}</button>
        {done && (
          <button
            type="button"
            onClick={() => {
              setDone(false);
              setConfirmed("");
              setMessage("");
            }}
          >
            Start another order
          </button>
        )}
        <p role="status">{message}</p>
      </form>
      {confirmed && (
        <ConfirmedProgress key={confirmed} id={confirmed} requested={units} />
      )}
    </>
  );
}
