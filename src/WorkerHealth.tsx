import { useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
import { db } from "./catalogue";

type Snapshot = { at: number; due: number; active: number; unclear: number; scheduled: number };
type WorkerRow = { name: string; created_at: string };

export function WorkerHealth() {
  const [heartbeat, setHeartbeat] = useState<WorkerRow | null>(null);
  const [points, setPoints] = useState<Snapshot[]>([]);
  const [current, setCurrent] = useState({ due: 0, active: 0, unclear: 0, scheduled: 0 });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    if (!db) { setLoading(false); setError("Connect the Supabase project to view the Railway worker heartbeat and dispatch queue."); return; }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const nowIso = new Date().toISOString();
        const [worker, due, activeOrders, unclear, scheduled] = await Promise.all([
          db!.from("voxx_worker_health").select("name,created_at").eq("name", "maintenance").maybeSingle(),
          db!.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Awaiting review").lte("due_at", nowIso),
          db!.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Submitted"),
          db!.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).in("state", ["Submitting", "Needs reconciliation"]),
          db!.from("voxx_orders").select("id", { count: "exact", head: true }).not("campaign_id", "is", null).eq("state", "Awaiting review").gt("due_at", nowIso),
        ]);
        const failed = [worker, due, activeOrders, unclear, scheduled].find((reply) => reply.error);
        if (failed?.error) throw failed.error;
        if (!active) return;
        const now = Date.now();
        const counts = {
          due: due.count ?? 0,
          active: activeOrders.count ?? 0,
          unclear: unclear.count ?? 0,
          scheduled: scheduled.count ?? 0,
        };
        setHeartbeat(worker.data as WorkerRow | null);
        setCurrent(counts);
        setPoints((old) => {
          return [...old, { at: now, ...counts }].slice(-24);
        });
        setError("");
      } catch (reason) {
        if (active) setError((reason as Error).message || "Live worker data could not be loaded.");
      } finally {
        if (active) { setLoading(false); timer = setTimeout(read, 15000); }
      }
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [revision]);

  const age = heartbeat ? Math.max(0, Math.floor((Date.now() - Date.parse(heartbeat.created_at)) / 1000)) : null;
  const online = age !== null && age < 45;
  const width = 840, height = 220, pad = 26;
  const keys = ["due", "active", "unclear", "scheduled"] as const;
  const max = Math.max(1, ...points.flatMap((point) => keys.map((key) => point[key])));
  const coordinates = (index: number, count: number, value: number) => ({
    x: pad + (count < 2 ? (width - 2 * pad) / 2 : index * (width - 2 * pad) / (count - 1)),
    y: height - pad - (value / max) * (height - 2 * pad),
  });
  const pathFor = (key: typeof keys[number]) => points.map((point, index) => {
    const { x, y } = coordinates(index, points.length, point[key]);
    return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");

  return <section className="worker-health-page">
    <header className="worker-health-heading"><div><h2>Worker health</h2><p>Live Railway worker heartbeat and the current Drip Feed dispatch queue, read from VOXX.</p></div><button type="button" onClick={() => { setLoading(true); refresh((value) => value + 1); }}><RefreshCw size={15} />Refresh now</button></header>
    {error && <p role="alert" className="worker-health-error"><AlertTriangle size={17} />{error}</p>}
    <section className="worker-health-status" aria-live="polite">
      <span className={`worker-health-indicator${online ? " is-online" : " is-offline"}`}>{online ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}</span>
      <div><strong>{loading ? "Checking worker…" : online ? "Railway worker online" : "Worker heartbeat is stale"}</strong><span>{heartbeat ? `Last heartbeat ${age}s ago · ${new Date(heartbeat.created_at).toLocaleString()}` : "No heartbeat has been received yet."}</span></div>
      <small>Checks every 15 seconds</small>
    </section>
    <div className="worker-health-metrics">
      <article><small>Due dispatches</small><strong>{current.due}</strong><span>Waiting for worker to send</span></article>
      <article><small>Provider in progress</small><strong>{current.active}</strong><span>Already submitted to provider</span></article>
      <article className={current.unclear ? "has-warning" : ""}><small>Needs review</small><strong>{current.unclear}</strong><span>Submission result unclear</span></article>
      <article><small>Scheduled later</small><strong>{current.scheduled}</strong><span>Not due yet</span></article>
    </div>
    <section className="worker-health-chart"><header><div><Activity size={17} /><h3>Dispatch queue over this visit</h3></div><span>Due + in progress + needs review</span></header>
      {points.length > 0 ? <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Recent counts of due, in progress, needs review and scheduled Drip Feed orders">
        {[0, .5, 1].map((step) => <line key={step} x1={pad} x2={width - pad} y1={height - pad - step * (height - 2 * pad)} y2={height - pad - step * (height - 2 * pad)} />)}
        {keys.map((key) => <g key={key} className={`worker-health-series is-${key}`}><path d={pathFor(key)} />{points.map((point, index) => { const { x, y } = coordinates(index, points.length, point[key]); return <circle key={point.at} cx={x} cy={y} r="3.5" tabIndex={0}><title>{`${new Date(point.at).toLocaleTimeString()} · ${point.due} due · ${point.active} in progress · ${point.unclear} needs review · ${point.scheduled} scheduled`}</title></circle>; })}</g>)}
        <text x={pad} y={height - 5}>Oldest</text><text x={width - pad} y={height - 5} textAnchor="end">Latest</text>
      </svg> : <p>Waiting for live samples. The graph builds while this page stays open.</p>}
      <footer><span><i className="due"/>Due</span><span><i className="active"/>In progress</span><span><i className="unclear"/>Needs review</span><span><i className="scheduled"/>Scheduled</span><span><Clock3 size={13}/>Sampled every 15 seconds</span></footer>
    </section>
    <p className="worker-health-note">This page reads the Railway worker’s Supabase heartbeat and the live Drip Feed orders table. It does not expose Railway logs; open the Railway service logs for error messages and deployment details.</p>
  </section>;
}
