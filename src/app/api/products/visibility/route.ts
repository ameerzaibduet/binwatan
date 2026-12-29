import { NextResponse } from "next/server"
import { supabaseServer } from "@/utils/supabase/server"

export const dynamic = "force-dynamic"

export async function GET() {
  const { data, error } = await supabaseServer
    .from("product_visibility")
    .select("product_id")
    .eq("is_visible", false)

  // Before the table is installed, keep the catalog visible and return setup guidance.
  if (error) return NextResponse.json({ hiddenIds: [], setupRequired: true })
  return NextResponse.json({ hiddenIds: (data || []).map((row) => row.product_id) })
}

export async function PUT(request: Request) {
  const adminPassword = process.env.ADMIN_PASSWORD || "admin123"
  if (request.headers.get("x-admin-password") !== adminPassword) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await request.json()
  const productId = String(body?.productId || "").trim()
  if (!productId || typeof body?.isVisible !== "boolean") {
    return NextResponse.json({ error: "Invalid product visibility" }, { status: 400 })
  }

  const { error } = await supabaseServer.from("product_visibility").upsert({
    product_id: productId,
    is_visible: body.isVisible,
    updated_at: new Date().toISOString(),
  }, { onConflict: "product_id" })
  if (error) return NextResponse.json({ error: "Could not save visibility. Install the product visibility table." }, { status: 500 })
  return NextResponse.json({ success: true })
}
