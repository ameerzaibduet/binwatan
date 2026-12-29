"use client"

import { useCallback, useEffect, useState } from "react"
import { AlertTriangle, Check, Copy, PackageCheck, RefreshCw, Search, Truck } from "lucide-react"
import { supabaseClient } from "@/utils/supabase/client"

type TrackedOrder = {
  id: string
  source: "Website" | "Manual"
  name: string | null
  phone: string | null
  city: string | null
  tracking_number: string
  transaction_status: string | null
  pickup_date: string | null
  delivery_date: string | null
  created_at: string
  last_synced_at: string | null
}

const LATE_AFTER_DAYS = 7
const terminal = (status: string) => /delivered|return|cancel|out\s*for\s*return|return\s*to\s*sender/i.test(status)

function isLate(order: TrackedOrder) {
  const status = (order.transaction_status || "").trim()
  if (!status || terminal(status)) return false
  const hasBeenPickedUp = /pick\s*up|picked|in\s*transit|out\s*for\s*delivery|dispatched/i.test(status) || Boolean(order.pickup_date)
  if (!hasBeenPickedUp) return false
  const started = new Date(order.pickup_date || order.created_at).getTime()
  return Number.isFinite(started) && Date.now() - started >= LATE_AFTER_DAYS * 86400000
}

function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" }) : "—"
}

