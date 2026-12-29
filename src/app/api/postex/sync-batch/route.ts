import { NextResponse } from "next/server"
import axios from "axios"
import { shouldSyncOrder } from "@/lib/courier/sync-filters"
import { POSTEX_ACCOUNTS } from "@/lib/postexAccounts"
import { supabaseServer } from "@/utils/supabase/server"

const BATCH_SIZE = 50

type Candidate = {
  table: "orders" | "manual_orders"
  id: string
  tracking_number: string
  created_at: string
  delivery_date: string | null
  transaction_status: string | null
  last_synced_at: string | null
  courier_provider: string | null
  postex_account?: string | null
}

export async function POST() {
  try {
    const cutoff = new Date()
    cutoff.setMonth(cutoff.getMonth() - 2)
    const staleBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const select = "id,tracking_number,created_at,delivery_date,transaction_status,last_synced_at,courier_provider"
    const [webResult, manualResult] = await Promise.all([
      supabaseServer.from("orders").select(select).not("tracking_number", "is", null)
        .gte("created_at", cutoff.toISOString())
        .or(`last_synced_at.is.null,last_synced_at.lt.${staleBefore}`)
        .order("last_synced_at", { ascending: true, nullsFirst: true }).limit(BATCH_SIZE),
      supabaseServer.from("manual_orders").select(`${select},postex_account`).not("tracking_number", "is", null)
        .gte("created_at", cutoff.toISOString())
        .or(`last_synced_at.is.null,last_synced_at.lt.${staleBefore}`)
        .order("last_synced_at", { ascending: true, nullsFirst: true }).limit(BATCH_SIZE),
    ])
    if (webResult.error) throw webResult.error
    if (manualResult.error) throw manualResult.error

    const candidates: Candidate[] = [
      ...((webResult.data || []) as Omit<Candidate, "table">[]).map((row) => ({ ...row, table: "orders" as const })),
      ...((manualResult.data || []) as Omit<Candidate, "table">[]).map((row) => ({ ...row, table: "manual_orders" as const })),
    ].filter((row) => row.courier_provider !== "nextstep" && shouldSyncOrder(row))
      .sort((a, b) => (a.last_synced_at || "").localeCompare(b.last_synced_at || ""))
      .slice(0, BATCH_SIZE)

    if (!candidates.length) {
      return NextResponse.json({ success: true, selected: 0, synced: 0, message: "No eligible stale PostEx parcels found in the last 2 months." })
    }

    const groups = new Map<string, Candidate[]>()
    for (const candidate of candidates) {
      const account = candidate.table === "manual_orders" ? candidate.postex_account || "Khan Zaib" : "Website default"
      const key = `${candidate.table}:${account}`
      groups.set(key, [...(groups.get(key) || []), candidate])
    }

    let synced = 0
    const failures: string[] = []
    for (const [key, rows] of groups) {
      const [table, account] = key.split(":") as [Candidate["table"], string]
      const token = table === "orders" ? process.env.POSTEX_API_TOKEN : POSTEX_ACCOUNTS[account]
      if (!token) {
        failures.push(`Missing PostEx token for ${account}`)
        continue
      }
      try {
        const response = await axios.get("https://api.postex.pk/services/integration/api/order/v1/track-bulk-order", {
          headers: { token },
          params: { TrackingNumbers: rows.map((row) => row.tracking_number).join(",") },
          timeout: 30000,
        })
        if (String(response.data?.statusCode) !== "200") {
          failures.push(`${account}: ${response.data?.statusMessage || "PostEx tracking request failed"}`)
          continue
        }
        for (const item of response.data?.dist || []) {
          const tracking = item?.trackingResponse
          if (!tracking?.trackingNumber) continue
          const { error } = await supabaseServer.from(table).update({
            transaction_status: tracking.transactionStatus || null,
            pickup_date: tracking.orderPickupDate || null,
            delivery_date: tracking.orderDeliveryDate || null,
            tracking_response: tracking,
            last_synced_at: new Date().toISOString(),
          }).eq("tracking_number", tracking.trackingNumber)
          if (error) failures.push(`${tracking.trackingNumber}: could not save PostEx status`)
          else synced++
        }
      } catch (error) {
        const message = axios.isAxiosError(error)
          ? String(error.response?.data?.statusMessage || error.message)
          : error instanceof Error ? error.message : "PostEx request failed"
        failures.push(`${account}: ${message}`)
      }
    }

    return NextResponse.json({ success: failures.length === 0, selected: candidates.length, synced, failures })
  } catch (error) {
    console.error("PostEx batch sync failed:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "PostEx sync failed" }, { status: 500 })
  }
}
