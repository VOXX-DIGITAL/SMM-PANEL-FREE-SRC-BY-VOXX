import { createClient } from "@supabase/supabase-js";
import { Provider, SubmissionRejected } from "./provider.ts";
export function database() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
function provider() {
  if (process.env.SMMXPERT_LIVE_ENABLED !== "true")
    throw Error("Provider disabled");
  return new Provider(process.env.SMMXPERT_API_KEY!);
}
async function submitWithSafeRetry(api: Provider, order: { service_id: number; target: string; quantity: number }) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await api.submit(order.service_id, order.target, order.quantity);
    } catch (error) {
      if (error instanceof SubmissionRejected && error.reason === "active_link")
        throw error;
      // SMMXPERT returned an explicit add error and no order ID. This is a
      // confirmed rejection, so retrying cannot duplicate an accepted order.
      if (!(error instanceof SubmissionRejected) || attempt === 3) throw error;
      console.warn("Provider explicitly rejected order; retrying safely", attempt);
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw Error("Provider submission retries exhausted");
}
export async function syncCatalogue() {
  const db = database(),
    generation = await db.rpc("voxx_sync_start");
  if (generation.error) throw Error("Could not initialize sync");
  const { rows, currency } = await provider().catalogue();
  const { data: committed, error } = await db.rpc("voxx_sync_commit", {
    rows,
    currency_code: currency,
    generation: generation.data,
  });
  if (error || !committed)
    throw Error("Catalogue transaction failed or superseded");
  return { count: rows.length };
}
export async function dispatch(id: string) {
  if (process.env.VOXX_ORDER_DISPATCH !== "true")
    throw Error("Dispatch disabled");
  const api = provider(),
    db = database();
  const { data, error } = await db.rpc("voxx_claim_order", { order_id: id });
  if (error) {
    console.error("Scheduled order claim failed", id, error.message);
    throw Error("Order claim failed");
  }
  if (!data?.length) throw Error("Order is no longer eligible for dispatch");
  const order = data[0];
  try {
    const provider_id = await submitWithSafeRetry(api, order);
    const saved = await db
      .from("voxx_orders")
      .update({
        provider_id,
        dispatched_at: new Date().toISOString(),
        provider_status: null,
        state: "Submitted",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("state", "Submitting")
      .select("id")
      .single();
    if (saved.error) throw Error("Reconciliation required");
  } catch (error) {
    if (error instanceof SubmissionRejected && error.reason === "active_link") {
      const deferredAt = new Date().toISOString();
      const deferred = await db
        .from("voxx_orders")
        .update({
          state: "Awaiting review",
          provider_status: "Waiting for previous provider order",
          submission_rejected: false,
          updated_at: deferredAt,
        })
        .eq("id", id)
        .eq("state", "Submitting")
        .select("id")
        .single();
      if (deferred.error) {
        console.error("Could not defer provider-locked order", id, deferred.error.message);
        throw Error("Could not save provider wait state");
      }
      return { submitted: false, deferred: true };
    }
    await db
      .from("voxx_orders")
      .update({
        state: "Needs reconciliation",
        submission_rejected: error instanceof SubmissionRejected,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("state", "Submitting");
    throw Error("Review upstream order history before taking further action");
  }
  return { submitted: true };
}
export async function poll() {
  const db = database(),
    api = provider();
  const stalled = await db
    .from("voxx_orders")
    .update({
      state: "Needs reconciliation",
      updated_at: new Date().toISOString(),
    })
    .eq("state", "Submitting")
    .lt("updated_at", new Date(Date.now() - 15 * 60000).toISOString());
  if (stalled.error) throw Error("Unable to identify stalled submissions");
  const { data, error } = await db
    .from("voxx_orders")
    .select("id,provider_id,updated_at")
    .eq("state", "Submitted")
    .order("updated_at")
    .limit(100);
  if (error) throw Error("Order query failed");
  if (!data.length) return { checked: 0 };
  const statuses = await api.statuses(data.map((o) => o.provider_id));
  for (const order of data) {
    const entry = statuses[order.provider_id],
      now = new Date().toISOString();
    const fields: Record<string, string | number | null> = { updated_at: now };
    if (typeof entry?.status === "string" && entry.status.length <= 80) {
      fields.provider_status = entry.status;
      if (
        /^\d+(\.\d+)?$/.test(String(entry.charge)) &&
        /^[A-Z]{3}$/.test(entry.currency)
      ) {
        fields.provider_charge = String(entry.charge);
        fields.provider_currency = entry.currency;
      }
      if (
        /^\d+$/.test(String(entry.start_count)) &&
        Number.isSafeInteger(Number(entry.start_count))
      )
        fields.start_count = Number(entry.start_count);
      if (entry.status.toLowerCase() === "partial") fields.remaining = null;
      if (
        /^\d+$/.test(String(entry.remains)) &&
        Number.isSafeInteger(Number(entry.remains))
      )
        fields.remaining = Number(entry.remains);
      if (
        ["completed", "partial", "canceled", "cancelled", "failed"].includes(
          entry.status.toLowerCase(),
        )
      )
        fields.state = "Closed";
    }
    const saved = await db
      .from("voxx_orders")
      .update(fields)
      .eq("id", order.id)
      .eq("state", "Submitted")
      .eq("provider_id", order.provider_id)
      .eq("updated_at", order.updated_at);
    if (saved.error) throw Error("Status persistence failed");
  }
  return { checked: data.length };
}

export async function dueCampaigns() {
  if (process.env.VOXX_ORDER_DISPATCH !== "true") {
    console.warn("Campaign dispatch cycle skipped: VOXX_ORDER_DISPATCH is not true");
    return { attempted: 0, skipped: "dispatch_disabled" };
  }
  const db = database(),
    r = await db.rpc("voxx_due");
  if (r.error) {
    console.error("Scheduled order query failed", r.error.message);
    throw Error("Scheduled order query failed");
  }
  console.info("Campaign dispatch cycle found due orders", r.data?.length ?? 0);
  let failures = 0;
  const due = r.data ?? [];
  // A synchronized bundle has one order per service due at each offset. Claim
  // those service orders concurrently, while capping Redis worker fan-out.
  for (let start = 0; start < due.length; start += 6) {
    const results = await Promise.allSettled(due.slice(start, start + 6).map(async (row) => {
      try {
        const result = await dispatch(row.id);
        if (result.deferred)
          console.info("Scheduled order waiting for prior same-link order", row.id);
        else console.info("Scheduled order submitted", row.id);
      } catch (error) {
        console.error("Scheduled order dispatch failed", row.id, (error as Error).message);
        throw error;
      }
    }));
    failures += results.filter((result) => result.status === "rejected").length;
  }
  if (failures) throw Error("Scheduled orders require review");
  return { attempted: r.data?.length ?? 0, failures };
}
