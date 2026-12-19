import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }) };
  if (!process.env.DATABASE_URL) return { response: NextResponse.json({ error: "Cloud storage is not configured." }, { status: 503 }) };
  try {
    const workspaceId = await getWorkspaceId(request);
    if (!workspaceId) return { response: NextResponse.json({ error: "Workspace session is invalid or expired." }, { status: 401 }) };
    return { workspaceId };
  } catch {
    return { response: NextResponse.json({ error: "Workspace authorization failed." }, { status: 503 }) };
  }
}

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function serialize(row: Record<string, unknown>) {
  return {
    business: row.business,
    offer: row.offer,
    idealCustomer: row.ideal_customer,
    proof: row.proof,
    priceFrom: row.price_from,
    discountLimit: String(row.discount_limit ?? 0),
    mode: row.mode,
    updatedAt: row.updated_at,
  };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const rows = await sql`select business, offer, ideal_customer, proof, price_from, discount_limit, mode, updated_at from workspace_sales_profiles where workspace_id = ${auth.workspaceId} limit 1`;
    return NextResponse.json({ ok: true, profile: rows.length ? serialize(rows[0] as Record<string, unknown>) : null });
  } catch {
    return NextResponse.json({ error: "Could not load the sales profile." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const discountRaw = Number(body.discountLimit ?? 0);
    if (!Number.isInteger(discountRaw) || discountRaw < 0 || discountRaw > 100) {
      return NextResponse.json({ error: "Maximum discount must be a whole number from 0 to 100." }, { status: 400 });
    }
    const mode = ["Approval", "Assisted", "Autopilot"].includes(String(body.mode)) ? String(body.mode) : "Approval";
    const values = {
      business: clean(body.business, 120),
      offer: clean(body.offer, 2000),
      idealCustomer: clean(body.idealCustomer, 1200),
      proof: clean(body.proof, 1200),
      priceFrom: clean(body.priceFrom, 30),
      discountLimit: discountRaw,
      mode,
    };
    const sql = getSql();
    const rows = await sql`insert into workspace_sales_profiles (workspace_id, business, offer, ideal_customer, proof, price_from, discount_limit, mode, updated_at)
      values (${auth.workspaceId}, ${values.business}, ${values.offer}, ${values.idealCustomer}, ${values.proof}, ${values.priceFrom}, ${values.discountLimit}, ${values.mode}, now())
      on conflict (workspace_id) do update set business=excluded.business, offer=excluded.offer, ideal_customer=excluded.ideal_customer, proof=excluded.proof, price_from=excluded.price_from, discount_limit=excluded.discount_limit, mode=excluded.mode, updated_at=now()
      returning business, offer, ideal_customer, proof, price_from, discount_limit, mode, updated_at`;
    return NextResponse.json({ ok: true, profile: serialize(rows[0] as Record<string, unknown>) });
  } catch {
    return NextResponse.json({ error: "Could not save the sales profile." }, { status: 503 });
  }
}
