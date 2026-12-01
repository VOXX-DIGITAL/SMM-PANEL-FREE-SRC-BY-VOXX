import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { db, money } from "./catalogue";
import { readWalletSummary } from "./OverviewMetrics";

type Summary = NonNullable<Awaited<ReturnType<typeof readWalletSummary>>>;
const Balance = createContext<Summary | null>(null);

export function WalletDisplayProvider({ children, route }: { children: ReactNode; route: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    const client = db;
    if (!client) return;
    let current = true;
    async function refresh() {
      const result = await readWalletSummary(client!).catch(() => null);
      if (current) setSummary(result);
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [route]);
  return <Balance.Provider value={summary}>{children}</Balance.Provider>;
}

export function WalletLabel() {
  const wallet = useContext(Balance);
  return <>{wallet?.mode === "test" ? "Test balance" : "Balance"} · {wallet?.value ?? "Unavailable"}</>;
}

export function BalanceAfter({ charge }: { charge: number }) {
  const wallet = useContext(Balance);
  if (wallet?.mode !== "live" || !Number.isFinite(charge) || charge < 0) return null;
  return <p aria-live="polite">Estimated balance after charge <strong>{money((wallet.paise - Math.round(charge * 100)) / 100)}</strong></p>;
}
