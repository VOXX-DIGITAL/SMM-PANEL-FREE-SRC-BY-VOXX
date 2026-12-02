import {
  ArrowDown, ArrowRight, ArrowUpRight, Boxes, CalendarClock, Check, ChevronLeft,
  ChevronRight, CircleHelp, Layers3, LockKeyhole, Search, ShieldCheck, Store,
  Sparkles, WalletCards,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { db, money, preview, quantityRangeLabel, sortCatalogueItems, type CatalogueSort, type Catalogue, type Service } from "./catalogue";
import { PlatformLogo } from "./PlatformLogo";
import "./landing.css";

const platformList = [
  { name: "Instagram", slug: "instagram", match: /instagram|\binsta\b/i, note: "Profile, posts, Reels and Stories" },
  { name: "YouTube", slug: "youtube", match: /youtube/i, note: "Videos, Shorts and channels" },
  { name: "TikTok", slug: "tiktok", match: /tiktok|tik tok/i, note: "Videos, profile and engagement" },
  { name: "Facebook", slug: "facebook", match: /facebook|\bmeta\b/i, note: "Pages, posts and groups" },
  { name: "X / Twitter", slug: "twitter", match: /twitter|\bx\s*\//i, note: "Posts, profiles and spaces" },
  { name: "Spotify", slug: "spotify", match: /spotify/i, note: "Tracks, playlists and listeners" },
  { name: "Telegram", slug: "telegram", match: /telegram/i, note: "Channels, members and posts" },
  { name: "Twitch", slug: "twitch", match: /twitch/i, note: "Channels, streams and clips" },
  { name: "Discord", slug: "discord", match: /discord/i, note: "Servers and community activity" },
  { name: "Reddit", slug: "reddit", match: /reddit/i, note: "Posts, comments and communities" },
  { name: "SoundCloud", slug: "soundcloud", match: /soundcloud/i, note: "Tracks, plays and followers" },
  { name: "Threads", slug: "threads", match: /threads/i, note: "Profiles and posts" },
  { name: "WhatsApp", slug: "whatsapp", match: /whatsapp/i, note: "Channels and communities" },
  { name: "Kick", slug: "kick", match: /\bkick\b/i, note: "Channels and live streams" },
  { name: "LinkedIn", slug: "linkedin", match: /linkedin/i, note: "Profiles and posts" },
] as const;

const workflow = [
  { number: "01", title: "Find a service", description: "Browse by platform, category, name or service ID. Review the current limits and listed rate.", icon: Search },
  { number: "02", title: "Place an order", description: "Use the matching public profile or content link, then choose quantity and submit for review.", icon: Layers3 },
  { number: "03", title: "Follow delivery", description: "Open the order history for status, quantity updates and timestamps recorded by VOXX.", icon: CalendarClock },
];

const faqs = [
  { question: "How do I choose the right service?", answer: "Filter the catalogue by platform or category, then check the service name, limits, price and order details before submitting." },
  { question: "Which link should I use?", answer: "Use the public link that matches the service: a profile for follower services, a Reel or Story for those views, or the specific post or video for engagement." },
  { question: "Can I use Drip Feed for every service?", answer: "Drip Feed appears only for services enabled for scheduled delivery. VOXX checks the service’s schedule rules before showing a quote." },
  { question: "What does the schedule graph show?", answer: "It shows the planned batches from the current quote. Order progress is shown separately from recorded delivery events." },
  { question: "Where can I get help?", answer: "Sign in and open Support to send a ticket and review replies for your account." },
];

function platformFor(service: Service) {
  const text = `${service.category} ${service.name}`;
  return platformList.find((platform) => platform.match.test(text))?.name ?? "Other";
}

export function ParticleField({ className = "", stars = false }: { className?: string; stars?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0, height = 0, frame = 0;
    let dots: { x: number; y: number; vx: number; vy: number; size: number; alpha: number; trail: number }[] = [];
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      dots = Array.from({ length: stars ? Math.min(260, Math.max(58, Math.floor(width / 5))) : Math.min(104, Math.floor(width / 12)) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: stars ? (Math.random() - 0.5) * 0.52 : (Math.random() - 0.5) * 2.2,
        vy: stars ? Math.random() * 1.35 + 0.42 : (Math.random() - 0.5) * 1.8,
        size: stars ? Math.random() * 1.65 + 0.55 : Math.random() * 1.8 + 0.5,
        alpha: stars ? Math.random() * 0.42 + 0.28 : Math.random() * 0.38 + 0.24,
        trail: stars ? Math.random() * 42 + 12 : Math.random() * 34 + 22,
      }));
    };
    let previousTime: number | undefined;
    const draw = (time: number) => {
      const step = Math.min((time - (previousTime ?? time)) / (1000 / 60), 3);
      previousTime = time;
      context.clearRect(0, 0, width, height);
      dots.forEach((dot) => {
        if (stars) {
          if (!reduced) {
            dot.x = (dot.x + dot.vx * step + width) % width;
            dot.y += dot.vy * step;
            if (dot.y > height + dot.trail) {
              dot.y = -dot.trail;
              dot.x = Math.random() * width;
            }
          }
          const tailX = dot.x - dot.vx * dot.trail;
          const tailY = dot.y - dot.trail;
          const trail = context.createLinearGradient(tailX, tailY, dot.x, dot.y);
          trail.addColorStop(0, "rgba(149, 191, 235, 0)");
          trail.addColorStop(0.74, `rgba(255, 145, 77, ${dot.alpha * 0.22})`);
          trail.addColorStop(1, `rgba(255, 211, 166, ${dot.alpha})`);
          context.beginPath();
          context.strokeStyle = trail;
          context.lineWidth = Math.max(0.6, dot.size * 0.75);
          context.lineCap = "round";
          context.moveTo(tailX, tailY);
          context.lineTo(dot.x, dot.y);
          context.stroke();
          context.beginPath();
          context.fillStyle = `rgba(255, 221, 187, ${Math.min(0.9, dot.alpha + 0.22)})`;
          context.shadowColor = "rgba(255, 132, 53, 0.78)";
          context.shadowBlur = dot.size * 5;
          context.arc(dot.x, dot.y, 0.45 + dot.size * 0.72, 0, Math.PI * 2);
          context.fill();
          context.shadowBlur = 0;
          return;
        }
        if (!reduced) {
          dot.x = (dot.x + dot.vx + width) % width;
          dot.y = (dot.y + dot.vy + height) % height;
        }
        const speed = Math.hypot(dot.vx, dot.vy) || 1;
        const tailX = dot.x - (dot.vx / speed) * dot.trail;
        const tailY = dot.y - (dot.vy / speed) * dot.trail;
        const trail = context.createLinearGradient(tailX, tailY, dot.x, dot.y);
        trail.addColorStop(0, "rgba(255, 126, 48, 0)");
        trail.addColorStop(1, `rgba(255, 177, 111, ${dot.alpha})`);
        context.beginPath();
        context.strokeStyle = trail;
        context.lineWidth = Math.max(0.8, dot.size * 0.8);
        context.lineCap = "round";
        context.moveTo(tailX, tailY);
        context.lineTo(dot.x, dot.y);
        context.stroke();
        context.beginPath();
        context.fillStyle = `rgba(255, 133, 55, ${dot.alpha})`;
        context.arc(dot.x, dot.y, dot.size, 0, Math.PI * 2);
        context.fill();
      });
      if (!reduced) frame = requestAnimationFrame(draw);
    };
    resize();
    draw(performance.now());
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [stars]);
  return <canvas ref={canvasRef} className={`landing-particles ${className}`} aria-hidden="true" />;
}

