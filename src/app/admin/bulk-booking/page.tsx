"use client"

import { useMemo, useState } from "react"
import { CircleHelp, Download, FileUp, LoaderCircle, Pencil, RefreshCw, SearchCheck, Truck } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { CITIES } from "@/lib/cities"

type BookingRow = {
  line: number
  orderRefNumber: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  cityName: string
  // Kept as typed so a bad value can be shown and corrected.
  invoicePayment: string
  items: string
  weight: string
  orderDetail: string
  account: string
  state: "new" | "ready" | "invalid" | "duplicate-file" | "duplicate-db" | "booked" | "failed" | "needs-review" | "booking"
  message: string
  trackingNumber?: string
  whatsapp?: "sending" | "sent" | "failed"
  whatsappError?: string
}

type EditableField = "orderRefNumber" | "customerName" | "customerPhone" | "deliveryAddress" | "cityName" | "invoicePayment" | "items" | "weight" | "orderDetail" | "account"

const accounts = ["Khan Zaib", "Nasir", "Usman"]

const requiredFields: [EditableField, string][] = [
  ["orderRefNumber", "order reference"],
  ["customerName", "customer name"],
  ["customerPhone", "customer phone"],
  ["deliveryAddress", "delivery address"],
  ["cityName", "city"],
  ["invoicePayment", "COD amount"],
]

const refKey = (row: BookingRow) => row.orderRefNumber.trim().toLowerCase()

// Booked rows, and rows that may have been booked, must never be edited or sent again.
const isLocked = (row: BookingRow) => row.state === "booked" || row.state === "booking" || row.state === "needs-review"

function findProblems(row: BookingRow) {
  const problems = requiredFields.filter(([key]) => !row[key].trim()).map(([, label]) => `Missing ${label}`)
  const amount = Number(row.invoicePayment)
  const items = Number(row.items)
  const weight = Number(row.weight)
  if (row.invoicePayment.trim() && (!Number.isFinite(amount) || amount < 0)) problems.push(`Invalid COD amount: ${row.invoicePayment}`)
  if (!Number.isInteger(items) || items < 1) problems.push("Items must be a whole number, 1 or more")
  if (!Number.isFinite(weight) || weight <= 0) problems.push("Weight must be greater than 0")
  if (!accounts.includes(row.account)) problems.push(`Unknown PostEx account: ${row.account}`)
  return problems
}

// Flags repeated references, and releases rows whose reference is no longer repeated.
function markFileDuplicates(rows: BookingRow[]): BookingRow[] {
  const seen = new Set(rows.filter(isLocked).map(refKey))
  return rows.map((row) => {
    if (isLocked(row)) return row
    const key = refKey(row)
    const repeated = !!key && seen.has(key)
    if (key) seen.add(key)
    if (repeated && row.state !== "invalid") return { ...row, state: "duplicate-file", message: "Another row in this CSV has the same reference." }
    if (!repeated && row.state === "duplicate-file") return { ...row, state: "new", message: "" }
    return row
  })
}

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

