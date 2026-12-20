"use client";

import Link from "next/link";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link className="brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link>
        <div className="eyebrow" style={{marginTop:28}}>YOUR AI SALES WORKSPACE</div>
        <h1>{isSignup ? "Start with Google." : "Welcome back."}</h1>
        <p>{isSignup ? "Create your LeadHut workspace securely with your Google account. No password or lengthy form required." : "Continue securely to your private LeadHut AI workspace with Google."}</p>
        <a className="btn btn-primary" href="/api/auth/google/start" style={{display:"flex",alignItems:"center",justifyContent:"center",gap:12,textDecoration:"none",marginTop:28}}>
          <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.63 5.91c4.45-4.11 7.14-10.17 7.14-17.56Z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.89l-7.63-5.91c-2.12 1.42-4.84 2.26-8.28 2.26-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
          Continue with Google
        </a>
        <p style={{fontSize:12,marginTop:22}}>By continuing, you agree to use LeadHut AI responsibly. Your Google account is used only for sign-in.</p>
        <p style={{marginTop:22}}>{isSignup ? "Already have an account?" : "New to LeadHut AI?"} <Link href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create a free account"}</Link></p>
      </section>
    </main>
  );
}
