import { db } from "./catalogue";

export function WaiverField() {
  return (
    <label>
      Enter VOXX-COMP to authorize provider spend with a zero wallet charge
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
  return waived
    ? db!.rpc("voxx_admin_booking", { kind: bookingModes[rpc], booking, keyword: String(form.get("keyword") ?? "") })
    : db!.rpc(rpc, booking);
}
