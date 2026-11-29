import { useState, useEffect, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { Security } from "./Security";
import { db } from "./catalogue";

export function useAccount() {
  const [session, setSession] = useState<Session | null>(null),
    [adminId, setAdminId] = useState(""),
<<<<<<< HEAD
    [accountRole, setAccountRole] = useState(""),
    [ready, setReady] = useState(!db),
    [roleReady, setRoleReady] = useState(!db);
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((_event, next) =>
      {
        setSession(next);
        setReady(true);
      },
    );
    db.auth.getSession().then(({ data: result }) => {
      setSession(result.session);
      setReady(true);
    });
=======
    [accountRole, setAccountRole] = useState("");
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((_event, next) =>
      setSession(next),
    );
>>>>>>> origin/main
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let active = true;
    setAdminId("");
    setAccountRole("");
<<<<<<< HEAD
    setRoleReady(!session || !db);
    if (session && db)
      void Promise.resolve(db.rpc("voxx_role")).then(({ data }) => {
=======
    if (session && db)
      db.rpc("voxx_role").then(({ data }) => {
>>>>>>> origin/main
        if (active) {
          setAccountRole(data ?? "");
          if (["super_admin", "admin"].includes(data))
            setAdminId(session.user.id);
        }
<<<<<<< HEAD
      }).finally(() => { if (active) setRoleReady(true); });
=======
      });
>>>>>>> origin/main
    return () => {
      active = false;
    };
  }, [session]);
<<<<<<< HEAD
  return { session, accountRole, isAdmin: !!session && adminId === session.user.id, ready, roleReady };
=======
  return {
    session,
    accountRole,
    isAdmin: !!session && adminId === session.user.id,
  };
>>>>>>> origin/main
}

export function Account({ session }: { session: Session | null }) {
  const [signup, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db) return;
    const values = new FormData(e.currentTarget);
    const credentials = {
      email: String(values.get("email")).trim(),
      password: String(values.get("password")),
    };
    setBusy(true);
    setMessage("");
    try {
      const { error } = signup
        ? await db.auth.signUp(credentials)
        : await db.auth.signInWithPassword(credentials);
      setMessage(
        error
          ? error.message
          : signup
            ? "Check your email if confirmation is required."
            : "Signed in.",
      );
    } catch {
      setMessage("Connection failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel form-panel catalog">
      <h3>
        {session
          ? "Your account"
          : signup
            ? "Create an account"
            : "Sign in to VOXX"}
      </h3>
      {session ? (
        <>
          <p>{session.user.email}</p>
          <button
            onClick={async () => {
              const result = await db!.auth.signOut();
<<<<<<< HEAD
              if (result.error) setMessage(result.error.message);
              else location.assign("/login");
=======
              setMessage(result.error ? result.error.message : "Signed out.");
>>>>>>> origin/main
            }}
          >
            Sign out
          </button>
        </>
      ) : db ? (
        <form onSubmit={submit}>
          <label>
            Email
            <input required name="email" type="email" autoComplete="email" />
          </label>
          <label>
            Password
            <input
              required
              name="password"
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
            />
          </label>
          <button disabled={busy}>
            {signup ? "Create account" : "Sign in"}
          </button>{" "}
          <button
            type="button"
            onClick={() => {
              toggle(!signup);
              setMessage("");
            }}
          >
            {signup ? "Use existing account" : "Register"}
          </button>
        </form>
      ) : (
        <p>
          Account access opens when this deployment is connected to Supabase.
        </p>
      )}
      <p role="status">{message}</p>
      <Security key={session?.user.id} signedIn={!!session} />
    </section>
  );
}