const carouselSlides = [
  { kicker: "A CATALOGUE THAT CONNECTS", title: "Services, details and limits in one view", copy: "Browse real entries from the connected VOXX catalogue.", kind: "catalogue" },
  { kicker: "SCHEDULE WITH CONTEXT", title: "See every planned delivery step", copy: "Build a schedule from eligible services and preview its timing before placing the order.", kind: "schedule" },
  { kicker: "ORDER ACTIVITY", title: "Keep the order trail close", copy: "Return to one workspace for status, timestamps and recorded quantity updates.", kind: "tracking" },
  { kicker: "YOUR SMM PANEL", title: "Move between platforms in one workspace", copy: "Find services for the platforms you use, then review each listing before choosing an order.", kind: "platforms" },
  { kicker: "PANEL OPERATOR TOOLS", title: "Keep the panel workflow connected", copy: "Use catalogue, orders, schedules, storefront tools and support from your VOXX workspace.", kind: "operator" },
] as const;

export function FeatureBanner({ browse }: { browse: () => void }) {
  return <section className="landing feature-banner" aria-label="VOXX workspace features">
    <a href="/" className="landing-brand" aria-label="VOXX home">
      <img src="/brand/voxx-wordmark-light-orange.png" alt="VOXX" width="150" height="50" />
    </a>
    <HeroCarousel browse={browse} autoRotate />
  </section>;
}

