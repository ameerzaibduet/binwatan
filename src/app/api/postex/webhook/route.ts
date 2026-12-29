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
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try { collectUpdates(JSON.parse(trimmed), updates) } catch { /* Ignore non-JSON string fields. */ }
    }
    return updates
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectUpdates(item, updates))
    return updates
  }
  if (!value || typeof value !== "object") return updates
  const item = value as Record<string, unknown>
  const trackingNumber = item.trackingNumber ?? item.tracking_number ?? item.TrackingNumber ?? item.trackingNo ?? item.tracking_no ?? item.waybillNumber ?? item.consignmentNumber
  const transactionStatus = item.transactionStatus ?? item.transaction_status ?? item.orderStatus ?? item.order_status ?? item.trackingStatus ?? item.currentStatus ?? item.status
  if ((typeof trackingNumber === "string" || typeof trackingNumber === "number") && typeof transactionStatus === "string") {
    updates.push({
      trackingNumber: String(trackingNumber).trim(),
      transactionStatus,
      orderPickupDate: typeof (item.orderPickupDate ?? item.pickupDate ?? item.pickup_date) === "string" ? String(item.orderPickupDate ?? item.pickupDate ?? item.pickup_date) : null,
      orderDeliveryDate: typeof (item.orderDeliveryDate ?? item.deliveryDate ?? item.delivery_date) === "string" ? String(item.orderDeliveryDate ?? item.deliveryDate ?? item.delivery_date) : null,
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
    const contentType = request.headers.get("content-type") || ""
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData()
      const form: Record<string, unknown> = Object.fromEntries(formData.entries())
      for (const [key, value] of Object.entries(form)) {
        if (typeof value !== "string") continue
        const trimmed = value.trim()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try { form[key] = JSON.parse(trimmed) } catch { /* Keep the original form value. */ }
        }
      }
      payload = form
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const rawBody = await request.text()
      const params = new URLSearchParams(rawBody)
      const form: Record<string, unknown> = Object.fromEntries(params.entries())
      for (const [key, value] of Object.entries(form)) {
        const trimmed = String(value).trim()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try { form[key] = JSON.parse(trimmed) } catch { /* Keep the original form value. */ }
        }
      }
      payload = form
    } else payload = JSON.parse(await request.text())
  } catch {
    return NextResponse.json({ error: "Expected a JSON payload" }, { status: 400 })
  }

  const updates = [...new Map(collectUpdates(payload).map((update) => [update.trackingNumber, update])).values()]
  if (updates.length === 0) {
    const topLevelKeys = payload && typeof payload === "object" ? Object.keys(payload).slice(0, 30) : []
    console.warn("PostEx webhook received an unrecognized payload", { contentType: request.headers.get("content-type"), topLevelKeys })
    return NextResponse.json({ error: "No tracking updates found" }, { status: 400 })
  }

  let updated = 0
  const missing: string[] = []
  try {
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
  } catch (error) {
    console.error("PostEx webhook database update failed", error)
    return NextResponse.json({ error: "Could not save tracking update" }, { status: 500 })
  }

  console.info("PostEx webhook processed", { received: updates.length, updated, unmatchedCount: missing.length })
  return NextResponse.json({ success: true, received: updates.length, updated, unmatched: missing })
}