export default function TrackingPage() {
  const [orders, setOrders] = useState<TrackedOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [query, setQuery] = useState("")
  const [view, setView] = useState<"all" | "late">("late")
  const [error, setError] = useState("")
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState("")

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setError("")
    try {
      const [web, manual] = await Promise.all([
        supabaseClient.from("orders").select("id,name,phone,city,tracking_number,transaction_status,pickup_date,delivery_date,created_at,last_synced_at").not("tracking_number", "is", null).order("created_at", { ascending: false }),
        supabaseClient.from("manual_orders").select("id,customer_name,customer_phone,city_name,tracking_number,transaction_status,pickup_date,delivery_date,created_at,last_synced_at").not("tracking_number", "is", null).order("created_at", { ascending: false }),
      ])
      if (web.error) throw web.error
      if (manual.error) throw manual.error
      setOrders([
        ...((web.data || []) as Omit<TrackedOrder, "source">[]).map((order) => ({ ...order, source: "Website" as const })),
        ...((manual.data || []) as Array<{
          id: string
          customer_name: string | null
          customer_phone: string | null
          city_name: string | null
          tracking_number: string
          transaction_status: string | null
          pickup_date: string | null
          delivery_date: string | null
          created_at: string
          last_synced_at: string | null
        }>).map((order) => ({
          id: order.id,
          source: "Manual" as const,
          name: order.customer_name,
          phone: order.customer_phone,
          city: order.city_name,
          tracking_number: order.tracking_number,
          transaction_status: order.transaction_status,
          pickup_date: order.pickup_date,
          delivery_date: order.delivery_date,
          created_at: order.created_at,
          last_synced_at: order.last_synced_at,
        })),
      ])
    } catch (cause) {
      const message = cause && typeof cause === "object" && "message" in cause
        ? String((cause as { message: unknown }).message)
        : "Could not load tracking records"
      setError(message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function syncPostExNow() {
    setSyncing(true)
    setError("")
    setImportMessage("")
    let syncError = ""
    try {
      const response = await fetch("/api/postex/sync-batch", { method: "POST" })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "PostEx status sync failed")
      if (result.failures?.length) {
        syncError = `Synced ${result.synced} of ${result.selected} selected parcels. ${result.failures.join("; ")}`
      } else if (result.selected === 0) {
        setImportMessage(result.message || "No eligible PostEx parcels need syncing.")
      } else {
        setImportMessage(`Updated ${result.synced} of ${result.selected} active parcels across both PostEx accounts.`)
      }
      await load(true)
      if (syncError) setError(syncError)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "PostEx sync failed")
    } finally {
      setSyncing(false)
    }
  }

  async function copyLateTrackingNumbers() {
    const trackingNumbers = lateOrders.map((order) => order.tracking_number).filter(Boolean)
    if (!trackingNumbers.length) return
    try {
      await navigator.clipboard.writeText(trackingNumbers.join("\n"))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError("Could not copy tracking numbers. Please allow clipboard access in your browser.")
    }
  }

  function parseCsv(text: string) {
    const rows: string[][] = []
    let row: string[] = []
    let cell = ""
    let quoted = false
    for (let i = 0; i < text.length; i++) {
      const char = text[i]
      if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++ }
      else if (char === '"') quoted = !quoted
      else if (char === "," && !quoted) { row.push(cell.trim()); cell = "" }
      else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && text[i + 1] === "\n") i++
        row.push(cell.trim()); cell = ""
        if (row.some(Boolean)) rows.push(row)
        row = []
      } else cell += char
    }
    row.push(cell.trim())
    if (row.some(Boolean)) rows.push(row)
    if (rows.length < 2) throw new Error("CSV must have a header and at least one order row.")
    const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").toLowerCase().replace(/[\s-]+/g, "_").trim())
    const aliases: Record<string, string[]> = {
      tracking_number: ["tracking_number", "tracking", "tracking_no", "trackingnumber"],
      customer_name: ["customer_name", "name", "customer"],
      customer_phone: ["customer_phone", "phone", "mobile"],
      city_name: ["city_name", "city"],
      delivery_address: ["delivery_address", "address"],
      reference_id: ["reference_id", "reference", "order_ref"],
      transaction_status: ["transaction_status", "status", "postex_status"],
      pickup_date: ["pickup_date", "picked_up_date"],
      delivery_date: ["delivery_date", "delivered_date"],
      invoice_payment: ["invoice_payment", "amount", "cod_amount"],
    }
    const indexes = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex((header) => names.includes(header))]))
    if (indexes.tracking_number < 0) throw new Error("CSV needs a tracking_number column.")
    return rows.slice(1).map((values) => {
      const result: Record<string, string | number | null> = {}
      for (const [key, index] of Object.entries(indexes)) {
        if (index < 0) continue
        const value = values[index] || ""
        result[key] = key === "invoice_payment" ? Number(value || 0) : value || null
      }
      return result
    }).filter((item) => item.tracking_number)
  }

  async function importCsv(file?: File) {
    if (!file) return
    setImporting(true)
    setImportMessage("")
    setError("")
    try {
      const rows = parseCsv(await file.text())
      const response = await fetch("/api/admin/import-tracking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Import failed")
      const duplicateCount = result.duplicates?.length || 0
      setImportMessage(`Imported ${result.imported} parcel(s). Skipped ${duplicateCount} already in the system${result.duplicateRowsInFile ? ` and ${result.duplicateRowsInFile} duplicate row(s) in the file` : ""}.`)
      await load(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import CSV")
    } finally {
      setImporting(false)
    }
  }

  function downloadTemplate() {
    const csv = "tracking_number,customer_name,customer_phone,city_name,delivery_address,reference_id,transaction_status,pickup_date,delivery_date,invoice_payment\n"
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "whatsapp-postex-tracking-template.csv"
    link.click()
    URL.revokeObjectURL(url)
  }

  const lateOrders = orders.filter(isLate)
  const visibleOrders = (view === "late" ? lateOrders : orders).filter((order) => {
    const needle = query.trim().toLowerCase()
    return !needle || [order.name, order.phone, order.city, order.tracking_number, order.transaction_status].some((value) => String(value || "").toLowerCase().includes(needle))
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-orange-500">PostEx operations</p>
          <h1 className="mt-1 text-3xl font-bold text-slate-900">Tracking</h1>
          <p className="mt-2 text-sm text-slate-500">Late delivery means picked up by PostEx and still unresolved after {LATE_AFTER_DAYS} days.</p>
        </div>
        <button onClick={() => void syncPostExNow()} disabled={syncing || refreshing} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          <Truck size={16} className={syncing ? "animate-pulse" : ""} /> {syncing ? "Syncing all active parcels…" : "Sync all active from PostEx"}
        </button>
        <button onClick={() => void load(true)} disabled={refreshing || syncing} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /> Refresh
        </button>
      </div>
      <p className="mt-3 text-xs text-slate-500">Checks every tracked parcel except delivered, returned, canceled, or NextStep orders. Requests are sent to PostEx in groups of 50 across both accounts.</p>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-900">Import WhatsApp orders</h2>
            <p className="mt-1 text-sm text-slate-500">Upload existing PostEx parcels from CSV. This saves them for tracking and does not book new shipments.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={downloadTemplate} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Download CSV template</button>
            <label className={`cursor-pointer rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 ${importing ? "pointer-events-none opacity-60" : ""}`}>
              {importing ? "Importing…" : "Import CSV"}
              <input type="file" accept=".csv,text/csv" className="hidden" disabled={importing} onChange={(event) => { void importCsv(event.target.files?.[0]); event.currentTarget.value = "" }} />
            </label>
          </div>
        </div>
        {importMessage && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{importMessage}</p>}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <button onClick={() => setView("late")} className={`rounded-2xl border p-5 text-left shadow-sm ${view === "late" ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
          <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-600">Late delivery</span><AlertTriangle size={18} className="text-amber-600" /></div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{lateOrders.length}</p>
          <p className="mt-1 text-xs text-slate-500">Picked up, not delivered or returned within {LATE_AFTER_DAYS} days</p>
        </button>
        <button onClick={() => setView("all")} className={`rounded-2xl border p-5 text-left shadow-sm ${view === "all" ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white"}`}>
          <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-600">All tracked parcels</span><PackageCheck size={18} className="text-blue-600" /></div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{orders.length}</p>
          <p className="mt-1 text-xs text-slate-500">Website and manual orders with a tracking number</p>
        </button>
      </div>

      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <Search size={18} className="text-slate-400" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tracking number, customer, phone, city, status" className="w-full bg-transparent text-sm outline-none" />
      </div>
      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {view === "late" && lateOrders.length > 0 && <div className="flex justify-end">
        <button onClick={() => void copyLateTrackingNumbers()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? `Copied ${lateOrders.length} tracking numbers` : `Copy all ${lateOrders.length} late tracking numbers`}
        </button>
      </div>}
      {loading ? <p className="py-12 text-center text-sm text-slate-500">Loading tracking records…</p> : visibleOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500"><Truck className="mx-auto mb-3" size={26} />{view === "late" ? "No late deliveries found." : "No tracked parcels found."}</div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Parcel / order</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">PostEx status</th><th className="px-4 py-3">Picked up</th><th className="px-4 py-3">Last update</th><th className="px-4 py-3">Flag</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleOrders.map((order) => <tr key={`${order.source}-${order.id}`} className="hover:bg-slate-50/70">
              <td className="px-4 py-4"><div className="font-bold text-slate-900">{order.tracking_number}</div><div className="mt-1 text-xs text-slate-500">{order.source} · {order.city || "—"}</div></td>
              <td className="px-4 py-4"><div className="font-medium text-slate-800">{order.name || "—"}</div><div className="mt-1 text-xs text-slate-500">{order.phone || ""}</div></td>
              <td className="px-4 py-4 text-slate-700">{order.transaction_status || "Awaiting PostEx update"}</td>
              <td className="px-4 py-4 text-slate-600">{displayDate(order.pickup_date)}</td>
              <td className="px-4 py-4 text-slate-600">{order.last_synced_at ? displayDate(order.last_synced_at) : <span className="text-amber-700">Not synced yet</span>}</td>
              <td className="px-4 py-4">{isLate(order) ? <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">Late delivery</span> : <span className="text-xs text-slate-400">—</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
