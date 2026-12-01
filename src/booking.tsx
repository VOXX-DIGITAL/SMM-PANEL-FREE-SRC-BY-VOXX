import { db } from "./catalogue";

export function WaiverField() {
  return (
    <label>
      Admin payment-bypass keyword (VOXX-COMP). This submits a real admin order without charging the VOXX wallet. The connected provider may still charge provider balance.
      <input name="keyword" required autoComplete="off" spellCheck={false} />
    </label>
  );
}

const bookingModes = {
  voxx_request_order: "single",
  voxx_schedule: "fixed",
  voxx_book_paced: "smart",
  voxx_book_paced_editable: "smart",
} as const;

export function bookOrder(
  rpc: keyof typeof bookingModes,
  booking: Record<string, unknown>,
  form: FormData,
  waived: boolean,
) {
  if (waived) {
    if (String(form.get("keyword") ?? "").trim().toUpperCase() !== "VOXX-COMP")
      return Promise.resolve({ data: null, error: { message: "Enter the admin keyword to submit this order." }, sandbox: false });
    return db!.rpc("voxx_admin_booking", {
      kind: bookingModes[rpc],
      booking,
      keyword: String(form.get("keyword") ?? ""),
    }).then((result) => ({ ...result, sandbox: false }));
  }
  return db!.rpc(rpc, booking).then((result) => ({ ...result, sandbox: false }));
}
