import { useEffect, useId, useState } from "react";
import { db } from "./catalogue";
import { summarize, type History, type Observation, type Point } from "./progress";

type BatchDetail = {
  id: string;
  quantity: number;
  dispatched_at?: string | null;
  service_name?: string;
  target?: string;
};

function elapsedLabel(milliseconds: number) {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  const remainingMinutes = minutes % 60;
  if (days) return `${days}d ${remainingHours}h`;
  if (hours) return `${hours}h ${remainingMinutes}m`;
  return `${minutes} min`;
}

function curvePath(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x} ${points[0].y}`;
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const previous = points[Math.max(0, i - 1)];
    const start = points[i];
    const end = points[i + 1];
    const next = points[Math.min(points.length - 1, i + 2)];
    const dx = end.x - start.x;
    const beforeSpan = Math.max(1, end.x - previous.x);
    const afterSpan = Math.max(1, next.x - start.x);
    const low = Math.min(start.y, end.y);
    const high = Math.max(start.y, end.y);
    const c1y = Math.max(low, Math.min(high, start.y + ((end.y - previous.y) * dx) / (beforeSpan * 3)));
    const c2y = Math.max(low, Math.min(high, end.y - ((next.y - start.y) * dx) / (afterSpan * 3)));
    path += ` C${start.x + dx / 3} ${c1y}, ${end.x - dx / 3} ${c2y}, ${end.x} ${end.y}`;
  }
  return path;
}

function eventTone(event: Observation) {
  if (event.stage === "completed") return "completed";
  if (event.stage === "cancelled" || event.stage === "failed") return "cancelled";
  if (event.stage === "accepted" || event.stage === "partial") return "processing";
  if (event.stage === "uncertain" || event.stage === "submitting") return "uncertain";
  return "scheduled";
}

export function ProgressGraph({
  history,
  expanded = false,
  batchDetails = [],
}: {
  history: History;
  expanded?: boolean;
  batchDetails?: BatchDetail[];
}) {
  const graphId = useId().replace(/:/g, "");
  const [selectedEventKey, setSelectedEventKey] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const result = summarize(history),
    { points, last, counts } = result;
  const sentAt = batchDetails.map((detail) => Date.parse(detail.dispatched_at ?? "")).filter(Number.isFinite);
  const firstSend = sentAt.length ? Math.min(...sentAt) : Number.NaN;
  const elapsedTotal = Number.isFinite(firstSend) ? elapsedLabel(Math.max(0, clock - firstSend)) : "Waiting for first send";
  const W = expanded ? 900 : 600,
    H = expanded ? 380 : 260,
    pad = 62,
    right = W - 18,
    bottom = H - 38,
    top = 24;
  const observedTop = Math.max(1, ...points.flatMap((point) => [point.submitted, point.accepted, point.completed]));
  const scaleTop = Math.max(1, Math.min(history.requested, Math.ceil(observedTop * 1.18)));
  const t0 = points[0].time,
    span = last.time - t0;
  const x = (p: Point) =>
    pad + (span ? ((p.time - t0) / span) * (right - pad) : 0);
  const y = (quantity: number) =>
    bottom - (Math.min(quantity, scaleTop) / scaleTop) * (bottom - top);
  const path = (key: "submitted" | "accepted" | "completed") => curvePath(points.map((point) => ({ x: x(point), y: y(point[key]) })));
  const completedArea = `${path("completed")} L${x(last)} ${bottom} L${x(points[0])} ${bottom} Z`;
  const detailById = new Map(batchDetails.map((detail) => [detail.id, detail]));
  const eventPoints = history.events.map((event, index) => ({
    event,
    point: points[index + 1] ?? last,
    key: `${event.batch}:${event.time}:${event.stage}`,
  }));
  const latestByBatch = new Map<string, (typeof eventPoints)[number]>();
  eventPoints.forEach((eventPoint) => latestByBatch.set(eventPoint.event.batch, eventPoint));
  const markers = [...latestByBatch.values()];
  const activeEvent = selectedEventKey
    ? eventPoints.find((eventPoint) => eventPoint.key === selectedEventKey) ?? eventPoints.at(-1)
    : eventPoints.at(-1);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const pct = (n: number | null) => (n === null ? "—" : n.toFixed(1) + "%");
  const stamp = (t: number) =>
    new Date(t).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const batchLabel = (event: Observation) => {
    const index = batchDetails.findIndex((detail) => detail.id === event.batch);
    return index >= 0 ? `Batch ${String(index + 1).padStart(2, "0")}` : `Batch ${event.batch.slice(0, 8)}`;
  };
  const markerValue = (event: Observation, point: Point) =>
    event.stage === "completed" || event.stage === "partial" ? point.completed : event.accepted > 0 ? point.accepted : point.submitted;
  return (
    <section aria-label="Recorded order progress" className="order-progress">
      <header className="order-progress-header">
        <div><h4 className="order-progress-title">Verified provider progress</h4><span className="order-progress-subtitle">Live totals from saved provider updates</span></div>
        <span className="order-progress-live-pill"><i />{result.status}</span>
      </header>
      <div className="order-progress-metrics">
        <span className="is-primary"><small>Completed units</small><b>{last.completed.toLocaleString()} <em>/ {history.requested.toLocaleString()}</em></b></span>
        <span className="is-primary"><small>Quantity fulfilled</small><b>{pct(result.fulfilledPercent)}</b></span>
        <span><small>Provider accepted</small><b>{last.accepted.toLocaleString()}</b></span>
        <span><small>Elapsed since first send</small><b>{elapsedTotal}</b><em>Last update · {stamp(last.time)}</em></span>
      </div>
      <div className="order-progress-chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Smooth provider progress curve. Select a colored point for batch details." preserveAspectRatio="none">
          <defs><linearGradient id={`progress-fill-${graphId}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#36c99e" stopOpacity=".24"/><stop offset="100%" stopColor="#36c99e" stopOpacity="0"/></linearGradient></defs>
          {[top, top + (bottom - top) / 2, bottom].map((gridY, index) => <g key={index}><line x1={pad} y1={gridY} x2={right} y2={gridY} className="order-progress-grid"/><text x={pad - 9} y={gridY + 4} textAnchor="end" className="order-progress-axis">{index === 0 ? scaleTop.toLocaleString() : index === 1 ? Math.round(scaleTop / 2).toLocaleString() : "0"}</text></g>)}
          <text x={pad} y={H - 8} className="order-progress-axis">{stamp(t0)}</text>
          {span > 0 && <text x={right} y={H - 8} textAnchor="end" className="order-progress-axis">{stamp(last.time)}</text>}
          <path d={completedArea} fill={`url(#progress-fill-${graphId})`} />
          {(["submitted", "accepted", "completed"] as const).map((key) => <path key={key} className={`order-progress-series order-progress-${key}`} d={path(key)} />)}
          {markers.map(({ event, point, key }) => {
            const value = markerValue(event, point);
            return <g key={key} className="order-progress-event-marker" role="button" tabIndex={0} aria-label={`${batchLabel(event)}, ${event.status}, ${event.completed.toLocaleString()} completed units`} aria-pressed={activeEvent?.key === key} onClick={() => setSelectedEventKey(key)} onKeyDown={(keyboardEvent) => { if (keyboardEvent.key === "Enter" || keyboardEvent.key === " ") { keyboardEvent.preventDefault(); setSelectedEventKey(key); } }}>
              <circle cx={x(point)} cy={y(value)} r="11" className="order-progress-hit-area" />
              <circle cx={x(point)} cy={y(value)} r={activeEvent?.key === key ? "6.5" : "4.5"} className={`order-progress-event-dot is-${eventTone(event)}`} />
              <title>{`${batchLabel(event)} · ${event.status} · ${stamp(point.time)}`}</title>
            </g>;
          })}
          {(["submitted", "accepted", "completed"] as const).map((key) => <circle key={key} className={`order-progress-current-dot is-${key}`} cx={x(last)} cy={y(last[key])} r="4" />)}
        </svg>
      </div>
      <div className="order-progress-legend"><span className="is-submitted">Submitted {last.submitted.toLocaleString()}</span><span className="is-accepted">Accepted {last.accepted.toLocaleString()}</span><span className="is-completed">Completed {last.completed.toLocaleString()}</span><span className="is-scale">Scale 0–{scaleTop.toLocaleString()}</span></div>
      {activeEvent && (() => {
        const detail = detailById.get(activeEvent.event.batch);
        const batchHistory = history.events
          .filter((event) => event.batch === activeEvent.event.batch)
          .slice()
          .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
        const firstSubmission = batchHistory.find((event) => event.submitted > 0 || event.accepted > 0);
        const dispatchedAt = detail?.dispatched_at ? Date.parse(detail.dispatched_at) : Number.NaN;
        const startedAt = Number.isFinite(dispatchedAt)
          ? dispatchedAt
          : firstSubmission ? Date.parse(firstSubmission.time) : Number.NaN;
        const finalEvent = [...batchHistory].reverse().find((event) =>
          ["completed", "partial", "failed", "cancelled"].includes(event.stage),
        );
        const isComplete = finalEvent?.stage === "completed" || finalEvent?.stage === "partial";
        const endedAt = finalEvent ? Date.parse(finalEvent.time) : Number.NaN;
        const durationEnd = Number.isFinite(endedAt) ? endedAt : clock;
        const duration = Number.isFinite(startedAt)
          ? elapsedLabel(Math.max(0, durationEnd - startedAt))
          : "Not submitted yet";
        return <section className={`order-progress-inspector is-${eventTone(activeEvent.event)}`} aria-live="polite" aria-label="Selected progress point details">
          <div className="order-progress-inspector-title"><div><small>{selectedEventKey ? "SELECTED UPDATE" : "LATEST UPDATE"}</small><strong>{batchLabel(activeEvent.event)} · {activeEvent.event.status}</strong></div>
            {selectedEventKey && <button type="button" onClick={() => setSelectedEventKey(null)}>Follow latest</button>}</div>
          <div className="order-progress-inspector-grid">
            {detail?.service_name && <span><small>Service</small><b>{detail.service_name}</b></span>}
            <span><small>Batch quantity</small><b>{detail ? `${detail.quantity.toLocaleString()} units` : "Not available"}</b></span>
            <span><small>{isComplete ? "Time to completion" : finalEvent ? "Time to final status" : "Elapsed since send"}</small><b>{duration}</b></span>
            {Number.isFinite(startedAt) && <span><small>Provider send time</small><b>{stamp(startedAt)}</b></span>}
            {isComplete && Number.isFinite(endedAt) && <span><small>Completion observed</small><b>{stamp(endedAt)}</b></span>}
            <span><small>Updated at</small><b>{stamp(Date.parse(activeEvent.event.time))}</b></span>
            <span><small>Submitted · accepted · completed</small><b>{activeEvent.event.submitted.toLocaleString()} · {activeEvent.event.accepted.toLocaleString()} · {activeEvent.event.completed.toLocaleString()}</b></span>
            {detail?.target && <span><small>Target</small><a href={detail.target} target="_blank" rel="noreferrer">Open target</a></span>}
            {activeEvent.event.legacy && <span><small>Record</small><b>Imported from earlier order history</b></span>}
          </div>
          {isComplete && <small className="order-progress-timing-note">Completion time is based on the first saved provider status showing a final result; the provider may have completed it earlier between status checks.</small>}
        </section>;
      })()}
      {expanded && (
        <>
          <p>
            Batch acceptance {pct(result.acceptanceRate)} · Confirmed completion{" "}
            {pct(result.completionRate)} · Quantity fulfilled{" "}
            {pct(result.fulfilledPercent)}
          </p>
          <p>
            Pending {counts.pending} · Submitting {counts.submitting} ·
            Successful submissions {result.accepted} · Provider accepted{" "}
            {result.accepted} · Completed {counts.completed} · Partial{" "}
            {counts.partial} · Failed {counts.failed} · Cancelled{" "}
            {counts.cancelled} · Uncertain {counts.uncertain}
          </p>
            <small className="order-progress-footnote">
            Acceptance uses submissions with a known outcome. Confirmed
            completion uses accepted batches with a final outcome. A provider
            order ID verifies submission and acceptance together. Verified
            processing and partial quantities use the provider’s reported
            remainder.
          </small>
          {history.events.some((e) => e.legacy) && (
            <p>
              Earlier history uses the timestamps and results retained on the
              original orders.
            </p>
          )}
        </>
      )}
    </section>
  );
}
export async function readProgress(
  ids: string[],
): Promise<Record<string, History>> {
  if (!ids.length) return {};
  const r = await db!.rpc("voxx_progress", { groups: ids });
  if (r.error) throw Error("Order progress unavailable");
  return r.data ?? {};
}
export function ConfirmedProgress({
  id,
  requested,
}: {
  id: string;
  requested: number;
}) {
  const [history, setHistory] = useState<History>(() => ({
      requested,
      created: new Date().toISOString(),
      events: [],
      batches: 1,
      campaignState: null,
    })),
    [error, tell] = useState("");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      try {
        const result = await readProgress([id]);
        if (active && result[id]) {
          setHistory(result[id]);
          tell("");
        }
      } catch {
        if (active) tell("Waiting for a database update.");
      } finally {
        if (active) timer = setTimeout(tick, 10000);
      }
    }
    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <>
      <ProgressGraph history={history} />
      {error && <small>{error}</small>}
      <p>
        <a href={"?order=" + id}>Full order details</a>
      </p>
    </>
  );
}
