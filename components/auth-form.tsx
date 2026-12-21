"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { useState } from "react";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [busy, setBusy] = useState(false);
  const isSignup = mode === "signup";

  async function continueWithGoogle() {
    if (busy) return;
    setBusy(true);
    await signIn("google", { callbackUrl: "/dashboard" });
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link className="brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link>
        <div className="eyebrow" style={{marginTop:28}}>YOUR AI SALES WORKSPACE</div>
        <h1>{isSignup ? "Create your workspace." : "Welcome back."}</h1>
        <p>{isSignup ? "Continue with your Google account. Your private LeadHut workspace will be ready in seconds." : "Choose your Google account to continue to your private LeadHut workspace."}</p>
        <button className="btn btn-primary" type="button" onClick={continueWithGoogle} disabled={busy}>
          <span aria-hidden="true">G</span> {busy ? "Connecting to Google..." : "Continue with Google"}
        </button>
        <p style={{fontSize:12,marginTop:18}}>Google securely verifies your account. LeadHut never asks for or stores your Gmail password.</p>
        <p style={{marginTop:22}}>By continuing, you agree to use LeadHut responsibly and comply with its terms.</p>
      </section>
    </main>
  );
}
