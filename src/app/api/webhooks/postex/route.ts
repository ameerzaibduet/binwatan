// app/api/webhooks/postex/route.ts
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import postgres from "postgres";

export const runtime = "nodejs";

// prepare: false is required by Supabase's transaction pooler
const sql = postgres(process.env.DATABASE_URL!, {
  ssl: "require",
  prepare: false,
  max: 1,
});

let tableReady: Promise<void> | null = null;

// Creates the log table on first use (once per server instance)
function ensureTable() {
  tableReady ??= (async () => {
    await sql`
      create table if not exists public.postex_webhook_logs (
        id bigint generated always as identity primary key,
        payload jsonb not null,
        received_at timestamptz not null default now()
      )
    `;
    // No public access through the Supabase API
    await sql`alter table public.postex_webhook_logs enable row level security`;
  })().catch((err) => {
    tableReady = null; // try again on the next request
    throw err;
  });
  return tableReady;
}

function isAuthorized(received: string | null) {
  const expected = process.env.POSTEX_WEBHOOK_SECRET;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!isAuthorized(req.headers.get("x-postex-secret"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Keep the body exactly as PostEx sends it until its format is known
  const raw = await req.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = { raw };
  }

  try {
    await ensureTable();
    await sql`
      insert into public.postex_webhook_logs (payload)
      values (${sql.json(payload)})
    `;
  } catch (err) {
    console.error("PostEx webhook database error:", err);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}