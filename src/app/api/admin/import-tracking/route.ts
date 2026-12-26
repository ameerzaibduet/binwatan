import { NextResponse } from "next/server"
import { supabaseServer } from "@/utils/supabase/server"

type ImportRow = {
  tracking_number: string
  customer_name?: string
  customer_phone?: string
  city_name?: string
  delivery_address?: string
  reference_id?: string
  transaction_status?: string
  pickup_date?: string | null
  delivery_date?: string | null
  invoice_payment?: number
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (!Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 500) {
      return NextResponse.json({ error: "Upload between 1 and 500 tracking rows." }, { status: 400 })
    }

    const normalized: ImportRow[] = []
    const invalidRows: number[] = []
    body.rows.forEach((row: Record<string, unknown>, index: number) => {
      const trackingNumber = String(row?.tracking_number || "").trim()
      if (!trackingNumber) {
        invalidRows.push(index + 2)
        return
      }
      normalized.push({
        tracking_number: trackingNumber,
        customer_name: String(row.customer_name || "").trim(),
        customer_phone: String(row.customer_phone || "").trim(),
        city_name: String(row.city_name || "").trim(),
        delivery_address: String(row.delivery_address || "").trim(),
        reference_id: String(row.reference_id || "").trim(),
        transaction_status: String(row.transaction_status || "").trim(),
        pickup_date: row.pickup_date ? String(row.pickup_date) : null,
        delivery_date: row.delivery_date ? String(row.delivery_date) : null,
        invoice_payment: Number(row.invoice_payment || 0),
      })
    })
    if (invalidRows.length) {
      return NextResponse.json({ error: `Missing tracking number on CSV row(s): ${invalidRows.join(", ")}` }, { status: 400 })
    }

    const unique = [...new Map(normalized.map((row) => [row.tracking_number, row])).values()]
    const numbers = unique.map((row) => row.tracking_number)
    const [webResult, manualResult] = await Promise.all([
      supabaseServer.from("orders").select("tracking_number").in("tracking_number", numbers),
      supabaseServer.from("manual_orders").select("tracking_number").in("tracking_number", numbers),
    ])
    if (webResult.error) throw webResult.error
    if (manualResult.error) throw manualResult.error
    const existing = new Set([
      ...(webResult.data || []).map((row) => row.tracking_number),
      ...(manualResult.data || []).map((row) => row.tracking_number),
    ])
    const duplicates = unique.filter((row) => existing.has(row.tracking_number)).map((row) => row.tracking_number)
    const toInsert = unique.filter((row) => !existing.has(row.tracking_number))

    if (toInsert.length) {
      const payload = toInsert.map((row) => ({
        postex_account: null,
        reference_id: row.reference_id || null,
        order_ref_number: row.reference_id || null,
        customer_name: row.customer_name || "WhatsApp order",
        customer_phone: row.customer_phone || "",
        delivery_address: row.delivery_address || "",
        city_name: row.city_name || "",
        invoice_payment: Number.isFinite(row.invoice_payment) ? row.invoice_payment : 0,
        items: 1,
        weight: 1,
        order_detail: "Imported existing WhatsApp order; parcel not rebooked",
        transaction_notes: "Imported existing shipment",
        tracking_number: row.tracking_number,
        dispatched: true,
        raw_response: null,
        transaction_status: row.transaction_status || null,
        pickup_date: row.pickup_date,
        delivery_date: row.delivery_date,
        tracking_response: null,
        courier_provider: "postex",
      }))
      const { error } = await supabaseServer.from("manual_orders").insert(payload)
      if (error) throw error
    }

    return NextResponse.json({ imported: toInsert.length, duplicates, duplicateRowsInFile: normalized.length - unique.length })
  } catch (error) {
    console.error("Tracking CSV import failed:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Import failed" }, { status: 500 })
  }
}