function HeroCarousel({ count, browse, autoRotate = false }: { count?: number; browse: () => void; autoRotate?: boolean }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduceMotion = useRef(false);
  useEffect(() => {
    reduceMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  }, []);
  useEffect(() => {
    if (!autoRotate || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive((current) => (current + 1) % carouselSlides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [autoRotate, paused]);
  const slide = carouselSlides[active];
  const tilt = (event: PointerEvent<HTMLDivElement>) => {
    if (reduceMotion.current || event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--tilt-x", `${((event.clientY - box.top) / box.height - 0.5) * -7}deg`);
    event.currentTarget.style.setProperty("--tilt-y", `${((event.clientX - box.left) / box.width - 0.5) * 8}deg`);
  };
  const resetTilt = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty("--tilt-x", "0deg");
    event.currentTarget.style.setProperty("--tilt-y", "0deg");
  };
  return <div className="hero-visual-stack">
    <div className="hero-scene" onPointerMove={tilt} onPointerLeave={resetTilt} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}>
      <div className="hero-orbit hero-orbit-one" /><div className="hero-orbit hero-orbit-two" />
      <div className="hero-feature-card" key={slide.kind}>
        <div className="hero-feature-top"><span><i /> {slide.kicker}</span><span className="hero-live-count">{count ? `${count.toLocaleString()} services` : "VOXX SMM"}</span></div>
        <div className="hero-feature-body">
          <div className="hero-feature-copy"><h2>{slide.title}</h2><p>{slide.copy}</p></div>
          {slide.kind === "catalogue" ? <div className="hero-platform-cloud">{platformList.slice(0, 8).map((item, index) => <span key={item.slug} className={`hero-platform-token token-${index}`}><PlatformLogo name={item.slug} /></span>)}</div> : slide.kind === "schedule" ? <div className="hero-mini-chart"><svg viewBox="0 0 420 150" aria-label="Sample schedule curve with variable batch timing"><path d="M10 126H410 M10 82H410 M10 38H410" /><path className="mini-chart-area" d="M14 116 L78 105 L142 109 L206 70 L270 82 L334 39 L406 26 L406 136 L14 136Z"/><polyline className="mini-chart-line" points="14,116 78,105 142,109 206,70 270,82 334,39 406,26"/>{[[14,116],[78,105],[142,109],[206,70],[270,82],[334,39],[406,26]].map(([x,y], index) => <circle key={index} cx={x} cy={y} r="4" />)}</svg><div><span>12:00</span><span>12:35</span><span>13:10</span><span>13:45</span></div></div> : slide.kind === "tracking" ? <div className="hero-event-stack"><span><b className="event-pulse" /> Order queued <small>Review requested</small></span><span><b className="event-pulse blue" /> Delivery update <small>Quantity recorded</small></span><span><b className="event-pulse dim" /> Timeline saved <small>Open order details</small></span></div> : slide.kind === "platforms" ? <div className="hero-platform-cloud hero-panel-platforms">{platformList.slice(0, 6).map((item, index) => <span key={item.slug} className={`hero-platform-token token-${index}`}><PlatformLogo name={item.slug} /><small>{item.name}</small></span>)}</div> : <div className="hero-operator-cards"><span><Layers3 size={19} /><b>Services</b><small>Browse the catalog</small></span><span><Boxes size={19} /><b>Orders</b><small>Follow updates</small></span><span><Store size={19} /><b>Storefront</b><small>Reseller tools</small></span></div>}
        </div>
        <div className="hero-feature-bottom"><span>{String(active + 1).padStart(2, "0")} <i>/</i> {String(carouselSlides.length).padStart(2, "0")}</span><span className="hero-slide-progress"><i style={{ width: `${((active + 1) / carouselSlides.length) * 100}%` }} /></span><button onClick={browse}>Open catalogue <ArrowUpRight size={14} /></button></div>
      </div>
      <div className="hero-float-card hero-float-one"><PlatformLogo name="instagram" /><span>Platform catalog<small>Profile · Reel · Story</small></span></div>
      <div className="hero-float-card hero-float-two"><Sparkles size={16} /><span>Schedule preview<small>Batch timing + quantity</small></span></div>
      <div className="hero-slide-controls" aria-label="VOXX feature slides"><button aria-label="Previous slide" onClick={() => setActive((active + carouselSlides.length - 1) % carouselSlides.length)}><ChevronLeft size={15} /></button>{carouselSlides.map((item, index) => <button key={item.kind} aria-label={`Show slide ${index + 1}: ${item.kicker}`} aria-pressed={active === index} className={active === index ? "selected" : ""} onClick={() => setActive(index)} />)}<button aria-label="Next slide" onClick={() => setActive((active + 1) % carouselSlides.length)}><ChevronRight size={15} /></button></div>
    </div>
  </div>;
}

export function Landing({ browse, signIn, register, support, forgotPassword, onSignedIn }: {
  browse: (platform?: string, serviceId?: number) => void;
  signIn: () => void;
  register: () => void;
  support: () => void;
  forgotPassword: () => void;
  onSignedIn: () => void;
}) {
  const [catalogue, setCatalogue] = useState<Catalogue>(db ? { ...preview, items: [] } : preview);
  const [catalogueError, setCatalogueError] = useState(false);
  const [cataloguePriceSort, setCataloguePriceSort] = useState<CatalogueSort>("default");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!db) return;
    Promise.resolve(db.rpc("voxx_catalogue", { manage: false })).then(({ data, error }) => {
      if (!active) return;
      if (error) { setCatalogueError(true); return; }
      const result = data as Catalogue;
      setCatalogue(result);
    }).catch(() => { if (active) setCatalogueError(true); });
    return () => { active = false; };
  }, []);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) { setNoticeError(true); setNotice("Sign-in is not available in this deployment."); return; }
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    setBusy(true); setNotice(""); setNoticeError(false);
    try {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      onSignedIn();
    } catch (error) {
      setNoticeError(true);
      setNotice(error instanceof Error ? error.message : "Sign-in could not be completed. Try again.");
      setBusy(false);
    }
  }

  const items = catalogue.items;
  const platformCounts = platformList.map((platform) => ({
    ...platform,
    count: items.filter((service) => platform.match.test(`${service.category} ${service.name}`)).length,
  }));
  const categoryCount = new Set(items.map((service) => service.category)).size;
  const servicePreview = sortCatalogueItems(items, cataloguePriceSort).slice(0, 6);

  return <div className="landing">
    <ParticleField stars />
    <div className="landing-status"><div className="landing-container"><span><i /> VOXX SMM WORKSPACE</span><span>{catalogue.source === "live" ? "LIVE SERVICE CATALOGUE" : "SOCIAL ORDER WORKSPACE"}<b>·</b> SMART DRIP FEED<b>·</b> TRACKED ORDERS</span></div></div>
    <header className="landing-header"><div className="landing-container landing-nav">
    <a className="landing-brand" href="/" aria-label="VOXX home"><img src="/brand/voxx-wordmark-light-orange.png" alt="VOXX" width="150" height="50" /></a>
      <nav aria-label="Main navigation"><button onClick={() => browse()}>Services</button><a href="#platform-catalog">Platforms</a><a href="#service-details">Service details</a><a href="#smart-drip">Drip Feed</a><a href="#faq">FAQ</a></nav>
      <div className="landing-account-actions"><button className="landing-sign-in" onClick={signIn}>Sign in <ArrowUpRight size={15} /></button><button className="landing-register" onClick={register}>Create account <ArrowRight size={15} /></button></div>
    </div></header>

    <main className="landing-container landing-main">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro"><p className="landing-kicker"><span className="landing-live-dot" /> SOCIAL MEDIA SERVICES</p>
          <h1 id="landing-title">VOXX SMM<span>Your social media workspace.</span></h1>
          <p className="landing-description">Find services across your platforms, review the details before ordering, and follow delivery from one VOXX SMM workspace.</p>
          <div className="landing-actions"><button className="landing-primary" onClick={register}>Create your account <ArrowRight size={17} /></button><button className="landing-secondary" onClick={() => browse()}>Explore the catalogue <ArrowDown size={15} /></button></div>
          <div className="landing-trust"><ShieldCheck size={16} /><span>Connected service data · clear order details · verified activity</span></div>
        </div>
        <div className="landing-hero-side"><HeroCarousel count={items.length} browse={() => browse()} />
          <form className="landing-login" onSubmit={submitLogin}>
            <div className="landing-login-heading"><div><span className="landing-section-label">RETURNING CUSTOMER</span><h2>Sign in to VOXX</h2></div><LockKeyhole size={19} /></div>
            <label>Email address<input type="email" name="email" autoComplete="email" placeholder="you@example.com" required /></label>
            <label>Password<span className="landing-password"><input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" placeholder="Your password" required /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide" : "Show"}</button></span></label>
            <a className="landing-forgot" href="/forgot-password" onClick={(event) => { event.preventDefault(); forgotPassword(); }}>Forgot password?</a>
            <button className="landing-login-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={16} /></button>
            {notice && <p className={noticeError ? "landing-login-notice error" : "landing-login-notice"} role={noticeError ? "alert" : "status"}>{notice}</p>}
            <p className="landing-login-register">New to VOXX? <button type="button" onClick={register}>Create an account</button></p>
          </form>
        </div>
      </section>

      <section className="landing-facts" aria-label="VOXX SMM catalogue summary">
        <article><Layers3 /><div><strong>{catalogue.source === "live" ? items.length.toLocaleString() : "Live"}</strong><span>catalogue services</span></div></article>
        <article><Sparkles /><div><strong>{catalogue.source === "live" ? platformCounts.filter(({ count }) => count > 0).length : "Multiple"}</strong><span>platforms in the catalogue</span></div></article>
        <article><CalendarClock /><div><strong>{catalogue.source === "live" ? categoryCount.toLocaleString() : "Flexible"}</strong><span>service categories</span></div></article>
      </section>

      <section className="landing-platforms landing-categories" id="platform-catalog" aria-label="Platform service catalogue">
        <div className="landing-section-heading"><div><span className="landing-section-label">PLATFORM CATALOGUE</span><h2>Start with the platform</h2></div><p>Choose a platform to see the matching VOXX services and current service details.</p></div>
        <div className="landing-platform-grid">{platformCounts.map((platform) => <button key={platform.slug} className="landing-platform-card" onClick={() => browse(platform.slug)}>
          <span className="landing-platform-logo"><PlatformLogo name={platform.slug} /></span><span className="landing-platform-name">{platform.name}</span><small>{platform.note}</small><span className="landing-platform-count">{catalogue.source === "live" ? `${platform.count.toLocaleString()} services` : "Explore services"}<ArrowRight size={13} /></span>
        </button>)}</div>
      </section>

      <section className="landing-service-section" id="service-details">
        <div className="landing-section-heading"><div><span className="landing-section-label">SERVICE CATALOGUE</span><h2>See service details before you order</h2></div><div className="landing-service-actions"><label>Sort by price<select value={cataloguePriceSort} onChange={(event) => setCataloguePriceSort(event.target.value as CatalogueSort)}><option value="default">Catalogue order</option><option value="price-ascending">Lowest first</option><option value="price-descending">Highest first</option></select></label><button onClick={() => browse()}>Browse all services <ArrowRight size={15} /></button></div></div>
        <p className="landing-section-intro">The cards below come from the connected VOXX catalogue. Service names, categories, rates and limits reflect the current catalogue response.</p>
        {catalogueError && <p className="landing-data-note" role="status">Live services are temporarily unavailable. Open the catalogue to retry.</p>}
        {servicePreview.length ? <div className="landing-service-grid">{servicePreview.map((service) => {
          const platform = platformFor(service);
          return <article key={service.id} className="landing-service-card"><div className="landing-service-card-top"><span className="landing-platform-logo"><PlatformLogo name={platform} /></span><span>{platform}</span><small>#{service.id}</small></div><h3>{service.name}</h3><p>{service.category}</p><dl><div><dt>RATE</dt><dd>{money(service.price)}<small>{service.type === "Default" ? " / 1K" : " / package"}</small></dd></div><div><dt>QUANTITY</dt><dd>{quantityRangeLabel(service)}</dd></div></dl><div className="landing-service-tags"><span>{service.type}</span>{service.refill && <span>Refill</span>}{service.cancel && <span>Cancel</span>}</div><button onClick={() => browse(platformList.find((item) => item.name === platform)?.slug, service.id)}>View service <ArrowRight size={14} /></button></article>;
        })}</div> : !catalogueError && <div className="landing-catalogue-empty"><Layers3 size={22} /><strong>Browse the VOXX service catalogue</strong><span>Service entries appear here when connected service data is available.</span><button onClick={() => browse()}>Open catalogue <ArrowRight size={14} /></button></div>}
      </section>

      <section className="landing-workflow" id="how-it-works"><div className="landing-section-heading"><div><span className="landing-section-label">YOUR ORDER WORKFLOW</span><h2>From service to delivery</h2></div><p>Review the essentials at each stage of an order.</p></div>
        <div className="landing-steps">{workflow.map(({ number, title, description, icon: Icon }) => <article key={number}><div className="landing-step-top"><span>{number}</span><Icon size={19} /></div><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>

      <section className="landing-overview" id="voxx-overview"><div><span className="landing-section-label">VOXX SMM OVERVIEW</span><h2>Your services and order activity, together.</h2><p>VOXX SMM connects a searchable social service catalogue with order placement, wallet activity, order history and account support. Compare each service’s current price, limits and requirements before sending a request.</p><p>When a service is enabled for Drip Feed, the scheduling engine can prepare variable batch sizes and intervals within its configured limits. Review the quote and graph before submitting the schedule.</p><button className="landing-text-link" onClick={() => browse()}>Explore the service catalogue <ArrowRight size={15} /></button></div>
        <ul><li><Check size={16} /> Filter by platform and category</li><li><Check size={16} /> Use the target link format for the selected service</li><li><Check size={16} /> Check quantity range, listed rate and service options</li><li><Check size={16} /> Follow order history and verified progress events</li></ul>
      </section>

      <section className="landing-drip" id="smart-drip"><div className="landing-drip-copy"><span className="landing-section-label">VOXX DRIP FEED</span><h2>Preview the plan, batch by batch.</h2><p>For eligible services, choose a pacing preset, adjust permitted quantity and time variation, and inspect the resulting schedule before submission.</p><ul><li><Check size={15} /> Slow & safe, Balanced or Fast pacing</li><li><Check size={15} /> Quantity and interval jitter follow service limits</li><li><Check size={15} /> Quote, timestamps and graph share the same schedule</li></ul><button className="landing-text-link" onClick={signIn}>Open Drip Feed <ArrowRight size={16} /></button></div>
        <div className="landing-chart-card"><div className="landing-chart-head"><div><span className="landing-section-label">SAMPLE SCHEDULE</span><h3>Variable batch delivery</h3></div><span className="landing-chart-badge">Plan preview</span></div>
          <div className="landing-chart-wrap" role="img" aria-label="Sample planned cumulative delivery with uneven intervals and quantity increases. Actual order schedules are generated from the selected service rules.">
            <div className="landing-chart-y"><span>100%</span><span>50%</span><span>0%</span></div>
            <svg className="landing-line-chart" viewBox="0 0 600 210" preserveAspectRatio="none" aria-hidden="true"><path className="landing-chart-grid" d="M0 30H600 M0 80H600 M0 130H600 M0 180H600"/><path className="landing-chart-area" d="M8 177 L84 158 L160 164 L229 123 L298 134 L365 91 L450 101 L520 48 L592 30 L592 190 L8 190Z"/><polyline className="landing-chart-line" points="8,177 84,158 160,164 229,123 298,134 365,91 450,101 520,48 592,30"/>{[[8,177,"12:00"],[84,158,"12:15"],[160,164,"12:24"],[229,123,"12:41"],[298,134,"12:52"],[365,91,"13:08"],[450,101,"13:18"],[520,48,"13:36"],[592,30,"13:51"]].map(([x,y,label], index) => <g key={index}><line className="landing-chart-guide" x1={x} y1={y} x2={x} y2="190"/><circle cx={x} cy={y} r="5"><title>{label}: batch delivered, cumulative uplift</title></circle></g>)}</svg>
            <div className="landing-chart-x"><span>12:00 · +80</span><span>13:08 · +170</span><span>13:51 · +280</span></div>
          </div><div className="landing-chart-legend"><span><i /> cumulative units</span><span><i /> batch timestamp</span></div><p className="landing-chart-caption">Illustrative points only. Your order graph uses the quote generated for its selected service and quantity.</p>
        </div>
      </section>

      <section className="landing-benefits"><div className="landing-section-heading"><div><span className="landing-section-label">THE VOXX WORKSPACE</span><h2>Tools for the complete order journey</h2></div><p>Features shown in the workspace depend on account access and service eligibility.</p></div><div className="landing-benefit-grid">
        <article><span><Search size={19} /></span><h3>Service discovery</h3><p>Search the active catalogue and compare platform, category, quantity and rate details.</p></article>
        <article><span><WalletCards size={19} /></span><h3>Wallet and payments</h3><p>See balances and transaction history connected to your VOXX account.</p></article>
        <article><span><CalendarClock size={19} /></span><h3>Flexible scheduling</h3><p>Plan paced delivery only where the selected service supports the VOXX scheduling engine.</p></article>
        <article><span><CircleHelp size={19} /></span><h3>Account support</h3><p>Open a support ticket and follow its replies from the workspace.</p></article>
      </div></section>

      <section className="landing-reseller"><div><span className="landing-section-label">RESELLER WORKSPACE</span><h2>Manage a storefront from VOXX.</h2><p>Eligible reseller accounts can configure storefront details, manage customer connections and use their VOXX API credentials.</p></div><button onClick={signIn}>Open your workspace <ArrowRight size={16} /></button></section>

      <section className="landing-faq" id="faq"><div className="landing-section-heading"><div><span className="landing-section-label">HELP CENTER</span><h2>Frequently asked questions</h2></div><button onClick={support}>Contact support <ArrowRight size={15} /></button></div><div className="landing-faq-list">{faqs.map(({ question, answer }) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></section>

      <section className="landing-cta"><div><span className="landing-section-label">READY WHEN YOU ARE</span><h2>Start with the services you need.</h2><p>Sign in to continue to your VOXX SMM workspace or create an account to get started.</p></div><div><button className="landing-primary" onClick={signIn}>Sign in <ArrowRight size={16} /></button><button className="landing-secondary" onClick={register}>Create account</button></div></section>
    </main>

    <footer className="landing-footer landing-container"><a className="landing-footer-brand" href="/" aria-label="VOXX home"><img src="/brand/voxx-wordmark-light-orange.png" alt="VOXX SMM" width="110" /></a><span>© {new Date().getFullYear()} VOXX SMM</span><nav aria-label="Footer links"><button onClick={() => browse()}>Service catalogue</button><a href="#platform-catalog">Platforms</a><a href="#smart-drip">Drip Feed</a><a href="#faq">FAQ</a></nav><button onClick={support}>Support <ArrowUpRight size={14} /></button></footer>
  </div>;
}
