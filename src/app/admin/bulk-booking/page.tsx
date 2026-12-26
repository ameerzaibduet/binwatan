"use client"

import { useMemo, useState } from "react"
import { AlertCircle, Check, CircleHelp, Download, FileUp, LoaderCircle, RefreshCw, SearchCheck, Truck } from "lucide-react"

type BookingRow = {
  line: number
  orderRefNumber: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  cityName: string
  invoicePayment: number
  items: number
  weight: number
  orderDetail: string
  account?: string
  state: "new" | "ready" | "invalid" | "duplicate-file" | "duplicate-db" | "booked" | "failed" | "needs-review" | "booking"
  message: string
  trackingNumber?: string
}

const accounts = ["Khan Zaib", "Nasir", "Usman"]

function parseCsv(text: string): string[][] {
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
  return rows
}

function makeCsv(rows: BookingRow[]) {
  const headers = ["order_ref_number", "customer_name", "customer_phone", "delivery_address", "city_name", "invoice_payment", "items", "weight", "order_detail", "postex_account"]
  const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`
  return [headers.join(","), ...rows.map((row) => [row.orderRefNumber, row.customerName, row.customerPhone, row.deliveryAddress, row.cityName, row.invoicePayment, row.items, row.weight, row.orderDetail, row.account].map(quote).join(","))].join("\n")
}

function statusClasses(state: BookingRow["state"]) {
  if (state === "booked") return "bg-emerald-100 text-emerald-800"
  if (state === "ready") return "bg-blue-100 text-blue-800"
  if (state === "booking") return "bg-violet-100 text-violet-800"
  if (state === "invalid" || state === "failed" || state === "needs-review") return "bg-red-100 text-red-800"
  if (state.startsWith("duplicate")) return "bg-amber-100 text-amber-800"
  return "bg-slate-100 text-slate-700"
}

export default function BulkBookingPage() {
  const [rows, setRows] = useState<BookingRow[]>([])
  const [cities, setCities] = useState<string[]>([])
  const [account, setAccount] = useState(accounts[0])
  const [checking, setChecking] = useState(false)
  const [booking, setBooking] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  async function readFile(file?: File) {
    if (!file) return
    setError(""); setNotice("")
    try {
      const raw = parseCsv(await file.text())
      if (raw.length < 2) throw new Error("CSV needs a header and at least one order.")
      const headers = raw[0].map((value) => value.replace(/^\uFEFF/, "").toLowerCase().replace(/[\s-]+/g, "_").trim())
      const aliases: Record<string, string[]> = {
        orderRefNumber: ["order_ref_number", "reference_id", "reference", "order_reference", "order_id"],
        customerName: ["customer_name", "name", "customer"],
        customerPhone: ["customer_phone", "phone", "mobile"],
        deliveryAddress: ["delivery_address", "address"],
        cityName: ["city_name", "city"],
        invoicePayment: ["invoice_payment", "amount", "cod_amount", "cod"],
        items: ["items", "quantity"],
        weight: ["weight", "weight_kg"],
        orderDetail: ["order_detail", "details", "product"],
        account: ["postex_account", "account"],
      }
      const index = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex((header) => names.includes(header))]))
      const required = ["orderRefNumber", "customerName", "customerPhone", "deliveryAddress", "cityName", "invoicePayment"]
      const missing = required.filter((key) => index[key] < 0)
      if (missing.length) throw new Error(`Missing required column(s): ${missing.join(", ")}`)

      const parsed: BookingRow[] = raw.slice(1).map((values, offset) => {
        const val = (key: string) => index[key] >= 0 ? values[index[key]] || "" : ""
        const orderRefNumber = val("orderRefNumber")
        const invoicePayment = Number(val("invoicePayment"))
        const items = Number(val("items") || 1)
        const weight = Number(val("weight") || 1)
        const csvAccount = val("account")
        const problems: string[] = []
        for (const key of required) if (!val(key)) problems.push(`Missing ${key}`)
        if (val("invoicePayment") && !Number.isFinite(invoicePayment)) problems.push("Invalid invoice payment")
        if (!Number.isFinite(items) || items < 1) problems.push("Items must be 1 or more")
        if (!Number.isFinite(weight) || weight <= 0) problems.push("Weight must be greater than 0")
        if (csvAccount && !accounts.includes(csvAccount)) problems.push(`Unknown PostEx account: ${csvAccount}`)
        return {
          line: offset + 2,
          orderRefNumber,
          customerName: val("customerName"),
          customerPhone: val("customerPhone"),
          deliveryAddress: val("deliveryAddress"),
          cityName: val("cityName"),
          invoicePayment,
          items,
          weight,
          orderDetail: val("orderDetail"),
          account: csvAccount || account,
          state: problems.length ? "invalid" : "new",
          message: problems.join("; "),
        }
      }).filter((row) => row.orderRefNumber || row.customerName || row.cityName)

      const seen = new Set<string>()
      for (const row of parsed) {
        const key = row.orderRefNumber.trim().toLowerCase()
        if (!key) continue
        if (seen.has(key) && row.state !== "invalid") { row.state = "duplicate-file"; row.message = "Same reference appears earlier in this CSV." }
        seen.add(key)
      }
      if (!parsed.length) throw new Error("No order rows found in the CSV.")
      setRows(parsed)
      setNotice(`Loaded ${parsed.length} row(s). Select Check CSV before booking.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read CSV")
    }
  }

  async function checkCsv() {
    setChecking(true); setError(""); setNotice("")
    try {
      const cityResponse = await fetch("/api/postex/operational-cities", { cache: "no-store" })
      const cityData = await cityResponse.json()
      if (!cityResponse.ok) throw new Error(cityData.error || "Could not load PostEx cities")
      const availableCities: string[] = (cityData.dist || []).map((city: { cityName?: string }) => city.cityName).filter(Boolean)
      if (!availableCities.length) throw new Error("PostEx returned no delivery cities. Check the API token before booking.")
      setCities(availableCities)
      const refs = rows.filter((row) => row.state === "new" || row.state === "ready").map((row) => row.orderRefNumber)
      const duplicateResponse = await fetch("/api/postex/manual-booking-check", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ references: refs }),
      })
      const duplicateData = await duplicateResponse.json()
      if (!duplicateResponse.ok) throw new Error(duplicateData.error || "Could not check existing order references")
      const existing = new Map<string, string | null>((duplicateData.existing || []).map((item: { reference: string; trackingNumber: string | null }) => [item.reference.toLowerCase(), item.trackingNumber]))
      const cityLookup = new Map(availableCities.map((city) => [city.trim().toLowerCase(), city]))
      setRows((current) => current.map((row) => {
        if (row.state === "invalid" || row.state === "duplicate-file") return row
        const duplicate = existing.get(row.orderRefNumber.toLowerCase())
        if (duplicate !== undefined) return { ...row, state: "duplicate-db", message: duplicate ? `Already recorded with tracking ${duplicate}` : "Reference already exists in manual orders." }
        const supportedCity = cityLookup.get(row.cityName.trim().toLowerCase())
        if (!supportedCity) return { ...row, state: "invalid", message: `PostEx does not list “${row.cityName}” as a delivery city.` }
        return { ...row, cityName: supportedCity, state: "ready", message: "Checks passed. Ready to book." }
      }))
      setNotice(`Checked ${rows.length} row(s) against ${availableCities.length} PostEx delivery cities and existing manual orders.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Preflight check failed")
    } finally { setChecking(false) }
  }

  async function bookRows(retryOnly = false) {
    const targets = rows.filter((row) => retryOnly ? row.state === "failed" : row.state === "ready")
    if (!targets.length) return
    setBooking(true); setError(""); setNotice("")
    let completed = 0
    for (const target of targets) {
      setRows((current) => current.map((row) => row.line === target.line ? { ...row, state: "booking", message: "Sending booking request to PostEx…" } : row))
      let responseTracking: string | undefined
      try {
        const response = await fetch("/api/postex/manual-create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            referenceId: target.orderRefNumber,
            orderRefNumber: target.orderRefNumber,
            customerName: target.customerName,
            customerPhone: target.customerPhone,
            deliveryAddress: target.deliveryAddress,
            cityName: target.cityName,
            invoicePayment: target.invoicePayment,
            items: target.items,
            weight: target.weight,
            orderDetail: target.orderDetail || `WhatsApp order (${target.items} item${target.items === 1 ? "" : "s"})`,
            postexAccount: target.account || account,
          }),
        })
        const result = await response.json()
        responseTracking = result.trackingNumber
        if (!response.ok || !result.trackingNumber) throw new Error(result.error || result.statusMessage || "PostEx did not confirm this booking")
        completed++
        setRows((current) => current.map((row) => row.line === target.line ? { ...row, state: "booked", trackingNumber: result.trackingNumber, message: "Booked and saved to manual orders." } : row))
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Booking request failed"
        setRows((current) => current.map((row) => row.line === target.line ? { ...row, state: responseTracking ? "needs-review" : "failed", trackingNumber: responseTracking, message } : row))
      }
    }
    setNotice(`Booking run finished: ${completed} booked, ${targets.length - completed} need attention.`)
    setBooking(false)
  }

  function downloadTemplate() {
    const csv = "order_ref_number,customer_name,customer_phone,delivery_address,city_name,invoice_payment,items,weight,order_detail,postex_account\nORD-WA-1001,Ali Khan,03001234567,House 1 Street 2,Karachi,2500,1,1,WhatsApp order,Khan Zaib\n"
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a"); link.href = url; link.download = "postex-manual-booking-template.csv"; link.click(); URL.revokeObjectURL(url)
  }

  function downloadResults() {
    const csv = makeCsv(rows)
    const content = `${csv.split("\n")[0]},result,tracking_number,message\n${rows.map((row) => [row.orderRefNumber, row.customerName, row.customerPhone, row.deliveryAddress, row.cityName, row.invoicePayment, row.items, row.weight, row.orderDetail, row.account, row.state, row.trackingNumber, row.message].map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\n")}`
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "postex-booking-results.csv"; link.click(); URL.revokeObjectURL(url)
  }

  const counts = useMemo(() => ({ ready: rows.filter((row) => row.state === "ready").length, booked: rows.filter((row) => row.state === "booked").length, failed: rows.filter((row) => row.state === "failed").length, invalid: rows.filter((row) => row.state === "invalid" || row.state.startsWith("duplicate") || row.state === "needs-review").length }), [rows])

  return <div className="space-y-6">
    <div>
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-orange-500">PostEx operations</p>
      <h1 className="mt-1 text-3xl font-bold text-slate-900">Bulk manual booking</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Upload new WhatsApp orders once, check cities and references, then book each parcel with PostEx. Each confirmed booking is saved to Manual Orders with its tracking number.</p>
    </div>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <h2 className="font-bold text-slate-900">1. Prepare and upload CSV</h2>
          <p className="mt-1 text-sm text-slate-500">Required columns: order_ref_number, customer_name, customer_phone, delivery_address, city_name, invoice_payment. Items, weight, order_detail, and postex_account are optional.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm font-medium text-slate-700">Default account</label>
          <select value={account} onChange={(event) => setAccount(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
            {accounts.map((item) => <option key={item}>{item}</option>)}
          </select>
          <button onClick={downloadTemplate} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50"><Download size={16} /> Template</button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"><FileUp size={16} /> Upload CSV<input type="file" accept=".csv,text/csv" className="hidden" disabled={checking || booking} onChange={(event) => { void readFile(event.target.files?.[0]); event.currentTarget.value = "" }} /></label>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => void checkCsv()} disabled={!rows.length || checking || booking} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><SearchCheck size={16} />{checking ? "Checking cities and duplicates…" : "2. Check CSV"}</button>
        <button onClick={() => void bookRows()} disabled={!counts.ready || booking || checking} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Truck size={16} />{booking ? "Booking…" : `3. Book ${counts.ready} ready order(s)`}</button>
        <button onClick={() => void bookRows(true)} disabled={!counts.failed || booking || checking} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50"><RefreshCw size={16} />Retry failed ({counts.failed})</button>
        {!!rows.length && <button onClick={downloadResults} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700"><Download size={16} />Export results</button>}
      </div>
      <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><CircleHelp size={16} className="mt-0.5 shrink-0" />Only click Book after the preflight passes. Each row is sent separately, and rows already saved in manual orders are blocked by reference number.</div>
      {notice && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    </section>

    {rows.length > 0 && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-bold text-slate-900">Booking review</h2><p className="mt-1 text-xs text-slate-500">{rows.length} CSV rows · {cities.length ? `${cities.length} supported delivery cities loaded` : "Run checks before booking"}</p></div><div className="flex gap-2 text-xs"><span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-800">Ready {counts.ready}</span><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Booked {counts.booked}</span><span className="rounded-full bg-red-50 px-2.5 py-1 text-red-800">Needs attention {counts.invalid + counts.failed}</span></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">CSV row / reference</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">City</th><th className="px-4 py-3">COD</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Result</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.line}><td className="px-4 py-3"><div className="font-semibold">#{row.line} · {row.orderRefNumber || "No reference"}</div>{row.trackingNumber && <div className="mt-1 text-xs text-emerald-700">Tracking: {row.trackingNumber}</div>}</td><td className="px-4 py-3"><div>{row.customerName || "—"}</div><div className="text-xs text-slate-500">{row.customerPhone || ""}</div></td><td className="px-4 py-3">{row.cityName || "—"}</td><td className="px-4 py-3">{Number(row.invoicePayment || 0).toLocaleString("en-PK")}</td><td className="px-4 py-3">{row.account || account}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses(row.state)}`}>{row.state === "duplicate-db" ? "Already exists" : row.state === "duplicate-file" ? "Duplicate in CSV" : row.state === "needs-review" ? "Needs review" : row.state === "booking" ? <span className="inline-flex items-center gap-1"><LoaderCircle size={12} className="animate-spin" /> Booking</span> : row.state}</span><p className="mt-1 max-w-md text-xs text-slate-500">{row.message}</p></td></tr>)}</tbody></table></div>
    </section>}
  </div>
}
