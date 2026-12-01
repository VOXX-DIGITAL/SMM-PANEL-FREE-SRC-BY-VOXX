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
// Remove the previous one-minute campaign scheduler. If an old scheduled job
// is already queued, the worker still recognizes it below.
await queue.removeJobScheduler("campaigns");
for (const [task, minutes] of [
  ["catalogue", 60],
  ["statuses", 5],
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
    return await dueCampaigns();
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
