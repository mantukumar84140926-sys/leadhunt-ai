const excludedBuyerHosts = /(^|\.)(linkedin|facebook|instagram|youtube|tiktok|wikipedia|google|tavily|apis|crunchbase|producthunt|g2|capterra|trustpilot|medium|substack|futurepedia|theresanaiforthat|toolify|aitoptools|altern|flippa|acquire|microns|empireflippers|motioninvest|freelancer|upwork|fiverr|trustmrr|acquiry|aventis-advisors|cbinsights|buy-startups|buysellstartups|rejigg|foundersold)(\.|$)/i;
const editorialPath = /\/(blog|blogs|news|press|resources|resource|guides?|articles?|insights?|stories|updates|events|webinars?|podcasts?|directory|directories|marketplace|listings?)(\/|$)/i;
const editorialTitle = /\b(how to|what is|what are|guide|complete guide|ultimate guide|top \d+|best \d+|alternatives?|risks? of|for sale|businesses for sale|directory|list of|checklist|explained|overview|definition|vs\.?|comparison|buyers:|active buyers|acquisition of a business|startup acquisition:)\b/i;
const editorialSnippet = /\b(read our guide|complete guide|in this article|this article|blog post|editorial|listicle|top \d+|best \d+|directory of|marketplace for|browse listings|businesses for sale)\b/i;
const acquisitionSignal = /\b(acqui(?:re|res|red|ring|sition|sitions)|business acquisitions|mergers?\s*(?:and|&)\s*acquisitions|m\s*&\s*a|portfolio companies|add[- ]on acquisitions|roll[- ]up|holding compan(?:y|ies)|search fund|buy[- ]and[- ]build|investment thesis|invests in businesses)\b/i;
const operatorSignal = /\b(venture studio|startup studio|product studio|software studio|digital holding|business holding|portfolio operator|website investor|digital asset investor|domain investor|domain portfolio|software group|technology group)\b/i;
const categorySignals = {
  repository: /\b(software|saas|developer tools?|codebase|source code|intellectual property|product studio|engineering)\b/i,
  website: /\b(website|digital asset|content site|online business|publisher|web property|portfolio)\b/i,
  domain: /\b(domain|brandable name|premium name|domain portfolio|naming)\b/i,
  full_business: /\b(software|saas|internet business|digital business|online business|technology|portfolio|brand)\b/i,
};

function buyerEvidence(text, saleType) {
  const value = String(text || "").toLowerCase();
  const acquisition = acquisitionSignal.test(value);
  const operator = operatorSignal.test(value);
  const category = (categorySignals[saleType] || categorySignals.full_business).test(value);
  return {
    acquisition,
    operator,
    category,
    evidenceScore: Math.min(100, (acquisition ? 55 : 0) + (operator ? 30 : 0) + (category ? 25 : 0)),
  };
}

function qualifyBuyerCandidate(input) {
  try {
    const url = new URL(input.url);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const sourceHost = String(input.sourceHost || "").toLowerCase().replace(/^www\./, "");
    const sourceBrandCore = String(input.sourceBrandCore || "").toLowerCase();
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !host.includes(".")) return null;
    if (host === sourceHost || host.endsWith("." + sourceHost)) return null;
    if (sourceBrandCore && host.split(".").slice(0, -1).some(label => label === sourceBrandCore)) return null;
    if (excludedBuyerHosts.test(host) || editorialPath.test(url.pathname)) return null;
    if (/\.(pdf|docx?|xlsx?|pptx?|zip|png|jpe?g|gif|svg|mp4)$/i.test(url.pathname)) return null;
    const title = String(input.title || "").replace(/\s+[|–-]\s+.*$/, "").trim().slice(0, 140);
    const snippet = String(input.snippet || "").slice(0, 1200);
    if (title.length < 3 || editorialTitle.test(title) || editorialSnippet.test(snippet)) return null;
    if (/^(home|homepage|about( us)?|contact( us)?|meet the team|our team|team|use cases?|case studies|pricing|docs?|documentation|api|blog|news|careers|solutions?)$/i.test(title)) return null;
    if (sourceBrandCore && title.toLowerCase().includes(sourceBrandCore)) return null;
    const evidence = buyerEvidence([title, host, snippet].join(" "), input.saleType || "full_business");
    if (!evidence.category || (!evidence.acquisition && !evidence.operator)) return null;
    return { title, host, evidence, url: url.toString(), website: url.origin, snippet };
  } catch {
    return null;
  }
}

function dedupeBuyerCandidates(candidates) {
  const seen = new Set();
  return candidates.filter(candidate => {
    try {
      const host = new URL(candidate.website).hostname.toLowerCase().replace(/^www\\./, "");
      if (seen.has(host)) return false;
      seen.add(host);
      return true;
    } catch {
      return false;
    }
  });
}

module.exports = { qualifyBuyerCandidate, dedupeBuyerCandidates };
