import { createClient } from "@supabase/supabase-js";
import { aftercareClaimed } from "../server/aftercare.ts";
import { database } from "../server/operations.ts";

export default {
  async fetch(request: Request) {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
    if (request.method !== "POST") return reply(405, { error: "POST required" });
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return reply(401, { error: "Sign in required" });
    try {
      const client = createClient(process.env.SUPABASE_URL!, process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, {
        global: { headers: { Authorization: "Bearer " + token } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const user = await client.auth.getUser(token);
      if (user.error || !user.data.user) return reply(401, { error: "Invalid session" });
      const body = await request.json() as { id?: string; action?: string };
      if (!body.id || !/^[a-f0-9-]{36}$/i.test(body.id) || !["refill", "cancel"].includes(body.action ?? ""))
        return reply(400, { error: "Invalid aftercare request" });
      if (process.env.SMMXPERT_LIVE_ENABLED !== "true" || process.env.VOXX_ORDER_DISPATCH !== "true")
        return reply(503, { error: "VOXX aftercare is currently unavailable" });
      const quota = await database().rpc("voxx_quota", { subject_key: "aftercare/" + user.data.user.id, max_calls: 10 });
      if (quota.error || quota.data !== true) return reply(429, { error: "Please try again later" });
      const claimed = await client.rpc("voxx_request_aftercare", { order_id: body.id, kind: body.action });
      if (claimed.error || !claimed.data) return reply(403, { error: "This order is not eligible for that request" });
      return reply(200, await aftercareClaimed(body.id, body.action as "refill" | "cancel", claimed.data));
    } catch {
      return reply(409, { error: "Aftercare request could not complete. Refresh the order and try again." });
    }
  },
};
