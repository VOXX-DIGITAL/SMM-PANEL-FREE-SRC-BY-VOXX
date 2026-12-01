import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { db, money } from "./catalogue";
export async function readWalletSummary(client: NonNullable<typeof db>) {
  const response = await fetch("/api/payment");
  if (!response.ok) return null;
  const { mode } = await response.json();
  if (mode !== "test" && mode !== "live") return null;
  const { data, error } = await client.rpc("voxx_balance", { wallet_mode: mode });
  return error || data == null || !Number.isSafeInteger(Number(data)) ? null : { paise: Number(data), value: money(Number(data) / 100), mode };
}

type Summary = NonNullable<Awaited<ReturnType<typeof readWalletSummary>>>;
const Balance = createContext<{ wallet: Summary | null; loading: boolean; refresh: () => void }>({
  wallet: null, loading: false, refresh: () => {},
});
export function useWalletDisplay() { return useContext(Balance); }

export function WalletDisplayProvider({ children, route }: { children: ReactNode; route: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refreshWallet = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const client = db;
    if (!client) { setLoading(false); return; }
    let current = true;
    async function refresh() {
      const result = await readWalletSummary(client!).catch(() => null);
      if (current) { setSummary(result); setLoading(false); }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [route, revision]);
  return <Balance.Provider value={{ wallet: summary, loading, refresh: refreshWallet }}>{children}</Balance.Provider>;
}

export function WalletLabel() {
  const { wallet, loading } = useWalletDisplay();
  return <>{wallet?.mode === "test" ? "Test balance" : "Balance"} · {wallet?.value ?? (loading ? "Loading…" : "Unavailable")}</>;
}

export function BalanceAfter({ charge }: { charge: number }) {
  const { wallet } = useWalletDisplay();
  if (wallet?.mode !== "live" || !Number.isFinite(charge) || charge < 0) return null;
  return <p aria-live="polite">Estimated balance after charge <strong>{money((wallet.paise - Math.round(charge * 100)) / 100)}</strong></p>;
}
