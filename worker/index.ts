import { pollRefills } from "../server/aftercare.ts";
import { Queue, Worker } from "bullmq";
import {
  database,
  syncCatalogue,
  poll,
  dueCampaigns,
} from "../server/operations.ts";
const url = new URL(process.env.REDIS_URL!);
if (!["redis:", "rediss:"].includes(url.protocol))
  throw Error("Invalid Redis URL");
const connection = {
  host: url.hostname,
  port: Number(url.port || 6379),
  db: Number(url.pathname.slice(1) || 0),
  username: decodeURIComponent(url.username) || undefined,
  password: decodeURIComponent(url.password) || undefined,
  ...(url.protocol === "rediss:" ? { tls: {} } : {}),
};
const name = "voxx-maintenance",
  queue = new Queue(name, { connection });
let lastQueueSampleCleanup = 0;

async function recordWorkerQueueSample() {
  const client = database();
  const now = new Date().toISOString();
  const [due, inProgress, needsReview, scheduled] = await Promise.all([
    client.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Awaiting review").lte("due_at", now),
    client.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Submitted"),
    client.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).in("state", ["Submitting", "Needs reconciliation"]),
    client.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Awaiting review").gt("due_at", now),
  ]);
  const failed = [due, inProgress, needsReview, scheduled].find((result) => result.error);
  if (failed?.error) throw failed.error;
  const saved = await client.from("voxx_worker_queue_samples").insert({
    sampled_at: now,
    due_dispatches: due.count ?? 0,
    in_progress: inProgress.count ?? 0,
    needs_review: needsReview.count ?? 0,
    scheduled: scheduled.count ?? 0,
  });
  if (saved.error) throw saved.error;

  // Keep one week of 10-second worker history, trimming at most once an hour.
  if (Date.now() - lastQueueSampleCleanup > 60 * 60 * 1000) {
    lastQueueSampleCleanup = Date.now();
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const trimmed = await client.from("voxx_worker_queue_samples").delete().lt("sampled_at", cutoff);
    if (trimmed.error) console.warn("Worker chart history cleanup failed", trimmed.error.message);
  }
}
// Remove the previous one-minute campaign scheduler. If an old scheduled job
// is already queued, the worker still recognizes it below.
await queue.removeJobScheduler("campaigns");
for (const [task, minutes] of [
  ["catalogue", 60],
  ["statuses", 1],
] as const) {
  await queue.upsertJobScheduler(
    task,
    { every: minutes * 60000 },
    {
      name: task,
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    },
  );
}
// Keep scheduled order dispatch independent from catalogue sync and status
// polling so those slower provider calls cannot make due orders wait in line.
const campaignQueue = new Queue("voxx-campaign-dispatch", { connection });
await campaignQueue.upsertJobScheduler(
  "campaigns",
  { every: 10_000 },
  {
    name: "campaigns",
    opts: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  },
);
const worker = new Worker(
  name,
  async (job) => {
    const health = await database()
      .from("voxx_worker_health")
      .upsert({ name: "maintenance", created_at: new Date().toISOString() });
    if (health.error) throw Error("Heartbeat unavailable");
    if (job.name === "catalogue") return await syncCatalogue();
    if (job.name === "campaigns") return await dueCampaigns();
    await pollRefills();
    return await poll();
  },
  { connection, concurrency: 1 },
);
const campaignWorker = new Worker(
  "voxx-campaign-dispatch",
  async () => {
    const health = await database()
      .from("voxx_worker_health")
      .upsert({ name: "maintenance", created_at: new Date().toISOString() });
    if (health.error) throw Error("Heartbeat unavailable");
    const result = await dueCampaigns();
    try {
      await recordWorkerQueueSample();
    } catch (error) {
      // Telemetry must never fail or retry the order-dispatch job itself.
      console.warn("Worker queue sample was not saved", (error as Error).message);
    }
    return result;
  },
  { connection, concurrency: 1 },
);
worker.on("failed", (job, error) =>
  console.error("Maintenance failed", job?.name, job?.id, error.message),
);
campaignWorker.on("failed", (job, error) =>
  console.error("Campaign dispatch worker failed", job?.id, error.message),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await Promise.all([worker.close(), campaignWorker.close()]);
    await campaignQueue.close();
    await queue.close();
  });
