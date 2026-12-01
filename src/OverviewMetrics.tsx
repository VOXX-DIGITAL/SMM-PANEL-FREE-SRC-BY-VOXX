import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarDays, Layers, Wallet } from "lucide-react";
import { db, money } from "./catalogue";
import { useWalletDisplay } from "./WalletDisplay";
import { Loading } from "./UltraGlass";

type Metrics = {
  orders: number | null;
  campaigns: number | null;

};

export function OverviewMetrics({ user, admin, navigate }: {
  user: string;
  admin: boolean;
  navigate: (page: string) => void;
}) {
  const { wallet } = useWalletDisplay();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  useEffect(() => {
    const client = db;
    if (!client) return;
    let active = true;
    const orders = client.from("voxx_orders").select("id", { head: true, count: "exact" });
    const campaigns = client.from("voxx_campaigns").select("id", { head: true, count: "exact" }).eq("state", "Active");
    Promise.allSettled([
      admin ? orders : orders.eq("owner_id", user),
      admin ? campaigns : campaigns.eq("owner_id", user),

    ]).then(([orderResult, campaignResult]) => {
      if (!active) return;

      setMetrics({
        orders: orderResult.status === "fulfilled" && !orderResult.value.error ? orderResult.value.count : null,
        campaigns: campaignResult.status === "fulfilled" && !campaignResult.value.error ? campaignResult.value.count : null,

      });
    });
    return () => { active = false; };
  }, [user, admin]);

  const cards = [
    { label: "Order records", value: metrics?.orders?.toLocaleString(), icon: Layers, page: admin ? "Orders" : "My Orders" },
    { label: "Active schedules", value: metrics?.campaigns?.toLocaleString(), icon: CalendarDays, page: "Schedules" },
    ...(!admin ? [{ label: wallet?.mode === "test" ? "Test wallet balance" : "Wallet balance", value: wallet?.value, icon: Wallet, page: "Wallet" }] : []),
  ];

  return (
    <section className="glass-metrics" aria-label="Workspace overview">
      {cards.map(({ label, value, icon: Icon, page }) => (
        <button className="panel glass-metric" key={page} onClick={() => navigate(page)}>
          <span className="glass-metric-top"><Icon size={19} aria-hidden="true" /><ArrowUpRight size={16} aria-hidden="true" /></span>
          <span>{label}</span>
          {metrics ? <strong>{value ?? "Unavailable"}</strong> : <Loading label="Loading" />}
        </button>
      ))}
    </section>
  );
}
