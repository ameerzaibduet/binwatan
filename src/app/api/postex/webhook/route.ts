import { NextResponse } from "next/server"
import { timingSafeEqual } from "node:crypto"
import { supabaseServer } from "@/utils/supabase/server"

type TrackingUpdate = {
  trackingNumber: string
  transactionStatus: string
  orderPickupDate?: string | null
  orderDeliveryDate?: string | null
}

function collectUpdates(value: unknown, updates: TrackingUpdate[] = []): TrackingUpdate[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectUpdates(item, updates))
    return updates
  }
  if (!value || typeof value !== "object") return updates
  const item = value as Record<string, unknown>
  const trackingNumber = item.trackingNumber ?? item.tracking_number ?? item.TrackingNumber
  const transactionStatus = item.transactionStatus ?? item.transaction_status ?? item.status
  if (typeof trackingNumber === "string" && typeof transactionStatus === "string") {
    updates.push({
      trackingNumber,
      transactionStatus,
      orderPickupDate: typeof item.orderPickupDate === "string" ? item.orderPickupDate : null,
      orderDeliveryDate: typeof item.orderDeliveryDate === "string" ? item.orderDeliveryDate : null,
    })
  }
  Object.values(item).forEach((child) => {
    if (child && typeof child === "object") collectUpdates(child, updates)
  })
  return updates
}

function hasValidSecret(request: Request, expected: string) {
  const provided = request.headers.get("x-postex-webhook-secret") ?? request.headers.get("x-webhook-secret") ?? ""
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(request: Request) {
  const secret = process.env.POSTEX_WEBHOOK_SECRET
  if (!secret) {
    return NextResponse.json({ error: "PostEx webhook secret is not configured" }, { status: 503 })
  }
  if (!hasValidSecret(request, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return NextResponse.json({ error: "Expected a JSON payload" }, { status: 400 })
  }

  const updates = [...new Map(collectUpdates(payload).map((update) => [update.trackingNumber, update])).values()]
  if (updates.length === 0) {
    return NextResponse.json({ error: "No tracking updates found" }, { status: 400 })
  }

  let updated = 0
  const missing: string[] = []
  for (const update of updates) {
    let matched = false
    for (const table of ["orders", "manual_orders"] as const) {
      const values: Record<string, unknown> = {
        transaction_status: update.transactionStatus,
        tracking_response: payload,
        last_synced_at: new Date().toISOString(),
      }
      if (update.orderPickupDate) values.pickup_date = update.orderPickupDate
      if (update.orderDeliveryDate) values.delivery_date = update.orderDeliveryDate
      const { data, error } = await supabaseServer.from(table).update(values)
        .eq("tracking_number", update.trackingNumber).select("id")
      if (error) throw error
      if (data?.length) matched = true
    }
    if (matched) updated++
    else missing.push(update.trackingNumber)
  }

  return NextResponse.json({ success: true, received: updates.length, updated, unmatched: missing })
}
