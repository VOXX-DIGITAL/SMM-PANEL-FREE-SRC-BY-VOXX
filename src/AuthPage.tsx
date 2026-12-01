import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, LockKeyhole, Sparkles } from "lucide-react";
import { FeatureBanner, ParticleField } from "./Landing";
import { db } from "./catalogue";

export type AuthView = "login" | "register" | "forgot-password" | "reset-password";

const copy: Record<AuthView, { eyebrow: string; title: string; description: string; action: string }> = {
  login: { eyebrow: "WELCOME BACK", title: "Sign in to VOXX", description: "Pick up where your orders left off.", action: "Sign in" },
  register: { eyebrow: "YOUR VOXX WORKSPACE", title: "Create your account", description: "Explore the service catalogue and manage your orders in one place.", action: "Create account" },
  "forgot-password": { eyebrow: "ACCOUNT RECOVERY", title: "Reset your password", description: "We’ll send a recovery link to your account email.", action: "Send reset link" },
  "reset-password": { eyebrow: "ACCOUNT RECOVERY", title: "Choose a new password", description: "Use a strong password you have not used before.", action: "Update password" },
};

export function AuthPage({ view, onSignedIn }: { view: AuthView; onSignedIn: () => void }) {
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const text = copy[view];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) {
      setError(true);
      setMessage("This deployment is not connected to Supabase yet.");
      return;
    }
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    setBusy(true);
    setError(false);
    setMessage("");
    try {
      if (view === "login") {
        const result = await db.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        onSignedIn();
        return;
      }
      if (view === "register") {
        const result = await db.auth.signUp({ email, password });
        if (result.error) throw result.error;
        setMessage(result.data.session ? "Account created. Opening your workspace…" : "Account created. Check your email if confirmation is required.");
        if (result.data.session) onSignedIn();
        return;
      }
      if (view === "forgot-password") {
        const result = await db.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset-password` });
        if (result.error) throw result.error;
        setMessage("If the account is eligible, a recovery link will arrive by email.");
        return;
      }
      const result = await db.auth.updateUser({ password });
      if (result.error) throw result.error;
      setMessage("Password updated. You can now sign in.");
      location.assign("/login");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "That request could not be completed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const showBanner = view === "register" || view === "login";
  return (
    <main className={showBanner ? "auth-page signup-page" : "auth-page"}>
      {showBanner ? <>
        <ParticleField stars />
        <FeatureBanner browse={() => window.location.assign("/services")} />
      </> : (
      <section className="auth-aside" aria-label="VOXX account benefits">
        <a className="auth-brand" href="/" aria-label="VOXX home"><img src="/brand/voxx-wordmark-navy-orange.png" alt="VOXX" /></a>
        <div className="auth-aside-copy">
          <span className="auth-orbit" aria-hidden="true"><Sparkles size={22} /></span>
          <p className="auth-kicker">VOXX SMM WORKSPACE</p>
          <h2>Built to keep your work in view.</h2>
          <p>Browse live services, review each order, and use VOXX’s existing scheduling tools where a service is eligible.</p>
          <div className="auth-aside-note"><LockKeyhole size={17} /><span>Your VOXX account is secured by the existing Supabase sign-in.</span></div>
        </div>
        <span className="auth-aside-foot">VOXX · SMM WORKSPACE</span>
      </section>)}

      <section className="auth-form-side">
        <div className="auth-mobile-brand"><a className="auth-brand" href="/" aria-label="VOXX home"><img src={showBanner ? "/brand/voxx-wordmark-light-orange.png" : "/brand/voxx-wordmark-navy-orange.png"} alt="VOXX" /></a></div>
        <div className="auth-card">
          <a className="auth-back" href={view === "login" || view === "register" ? "/" : "/login"}><ArrowLeft size={15} /> {view === "login" || view === "register" ? "Back to home" : "Back to sign in"}</a>
          <p className="auth-kicker">{text.eyebrow}</p>
          <h1>{text.title}</h1>
          <p className="auth-description">{text.description}</p>
          <form onSubmit={submit}>
            {(view === "login" || view === "register" || view === "forgot-password") && <label>Email address<input type="email" name="email" autoComplete="email" required placeholder="you@example.com" /></label>}
            {(view === "login" || view === "register" || view === "reset-password") && <label>Password<span className="auth-password"><input type={showPassword ? "text" : "password"} name="password" autoComplete={view === "login" ? "current-password" : "new-password"} minLength={view === "login" ? undefined : 10} required placeholder={view === "login" ? "Your password" : "At least 10 characters"} /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>}
            <button className="auth-submit" disabled={busy}>{busy ? "Please wait…" : text.action}</button>
          </form>
          {message && <p className={error ? "auth-message error" : "auth-message"} role={error ? "alert" : "status"}>{message}</p>}
          <nav className="auth-links" aria-label="Account options">
            {view === "login" && <><a href="/forgot-password">Forgot password?</a><span>New to VOXX? <a href="/register">Create an account</a></span></>}
            {view === "register" && <span>Already have an account? <a href="/login">Sign in</a></span>}
            {view === "forgot-password" && <span>Remember your password? <a href="/login">Sign in</a></span>}
            {view === "reset-password" && <span>After updating, <a href="/login">return to sign in</a>.</span>}
          </nav>
          <p className="auth-security"><LockKeyhole size={14} /> Secure account access</p>
        </div>
      </section>
    </main>
  );
}
