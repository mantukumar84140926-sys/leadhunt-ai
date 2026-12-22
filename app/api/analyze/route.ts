import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 1_000_000;
const STOP_WORDS = new Set("about after again also among been being between both could each from have into just more most other over such than that their them then there these they this through under very what when where which while with your you our are for the and www com http https home page welcome explore find right people business businesses platform platforms product products tool tools prompt prompts ready use using users user company companies solution solutions services can not get make build helps help best new real team meet case cases study studies blog news read learn discover official contact pricing docs documentation api".split(" "));

function isPrivateAddress(address: string) {
  const value = address.toLowerCase();

  if (value.includes(":")) {
    // Only globally-routable IPv6 unicast addresses are accepted. This also
    // rejects loopback, link-local, ULA, multicast, mapped IPv4 and transition
    // ranges that can otherwise be used to reach private IPv4 destinations.
    const groups = value.split("::");
    if (groups.length > 2) return true;
    const expand = (part: string) => {
      if (!part) return [];
      const tokens = part.split(":");
      const result: number[] = [];
      for (const token of tokens) {
        if (token.includes(".")) {
          const octets = token.split(".").map(Number);
          if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
          result.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
        } else {
          if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
          result.push(parseInt(token, 16));
        }
      }
      return result;
    };
    const left = expand(groups[0]);
    const right = expand(groups[1] || "");
    if (!left || !right) return true;
    const missing = 8 - left.length - right.length;
    if ((groups.length === 1 && missing !== 0) || (groups.length === 2 && missing < 1)) return true;
    const words = [...left, ...Array(Math.max(0, missing)).fill(0), ...right];
    if (words.length !== 8) return true;
    const first = words[0];
    const second = words[1];
    // 2000::/3 is global unicast. Explicitly exclude documentation,
    // protocol-assignment and 6to4 ranges within that broad allocation.
    const globalUnicast = (first & 0xe000) === 0x2000;
    const documentation = first === 0x2001 && second === 0x0db8;
    const protocolAssignments = first === 0x2001 && second <= 0x01ff;
    const sixToFour = first === 0x2002;
    return !globalUnicast || documentation || protocolAssignments || sixToFour;
  }

  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = parts;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
    (a === 203 && b === 0 && c === 113)
  );
}

async function validatePublicUrl(input: string) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP or HTTPS website URLs are supported.");
  if (url.username || url.password) throw new Error("URLs containing login credentials are not supported.");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("Custom website ports are not supported.");
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".test")) {
    throw new Error("Please enter a public website domain.");
  }
  if (isIP(hostname)) throw new Error("Please use a public domain name instead of an IP address.");
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((record) => isPrivateAddress(record.address))) throw new Error("This domain does not resolve to a permitted public address.");
  return url;
}

function decodeText(value: string) {
  return value.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/\s+/g, " ").trim();
}

function metaContent(html: string, key: string) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const name = tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1];
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (name?.toLowerCase() === key.toLowerCase() && content) return decodeText(content);
  }
  return "";
}

function classify(text: string) {
  const lower = text.toLowerCase();
  if (/(ai tools?|artificial intelligence|ai-powered|prompt librar|prompt directory|software directory|tools directory)/i.test(lower)) return "Software / Technology";
  const groups: Array<[string, string[]]> = [
    ["Software / Technology", ["software", "platform", "saas", "api", "technology", "cloud", "automation", "developer"]],
    ["Professional Services", ["consult", "agency", "services", "solutions", "professional"]],
    ["Manufacturing / Wholesale", ["manufactur", "factory", "wholesale", "supplier", "industrial"]],
    ["Education", ["course", "school", "learn", "education", "training"]],
    ["Healthcare", ["health", "clinic", "medical", "wellness", "patient"]],
    ["Food / Hospitality", ["restaurant", "food", "hotel", "cafe", "hospitality"]],
    ["E-commerce / Retail", ["shop", "store", "cart", "retail", "catalog", "online shopping"]],
  ];
  const found = groups.find(([, words]) => words.some((word) => lower.includes(word)));
  return found?.[0] || "General business";
}
function extractKeywords(text: string) {
  const counts = new Map<string, number>();
  for (const word of text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []) {
    if (STOP_WORDS.has(word) || /^\d+$/.test(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([word]) => word);
}

async function readLimited(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error("The homepage is too large to analyze (1 MB limit).");
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  try {
    if (!await getWorkspaceId(request)) return NextResponse.json({ error: "Please sign in to analyze a website." }, { status: 401 });
    const body = await request.json() as { url?: unknown };
    if (typeof body.url !== "string" || body.url.length > 2048) {
      return NextResponse.json({ error: "Please enter a valid website URL." }, { status: 400 });
    }
    let current = await validatePublicUrl(body.url.trim());
    let response: Response | null = null;
    for (let redirects = 0; redirects <= 4; redirects++) {
      response = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": "LeadHuntAIWebsiteAnalyzer/1.0 (+public homepage metadata extraction)", "Accept": "text/html,application/xhtml+xml" },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirects === 4) throw new Error("The website redirected too many times.");
        current = await validatePublicUrl(new URL(location, current).toString());
        continue;
      }
      break;
    }
    if (!response?.ok) throw new Error("The website returned an error. Check the URL and try again.");
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      throw new Error("This URL did not return a readable HTML webpage.");
    }
    const html = await readLimited(response);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeText(titleMatch[1].replace(/<[^>]+>/g, " ")) : "";
    const description = metaContent(html, "description") || metaContent(html, "og:description");
    const siteName = metaContent(html, "og:site_name") || title;
    const language = (html.match(/<html[^>]+lang=["']([^"']+)/i)?.[1] || "").slice(0, 20);
    const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((match) => decodeText(match[1].replace(/<[^>]+>/g, " "))).filter(Boolean).slice(0, 20);
    const visible = html.replace(/<(script|style|noscript|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<!--([\s\S]*?)-->/g, " ").replace(/<[^>]+>/g, " ");
    const plainText = decodeText(visible);
    if (!title && !description && !headings.length && plainText.length < 80) throw new Error("We could not find enough readable business information on this page.");
    const keywords = extractKeywords([title, description, headings.join(" ")].join(" "));
    const analysis = {
      url: current.toString(), title, description, siteName, headings, keywords,
      wordCount: plainText ? plainText.split(/\s+/).filter(Boolean).length : 0,
      language,
      category: classify([title, description, headings.join(" "), plainText.slice(0, 5000)].join(" ")),
    };
    return NextResponse.json({ ok: true, analysis });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Website analysis failed. Please try again.";
    const status = message.includes("Only HTTP") || message.includes("public") || message.includes("Custom website") || message.includes("credentials") ? 400 : message.includes("fetch failed") || message.includes("timed out") ? 502 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
