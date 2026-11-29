import { useEffect, useState } from "react";
import { db, type Catalogue } from "./catalogue";
import { requestAftercare } from "./aftercare";

type Refillable = { id: string; service_id: number; service_name: string; target: string; quantity: number; provider_status: string | null; aftercare: string | null; created_at: string };

export function RefillPage({ user }: { user: string }) {
  const [orders, setOrders] = useState<Refillable[]>([]);
  const [refillableServices, setRefillableServices] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    if (!db || !user) return;
    Promise.all([
      db.from("voxx_orders").select("id,service_id,service_name,target,quantity,provider_status,aftercare,created_at")
        .eq("owner_id", user).in("provider_status", ["Completed", "Partial"])
        .order("created_at", { ascending: false }).limit(100),
      db.rpc("voxx_catalogue", { manage: false }),
    ]).then(([ordersReply, catalogueReply]) => {
        if (!active) return;
        if (ordersReply.error || catalogueReply.error) setError("VOXX refill history could not be loaded.");
        else {
          const catalogue = catalogueReply.data as Catalogue;
          setRefillableServices(new Set(catalogue.items.filter((service) => service.refill).map((service) => service.id)));
          setOrders((ordersReply.data ?? []) as Refillable[]);
        }
      });
    return () => { active = false; };
  }, [user, revision]);
  async function refill(id: string) {
    setBusy(id); setError("");
    try {
      const status = await requestAftercare(id, "refill");
      setOrders((rows) => rows.map((row) => row.id === id ? { ...row, aftercare: status } : row));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Refill request failed."); }
    finally { setBusy(""); }
  }
  return <section className="panel refill-page catalog">
    <div className="workspace-page-heading"><div><small className="eyebrow">ORDER AFTERCARE</small><h2>Refill requests</h2><p>VOXX shows eligible completed or partial orders from your account.</p></div><button onClick={() => refresh((value) => value + 1)}>Refresh</button></div>
    {error && <p role="alert">{error}</p>}
    {!orders.length && !error && <p>No completed or partial orders are ready for refill.</p>}
    <div className="refill-list">{orders.filter((order) => refillableServices.has(order.service_id) || !!order.aftercare).map((order) => {
      const requested = !!order.aftercare;
      return <article className="refill-row" key={order.id}>
        <div><strong>{order.service_name}</strong><small>{order.quantity.toLocaleString()} units · {order.provider_status} · {new Date(order.created_at).toLocaleDateString()}</small><a href={`/orders/${order.id}`}>View order details</a></div>
        {requested ? <span className="refill-state">{order.aftercare}</span> : <button disabled={busy === order.id} onClick={() => void refill(order.id)}>{busy === order.id ? "Requesting…" : "Request refill"}</button>}
      </article>;
    })}</div>
  </section>;
}
