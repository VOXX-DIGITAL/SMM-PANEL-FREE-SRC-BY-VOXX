import { db } from "./catalogue";

export function WaiverField() {
  return (
    <label>
      Admin sandbox keyword (VOXX-COMP). This is a local preview only; it does not create an order or contact a provider.
      <input name="keyword" required autoComplete="off" spellCheck={false} />
    </label>
  );
}

export function bookOrder(
  rpc: "voxx_request_order" | "voxx_schedule" | "voxx_book_paced" | "voxx_book_paced_editable",
  booking: Record<string, unknown>,
  form: FormData,
  waived: boolean,
) {
  if (waived) {
    if (String(form.get("keyword") ?? "").trim().toUpperCase() !== "VOXX-COMP")
      return Promise.resolve({ data: null, error: { message: "Enter the admin sandbox keyword to preview this order." }, sandbox: true });
    return Promise.resolve({ data: null, error: null, sandbox: true });
  }
  return db!.rpc(rpc, booking).then((result) => ({ ...result, sandbox: false }));
}
