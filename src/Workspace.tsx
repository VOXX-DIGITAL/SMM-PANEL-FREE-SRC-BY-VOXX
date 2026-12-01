import { useEffect, useState, type FormEvent } from "react";
import { useWalletDisplay } from "./WalletDisplay";
import { db, money } from "./catalogue";

type Row = Record<string, string | number | null>;
const views: Record<string, [string, string]> = {
  "Website settings": ["voxx_site", "welcome,created_at"],
  "Worker health": ["voxx_worker_health", "name,created_at"],
  Currency: ["voxx_fx", "currency,inr_per_unit,created_at"],
  Notifications: ["voxx_notices", "title,body,created_at"],
  "Sync history": ["voxx_sync_log", "imported,created_at"],
  "My customers": ["voxx_profiles", "id,display_name,role,created_at"],
  Storefronts: ["voxx_stores", "id,name,owner_id,created_at"],
  "Wallet ledger": ["voxx_ledger", "owner_id,reference,mode,paise,created_at"],
  Customers: [
    "voxx_profiles",
    "id,display_name,role,pricing_tier,parent_id,created_at",
  ],
  Support: ["voxx_tickets", "subject,body,reply,state,id,created_at"],
  Payments: ["voxx_payments", "id,paise,state,mode,created_at"],
  Wallet: ["voxx_ledger", "paise,reference,created_at"],
  Audit: ["voxx_audit", "entity,operation,actor,created_at"],
};
type Checkout = new (options: Record<string, unknown>) => { open(): void };
declare global {
  interface Window {
    Razorpay?: Checkout;
  }
}
async function checkout(amount: number) {
  const token = (await db!.auth.getSession()).data.session?.access_token;
  const response = await fetch("/api/payment", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ amount }),
  });
  const order = await response.json();
  if (!response.ok) throw Error(order.error || "Payment unavailable");
  if (!window.Razorpay)
    await new Promise<void>((ok, fail) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => ok();
      script.onerror = () => fail(Error("Checkout unavailable"));
      document.head.appendChild(script);
    });
  if (!window.Razorpay) throw Error("Checkout unavailable");
  new window.Razorpay({
    ...order,
    name: "VOXX",
    description: order.mode + " wallet deposit",
    theme: { color: "#ff6900" },
  }).open();
}
export function Workspace({ page, user, canPublishNotifications = false }: { page: string; user: string; canPublishNotifications?: boolean }) {
  const { wallet, loading, refresh } = useWalletDisplay();
  const mode = wallet?.mode;
  const [rows, show] = useState<Row[]>([]),
    [message, tell] = useState(""),
    [version, reload] = useState(0),

    [busy, setBusy] = useState(false),
    [role, setRole] = useState("");
  useEffect(() => {
    let active = true;
    if (!db || !user) return;
    async function load() {
      const roleReply = await db!.rpc("voxx_role");
      if (active) setRole(roleReply.data ?? "");
      if (page === "Analytics") {
        const states = [
          "Awaiting review",
          "Submitted",
          "Closed",
          "Needs reconciliation",
        ];
        const summary = await Promise.all(
          states.map(async (state) => {
            const r = await db!
              .from("voxx_orders")
              .select("id", { count: "exact", head: true })
              .eq("state", state);
            if (r.error) throw r.error;
            return { state, count: r.count ?? 0 };
          }),
        );
        if (active) show(summary);
        return;
      }
      const [table, columns] = views[page];
      let q = db!
        .from(table)
        .select(columns)
        .order("created_at", { ascending: false })
        .limit(100);
      if (page === "My customers") q = q.eq("parent_id", user);
      if (
        page === "Payments" &&
        !["admin", "super_admin", "finance"].includes(roleReply.data)
      )
        q = q.eq("owner_id", user);
      if (page === "Wallet") {
        if (!mode) { if (active) show([]); return; }
        q = q.eq("owner_id", user).eq("mode", mode);
      }
      const r = await q;
      if (r.error) throw r.error;
      if (active) show((r.data ?? []) as unknown as Row[]);
    }
    load().catch(() => {
      if (active)
        tell("Records unavailable. Check your connection and permissions.");
    });
    return () => {
      active = false;
    };
  }, [page, user, version, mode]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db) return;
    const form = e.currentTarget,
      data = new FormData(form);
    setBusy(true);
    tell("");
    try {
      if (page === "Wallet") {
        await checkout(Math.round(Number(data.get("rupees")) * 100));
        tell("Refresh after the payment webhook arrives.");
      }
      if (page === "Support") {
        const r = data.get("ticket")
          ? await db
              .from("voxx_tickets")
              .update({ reply: data.get("reply"), state: "Closed" })
              .eq("id", data.get("ticket"))
              .select("id")
              .single()
          : await db
              .from("voxx_tickets")
              .insert({ subject: data.get("subject"), body: data.get("body") });
        if (r.error) throw r.error;
      }
      if (page === "Currency") {
        const r = await db.from("voxx_fx").upsert({
          currency: String(data.get("currency")).toUpperCase(),
          inr_per_unit: Number(data.get("rate")),
          created_at: new Date().toISOString(),
        });
        if (r.error) throw r.error;
      }
      if (page === "Website settings") {
        const r = await db
          .from("voxx_site")
          .update({ welcome: data.get("welcome") })
          .eq("id", true);
        if (r.error) throw r.error;
      }
      if (page === "Notifications") {
        if (!canPublishNotifications || !["admin", "super_admin"].includes(role)) {
          throw Error("Only an administrator can publish workspace updates.");
        }
        const r = await db
          .from("voxx_notices")
          .insert({ title: data.get("title"), body: data.get("body") });
        if (r.error) throw r.error;
      }
      if (page === "Customers" && data.has("tier")) {
        const r = await db.rpc("voxx_assign_tier", {
          person: data.get("person"),
          tier: data.get("tier"),
        });
        if (r.error) throw r.error;
      } else if (page === "Customers") {
        const r = await db.rpc("voxx_manage_role", {
          person: data.get("person"),
          new_role: data.get("role"),
          parent: data.get("parent") || null,
        });
        if (r.error) throw r.error;
      }
      form.reset();
      reload((v) => v + 1);
    } catch (e) {
      tell((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!user) return <p>Sign in to access {page.toLowerCase()}.</p>;
  return (
    <section className={`panel catalog form-panel space-y-4${page === "Support" ? " ticket-desk" : ""}`}>
      {page === "Currency" && (
        <form onSubmit={submit}>
          <label>
            Provider currency
            <input name="currency" required pattern="[A-Za-z]{3}" />
          </label>
          <label>
            INR per currency unit
            <input
              type="number"
              step="any"
              min="0.00000001"
              name="rate"
              required
            />
          </label>
          <button disabled={busy}>Save exchange rate</button>
        </form>
      )}
      {page === "Website settings" && (
        <form onSubmit={submit}>
          <label>
            Homepage headline
            <input name="welcome" required maxLength={100} />
          </label>
          <button disabled={busy}>Save headline</button>
        </form>
      )}
      {page === "Notifications" && canPublishNotifications && ["super_admin", "admin"].includes(role) && (
        <form className="notification-composer" onSubmit={submit}>
          <div className="notification-composer-heading"><span>ADMIN PUBLISHING</span><h2>Share a workspace update</h2><p>This message appears in customer updates.</p></div>
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Message
            <textarea name="body" required />
          </label>
          <button disabled={busy}>Publish notification</button>
        </form>
      )}
      {page === "Wallet" && (
        <>
          <h3>
            {mode === "test" ? "Test wallet" : "Wallet"}{" "}
            {wallet?.value ?? (loading ? "Loading…" : "Unavailable")}
          </h3>
          {!wallet && !loading && <p>Could not verify the wallet balance. Use Refresh records to retry.</p>}
          {mode === "test" && <p>Test funds cannot pay for live orders.</p>}
          <form onSubmit={submit}>
            <label>
              Deposit amount (INR)
              <input
                type="number"
                name="rupees"
                min="1"
                max="100000"
                step=".01"
                required
              />
            </label>
            <button disabled={busy || !mode}>Open {mode} checkout</button>
          </form>
        </>
      )}
      {page === "Support" && (
        <form onSubmit={submit}>
          <label>
            Subject
            <input required minLength={2} maxLength={160} name="subject" />
          </label>
          <label>
            Message
            <textarea rows={6} required minLength={2} maxLength={5000} name="body" />
          </label>
          <button disabled={busy}>Open ticket</button>
        </form>
      )}
      {page === "Customers" && ["admin", "super_admin"].includes(role) && (
        <form onSubmit={submit}>
          <label>
            Account UUID
            <input required name="person" />
          </label>
          <label>
            Pricing tier
            <input name="tier" placeholder="Use account role by default" />
          </label>
          <button disabled={busy}>Assign pricing tier</button>
        </form>
      )}
      {page === "Customers" && role === "super_admin" && (
        <form onSubmit={submit}>
          <label>
            Account UUID
            <input required name="person" />
          </label>
          <label>
            Role
            <select name="role">
              {[
                "customer",
                "reseller",
                "finance",
                "support",
                "admin",
                "super_admin",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Parent reseller UUID (optional)
            <input name="parent" />
          </label>
          <button disabled={busy}>Save access</button>
        </form>
      )}
      <p role="status">{message}</p>
      <button onClick={() => { if (page === "Wallet") refresh(); reload((v) => v + 1); }}>Refresh records</button>
      {rows.length === 0 ? (
        <p>No records to display.</p>
      ) : page === "Support" ? (
        <section aria-label="Ticket history" className="ticket-history">
          {rows.map((ticket) => <article key={ticket.id}>
            <header><h3>{ticket.subject}</h3><small>{ticket.state}</small></header>
            <p>{ticket.body}</p>
            {ticket.reply && <div><strong>Support reply</strong><p>{ticket.reply}</p></div>}
            <small>Ticket #{ticket.id} · {new Date(String(ticket.created_at)).toLocaleString()}</small>
          </article>)}
        </section>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {Object.keys(rows[0]).map((k) => (
                  <th key={k}>{k.replace(/_/g, " ")}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={String(r.id ?? i)}>
                  {Object.entries(r).map(([k, v]) => (
                    <td key={k}>
                      {k === "paise"
                        ? money(Number(v) / 100)
                        : String(v ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page === "Payments" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const id = String(new FormData(e.currentTarget).get("order"));
            try {
              const t = (await db!.auth.getSession()).data.session
                ?.access_token;
              const r = await fetch("/api/payment", {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + t,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ reconcile: id }),
              });
              const j = await r.json();
              tell(j.status ?? j.error);
              reload((v) => v + 1);
            } catch {
              tell("Reconciliation unavailable.");
            }
          }}
        >
          <label>
            Your gateway order ID
            <input name="order" required />
          </label>
          <button>Check gateway payment</button>
        </form>
      )}
      {page === "Support" &&
        ["support", "admin", "super_admin"].includes(role) &&
        rows.some((r) => r.state === "Open") && (
          <form onSubmit={submit}>
            <label>
              Ticket
              <select name="ticket">
                {rows
                  .filter((r) => r.state === "Open")
                  .map((r) => (
                    <option key={r.id} value={String(r.id)}>
                      {r.subject}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Resolution
              <textarea rows={5} name="reply" required />
            </label>
            <button disabled={busy}>Reply and close</button>
          </form>
        )}
    </section>
  );
}
