import { NextResponse } from "next/server"
import axios from "axios"
import { chunkArray } from "@/lib/courier/chunk"
import { shouldSyncOrder } from "@/lib/courier/sync-filters"
import { getWebsitePostExAccount } from "@/lib/courier/postex-account"
import { POSTEX_ACCOUNTS } from "@/lib/postexAccounts"
import { supabaseServer } from "@/utils/supabase/server"

const PAGE_SIZE = 1000
const POSTEX_BULK_SIZE = 50
const REQUEST_CONCURRENCY = 4
const UPDATE_CONCURRENCY = 10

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
  order_status?: string | null
  items?: unknown
}

async function runPool<T>(items: T[], concurrency: number, action: (item: T) => Promise<void>) {
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]
      await action(item)
    }
  }))
}

export async function POST() {
  try {
    const select = "id,tracking_number,created_at,delivery_date,transaction_status,last_synced_at,courier_provider"
    const websiteOrders: Candidate[] = []
    const manualOrders: Candidate[] = []

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabaseServer.from("orders")
        .select(`${select},order_status,items`)
        .not("tracking_number", "is", null)
        .or("order_status.is.null,order_status.not.ilike.cancelled")
        .or("order_status.is.null,order_status.not.ilike.canceled")
        .or("transaction_status.is.null,transaction_status.not.ilike.%deliver%")
        .or("transaction_status.is.null,transaction_status.not.ilike.%return%")
        .or("transaction_status.is.null,transaction_status.not.ilike.%cancel%")
        .order("created_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)
      if (error) throw error
      websiteOrders.push(...((data || []) as unknown as Candidate[]).map((row) => ({ ...row, table: "orders" as const })))
      if (!data || data.length < PAGE_SIZE) break
    }

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabaseServer.from("manual_orders")
        .select(`${select},postex_account`)
        .not("tracking_number", "is", null)
        .or("transaction_status.is.null,transaction_status.not.ilike.%deliver%")
        .or("transaction_status.is.null,transaction_status.not.ilike.%return%")
        .or("transaction_status.is.null,transaction_status.not.ilike.%cancel%")
        .order("created_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)
      if (error) throw error
      manualOrders.push(...((data || []) as unknown as Candidate[]).map((row) => ({ ...row, table: "manual_orders" as const })))
      if (!data || data.length < PAGE_SIZE) break
    }

    const candidates = [...websiteOrders, ...manualOrders].filter((row) =>
      row.courier_provider !== "nextstep" && shouldSyncOrder(row, { ignoreAge: true })
    )

    if (!candidates.length) {
      return NextResponse.json({ success: true, selected: 0, synced: 0, requests: 0, message: "No eligible PostEx parcels found. Delivered, returned, canceled, and NextStep orders are excluded." })
    }

    const grouped = new Map<string, { table: Candidate["table"]; account: string; rows: Candidate[] }>()
    for (const candidate of candidates) {
      const account = candidate.table === "manual_orders"
        ? candidate.postex_account || "Khan Zaib"
        : getWebsitePostExAccount(candidate.items)
      const key = `${candidate.table}:${account}`
      const group = grouped.get(key) || { table: candidate.table, account, rows: [] }
      group.rows.push(candidate)
      grouped.set(key, group)
    }

    const requestJobs: Array<{ table: Candidate["table"]; account: string; token: string; rows: Candidate[] }> = []
    const failures: string[] = []
    for (const group of grouped.values()) {
      const token = group.table === "orders" && group.account === "Website default"
        ? process.env.POSTEX_API_TOKEN
        : POSTEX_ACCOUNTS[group.account]
      if (!token) {
        failures.push(`Missing PostEx token for ${group.account}`)
        continue
      }
      for (const rows of chunkArray(group.rows, POSTEX_BULK_SIZE)) {
        requestJobs.push({ table: group.table, account: group.account, token, rows })
      }
    }

    const updates: Array<{ table: Candidate["table"]; id: string; tracking: Record<string, unknown> }> = []
    await runPool(requestJobs, REQUEST_CONCURRENCY, async (job) => {
      try {
        const response = await axios.get("https://api.postex.pk/services/integration/api/order/v1/track-bulk-order", {
          headers: { token: job.token },
          params: { TrackingNumbers: job.rows.map((row) => row.tracking_number).join(",") },
          timeout: 30000,
        })
        if (String(response.data?.statusCode) !== "200") {
          failures.push(`${job.account}: ${response.data?.statusMessage || "PostEx tracking request failed"}`)
          return
        }
        const responses = new Map<string, Record<string, unknown>>()
        for (const item of response.data?.dist || []) {
          const tracking = item?.trackingResponse
          if (tracking?.trackingNumber) responses.set(String(tracking.trackingNumber), tracking)
        }
        for (const row of job.rows) {
          const tracking = responses.get(row.tracking_number)
          if (tracking) updates.push({ table: job.table, id: row.id, tracking })
          else failures.push(`${row.tracking_number}: PostEx returned no tracking response`)
        }
      } catch (error) {
        const message = axios.isAxiosError(error)
          ? String(error.response?.data?.statusMessage || error.message)
          : error instanceof Error ? error.message : "PostEx request failed"
        failures.push(`${job.account}: ${message}`)
      }
    })

    let synced = 0
    await runPool(updates, UPDATE_CONCURRENCY, async ({ table, id, tracking }) => {
      const { error } = await supabaseServer.from(table).update({
        transaction_status: tracking.transactionStatus || null,
        pickup_date: tracking.orderPickupDate || null,
        delivery_date: tracking.orderDeliveryDate || null,
        tracking_response: tracking,
        last_synced_at: new Date().toISOString(),
      }).eq("id", id)
      if (error) failures.push(`${String(tracking.trackingNumber)}: could not save PostEx status`)
      else synced++
    })

    return NextResponse.json({ success: failures.length === 0, selected: candidates.length, synced, requests: requestJobs.length, failures })
  } catch (error) {
    console.error("PostEx full sync failed:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "PostEx sync failed" }, { status: 500 })
  }
}
