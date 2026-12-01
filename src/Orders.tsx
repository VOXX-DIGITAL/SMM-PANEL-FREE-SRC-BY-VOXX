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
};
function visibleOrderStatus(order: Order) {
  if (order.campaign_id && order.state === "Awaiting review") return "Scheduled";
  return order.provider_status ?? order.state;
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
            "id,service_name,total_inr,wallet_waived,state,provider_status,target,quantity,aftercare,campaign_id",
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
          {!detail && (
            <p>
              <a href={(manage ? "/admin/orders/" : "/orders/") + id}>Full order details</a>
            </p>
          )}
          {(detail || items.length === 1 ? items : []).map((o) => (
            <section key={o.id}>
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
                  <Reconcile id={o.id} refresh={() => refresh((v) => v + 1)} />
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
