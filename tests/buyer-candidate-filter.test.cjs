/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { qualifyBuyerCandidate, dedupeBuyerCandidates } = require("../lib/buyer-candidate-filter");

const base = {
  url: "https://northstar-digital.com/",
  title: "Northstar Digital",
  snippet: "Northstar acquires online businesses and operates a portfolio of website assets.",
  saleType: "website",
  sourceHost: "myproject.example",
  sourceBrandCore: "myproject",
};

test("accepts an acquisition company with both buyer and asset-category evidence", () => {
  const result = qualifyBuyerCandidate(base);
  assert.ok(result);
  assert.equal(result.evidence.acquisition, true);
  assert.equal(result.evidence.category, true);
  assert.equal(result.website, "https://northstar-digital.com");
});

test("accepts an operating group with relevant category fit", () => {
  const result = qualifyBuyerCandidate({
    ...base,
    title: "Digital Asset Partners",
    snippet: "A digital asset investor and website portfolio operator.",
  });
  assert.ok(result);
  assert.equal(result.evidence.operator, true);
});

test("rejects editorial guides, listicles and comparison articles", () => {
  assert.equal(qualifyBuyerCandidate({ ...base, title: "Ultimate Guide to Buying Websites" }), null);
  assert.equal(qualifyBuyerCandidate({ ...base, title: "Website Investors vs. Brokers" }), null);
  assert.equal(qualifyBuyerCandidate({ ...base, snippet: "Read our guide to the top 10 website investors." }), null);
});

test("rejects directory, marketplace and listing URL paths", () => {
  for (const path of ["/directory/acquirers", "/marketplace", "/listings/123", "/blog/acquisition-news"]) {
    assert.equal(qualifyBuyerCandidate({ ...base, url: "https://northstar-digital.com" + path }), null);
  }
});

test("rejects known marketplaces, freelancer platforms and directories", () => {
  for (const host of ["flippa.com", "toolify.ai", "upwork.com", "trustmrr.com"]) {
    assert.equal(qualifyBuyerCandidate({ ...base, url: "https://" + host + "/" }), null);
  }
});

test("rejects a normal vendor or competitor without acquisition evidence", () => {
  assert.equal(qualifyBuyerCandidate({
    ...base,
    title: "Website Design Agency",
    snippet: "We build websites and online businesses for clients.",
  }), null);
});

test("rejects the source company's root domain and subdomains", () => {
  assert.equal(qualifyBuyerCandidate({ ...base, url: "https://myproject.example/" }), null);
  assert.equal(qualifyBuyerCandidate({ ...base, url: "https://sales.myproject.example/" }), null);
});

test("rejects unsafe schemes, malformed URLs and file downloads", () => {
  assert.equal(qualifyBuyerCandidate({ ...base, url: "javascript:alert(1)" }), null);
  assert.equal(qualifyBuyerCandidate({ ...base, url: "https://northstar-digital.com/deck.pdf" }), null);
  assert.equal(qualifyBuyerCandidate({ ...base, url: "not a URL" }), null);
});

test("uses the selected sale category rather than generic industry similarity", () => {
  assert.equal(qualifyBuyerCandidate({
    ...base,
    saleType: "domain",
    title: "SaaS Acquisition Group",
    snippet: "We acquire software products and SaaS companies.",
  }), null);
});

test("deduplicates candidates by normalized company host and keeps the first result", () => {
  const candidates = [
    { company: "Northstar", website: "https://northstar-digital.com" },
    { company: "Northstar duplicate", website: "https://www.northstar-digital.com/about" },
    { company: "Another buyer", website: "https://another-buyer.com" },
  ];
  const result = dedupeBuyerCandidates(candidates);
  assert.deepEqual(result.map(item => item.company), ["Northstar", "Another buyer"]);
});
