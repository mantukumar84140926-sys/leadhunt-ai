"use client";

import Link from "next/link";
import { useState } from "react";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [confirm,setConfirm] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (isSignup && password !== confirm) { setError("Your passwords do not match."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/" + mode, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Please try again.");
      window.location.assign("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link className="brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link>
        <div className="eyebrow" style={{marginTop:28}}>YOUR AI SALES WORKSPACE</div>
        <h1>{isSignup ? "Create your workspace." : "Welcome back."}</h1>
        <p>{isSignup ? "One account. One private workspace. Start with your business link and let LeadHut handle the research." : "Sign in to continue to your private LeadHut AI workspace."}</p>
        <form onSubmit={submit}>
          <label htmlFor="auth-email">Email address</label>
          <input id="auth-email" type="email" autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@company.com" required maxLength={254}/>
          <label htmlFor="auth-password">Password</label>
          <input id="auth-password" type="password" autoComplete={isSignup ? "new-password" : "current-password"} value={password} onChange={event=>setPassword(event.target.value)} placeholder={isSignup ? "At least 10 characters" : "Your password"} required minLength={isSignup ? 10 : 1} maxLength={128}/>
          {isSignup && <><label htmlFor="auth-confirm">Confirm password</label><input id="auth-confirm" type="password" autoComplete="new-password" value={confirm} onChange={event=>setConfirm(event.target.value)} placeholder="Enter password again" required minLength={10} maxLength={128}/></>}
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Please wait..." : isSignup ? "Create free account →" : "Sign in →"}</button>
        </form>
        <p style={{marginTop:22}}>{isSignup ? "Already have an account?" : "New to LeadHut AI?"} <Link href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create a free account"}</Link></p>
        <p style={{fontSize:11,marginTop:16}}>Your session is protected with a secure, HttpOnly cookie. Never share your password.</p>
      </section>
    </main>
  );
}
