import { useEffect, useState, type WheelEvent } from "react";
import "./catalogue.css";
import { Schedule } from "./Controls";
import { operation, OrderForm } from "./Orders";
import { db, money, preview, type Service, type Catalogue } from "./catalogue";
import { BalanceAfter } from "./WalletDisplay";
import { PlatformLogo } from "./PlatformLogo";

const platforms = [
  ["Instagram", /instagram|\binsta\b/i, "◎", "instagram"],
  ["YouTube", /youtube|\byoutube\b/i, "▶", "youtube"],
  ["TikTok", /tiktok|\btik tok\b/i, "♪", "tiktok"],
  ["Facebook", /facebook|\bmeta\b/i, "f", "facebook"],
  ["Twitter/X", /twitter|\bx\s*\/|\bx\s*\(/i, "𝕏", "twitter"],
  ["Spotify", /spotify/i, "◉", "spotify"],
  ["Telegram", /telegram/i, "➤", "telegram"],
  ["Twitch", /twitch/i, "▣", "twitch"],
  ["Discord", /discord/i, "◉", "discord"],
  ["Reddit", /reddit/i, "●", "reddit"],
  ["SoundCloud", /soundcloud/i, "♫", "soundcloud"],
  ["LinkedIn", /linkedin/i, "in", "linkedin"],
  ["Threads", /threads/i, "@", "threads"],
  ["WhatsApp", /whatsapp/i, "◉", "whatsapp"],
  ["Website traffic", /website traffic|web traffic/i, "↗", "website"],
] as const;
function serviceLinkPlaceholder(service: Service) {
  const text = `${service.category} ${service.name}`.toLowerCase();
  if (text.includes("instagram")) {
    if (/story|stories/.test(text)) return "https://www.instagram.com/stories/username/";
    if (/reel/.test(text)) return "https://www.instagram.com/reel/your-reel-id/";
    if (/post|like|comment|save/.test(text)) return "https://www.instagram.com/p/your-post-id/";
    return "https://www.instagram.com/yourusername/";
  }
  if (text.includes("youtube")) return /short/.test(text) ? "https://www.youtube.com/shorts/video-id" : "https://www.youtube.com/watch?v=video-id";
  if (text.includes("tiktok")) return "https://www.tiktok.com/@username/video/video-id";
  if (text.includes("facebook")) return "https://www.facebook.com/your-page-or-post";
  if (text.includes("twitter") || text.includes(" x ")) return "https://x.com/username/status/post-id";
  if (text.includes("spotify")) return "https://open.spotify.com/track/track-id";
  if (text.includes("telegram")) return "https://t.me/yourchannel";
  if (text.includes("soundcloud")) return "https://soundcloud.com/artist/track";
  if (text.includes("linkedin")) return "https://www.linkedin.com/posts/your-post";
  return "https://your-public-profile-or-post-link";
}
type PlatformName = (typeof platforms)[number][0];
type PlatformFilter = PlatformName | "Other" | "";
function servicePlatform(service: Service): PlatformName | "Other" {
  const text = `${service.category} ${service.name}`;
  return platforms.find(([, pattern]) => pattern.test(text))?.[0] ?? "Other";
}
function servicePlatformSlug(service: Service) {
  return platforms.find(([, pattern]) => pattern.test(`${service.category} ${service.name}`))?.[3] ?? "other";
}

export function Services({
  manage = false,
  campaign = false,
  dripFeed = false,
  canWaive = false,
  browseOnly = false,
  onOrder,
  onDripFeed,
}: {
  manage?: boolean;
  campaign?: boolean;
  dripFeed?: boolean;
  canWaive?: boolean;
  browseOnly?: boolean;
  onOrder?: (serviceId: number) => void;
  onDripFeed?: (serviceId: number) => void;
}) {
  const [data, setData] = useState<Catalogue | null>(db ? null : preview);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [revision, reload] = useState(0);
  const [query, search] = useState(""),
    [category, filter] = useState(""),
    [platform, setPlatform] = useState<PlatformFilter>(() => {
      const requested = new URLSearchParams(location.search).get("platform")?.toLowerCase();
      return platforms.find(([, , , slug]) => slug === requested)?.[0] ?? "";
    }),
    [choice, select] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(""),
    [busy, setBusy] = useState(false),
    [markup, setMarkup] = useState("");
  const [page, setPage] = useState(0),
    [draft, setDraft] = useState(false);
  const [scheduledIds, setScheduledIds] = useState<Set<number> | null>(
    (dripFeed || campaign) && db ? null : new Set(),
  );
  const [scheduleError, setScheduleError] = useState("");
  useEffect(() => {
    let active = true;
    if (db) {
      setData(null);
      setError("");
      db.rpc("voxx_catalogue", { manage }).then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setError("Catalogue unavailable. Check your connection and retry.");
          return;
        }
        const result = data as Catalogue;
        setData(result);
        setMarkup(String(result.markup ?? ""));
        const requestedId = Number(new URLSearchParams(location.search).get("service"));
        const requestedService = result.items.find((service) => service.id === requestedId);
        select(requestedService?.id ?? null);
        setQuantity(requestedService ? String(requestedService.min) : "");
        setPage(0);
      });
    }
    return () => {
      active = false;
    };
  }, [manage, revision]);
  useEffect(() => {
    let active = true;
    if ((!dripFeed && !campaign) || !db) {
      setScheduledIds(new Set());
      setScheduleError("");
      return;
    }
    setScheduledIds(null);
    setScheduleError("");
    Promise.all([
      db.from("voxx_pacing").select("service_id").eq("enabled", true),
      db.from("voxx_schedule_rules").select("service_id,max_runs"),
    ]).then(([pacing, rules]) => {
      if (!active) return;
      if (pacing.error || rules.error) {
        setScheduleError("Could not load Drip Feed eligible services. Refresh and try again.");
        setScheduledIds(new Set());
        return;
      }
      const runIds = new Set(
        (rules.data ?? []).filter((row) => row.max_runs >= 2).map((row) => Number(row.service_id)),
      );
      setScheduledIds(
        new Set((pacing.data ?? []).map((row) => Number(row.service_id)).filter((id) => runIds.has(id))),
      );
    }).catch(() => {
      if (active) {
        setScheduleError("Could not load Drip Feed eligible services. Refresh and try again.");
        setScheduledIds(new Set());
      }
    });
    return () => { active = false; };
  }, [dripFeed, campaign, revision]);
  async function save(
    action: () => PromiseLike<{ error: unknown }>,
    message: string,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await action();
      if (result.error) throw result.error;
      setNotice(message);
      reload((n) => n + 1);
    } catch {
      setError(
        "Action failed. Check admin access, configuration and input values.",
      );
    } finally {
      setBusy(false);
    }
  }
  const eligibleItems = (data?.items ?? []).filter(
    (service) => !dripFeed || scheduledIds?.has(service.id),
  );
  const list = eligibleItems.filter(
    (s) =>
      (!platform || servicePlatform(s) === platform) &&
      (!category || s.category === category) &&
      [s.name, s.category, s.type, String(s.id)].some((v) =>
        v.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const platformCounts = data ? [
    ...platforms.map(([name, , , className]) => ({ name, className, count: eligibleItems.filter((service) => servicePlatform(service) === name).length })),
    { name: "Other" as const, className: "other", count: eligibleItems.filter((service) => servicePlatform(service) === "Other").length },
  ].filter((item) => item.count > 0).sort((a, b) => b.count - a.count) : [];
  const selected = list.find((s) => s.id === choice);
  useEffect(() => {
    if (!list.length) {
      if (choice !== null) select(null);
      return;
    }
    if (!selected) {
      const first = list[0];
      select(first.id);
      setQuantity(String(first.min));
      setDraft(false);
    }
  }, [list, choice, selected]);
  useEffect(() => {
    const requestedService = Number(new URLSearchParams(location.search).get("service"));
    if (!campaign || dripFeed || !requestedService || selected?.id !== requestedService) return;
    requestAnimationFrame(() => document.getElementById("order-entry")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, [campaign, dripFeed, selected?.id]);
  const [delivery, setDelivery] = useState<"single" | "drip">(
    dripFeed || campaign ? "drip" : "single",
  );
  useEffect(() => {
    if (!campaign || dripFeed || !selected || scheduledIds === null) return;
    setDelivery(scheduledIds.has(selected.id) ? "drip" : "single");
  }, [campaign, dripFeed, selected?.id, scheduledIds]);
  const [internal, setInternal] = useState(false);
  const waived = canWaive && internal;
  const scheduled =
    data?.source === "live" && (campaign || draft) && delivery === "drip";
  const valid =
    selected &&
    quantity !== "" &&
    Number.isSafeInteger(+quantity) &&
    +quantity >= selected.min &&
    +quantity <= selected.max;
  function pick(s: Service) {
    select(s.id);
    setQuantity(String(s.min));
    setDraft(false);
    if (window.matchMedia("(max-width:1050px)").matches)
      requestAnimationFrame(() => document
        .getElementById(campaign && !dripFeed ? "order-entry" : "service-details")
        ?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  function handoffScroll(event: WheelEvent<HTMLElement>, otherPanelId: string) {
    if (window.matchMedia("(max-width:1050px)").matches || event.deltaY === 0) return;
    const panel = event.currentTarget;
    const other = document.getElementById(otherPanelId);
    const atTop = panel.scrollTop <= 0;
    const atBottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;
    if (!other || !((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom))) return;
    const otherAtTop = other.scrollTop <= 0;
    const otherAtBottom = other.scrollTop + other.clientHeight >= other.scrollHeight - 1;
    if ((event.deltaY < 0 && otherAtTop) || (event.deltaY > 0 && otherAtBottom)) return;
    event.preventDefault();
    other.scrollTop += event.deltaY;
  }
  return (
    <div className="catalog">
      {error && (
        <div role="alert" className="notice">
          {error} <button onClick={() => reload((n) => n + 1)}>Retry</button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {data ? (
        <>
          {data.source === "live" && <p className="catalog-data-note">VOXX live catalogue · platform counts and prices use your connected service data.</p>}
          <div className="catalog-heading">
            <div>
              <small className="eyebrow">
                {data.source === "mock"
                  ? "MOCK CATALOGUE"
                  : "VOXX SMM LIVE CATALOGUE"}
              </small>
              <h2>{manage ? "Manage services" : campaign && !dripFeed ? "Place an order" : "Find a service"}</h2>
            </div>
            <span>{data.items.length} services</span>
          </div>
          {manage && (
            <form
              className="panel admin-tools"
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  () => db!.rpc("voxx_markup", { percent_value: +markup }),
                  "Default markup saved.",
                );
              }}
            >
              <label>
                Default markup (%)
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  max="1000"
                  value={markup}
                  onChange={(e) => setMarkup(e.target.value)}
                />
              </label>
              <button disabled={busy}>Save markup</button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  save(async () => {
                    await operation("sync");
                    return { error: null };
                  }, "Provider catalogue synced.")
                }
              >
                Sync live catalogue
              </button>
            </form>
          )}
          <div className="catalog-layout">
            <section id="catalogue-services" className="panel" onWheel={(event) => handoffScroll(event, "service-details")}>
              <div className="platform-filter" role="group" aria-label="Filter services by platform">
                <button type="button" className={!platform ? "selected" : ""} aria-pressed={!platform} onClick={() => { setPlatform(""); filter(""); setPage(0); select(null); }}>
                  <span className="platform-mark all">✳</span><span>All</span><b>{eligibleItems.length.toLocaleString()}</b>
                </button>
                {platformCounts.map(({ name, className, count }) => {
                  return <button type="button" key={name} className={platform === name ? "selected" : ""} aria-pressed={platform === name} onClick={() => { setPlatform(platform === name ? "" : name); filter(""); setPage(0); select(null); }}>
                    <span className={`platform-mark ${className}`}><PlatformLogo name={className} /></span><span>{name}</span><b>{count.toLocaleString()}</b>
                  </button>;
                })}
              </div>
              <div className="catalog-filters">
                <label className="service-search">
                  Search services
                  <input
                    type="search"
                    placeholder="Name, type or ID"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value);
                      setPage(0);
                      select(null);
                    }}
                  />
                </label>
                <label className="service-category">
                  Category
                  <select value={category} onChange={(e) => { filter(e.target.value); setPage(0); select(null); }}>
                    <option value="">All categories</option>
                    {Array.from(new Set(eligibleItems.filter((service) => !platform || servicePlatform(service) === platform).map((service) => service.category))).sort().map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
              </div>
              {(dripFeed || campaign) && scheduledIds === null && <p role="status">Checking Drip Feed availability…</p>}
              {scheduleError && <p role="alert">{scheduleError}</p>}
              <p aria-live="polite">{list.length} matching {dripFeed ? "Drip Feed services" : "services"}</p>
              {list.slice(page * 24, page * 24 + 24).map((s) => (
                <button
                  className={`service platform-service platform-service-${servicePlatformSlug(s)}`}
                  aria-pressed={s.id === choice}
                  key={s.id}
                  onClick={() => pick(s)}
                >
                  <span className={`service-platform-emblem platform-mark ${servicePlatformSlug(s)}`} aria-hidden="true"><PlatformLogo name={servicePlatformSlug(s)} /></span>
                  <div className="service-copy">
                    <small>
                      {s.category} · #{s.id}
                      {s.visible === false ? " · Hidden" : ""}
                    </small>
                    <strong>{s.name}</strong>
                  </div>
                  <span className="service-rate">
                    {money(s.price)}
                    <small>
                      {s.type === "Default" ? " / 1,000" : "listed rate"}
                    </small>
                  </span>
                </button>
              ))}
              {!list.length && scheduledIds !== null && <p>{dripFeed ? "No services are currently enabled for Drip Feed." : "Try another name or category."}</p>}
              {list.length > 24 && (
                <div className="pager">
                  <button disabled={!page} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>{" "}
                  {page + 1} / {Math.ceil(list.length / 24)}{" "}
                  <button
                    disabled={(page + 1) * 24 >= list.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
            <section id="service-details" className="panel detail" onWheel={(event) => handoffScroll(event, "catalogue-services")}>
              <small className="eyebrow">{browseOnly ? "ABOUT THIS SERVICE" : "SERVICE DETAILS"}</small>
              {selected ? (
                <>
                  <div className="service-detail-brand"><span className={`service-platform-emblem platform-mark ${servicePlatformSlug(selected)}`} aria-hidden="true"><PlatformLogo name={servicePlatformSlug(selected)} /></span><div><small>{servicePlatform(selected)} · SERVICE #{selected.id}</small><h3>{selected.name}</h3></div></div>
                  <section className="service-about"><h4>About this service</h4><p>{selected.description?.trim() || `Provider catalogue listing for ${selected.category}. VOXX shows the service name and the live specifications supplied by the connected catalogue; check that this listing matches the profile or content link you intend to use.`}</p></section>
                  <dl className="service-spec-grid">
                    <div><dt>Platform</dt><dd>{servicePlatform(selected)}</dd></div>
                    <div><dt>Service type</dt><dd>{selected.type}</dd></div>
                    <div><dt>Rate</dt><dd>{money(selected.price)}{selected.type === "Default" ? " / 1,000" : " / listed service"}</dd></div>
                    <div><dt>Quantity range</dt><dd>{selected.min.toLocaleString()} – {selected.max.toLocaleString()}</dd></div>
                    <div><dt>Refill</dt><dd>{selected.refill ? "Available" : "Not available"}</dd></div>
                    <div><dt>Cancellation</dt><dd>{selected.cancel ? "Available" : "Not available"}</dd></div>
                  </dl>
                  {manage ? (
                    <Editor
                      key={selected.id}
                      service={selected}
                      busy={busy}
                      onSave={(fixed, visible) =>
                        save(
                          () =>
                            db!.rpc("voxx_price", {
                              expected_source: data.source,
                              service_id: selected.id,
                              retail: fixed,
                              listed: visible,
                            }),
                          "Service updated.",
                        )
                      }
                    />
                  ) : browseOnly ? (
                    <button className="service-order-link" type="button" onClick={() => onOrder?.(selected.id)}>Order this service</button>
                  ) : (
                    <>
                      <div className="order-entry">
                      {!dripFeed && campaign && selected.type === "Default" && scheduledIds?.has(selected.id) && <aside className="drip-availability-card"><div><strong>Drip Feed available</strong><span>Spread this order across paced batches from the Drip Feed workspace.</span></div><button type="button" onClick={() => onDripFeed?.(selected.id)}>Open Drip Feed</button></aside>}
                      {canWaive && selected.type === "Default" && data.source === "live" && (campaign || draft) && (
                        <label>Billing
                          <select aria-label="Billing" value={waived ? "internal" : "wallet"} onChange={(e) => setInternal(e.target.value === "internal")}>
                            <option value="wallet">Standard wallet order</option>
                            <option value="internal">Admin order · skip VOXX wallet</option>
                          </select>
                        </label>
                      )}
                      {selected.type === "Default" &&
                        data.source === "live" &&
                        (campaign || draft) && (
                          <label>
                            Order type
                            <select
                              value={delivery}
                              onChange={(e) =>
                                setDelivery(
                                  e.target.value as "single" | "drip",
                                )
                              }
                            >
                              <option value="drip">
                                Drip Feed · smart pacing
                              </option>
                              <option value="single">Single order</option>
                            </select>
                          </label>
                        )}
                      {selected.type === "Default" ? (
                        scheduled ? (
                          <Schedule
                            waived={waived}
                            key={[selected.id, waived].join("-")}
                            service={selected.id}
                            minimum={selected.min}
                            linkPlaceholder={serviceLinkPlaceholder(selected)}
                          />
                        ) : (
                          <>
                            <label>
                              Quantity
                              <input
                                type="number"
                                step="1"
                                min={selected.min}
                                max={selected.max}
                                value={quantity}
                                onChange={(e) => setQuantity(e.target.value)}
                              />
                            </label>
                            <p aria-live="polite">
                              {valid
                                ? (waived ? "Retail value " : "Estimated total ") +
                                  money(
                                    Math.round(
                                      (selected.price * +quantity) / 10,
                                    ) / 100,
                                  )
                                : "Enter a whole quantity within the listed range."}
                            </p>
                            {valid && data.source === "live" && <BalanceAfter charge={waived ? 0 : Math.round(selected.price * +quantity / 10) / 100} />}
                          </>
                        )
                      ) : (
                        <p>
                          Listed rate {money(selected.price)}. This service has
                          type-specific order requirements.
                        </p>
                      )}
                      {!campaign && !draft && (
                        <button
                          onClick={() => {
                            setDelivery("drip");
                            setDraft(true);
                          }}
                        >
                          Set up Drip Feed
                        </button>
                      )}
                      {data.source === "live" &&
                      !scheduled &&
                      valid &&
                      (campaign || draft) &&
                      selected.type === "Default" ? (
                        <>
                          <OrderForm
                            waived={waived}
                            key={[selected.id, quantity, waived].join("-")}
                            service={selected.id}
                            units={+quantity}
                            price={selected.price}
                            linkPlaceholder={serviceLinkPlaceholder(selected)}
                          />
                        </>
                      ) : scheduled ? null : (
                        <p>
                          {data.source === "mock"
                            ? "Preview catalogue. Orders are disabled."
                            : "Only approved default services accept order requests."}
                        </p>
                      )}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <h3>Select a service</h3>
                  <p>Choose a catalogue entry to see its price and limits.</p>
                </>
              )}
            </section>
          </div>
        </>
      ) : (
        !error && <p role="status">Loading catalogue…</p>
      )}
    </div>
  );
}

function Editor({
  service,
  busy,
  onSave,
}: {
  service: Service;
  busy: boolean;
  onSave: (fixed: number | null, visible: boolean) => void;
}) {
  const [rate, setRate] = useState(String(service.fixed ?? "")),
    [visible, setVisible] = useState(!!service.visible);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(rate === "" ? null : Number(rate), visible);
      }}
    >
      <p>Provider rate {money(service.cost!)}</p>
      <label>
        Fixed retail rate (₹)
        <input
          type="number"
          step="0.0001"
          min="0"
          max="1000000000000"
          value={rate}
          placeholder="Use default markup"
          onChange={(e) => setRate(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={visible}
          onChange={(e) => setVisible(e.target.checked)}
        />{" "}
        List for customers
      </label>
      <button disabled={busy}>Save service</button>
    </form>
  );
}
