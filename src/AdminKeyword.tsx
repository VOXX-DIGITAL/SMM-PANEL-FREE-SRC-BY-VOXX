import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { db } from "./catalogue";

export function AdminKeyword() {
  const [keyword, setKeyword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await db.rpc("voxx_set_admin_booking_keyword", { new_keyword: keyword });
      if (error) throw error;
      setKeyword("");
      setSaved(true);
      setMessage("Admin payment-bypass keyword saved. Use the new keyword on admin orders.");
    } catch (error) {
      setMessage((error as Error).message || "Could not save the keyword. Check your admin access and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel form-panel catalog admin-keyword-panel">
    <span className="public-eyebrow"><ShieldCheck size={14} /> ADMIN ONLY</span>
    <h2>Payment bypass keyword</h2>
    <p>Choose a private keyword for admin test bookings. Only a signed-in admin can save it or submit an order with it.</p>
    <form onSubmit={save}>
      <label>
        {saved ? "Replace the current keyword" : "Set your keyword"}
        <input
          type="password"
          required
          minLength={12}
          maxLength={72}
          autoComplete="new-password"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="Use at least 12 characters"
        />
      </label>
      <p className="admin-keyword-note"><KeyRound size={15} /> The saved keyword is stored privately and cannot be viewed later. Save a new one here if you forget it.</p>
      <p className="admin-keyword-note">VOXX wallet payment is skipped for these orders. A real provider request may use your connected provider balance.</p>
      <button className="button-primary" disabled={busy}>{busy ? "Saving…" : saved ? "Replace keyword" : "Save keyword"}</button>
      <p role="status">{message}</p>
    </form>
  </section>;
}
