import { useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
import { db } from "./catalogue";

type Snapshot = {
  id: number;
  sampled_at: string;
  due_dispatches: number;
  in_progress: number;
  needs_review: number;
  scheduled: number;
};
type WorkerRow = { name: string; created_at: string };
const series = [
  { key: "due_dispatches", label: "Due dispatches", color: "due" },
  { key: "in_progress", label: "In progress", color: "active" },
  { key: "needs_review", label: "Needs review", color: "unclear" },
  { key: "scheduled", label: "Scheduled", color: "scheduled" },
] as const;
type SeriesKey = typeof series[number]["key"];

function curve(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const before = points[i - 1] ?? points[i];
    const start = points[i];
    const end = points[i + 1];
    const after = points[i + 2] ?? end;
    const controlOne = { x: start.x + (end.x - before.x) / 6, y: start.y + (end.y - before.y) / 6 };
    const controlTwo = { x: end.x - (after.x - start.x) / 6, y: end.y - (after.y - start.y) / 6 };
    path += ` C ${controlOne.x.toFixed(1)} ${controlOne.y.toFixed(1)}, ${controlTwo.x.toFixed(1)} ${controlTwo.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  }
  return path;
}

export function WorkerHealth() {
  const [heartbeat, setHeartbeat] = useState<WorkerRow | null>(null);
  const [points, setPoints] = useState<Snapshot[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const [selectedKey, setSelectedKey] = useState<SeriesKey>("due_dispatches");

  useEffect(() => {
    if (!db) { setLoading(false); setError("Connect the Supabase project to view Railway worker history."); return; }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const [worker, samples] = await Promise.all([
          db!.from("voxx_worker_health").select("name,created_at").eq("name", "maintenance").maybeSingle(),
          db!.from("voxx_worker_queue_samples").select("id,sampled_at,due_dispatches,in_progress,needs_review,scheduled").order("sampled_at", { ascending: false }).order("id", { ascending: false }).limit(180),
        ]);
        if (worker.error) throw worker.error;
        if (samples.error) throw Error("Worker history needs database migration 202612020003. Apply the SQL migration, then restart the Railway worker to begin saving graph points.");
        if (!active) return;
        setHeartbeat(worker.data as WorkerRow | null);
        setPoints(((samples.data ?? []) as Snapshot[]).reverse());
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

  const latest = points.at(-1);
  const age = heartbeat ? Math.max(0, Math.floor((Date.now() - Date.parse(heartbeat.created_at)) / 1000)) : null;
  const online = age !== null && age < 45;
  const width = 960, height = 330;
  const plot = { left: 66, right: 938, top: 32, bottom: 258 };
  const selected = series.find((item) => item.key === selectedKey) ?? series[0];
  const values = points.map((point) => point[selected.key]);
  const observedMin = values.length ? Math.min(...values) : 0;
  const observedMax = values.length ? Math.max(...values) : 1;
  const axisPadding = Math.max(1, Math.ceil((observedMax - observedMin) * .18));
  const domainMin = Math.max(0, observedMin - axisPadding);
  const domainMax = Math.max(domainMin + 1, observedMax + axisPadding);
  const coords = points.map((point, index) => ({
    x: plot.left + (points.length < 2 ? (plot.right - plot.left) / 2 : index * (plot.right - plot.left) / (points.length - 1)),
    y: plot.bottom - ((point[selected.key] - domainMin) / (domainMax - domainMin)) * (plot.bottom - plot.top),
    value: point[selected.key],
    sample: point,
  }));
  const firstTime = latest && points[0] ? new Date(points[0].sampled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
  const lastTime = latest ? new Date(latest.sampled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
  const sampleMinutes = latest && points[0] ? Math.max(1, Math.round((Date.parse(latest.sampled_at) - Date.parse(points[0].sampled_at)) / 60000)) : 0;

  return <section className="worker-health-page">
    <header className="worker-health-heading"><div><h2>Worker health</h2><p>Railway heartbeat and Drip Feed queue history, sampled from live VOXX records.</p></div><button type="button" onClick={() => { setLoading(true); refresh((value) => value + 1); }}><RefreshCw size={15} />Refresh now</button></header>
    {error && <p role="alert" className="worker-health-error"><AlertTriangle size={17} />{error}</p>}
    <section className="worker-health-status" aria-live="polite">
      <span className={`worker-health-indicator${online ? " is-online" : " is-offline"}`}>{online ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}</span>
      <div><strong>{loading ? "Checking worker…" : online ? "Railway worker online" : "Worker heartbeat is stale"}</strong><span>{heartbeat ? `Last heartbeat ${age}s ago · ${new Date(heartbeat.created_at).toLocaleString()}` : "No heartbeat has been received yet."}</span></div>
      <small>Worker checks every 10 seconds</small>
    </section>
    <div className="worker-health-metrics" aria-label="Latest saved queue counts">
      {series.map(({ key, label, color }) => <button type="button" key={key} aria-pressed={selectedKey === key} className={`worker-health-metric is-${color}${key === "needs_review" && latest?.needs_review ? " has-warning" : ""}`} onClick={() => setSelectedKey(key)}>
        <small>{label}</small><strong>{latest?.[key] ?? "—"}</strong><span>{selectedKey === key ? "Trend shown below" : "Select to view trend"}</span>
      </button>)}
    </div>
    <section className="worker-health-chart">
      <header><div><Activity size={17} /><h3>{selected.label} over time</h3></div><span>{points.length ? `${points.length} saved points · about ${sampleMinutes} min${observedMin === observedMax && points.length > 1 ? " · stable" : ""}` : "Waiting for the first database sample"}</span></header>
      {points.length > 0 ? <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Saved Railway ${selected.label.toLowerCase()} across ${points.length} database samples`}>
        <defs>
          <linearGradient id="worker-fill-active" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={selected.key === "due_dispatches" ? "#ff9b55" : selected.key === "in_progress" ? "#36c99e" : selected.key === "needs_review" ? "#ff5c67" : "#62b7ec"} stopOpacity=".2" />
            <stop offset="100%" stopColor={selected.key === "due_dispatches" ? "#ff9b55" : selected.key === "in_progress" ? "#36c99e" : selected.key === "needs_review" ? "#ff5c67" : "#62b7ec"} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, .25, .5, .75, 1].map((fraction) => {
          const y = plot.top + fraction * (plot.bottom - plot.top);
          const value = Math.round(domainMax - fraction * (domainMax - domainMin));
          return <g key={fraction}><line x1={plot.left} x2={plot.right} y1={y} y2={y} className="worker-health-gridline"/><text x={plot.left - 12} y={y + 4} textAnchor="end" className="worker-health-axis-label">{value.toLocaleString()}</text></g>;
        })}
        {(() => {
          const line = curve(coords);
          const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${plot.bottom} L ${coords[0].x.toFixed(1)} ${plot.bottom} Z`;
          return <g className={`worker-health-series is-${selected.color}`}>
            <path className="worker-health-area" d={area} fill="url(#worker-fill-active)" />
            <path className="worker-health-line" d={line} />
            {coords.map((point) => <circle key={`sample-${point.sample.id}`} cx={point.x} cy={point.y} r={points.length < 35 ? 3.5 : 2.4} className="worker-health-dot" tabIndex={0}><title>{`${new Date(point.sample.sampled_at).toLocaleString()} · ${selected.label}: ${point.value}\nDue ${point.sample.due_dispatches} · In progress ${point.sample.in_progress} · Needs review ${point.sample.needs_review} · Scheduled ${point.sample.scheduled}`}</title></circle>)}
          </g>;
        })()}
        <text x={plot.left} y={height - 13} className="worker-health-axis-label">{firstTime}</text>
        <text x={plot.right} y={height - 13} textAnchor="end" className="worker-health-axis-label">{lastTime}</text>
      </svg> : <div className="worker-health-empty"><Activity size={21}/><strong>{loading ? "Loading saved history…" : "No worker samples yet"}</strong><span>After the SQL migration and Railway worker update, each dispatch cycle will add a real queue snapshot here.</span></div>}
      <footer><span><i className={selected.color}/>{selected.label} · {observedMin === observedMax && points.length > 1 ? "unchanged in these samples" : "recorded counts"}</span><span className="worker-health-refresh"><Clock3 size={13}/>Saved every dispatch cycle · shown for up to 30 min</span></footer>
    </section>
    <p className="worker-health-note">The chart is filled from saved queue snapshots in Supabase. Railway heartbeat shows whether the dispatch worker is still checking in; deployment logs remain in Railway.</p>
  </section>;
}