// Sends the same tracking template that website orders get. The parcel is already
// booked by now, so a failure here is reported on the row and never undoes the booking.
async function sendTrackingMessage(row: BookingRow): Promise<BookingRow> {
  try {
    const response = await fetch("/api/whatsapp/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        manualOrder: true,
        orderId: row.orderRefNumber,
        phone: row.customerPhone,
        trackingNumber: row.trackingNumber,
        courier: "PostEx",
        trackingLink: "https://postex.pk/tracking",
      }),
    })
    const result = await response.json()
    if (response.ok && result.success) return { ...row, whatsapp: "sent", whatsappError: undefined }
    const reason = typeof result.error === "string" ? result.error : result.error?.error?.message
    return { ...row, whatsapp: "failed", whatsappError: reason || "WhatsApp did not accept the message" }
  } catch {
    return { ...row, whatsapp: "failed", whatsappError: "No answer came back, so it may have been sent" }
  }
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
  const [draft, setDraft] = useState<BookingRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState("")
  const [messaging, setMessaging] = useState(false)
  const busy = checking || booking || saving || messaging

  // The selected account applies to every order that has not been sent yet.
  function selectAccount(next: string) {
    setAccount(next)
    setRows((current) => current.map((row) => isLocked(row) ? row : { ...row, account: next }))
  }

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
      }
      const index = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex((header) => names.includes(header))]))
      const missing = requiredFields.filter(([key]) => index[key] < 0).map(([key]) => aliases[key][0])
      if (missing.length) throw new Error(`Missing required column(s): ${missing.join(", ")}`)

      const parsed: BookingRow[] = raw.slice(1).map((values, offset): BookingRow => {
        const val = (key: string) => index[key] >= 0 ? values[index[key]] || "" : ""
        const row: BookingRow = {
          line: offset + 2,
          orderRefNumber: val("orderRefNumber"),
          customerName: val("customerName"),
          customerPhone: val("customerPhone"),
          deliveryAddress: val("deliveryAddress"),
          cityName: val("cityName"),
          invoicePayment: val("invoicePayment"),
          items: val("items") || "1",
          weight: val("weight") || "1",
          orderDetail: val("orderDetail"),
          account,
          state: "new",
          message: "",
        }
        const problems = findProblems(row)
        return problems.length ? { ...row, state: "invalid", message: problems.join("; ") } : row
      }).filter((row) => row.orderRefNumber || row.customerName || row.cityName)

      if (!parsed.length) throw new Error("No order rows found in the CSV.")
      setRows(markFileDuplicates(parsed))
      setNotice(`Loaded ${parsed.length} row(s). Edit any row that needs a change, then select Check CSV.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read CSV")
    }
  }

  // Checks rows against PostEx cities and saved manual orders. Returns the rows with their new state.
  async function preflight(targets: BookingRow[]): Promise<BookingRow[]> {
    const cityResponse = await fetch("/api/postex/operational-cities", { cache: "no-store" })
    const cityData = await cityResponse.json()
    if (!cityResponse.ok) throw new Error(cityData.error || "Could not load PostEx cities")
    const availableCities: string[] = (cityData.dist || []).map((city: { operationalCityName?: string }) => city.operationalCityName?.trim()).filter(Boolean)
    if (!availableCities.length) throw new Error("PostEx returned no delivery cities. Check the API token before booking.")
    setCities(availableCities)
    const existing = await findExisting(targets)
    const cityLookup = new Map(availableCities.map((city) => [city.trim().toLowerCase(), city]))
    return targets.map((row): BookingRow => {
      const duplicate = existing.get(refKey(row))
      if (duplicate !== undefined) return { ...row, state: "duplicate-db", message: duplicate ? `Already recorded with tracking ${duplicate}` : "Reference already exists in manual orders." }
      const supportedCity = cityLookup.get(row.cityName.trim().toLowerCase())
      if (!supportedCity) return { ...row, state: "invalid", message: `PostEx does not list “${row.cityName}” as a delivery city.` }
      return { ...row, cityName: supportedCity, state: "ready", message: "Checks passed. Ready to book." }
    })
  }

  async function findExisting(targets: BookingRow[]) {
    const response = await fetch("/api/postex/manual-booking-check", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ references: targets.map((row) => row.orderRefNumber) }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || "Could not check existing order references")
    return new Map<string, string | null>((data.existing || []).map((item: { reference: string; trackingNumber: string | null }) => [item.reference.trim().toLowerCase(), item.trackingNumber]))
  }

  function replaceRows(updated: BookingRow[]) {
    const byLine = new Map(updated.map((row) => [row.line, row]))
    setRows((current) => current.map((row) => byLine.get(row.line) || row))
  }

  async function checkCsv() {
    const targets = rows.filter((row) => row.state === "new" || row.state === "ready")
    if (!targets.length) return
    setChecking(true); setError(""); setNotice("")
    try {
      const checked = await preflight(targets)
      replaceRows(checked)
      const ready = checked.filter((row) => row.state === "ready").length
      setNotice(`Checked ${checked.length} row(s): ${ready} ready to book, ${checked.length - ready} need a correction.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Preflight check failed")
    } finally { setChecking(false) }
  }

  // Sends one order and resolves to the row with its outcome.
  async function bookOne(target: BookingRow): Promise<BookingRow> {
    const unknown = "No clear answer came back, so this order may already be booked. Select Check status before sending it again."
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
          invoicePayment: Number(target.invoicePayment),
          items: Number(target.items),
          weight: Number(target.weight),
          orderDetail: target.orderDetail || `WhatsApp order (${target.items} item${Number(target.items) === 1 ? "" : "s"})`,
          postexAccount: target.account,
        }),
      })
      const result = await response.json()
      if (response.ok && result.trackingNumber) return { ...target, state: "booked", trackingNumber: result.trackingNumber, message: "Booked and saved to manual orders." }
      if (result.duplicate) return { ...target, state: "duplicate-db", message: result.error }
      if (result.trackingNumber) return { ...target, state: "needs-review", trackingNumber: result.trackingNumber, message: result.error }
      if (result.uncertain) return { ...target, state: "needs-review", message: unknown }
      return { ...target, state: "failed", message: result.error || result.statusMessage || "PostEx did not confirm this booking" }
    } catch {
      return { ...target, state: "needs-review", message: unknown }
    }
  }

  async function bookRows(targets: BookingRow[]) {
    if (!targets.length) return
    setBooking(true); setError(""); setNotice("")
    const results: BookingRow[] = []
    for (const target of targets) {
      setProgress(`Booking ${results.length + 1} of ${targets.length}…`)
      replaceRows([{ ...target, state: "booking", message: "Sending booking request to PostEx…" }])
      let result = await bookOne(target)
      if (result.state === "booked") {
        replaceRows([{ ...result, whatsapp: "sending" }])
        result = await sendTrackingMessage(result)
      }
      results.push(result)
      replaceRows([result])
    }
    const completed = results.filter((row) => row.state === "booked").length
    const messaged = results.filter((row) => row.whatsapp === "sent").length
    const unsent = completed - messaged
    const summary = `Booking run finished: ${completed} booked, ${results.length - completed} need attention. WhatsApp tracking sent to ${messaged} customer(s)${unsent ? `, ${unsent} not sent. Use Send WhatsApp on those rows` : ""}.`
    if (completed === results.length && !unsent) setNotice(summary)
    else setError(completed === results.length ? summary : `${summary} The reason is shown on each row; select Edit to correct it and book again.`)
    setBooking(false)
    // A single order booked from the editor goes straight back to it if PostEx rejects it.
    if (results.length === 1 && !isLocked(results[0])) setDraft(results[0])
  }

  async function resendMessage(row: BookingRow) {
    setMessaging(true)
    replaceRows([{ ...row, whatsapp: "sending", whatsappError: undefined }])
    replaceRows([await sendTrackingMessage(row)])
    setMessaging(false)
  }

  // For orders with an unknown outcome: only release them for editing if they are not saved.
  async function checkStatus(row: BookingRow) {
    setChecking(true); setError(""); setNotice("")
    try {
      const existing = await findExisting([row])
      const tracking = existing.get(refKey(row))
      if (tracking) replaceRows([{ ...row, state: "booked", trackingNumber: tracking, message: "Found in manual orders. It was booked." }])
      else if (confirm(`${row.orderRefNumber} is not saved in manual orders, but PostEx may still have it.\n\nCheck the PostEx portal first. Is it missing there too, so it can be sent again?`)) replaceRows([{ ...row, state: "failed", message: "Confirmed as not booked. Edit or retry it." }])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check this order")
    } finally { setChecking(false) }
  }

  async function saveDraft(bookNow: boolean) {
    if (!draft || busy) return
    const trimmed = { ...draft }
    for (const key of ["orderRefNumber", "customerName", "customerPhone", "deliveryAddress", "cityName", "invoicePayment", "items", "weight", "orderDetail"] as const) trimmed[key] = trimmed[key].trim()
    const problems = findProblems(trimmed)
    let edited: BookingRow = { ...trimmed, state: problems.length ? "invalid" : "new", message: problems.join("; ") }
    if (!problems.length && rows.some((row) => row.line !== edited.line && refKey(row) === refKey(edited))) {
      edited = { ...edited, state: "duplicate-file", message: "Another row in this CSV has the same reference." }
    }
    setSaving(true); setError(""); setNotice("")
    try {
      if (edited.state === "new") [edited] = await preflight([edited])
    } catch (cause) {
      edited = { ...edited, message: `Saved, but not checked: ${cause instanceof Error ? cause.message : "the check failed"}` }
    } finally { setSaving(false) }
    setRows((current) => markFileDuplicates(current.map((row) => row.line === edited.line ? edited : row)))
    if (edited.state !== "ready") { setDraft(edited); return }
    setDraft(null)
    if (bookNow) await bookRows([edited])
    else setNotice(`${edited.orderRefNumber} saved. It is ready to book.`)
  }

  const field = (key: EditableField, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, wide = false) => <label className={`text-xs font-semibold text-slate-600 ${wide ? "sm:col-span-2" : ""}`}>{label}
    <input {...props} name={key} value={draft?.[key] ?? ""} disabled={saving} onChange={(event) => setDraft((current) => current && { ...current, [key]: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-orange-400 disabled:opacity-60" />
  </label>

  function downloadTemplate() {
    const csv = "order_ref_number,customer_name,customer_phone,delivery_address,city_name,invoice_payment,items,weight,order_detail\nORD-WA-1001,Ali Khan,03001234567,House 1 Street 2,Karachi,2500,1,1,WhatsApp order\n"
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a"); link.href = url; link.download = "postex-manual-booking-template.csv"; link.click(); URL.revokeObjectURL(url)
  }

  function downloadResults() {
    const csv = makeCsv(rows)
    const content = `${csv.split("\n")[0]},result,tracking_number,whatsapp,message\n${rows.map((row) => [row.orderRefNumber, row.customerName, row.customerPhone, row.deliveryAddress, row.cityName, row.invoicePayment, row.items, row.weight, row.orderDetail, row.account, row.state, row.trackingNumber, row.whatsapp, row.message].map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\n")}`
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "postex-booking-results.csv"; link.click(); URL.revokeObjectURL(url)
  }

  const counts = useMemo(() => ({ checkable: rows.filter((row) => row.state === "new" || row.state === "ready").length, ready: rows.filter((row) => row.state === "ready").length, booked: rows.filter((row) => row.state === "booked").length, failed: rows.filter((row) => row.state === "failed").length, invalid: rows.filter((row) => row.state === "invalid" || row.state.startsWith("duplicate") || row.state === "needs-review").length }), [rows])

  return <div className="space-y-6">
    <div>
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-orange-500">PostEx operations</p>
      <h1 className="mt-1 text-3xl font-bold text-slate-900">Bulk manual booking</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Upload new WhatsApp orders once, check cities and references, then book each parcel with PostEx. Each confirmed booking is saved to Manual Orders and the customer gets the WhatsApp tracking message.</p>
    </div>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <h2 className="font-bold text-slate-900">1. Prepare and upload CSV</h2>
          <p className="mt-1 text-sm text-slate-500">Required columns: order_ref_number, customer_name, customer_phone, delivery_address, city_name, invoice_payment. Items, weight, and order_detail are optional. Orders are booked in the PostEx account selected here; an account column in the CSV is ignored.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="postex-account" className="text-sm font-medium text-slate-700">Book in account</label>
          <select id="postex-account" value={account} disabled={busy} onChange={(event) => selectAccount(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
            {accounts.map((item) => <option key={item}>{item}</option>)}
          </select>
          <button onClick={downloadTemplate} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50"><Download size={16} /> Template</button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"><FileUp size={16} /> Upload CSV<input type="file" accept=".csv,text/csv" className="hidden" disabled={busy} onChange={(event) => { void readFile(event.target.files?.[0]); event.currentTarget.value = "" }} /></label>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => void checkCsv()} disabled={!counts.checkable || busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><SearchCheck size={16} />{checking ? "Checking cities and duplicates…" : "2. Check CSV"}</button>
        <button onClick={() => void bookRows(rows.filter((row) => row.state === "ready"))} disabled={!counts.ready || busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Truck size={16} />{booking ? progress : `3. Book ${counts.ready} ready order(s)`}</button>
        <button onClick={() => void bookRows(rows.filter((row) => row.state === "failed"))} disabled={!counts.failed || busy} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50"><RefreshCw size={16} />Retry failed ({counts.failed})</button>
        {!!rows.length && <button onClick={downloadResults} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700"><Download size={16} />Export results</button>}
      </div>
      <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><CircleHelp size={16} className="mt-0.5 shrink-0" />Orders are sent one at a time. If one fails, the rest continue and its reason is shown on the row, where you can edit it and book it again. References already saved in manual orders are blocked.</div>
      {notice && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    </section>

    {rows.length > 0 && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-bold text-slate-900">Booking review</h2><p className="mt-1 text-xs text-slate-500">{rows.length} CSV rows · {cities.length ? `${cities.length} supported delivery cities loaded` : "Run checks before booking"}</p></div><div className="flex gap-2 text-xs"><span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-800">Ready {counts.ready}</span><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Booked {counts.booked}</span><span className="rounded-full bg-red-50 px-2.5 py-1 text-red-800">Needs attention {counts.invalid + counts.failed}</span></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">CSV row / reference</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">City</th><th className="px-4 py-3">COD</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Result</th><th className="px-4 py-3"><span className="sr-only">Actions</span></th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.line} className={row.state === "failed" || row.state === "invalid" || row.state === "needs-review" ? "bg-red-50/50" : undefined}><td className="px-4 py-3"><div className="font-semibold">#{row.line} · {row.orderRefNumber || "No reference"}</div>{row.trackingNumber && <div className="mt-1 text-xs text-emerald-700">Tracking: {row.trackingNumber}</div>}</td><td className="px-4 py-3"><div>{row.customerName || "—"}</div><div className="text-xs text-slate-500">{row.customerPhone}</div><div className="max-w-56 truncate text-xs text-slate-500" title={row.deliveryAddress}>{row.deliveryAddress}</div></td><td className="px-4 py-3">{row.cityName || "—"}</td><td className="px-4 py-3">{Number.isFinite(Number(row.invoicePayment)) ? Number(row.invoicePayment).toLocaleString("en-PK") : row.invoicePayment}</td><td className="px-4 py-3">{row.account}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses(row.state)}`}>{row.state === "duplicate-db" ? "Already exists" : row.state === "duplicate-file" ? "Duplicate in CSV" : row.state === "needs-review" ? "Needs review" : row.state === "booking" ? <span className="inline-flex items-center gap-1"><LoaderCircle size={12} className="animate-spin" /> Booking</span> : row.state}</span><p className={`mt-1 max-w-md text-xs ${["failed", "invalid", "needs-review"].includes(row.state) ? "font-medium text-red-700" : "text-slate-500"}`}>{row.message}</p>{row.whatsapp && <p className={`mt-1 max-w-md text-xs font-medium ${row.whatsapp === "failed" ? "text-red-700" : row.whatsapp === "sent" ? "text-emerald-700" : "text-slate-500"}`}>{row.whatsapp === "sending" ? "Sending WhatsApp…" : row.whatsapp === "sent" ? "WhatsApp tracking sent" : `WhatsApp not sent: ${row.whatsappError}`}</p>}</td><td className="px-4 py-3 text-right">{!isLocked(row) && <button onClick={() => setDraft(row)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Pencil size={14} />Edit</button>}{row.state === "booked" && row.whatsapp !== "sent" && row.whatsapp !== "sending" && <button onClick={() => void resendMessage(row)} disabled={busy} className="whitespace-nowrap rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-50">Send WhatsApp</button>}{row.state === "needs-review" && !row.trackingNumber && <button onClick={() => void checkStatus(row)} disabled={busy} className="whitespace-nowrap rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">Check status</button>}</td></tr>)}</tbody></table></div>
    </section>}

    <Dialog open={!!draft} onOpenChange={(open) => { if (!open && !saving) setDraft(null) }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>Edit order {draft && `(CSV row ${draft.line})`}</DialogTitle>
        <DialogDescription>Changes apply here only; your CSV file is not altered.</DialogDescription>
        {draft?.message && draft.state !== "ready" && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{draft.message}</p>}
        <form onSubmit={(event) => { event.preventDefault(); void saveDraft(false) }} className="grid gap-3 sm:grid-cols-2">
          {field("orderRefNumber", "Order reference")}
          <label className="text-xs font-semibold text-slate-600">PostEx account
            <select name="account" value={draft?.account ?? ""} disabled={saving} onChange={(event) => setDraft((current) => current && { ...current, account: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900">
              {draft && !accounts.includes(draft.account) && <option value={draft.account}>{draft.account} (unknown)</option>}
              {accounts.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          {field("customerName", "Customer name")}
          {field("customerPhone", "Customer phone", { type: "tel" })}
          {field("deliveryAddress", "Delivery address", {}, true)}
          {field("cityName", "City", { list: "postex-cities", autoComplete: "off" })}
          <datalist id="postex-cities">{(cities.length ? cities : CITIES).map((city, position) => <option key={`${city}-${position}`} value={city} />)}</datalist>
          {field("invoicePayment", "COD amount", { inputMode: "decimal" })}
          {field("items", "Items", { inputMode: "numeric" })}
          {field("weight", "Weight (kg)", { inputMode: "decimal" })}
          {field("orderDetail", "Order detail", {}, true)}
          <div className="mt-2 flex flex-wrap justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setDraft(null)} disabled={saving} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? "Checking…" : "Save"}</button>
            <button type="button" onClick={() => void saveDraft(true)} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Truck size={16} />Save &amp; book</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>
}
