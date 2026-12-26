import { NextResponse } from "next/server"
import { supabaseServer } from "@/utils/supabase/server"

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const refs = [...new Set((Array.isArray(body?.references) ? body.references : [])
      .map((value: unknown) => String(value || "").trim()).filter(Boolean))]
    if (refs.length > 500) return NextResponse.json({ error: "Check up to 500 references at a time." }, { status: 400 })
    if (!refs.length) return NextResponse.json({ existing: [] })

    const [byReference, byOrderRef] = await Promise.all([
      supabaseServer.from("manual_orders").select("reference_id,tracking_number").in("reference_id", refs),
      supabaseServer.from("manual_orders").select("order_ref_number,tracking_number").in("order_ref_number", refs),
    ])
    if (byReference.error) throw byReference.error
    if (byOrderRef.error) throw byOrderRef.error
    const existing = new Map<string, string | null>()
    for (const row of byReference.data || []) if (row.reference_id) existing.set(row.reference_id, row.tracking_number)
    for (const row of byOrderRef.data || []) if (row.order_ref_number) existing.set(row.order_ref_number, row.tracking_number)
    return NextResponse.json({ existing: [...existing].map(([reference, trackingNumber]) => ({ reference, trackingNumber })) })
  } catch (error) {
    console.error("Manual booking preflight failed:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not check existing orders" }, { status: 500 })
  }
}
