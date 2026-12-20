import Link from "next/link";

const features = [
  { n: "01", title: "Understand your business", desc: "Start with your website. Turn your offer into a clear business profile you can review." },
  { n: "02", title: "Find relevant prospects", desc: "Define who you want to reach and review potential leads with transparent qualification signals." },
  { n: "03", title: "Approve every message", desc: "Get personalized drafts, edit them, and approve before anything is sent." },
];

const plans = [
  { name: "Free forever", price: "₹0", suffix: "/ month", desc: "Explore the workflow with no card required.", items: ["1 business website workflow", "20 potential prospects / month", "10 message drafts / month", "Manual approval before sending"], featured: true },
];

export default function Home() {
  return (
    <main>
      <nav className="nav wrap">
        <Link className="brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link>
        <div className="nav-links"><a href="#how-it-works">How it works</a><a href="#pricing">Pricing</a><Link className="nav-login" href="/dashboard">Open dashboard <span>↗</span></Link></div>
      </nav>

      <section className="hero wrap">
        <div className="hero-copy">
          <div className="eyebrow"><span className="pulse-dot" /> YOUR AI SALES WORKSPACE</div>
          <h1>From One Link<br /><em>to Your Next Customer.</em></h1>
          <p className="hero-sub">Share your business website. LeadHut AI turns it into a prospecting workflow, researches relevant opportunities, and prepares personal outreach for your review.</p>
          <div className="hero-actions"><Link className="btn btn-primary" href="/dashboard">Get started free <span>→</span></Link><a className="btn btn-quiet" href="#how-it-works">See how it works <span>↓</span></a></div>
          <div className="trust-line"><span>✓</span> Lifetime free plan <i /> <span>✓</span> No card required <i /> <span>✓</span> You approve every send</div>
        </div>
        <div className="hero-visual">
          <div className="visual-glow" />
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <div className="radar-card">
            <div className="radar-top"><span className="mini-label">PROSPECT RADAR</span><span className="live-pill"><b /> READY</span></div>
            <div className="radar"><div className="radar-ring r1" /><div className="radar-ring r2" /><div className="radar-ring r3" /><div className="radar-cross x" /><div className="radar-cross y" /><span className="radar-center">✦</span><span className="radar-point p1" /><span className="radar-point p2" /><span className="radar-point p3" /><span className="radar-point p4" /></div>
            <div className="radar-foot"><div><strong>20</strong><small>free prospects / month</small></div><span className="signal-bars"><i /><i /><i /><i /><i /></span></div>
          </div>
          <div className="floating-note note-top"><span className="note-icon">✳</span><div><b>AI draft prepared</b><small>Waiting for your approval</small></div><span className="note-check">✓</span></div>
          <div className="floating-note note-bottom"><span className="avatar-stack"><i>R</i><i>M</i><i>A</i></span><div><b>Your pipeline, organized</b><small>One clear place to follow up</small></div></div>
        </div>
      </section>

      <section className="metrics wrap"><div><strong>20</strong><span>free prospects monthly</span></div><div><strong>10</strong><span>AI drafts monthly</span></div><div><strong>100%</strong><span>owner-controlled sending</span></div><div><strong>₹0</strong><span>to get started, forever</span></div></section>

      <section className="section wrap" id="how-it-works">
        <div className="section-heading"><div className="eyebrow">A CLEARER WAY TO GROW</div><h2>From website to <em>next opportunity.</em></h2><p>Less guesswork. More relevant conversations. You stay in control at every step.</p></div>
        <div className="feature-grid">{features.map((f) => <article className="feature-card" key={f.n}><span className="feature-number">{f.n}</span><div className="feature-icon">{f.n === "01" ? "⌘" : f.n === "02" ? "◎" : "↗"}</div><h3>{f.title}</h3><p>{f.desc}</p></article>)}</div>
      </section>

      <section className="control-band"><div className="wrap control-inner"><div><div className="eyebrow">BUILT AROUND YOUR CONTROL</div><h2>AI does the prep.<br /><em>You make the call.</em></h2><p>Every outbound message stays in a review queue until you approve it. No surprise sends, no hidden automation.</p></div><div className="approval-preview"><div className="approval-head"><span>MESSAGE REVIEW</span><span className="review-status">NEEDS APPROVAL</span></div><div className="approval-to"><div className="company-avatar">N</div><div><b>Northstar Supply Co.</b><small>Potential wholesale prospect</small></div></div><p className="message-preview">Hi there, I came across Northstar Supply and thought our inventory platform may help your team simplify supplier discovery...</p><div className="approval-actions"><button className="btn btn-outline" type="button" disabled>Edit draft</button><button className="btn btn-approve" type="button" disabled>✓ Approve send</button></div><small className="demo-caption">Illustrative preview — no message is being sent.</small></div></div></section>

      <section className="section wrap pricing-section" id="pricing">
        <div className="section-heading"><div className="eyebrow">SIMPLE, TRANSPARENT PRICING</div><h2>Start free. <em>Grow when ready.</em></h2><p>Your free plan stays free. Upgrade only when you need more capacity.</p></div>
        <div className="pricing-grid">{plans.map((p) => <article className={p.featured ? "price-card featured" : "price-card"} key={p.name}>{p.featured && <div className="popular-tag">LIFETIME FREE</div>}<h3>{p.name}</h3><p className="plan-desc">{p.desc}</p><div className="price"><strong>{p.price}</strong><span>{p.suffix}</span></div><Link className={p.featured ? "btn btn-primary price-cta" : "btn btn-outline price-cta"} href="/dashboard">{p.featured ? "Start for free" : "Explore plan"} <span>→</span></Link><div className="plan-divider" /><ul>{p.items.map((item) => <li key={item}><span>✓</span>{item}</li>)}</ul></article>)}</div>
        <p className="pricing-note">Paid subscriptions and extra credit packs are being prepared and are not available for purchase yet. We’ll publish verified prices and included limits only after checkout, billing and usage enforcement are live. Potential prospects are not guaranteed buyers; channel availability and third-party fees may vary by integration and region.</p>
      </section>

      <footer className="footer"><div className="wrap footer-inner"><Link className="brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link><span>Thoughtful prospecting. Human-approved outreach.</span><span>© 2026 LeadHunt AI</span></div></footer>
    </main>
  );
}