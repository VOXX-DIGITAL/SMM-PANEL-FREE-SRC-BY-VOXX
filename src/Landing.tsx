import {
  ArrowRight, ArrowUpRight, CalendarClock, ChartNoAxesCombined, Check,
  CircleHelp, Layers3, LockKeyhole, Search, ShieldCheck, Sparkles,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { db, type Catalogue } from "./catalogue";
import "./landing.css";

const workflow = [
  { number: "01", title: "Choose a service", description: "Search the VOXX catalogue and review the service details, limits, and price before you submit.", icon: Search },
  { number: "02", title: "Schedule eligible orders", description: "Use VOXX Smart Adaptive Drip-Feed where the selected service supports scheduling.", icon: CalendarClock },
  { number: "03", title: "Follow verified updates", description: "Review recorded order events and progress in your customer workspace.", icon: ChartNoAxesCombined },
];
const platformHighlights = [
  ["Instagram", "◎", "instagram"], ["YouTube", "▶", "youtube"],
  ["TikTok", "♪", "tiktok"], ["Facebook", "f", "facebook"],
  ["Twitter / X", "𝕏", "twitter"], ["Spotify", "◉", "spotify"],
  ["Telegram", "➤", "telegram"], ["Twitch", "▣", "twitch"],
  ["Discord", "◉", "discord"], ["Reddit", "●", "reddit"],
  ["SoundCloud", "♫", "soundcloud"], ["LinkedIn", "in", "linkedin"],
] as const;

const faqs = [
  { question: "How do I find a service?", answer: "Open the VOXX service catalogue to search currently published services and review their details." },
  { question: "Can every service use drip-feed scheduling?", answer: "No. Smart Drip-Feed is available only for services marked eligible by VOXX and is subject to configured limits." },
  { question: "Does the progress graph estimate activity?", answer: "No. Order progress is shown from recorded, verified order events. The landing-page diagram is only an illustration of a schedule." },
];

export function Landing({ browse, signIn, register, support }: {
  browse: () => void;
  signIn: () => void;
  register: () => void;
  support: () => void;
}) {
  const [categories, setCategories] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);

  useEffect(() => {
    let active = true;
    db?.rpc("voxx_catalogue", { manage: false }).then(({ data, error }) => {
      if (active && !error && data?.source === "live") {
        const { items } = data as Catalogue;
        setCategories([...new Set(items.map(({ category }) => category))].sort().slice(0, 12));
      }
    });
    return () => { active = false; };
  }, []);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) {
      setNoticeError(true);
      setNotice("Sign-in is not available in this deployment.");
      return;
    }
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    setBusy(true);
    setNotice("");
    setNoticeError(false);
    try {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      location.assign("/dashboard");
    } catch (error) {
      setNoticeError(true);
      setNotice(error instanceof Error ? error.message : "Sign-in could not be completed. Try again.");
      setBusy(false);
    }
  }

  return <div className="landing">
    <div className="landing-status"><div className="landing-container"><span><i /> VOXX SMM WORKSPACE</span><span>Service catalogue <b>·</b> Smart Drip-Feed <b>·</b> Order tracking</span></div></div>
    <header className="landing-header">
      <div className="landing-container landing-nav">
        <a className="landing-brand" href="/" aria-label="VOXX home"><img src="/brand/voxx-wordmark-navy-orange.png" alt="VOXX" width="132" height="44" /></a>
        <nav aria-label="Main navigation"><button onClick={browse}>Services</button><a href="#voxx-overview">VOXX overview</a><a href="#how-it-works">How it works</a><a href="#smart-drip">Smart Drip-Feed</a><a href="#faq">FAQ</a></nav>
        <div className="landing-account-actions"><button className="landing-sign-in" onClick={signIn}>Sign in <ArrowUpRight size={15} /></button><button className="landing-register" onClick={register}>Create account <ArrowRight size={15} /></button></div>
      </div>
    </header>

    <main className="landing-container landing-main">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro">
          <p className="landing-kicker"><span className="landing-live-dot" /> THE VOXX WORKSPACE</p>
          <h1 id="landing-title">Your social growth orders,<span>clear from start to finish.</span></h1>
          <p className="landing-description">Explore the VOXX service catalogue, plan eligible orders with Smart Drip-Feed, and follow progress from verified order events.</p>
          <div className="landing-actions"><button className="landing-primary" onClick={register}>Create your account <ArrowRight size={17} /></button><button className="landing-secondary" onClick={browse}>Explore services</button></div>
          <p className="landing-trust"><ShieldCheck size={16} /> Existing VOXX account and service connections</p>
        </div>
        <div className="landing-hero-side">
          <form className="landing-login" onSubmit={submitLogin}>
            <div className="landing-login-heading"><div><span className="landing-section-label">WELCOME BACK</span><h2>Sign in to VOXX</h2></div><LockKeyhole size={19} /></div>
            <label>Email address<input type="email" name="email" autoComplete="email" placeholder="you@example.com" required /></label>
            <label>Password<span className="landing-password"><input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" placeholder="Your password" required /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? "Hide" : "Show"}</button></span></label>
            <a className="landing-forgot" href="/forgot-password">Forgot password?</a>
            <button className="landing-login-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={16} /></button>
            {notice && <p className={noticeError ? "landing-login-notice error" : "landing-login-notice"} role={noticeError ? "alert" : "status"}>{notice}</p>}
            <p className="landing-login-register">New to VOXX? <button type="button" onClick={register}>Create an account</button></p>
          </form>
          <div className="landing-hero-note"><Sparkles size={16} /><span>One workspace for the VOXX tools you already use.</span></div>
        </div>
      </section>

      <section className="landing-facts" aria-label="VOXX workspace features">
        <article><Layers3 /><div><strong>VOXX catalogue</strong><span>Current services and limits</span></div></article>
        <article><CalendarClock /><div><strong>Smart Drip-Feed</strong><span>Scheduling where eligible</span></div></article>
        <article><ChartNoAxesCombined /><div><strong>Order progress</strong><span>Updates from verified events</span></div></article>
      </section>

      <section className="landing-categories landing-platforms" aria-label="Supported social platforms">
        <div className="landing-section-heading"><div><span className="landing-section-label">VOXX SMM CATALOGUE</span><h2>Services across your key platforms</h2></div><button onClick={browse}>Explore available services <ArrowRight size={15} /></button></div>
        <ul>{platformHighlights.map(([name, mark, icon]) => <li key={name}><span className={`platform-mark ${icon}`} aria-hidden="true">{mark}</span>{name}</li>)}</ul>
      </section>

      <section className="landing-overview" id="voxx-overview">
        <div><span className="landing-section-label">VOXX SMM OVERVIEW</span><h2>One clear workspace for social growth orders.</h2><p>VOXX SMM brings service discovery, order placement, payment history, and delivery updates together in one account. Browse the current catalogue by platform, compare listed limits and prices, then track each order from your workspace.</p><p>For services enabled for Drip Feed, choose a safe, balanced, or faster schedule and review the planned quantity and timing graph before submitting. Availability and schedule limits depend on the connected service data.</p></div>
        <ul><li><Check size={16} /> Search services by platform, category, name, or ID</li><li><Check size={16} /> Add a matching public profile, post, Reel, Story, or video link</li><li><Check size={16} /> See supported quantity and service details before ordering</li><li><Check size={16} /> Review order activity and schedule previews in one place</li></ul>
      </section>

      {categories.length > 0 && <section className="landing-categories" aria-label="Published service categories">
        <div className="landing-section-heading"><div><span className="landing-section-label">FROM THE LIVE CATALOGUE</span><h2>Explore service categories</h2></div><button onClick={browse}>Browse all services <ArrowRight size={15} /></button></div>
        <ul>{categories.map(category => <li key={category}><span className="landing-category-dot" />{category}</li>)}</ul>
      </section>}

      <section className="landing-workflow" id="how-it-works">
        <div className="landing-section-heading"><div><span className="landing-section-label">YOUR ORDER WORKFLOW</span><h2>From catalogue to order</h2></div><p>Use the existing VOXX tools at each step.</p></div>
        <div className="landing-steps">{workflow.map(({ number, title, description, icon: Icon }) => <article key={number}><div className="landing-step-top"><span>{number}</span><Icon size={19} /></div><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>

      <section className="landing-drip" id="smart-drip">
        <div className="landing-drip-copy"><span className="landing-section-label">VOXX SMART ADAPTIVE SCHEDULING</span><h2>Drip-feed planning that stays connected to VOXX.</h2><p>Eligible orders use the existing VOXX scheduling engine, configured limits, and available service rules. Review the plan before submitting.</p><ul><li><Check size={15} /> Eligibility checked against the selected service</li><li><Check size={15} /> Existing VOXX pacing and limits</li><li><Check size={15} /> Actual order updates stay tied to verified events</li></ul><button className="landing-text-link" onClick={signIn}>Open your workspace <ArrowRight size={16} /></button></div>
        <div className="landing-chart-card"><div className="landing-chart-head"><div><span className="landing-section-label">SCHEDULE PREVIEW</span><h3>Planned batches by interval</h3></div><span className="landing-chart-badge">Illustration</span></div>
          <div className="landing-chart-wrap" role="img" aria-label="Illustration of planned batch sizes across intervals. Not live order progress.">
            <div className="landing-chart-y"><span>More</span><span>Quantity</span><span>Less</span></div>
            <svg className="landing-line-chart" viewBox="0 0 600 210" preserveAspectRatio="none" aria-hidden="true"><path className="landing-chart-grid" d="M0 30H600 M0 80H600 M0 130H600 M0 180H600"/><path className="landing-chart-area" d="M0 164 C55 164 55 148 105 148 S155 137 205 137 S255 112 305 112 S355 96 405 96 S455 68 505 68 S555 48 600 48 L600 190 L0 190Z"/><path className="landing-chart-line" d="M0 164 C55 164 55 148 105 148 S155 137 205 137 S255 112 305 112 S355 96 405 96 S455 68 505 68 S555 48 600 48"/><circle cx="600" cy="48" r="5" className="landing-chart-point"/></svg>
            <div className="landing-chart-x"><span>Start</span><span>Intervals</span><span>End</span></div>
          </div><p className="landing-chart-caption">Illustrative schedule only. Live order progress uses recorded VOXX events.</p>
        </div>
      </section>

      <section className="landing-tools">
        <div className="landing-section-heading"><div><span className="landing-section-label">YOUR WORKSPACE</span><h2>Tools for the whole order journey</h2></div><p>Available features depend on your account and VOXX configuration.</p></div>
        <div className="landing-tool-grid">
          <article><span className="landing-tool-icon"><Search size={19} /></span><h3>Service catalogue</h3><p>Search published services and review the current service details before ordering.</p><button onClick={browse}>Explore catalogue <ArrowRight size={15} /></button></article>
          <article><span className="landing-tool-icon"><ChartNoAxesCombined size={19} /></span><h3>Order history & progress</h3><p>Review your orders and open details to see verified quantity updates and timestamps.</p><button onClick={signIn}>View workspace <ArrowRight size={15} /></button></article>
          <article><span className="landing-tool-icon"><CircleHelp size={19} /></span><h3>Account support</h3><p>Reach the VOXX support area from your signed-in customer workspace.</p><button onClick={support}>Get support <ArrowRight size={15} /></button></article>
        </div>
      </section>

      <section className="landing-reseller"><div><span className="landing-section-label">FOR ELIGIBLE VOXX ACCOUNTS</span><h2>Reseller tools in the same workspace.</h2><p>Eligible reseller accounts can manage their storefront, customer relationships, and API keys with the existing VOXX tools.</p></div><button onClick={signIn}>Sign in to your workspace <ArrowRight size={16} /></button></section>

      <section className="landing-faq" id="faq"><div className="landing-section-heading"><div><span className="landing-section-label">QUICK ANSWERS</span><h2>Frequently asked questions</h2></div><button onClick={support}>Need help? Contact support <ArrowRight size={15} /></button></div><div className="landing-faq-list">{faqs.map(({ question, answer }) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></section>

      <section className="landing-cta"><div><span className="landing-section-label">READY WHEN YOU ARE</span><h2>Continue where you left off.</h2><p>Sign in to open your VOXX workspace or create an account to get started.</p></div><div><button className="landing-primary" onClick={signIn}>Sign in <ArrowRight size={16} /></button><button className="landing-secondary" onClick={register}>Create account</button></div></section>
    </main>

    <footer className="landing-footer landing-container"><a className="landing-footer-brand" href="/" aria-label="VOXX home"><img src="/brand/voxx-wordmark-navy-orange.png" alt="VOXX" width="100" /></a><span>© {new Date().getFullYear()} VOXX SMM</span><nav aria-label="Footer links"><button onClick={browse}>Service catalogue</button><a href="#smart-drip">Smart Drip-Feed</a><a href="#faq">FAQ</a></nav><button onClick={support}>Support <ArrowUpRight size={14} /></button></footer>
  </div>;
}
