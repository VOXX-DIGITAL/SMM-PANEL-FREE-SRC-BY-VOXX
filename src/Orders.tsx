import { useEffect, useState } from "react";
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
  due_at: string | null;
  gap_minutes: number | null;
};
function visibleOrderStatus(order: Order) {
  if (order.campaign_id && order.state === "Awaiting review") return "Scheduled";
  return order.provider_status ?? order.state;
}
function dispatchTime(value: string | null) {
  if (!value) return "Dispatch time unavailable";
  const date = new Date(value);
  const minutes = Math.ceil((date.getTime() - Date.now()) / 60000);
  const local = date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return minutes > 0 ? `${local} · in about ${minutes} min` : `${local} · due now`;
}
function CampaignTimeline({ orders }: { orders: Order[] }) {
  const sorted = [...orders].sort((a, b) => Date.parse(a.due_at ?? "") - Date.parse(b.due_at ?? ""));
  const total = sorted.reduce((sum, order) => sum + order.quantity, 0);
  const first = Date.parse(sorted[0]?.due_at ?? "");
  const last = Date.parse(sorted[sorted.length - 1]?.due_at ?? "");
  const span = Number.isFinite(first) && Number.isFinite(last) ? Math.max(1, last - first) : 1;
  let accumulated = 0;
  const points = sorted.map((order, index) => {
    accumulated += order.quantity;
    return {
      order,
      index,
      x: 52 + ((Date.parse(order.due_at ?? "") - first) / span) * 520,
      y: 142 - (accumulated / Math.max(1, total)) * 112,
      cumulative: accumulated,
    };
  });
  const line = [{ x: 52, y: 142 }, ...points].map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const area = `${line} 572,142`;
  const submitted = sorted.filter((order) => ["Submitted", "Closed"].includes(order.state)).length;
  const unresolved = sorted.filter((order) => order.state === "Needs reconciliation").length;
  return <section className="campaign-delivery-timeline" aria-label="Campaign dispatch schedule and progress">
    <div className="campaign-timeline-heading"><div><small>DRIP FEED DELIVERY PLAN</small><h4>Dispatch schedule &amp; progress</h4></div><span>{sorted.length} separate orders · {total.toLocaleString()} total units</span></div>
    {points.length > 1 && <div className="campaign-timeline-chart">
      <svg viewBox="0 0 590 166" role="img" aria-label={`${sorted.length} planned dispatches cumulatively deliver ${total.toLocaleString()} units.`} preserveAspectRatio="none">
        <path d="M52 142 H572 M52 86 H572 M52 30 H572" className="campaign-timeline-grid" />
        <text x="3" y="145" className="campaign-timeline-axis-label">0</text>
        <text x="3" y="89" className="campaign-timeline-axis-label">{Math.round(total / 2).toLocaleString()}</text>
        <text x="3" y="33" className="campaign-timeline-axis-label">{total.toLocaleString()}</text>
        <polygon points={area} className="campaign-timeline-area" />
        <polyline points={line} className="campaign-timeline-line" />
        {points.map((point) => <g key={point.order.id}>
          <line x1={point.x} y1={point.y} x2={point.x} y2="142" className="campaign-timeline-marker" />
          <circle cx={point.x} cy={point.y} r="4" className="campaign-timeline-dot"><title>{`Order ${point.index + 1}: ${point.order.quantity.toLocaleString()} units, ${dispatchTime(point.order.due_at)}`}</title></circle>
        </g>)}
      </svg>
      <div className="campaign-timeline-axis"><span>FIRST · {sorted[0]?.due_at ? new Date(sorted[0].due_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span><span>LAST · {sorted.at(-1)?.due_at ? new Date(sorted.at(-1)!.due_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span></div>
    </div>}
    <div className="campaign-timeline-summary"><span><small>First dispatch</small><b>{dispatchTime(sorted[0]?.due_at ?? null)}</b></span><span><small>Last planned dispatch</small><b>{dispatchTime(sorted.at(-1)?.due_at ?? null)}</b></span><span><small>Confirmed provider submissions</small><b>{submitted} / {sorted.length}{unresolved ? ` · ${unresolved} needs reconciliation` : " submitted"}</b></span></div>
    <ol className="campaign-timeline-list">{points.map((point) => <li key={point.order.id}>
      <span className={`campaign-timeline-state${point.order.state === "Awaiting review" ? " is-waiting" : " is-sent"}`} />
      <div><strong>Order {String(point.index + 1).padStart(2, "0")}</strong><small>{dispatchTime(point.order.due_at)}</small></div>
      <b>{point.order.quantity.toLocaleString()} units</b><span>{visibleOrderStatus(point.order)}</span>
    </li>)}</ol>
    <p className="campaign-timeline-note">{unresolved ? `Later dispatches are paused until ${unresolved} provider result${unresolved === 1 ? " is" : "s are"} reconciled. Check the provider order history before resolving.` : "The graph shows planned cumulative units by scheduled dispatch time. Submitted and completed delivery progress appears as the provider reports updates."}</p>
  </section>;
}
export function Orders({
  manage,
  user,
  detail,
}: {
  manage: boolean;
  user?: string;
  detail?: string;
}) {
  const [orders, setOrders] = useState<Order[]>([]),
    [message, setMessage] = useState(""),
    [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false);
  const [graphs, setGraphs] = useState<Record<string, History>>({});
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    if (!user || !db) return;
    async function tick() {
      try {
        let q = db!
          .from("voxx_orders")
          .select(
            "id,service_name,total_inr,wallet_waived,state,provider_status,target,quantity,aftercare,campaign_id,due_at,gap_minutes",
          )
          .order("created_at", { ascending: false })
          .limit(detail ? 240 : 100);
        if (detail) {
          if (!/^[a-f0-9-]{36}$/i.test(detail)) throw Error("Invalid order ID");
          q = q.or("id.eq." + detail + ",campaign_id.eq." + detail);
        }
        if (!manage) q = q.eq("owner_id", user);
        const r = await q;
        if (r.error) throw r.error;
        const rows = r.data ?? [];
        const ids = [
          ...new Set(rows.map((o) => detail ?? o.campaign_id ?? o.id)),
        ];
        const histories = await readProgress(ids);
        if (active) {
          setOrders(rows);
          setGraphs(histories);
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
  }, [user, manage, detail, revision]);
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
            <ProgressGraph history={graphs[id]} expanded={!!detail} />
          )}
          {detail && items[0]?.campaign_id && <CampaignTimeline orders={items} />}
          {!detail && (
            <p>
              <a href={(manage ? "/admin/orders/" : "/orders/") + id}>Full order details</a>
            </p>
          )}
          {(detail || items.length === 1 ? [...items].sort((a, b) => Date.parse(a.due_at ?? "") - Date.parse(b.due_at ?? "")) : []).map((o) => (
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
