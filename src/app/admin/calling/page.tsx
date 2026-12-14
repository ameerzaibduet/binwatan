"use client"

// Save as: app/admin/calling/page.tsx
// (put it in the admin folder next to your orders page, so the URL is /admin/calling)

import { useCallback, useEffect, useMemo, useState } from "react"
import { supabaseClient } from "@/utils/supabase/client"
import {
  Phone,
  PhoneCall,
  PhoneIncoming,
  Play,
  Square,
  RefreshCw,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock3,
  Plus,
  X,
  MapPin,
  Settings,
  Ban,
  RotateCcw,
  Pencil,
  Save,
  Trash2,
  Laptop,
  Smartphone,
  Truck,
} from "lucide-react"

type CallStatus =
  | "not_called"
  | "calling"
  | "answered"
  | "no_answer"
  | "callback"
  | "failed"

type OrderItem = {
  id?: string
  name?: string
  price?: number
  quantity?: number
  color?: string | null
  size?: string | null
  category?: string | null
}

type QueueOrder = {
  id: string
  name: string
  phone: string
  email?: string | null
  city: string
  address: string
  items: OrderItem[]
  total: number
  bike_specifications?: string | null
  courier_provider?: string | null
  tracking_number?: string | null
  order_status?: string | null
  dispatched: boolean
  created_at: string
  in_call_queue?: boolean | null
  call_status?: CallStatus | null
  call_attempts?: number | null
  last_call_at?: string | null
  next_call_at?: string | null
  last_caller?: string | null
}

type CallingState = {
  running: boolean
  paused_reason: string | null
  ring_timeout_seconds: number
  max_attempts: number
  retry_after_minutes: number
}

// One caller = one phone running the Android app (Caller 1, Caller 2)
type Caller = {
  id: string
  name: string
  running: boolean
  paused_reason: string | null
  sim_slot: number
  last_seen: string | null
}

type CallAttempt = {
  id: string
  order_id: string
  phone: string
  attempt_number: number
  caller?: string | null
  outcome: string
  started_at: string
  talk_seconds: number
}

type ListFilter = "available" | "queued" | "all"

type OrderTypeFilter = "all" | "pending" | "confirmed"

// phone = the Android app dials automatically; laptop = you click to dial from this computer
type CallMode = "phone" | "laptop"

// Who one of today's calls was to (loaded separately so booked orders still show)
type CalledInfo = {
  id: string
  name: string
  phone: string
  city: string
  total: number
  order_status?: string | null
  dispatched: boolean
}

type CalledFilter = "all" | "answered" | "no_answer" | "other"

// "Once a day" means once per Pakistan calendar day (UTC+5, no daylight saving).
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

// Midnight (00:00 Pakistan time) at the start of today, in milliseconds.
function startOfTodayPkt(nowMs: number) {
  const shifted = nowMs + PKT_OFFSET_MS

  return shifted - (shifted % DAY_MS) - PKT_OFFSET_MS
}

// Midnight (00:00 Pakistan time) at the start of tomorrow, in milliseconds.
function startOfTomorrowPkt(nowMs: number) {
  return startOfTodayPkt(nowMs) + DAY_MS
}

function outcomeGroup(outcome: string): "answered" | "no_answer" | "other" {
  if (outcome === "answered") {
    return "answered"
  }

  if (outcome === "no_answer" || outcome === "rejected") {
    return "no_answer"
  }

  return "other"
}

function formatTime(dateStr?: string | null) {
  if (!dateStr) {
    return "-"
  }

  return new Date(dateStr).toLocaleTimeString("en-PK", {
    hour: "numeric",
    minute: "2-digit",
  })
}

function orderStateOf(info: CalledInfo) {
  if (info.dispatched) {
    return { label: "Booked", classes: "bg-sky-50 text-sky-700 border-sky-200" }
  }

  if (info.order_status === "confirmed") {
    return {
      label: "Confirmed",
      classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
    }
  }

  if (info.order_status === "cancelled") {
    return {
      label: "Cancelled",
      classes: "bg-rose-50 text-rose-700 border-rose-200",
    }
  }

  return {
    label: "Pending",
    classes: "bg-amber-50 text-amber-700 border-amber-200",
  }
}

// 03001234567 -> +923001234567, 923001234567 -> +923001234567
function toDialNumber(phone: string) {
  const raw = String(phone || "").trim()
  const digits = raw.replace(/\D/g, "")

  if (!digits) {
    return ""
  }

  if (digits.startsWith("92")) {
    return `+${digits}`
  }

  if (digits.startsWith("0")) {
    return `+92${digits.slice(1)}`
  }

  return raw.startsWith("+") ? `+${digits}` : digits
}

const POLL_MS = 4000

// A phone counts as online if it asked for work in the last 30 seconds
const ONLINE_WINDOW_MS = 30000

const STATUS_STYLES: Record<CallStatus, { label: string; classes: string }> = {
  not_called: {
    label: "Not called",
    classes: "bg-gray-100 text-gray-600 border-gray-200",
  },
  calling: {
    label: "Calling",
    classes: "bg-sky-50 text-sky-700 border-sky-200",
  },
  answered: {
    label: "Answered",
    classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  no_answer: {
    label: "No answer",
    classes: "bg-amber-50 text-amber-700 border-amber-200",
  },
  callback: {
    label: "Call back",
    classes: "bg-violet-50 text-violet-700 border-violet-200",
  },
  failed: {
    label: "Failed",
    classes: "bg-red-50 text-red-700 border-red-200",
  },
}

const OUTCOME_CLASSES: Record<string, string> = {
  calling: "text-sky-700",
  answered: "text-emerald-700",
  no_answer: "text-amber-700",
  rejected: "text-amber-700",
  callback: "text-violet-700",
  failed: "text-red-700",
}

function callStatusOf(order: QueueOrder): CallStatus {
  return order.call_status || "not_called"
}

function isConfirmed(order: QueueOrder) {
  return order.order_status === "confirmed"
}

// Already called today (a customer who asked for a call back is the exception).
function wasCalledToday(order: QueueOrder, todayStart: number) {
  if (!order.last_call_at || callStatusOf(order) === "callback") {
    return false
  }

  return new Date(order.last_call_at).getTime() >= todayStart
}

// ---- Booking helpers (same rules as the Dispatch Board) ----

const RAIN_CATEGORIES = ["rain suit", "rain coat"]

function isRainCategoryOrder(order: QueueOrder) {
  return order.items?.some((item) => {
    const category = String(item.category || "").toLowerCase()
    const name = String(item.name || "").toLowerCase()

    return RAIN_CATEGORIES.some(
      (rainCategory) =>
        category.includes(rainCategory) || name.includes(rainCategory)
    )
  })
}

// Product text sent to the courier, e.g. "Helmet - x1 - Black 70cc"
function bookingDetails(order: QueueOrder) {
  if (!order.items?.length) {
    return "Order"
  }

  const bikeSpecs = (order.bike_specifications || "").trim()

  return order.items
    .map((item) => {
      const color = item.color ? capitalize(String(item.color)) : ""

      const colorAndBike = bikeSpecs
        ? [color, bikeSpecs].filter(Boolean).join(" ")
        : color
          ? `Color: ${color}`
          : ""

      const parts = [
        item.name || "Product",
        item.quantity ? `x${item.quantity}` : "",
        colorAndBike,
        item.size ? `Size: ${item.size}` : "",
      ].filter(Boolean)

      return parts.join(" - ")
    })
    .join(", ")
}

function bookLabel(order: QueueOrder) {
  return isConfirmed(order) ? "Book shipment" : "Confirm & Book"
}

function itemsTotal(items: OrderItem[]) {
  return (items || []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
    0
  )
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function itemsSummary(order: QueueOrder) {
  if (!order.items?.length) {
    return "Order"
  }

  return order.items
    .map((item) => {
      const parts = [
        item.name || "Product",
        item.quantity ? `x${item.quantity}` : "",
        item.color ? capitalize(String(item.color)) : "",
        item.size ? `Size: ${item.size}` : "",
      ].filter(Boolean)

      return parts.join(" - ")
    })
    .join(", ")
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("en-PK").format(Number(value || 0))
}

function formatWhen(dateStr?: string | null) {
  if (!dateStr) {
    return "-"
  }

  return new Date(dateStr).toLocaleString("en-PK", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })
}

export default function CallingQueuePage() {
  const [orders, setOrders] = useState<QueueOrder[]>([])
  const [state, setState] = useState<CallingState | null>(null)
  const [attempts, setAttempts] = useState<CallAttempt[]>([])

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [search, setSearch] = useState("")
  const [listFilter, setListFilter] = useState<ListFilter>("available")
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const [busy, setBusy] = useState<string | null>(null)

  const [typeFilter, setTypeFilter] = useState<OrderTypeFilter>("all")
  const [editingOrder, setEditingOrder] = useState<QueueOrder | null>(null)

  // Remembered per browser. The page shows a loading screen first, so reading
  // storage here cannot cause a mismatch with the server-rendered page.
  const [mode, setMode] = useState<CallMode>(() => {
    try {
      if (
        typeof window !== "undefined" &&
        window.localStorage.getItem("calling_mode") === "laptop"
      ) {
        return "laptop"
      }
    } catch {
      // browser storage not available
    }

    return "phone"
  })

  // Current time, refreshed every few seconds. Kept in state so that render
  // stays pure (calling Date.now() while rendering breaks the build lint rule).
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000)

    return () => clearInterval(timer)
  }, [])

  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

  const [settingsDraft, setSettingsDraft] = useState<{
    ring: string
    attempts: string
  } | null>(null)

  const [callers, setCallers] = useState<Caller[]>([])
  const [calledInfo, setCalledInfo] = useState<Record<string, CalledInfo>>({})
  const [calledFilter, setCalledFilter] = useState<CalledFilter>("all")

  function showMessage(text: string) {
    setMessage(text)
    setTimeout(() => setMessage(""), 4000)
  }

  function showError(text: string) {
    setError(text)
    setTimeout(() => setError(""), 6000)
  }

  const refresh = useCallback(async (silent = true) => {
    try {
      if (!silent) {
        setRefreshing(true)
      }

      // Calls made since midnight today (Pakistan time)
      const todayStartIso = new Date(
        startOfTodayPkt(Date.now())
      ).toISOString()

      const [ordersRes, stateRes, callersRes, attemptsRes] = await Promise.all([
        supabaseClient
          .from("orders")
          .select("*")
          .eq("dispatched", false)
          .or(
            "order_status.eq.pending,order_status.eq.confirmed,order_status.is.null"
          )
          .order("created_at", { ascending: false })
          .limit(1000),

        supabaseClient.from("calling_state").select("*").eq("id", 1).single(),

        supabaseClient.from("callers").select("*").order("id"),

        supabaseClient
          .from("call_attempts")
          .select("*")
          .gte("started_at", todayStartIso)
          .order("started_at", { ascending: false })
          .limit(1000),
      ])

      if (ordersRes.error) throw ordersRes.error
      if (stateRes.error) throw stateRes.error

      if (callersRes.error) {
        throw new Error(
          "Could not load the callers. Run calling-migration-3.sql in Supabase."
        )
      }

      if (attemptsRes.error) throw attemptsRes.error

      const loadedOrders = ((ordersRes.data || []) as QueueOrder[]).map(
        (order) => ({
          ...order,
          items: Array.isArray(order.items) ? order.items : [],
        })
      )

      const loadedState = stateRes.data as CallingState

      const todayRows = (attemptsRes.data || []) as CallAttempt[]

      // Who today's calls were to. Loaded by id so customers whose order is
      // already booked (and no longer in the list above) still show their name.
      const calledIds = Array.from(
        new Set(todayRows.map((attempt) => String(attempt.order_id)))
      )

      const info: Record<string, CalledInfo> = {}

      for (let i = 0; i < calledIds.length; i += 100) {
        const { data: infoRows, error: infoError } = await supabaseClient
          .from("orders")
          .select("id,name,phone,city,total,order_status,dispatched")
          .in("id", calledIds.slice(i, i + 100))

        if (infoError) {
          console.error("Could not load names for today's calls:", infoError)
          break
        }

        for (const row of infoRows || []) {
          info[String(row.id)] = row as CalledInfo
        }
      }

      setOrders(loadedOrders)
      setState(loadedState)
      setCallers((callersRes.data || []) as Caller[])
      setAttempts(todayRows)
      setCalledInfo(info)

      setSettingsDraft(
        (current) =>
          current || {
            ring: String(loadedState.ring_timeout_seconds),
            attempts: String(loadedState.max_attempts),
          }
      )
    } catch (err: any) {
      console.error("Calling queue refresh error:", err)

      if (!silent) {
        showError(err?.message || "Failed to load the calling queue.")
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    refresh(false)

    const timer = setInterval(() => refresh(true), POLL_MS)

    return () => clearInterval(timer)
  }, [refresh])

  const maxAttempts = state?.max_attempts ?? 3

  const queued = useMemo(
    () => orders.filter((order) => order.in_call_queue),
    [orders]
  )

  const callingNow = useMemo(
    () => orders.filter((order) => callStatusOf(order) === "calling"),
    [orders]
  )

  const answeredOrders = useMemo(
    () => orders.filter((order) => callStatusOf(order) === "answered"),
    [orders]
  )

  const waitingToCall = useMemo(
    () =>
      queued.filter((order) => {
        const status = callStatusOf(order)

        return (
          (status === "not_called" ||
            status === "no_answer" ||
            status === "callback") &&
          Number(order.call_attempts || 0) < maxAttempts
        )
      }),
    [queued, maxAttempts]
  )

  const gaveUp = useMemo(
    () =>
      queued.filter(
        (order) =>
          callStatusOf(order) === "no_answer" &&
          Number(order.call_attempts || 0) >= maxAttempts
      ),
    [queued, maxAttempts]
  )

  const notInQueue = useMemo(
    () =>
      orders.filter(
        (order) =>
          !order.in_call_queue &&
          callStatusOf(order) !== "calling" &&
          callStatusOf(order) !== "answered"
      ),
    [orders]
  )

  const notInQueuePending = useMemo(
    () => notInQueue.filter((order) => !isConfirmed(order)),
    [notInQueue]
  )

  const notInQueueConfirmed = useMemo(
    () => notInQueue.filter((order) => isConfirmed(order)),
    [notInQueue]
  )

  // Midnight today (Pakistan time). Based on `now` so it rolls over by itself.
  const todayStart = startOfTodayPkt(now)

  // Still to be called today, in the order they will be called (the same order
  // the phone app uses). Anyone already called today is not in this list.
  const remainingToday = useMemo(() => {
    const list = waitingToCall.filter(
      (order) => !wasCalledToday(order, todayStart)
    )

    list.sort((a, b) => {
      const aTime = a.next_call_at ? new Date(a.next_call_at).getTime() : 0
      const bTime = b.next_call_at ? new Date(b.next_call_at).getTime() : 0

      if (aTime !== bTime) {
        return aTime - bTime
      }

      return (
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      )
    })

    return list
  }, [waitingToCall, todayStart])

  // Laptop mode: the customer who is due next.
  const nextDue = useMemo(
    () =>
      remainingToday.find(
        (order) =>
          !order.next_call_at || new Date(order.next_call_at).getTime() <= now
      ),
    [remainingToday, now]
  )

  // Today's calls, one line per customer (latest call), for the counters.
  const calledTodayStats = useMemo(() => {
    const latest = new Map<string, CallAttempt>()

    // attempts are newest first, so the first one seen per customer is the latest
    for (const attempt of attempts) {
      const key = String(attempt.order_id)

      if (!latest.has(key)) {
        latest.set(key, attempt)
      }
    }

    let answered = 0
    let noAnswer = 0

    latest.forEach((attempt) => {
      const group = outcomeGroup(attempt.outcome)

      if (group === "answered") {
        answered += 1
      } else if (group === "no_answer") {
        noAnswer += 1
      }
    })

    return { total: latest.size, answered, noAnswer }
  }, [attempts])

  // Per phone: how many customers each caller called today (each customer once)
  const callerStats = useMemo(() => {
    const seen = new Set<string>()
    const stats: Record<
      string,
      { total: number; answered: number; noAnswer: number }
    > = {}

    // attempts are newest first
    for (const attempt of attempts) {
      const callerKey = attempt.caller || "caller1"
      const key = `${callerKey}:${attempt.order_id}`

      if (seen.has(key)) {
        continue
      }

      seen.add(key)

      const entry =
        stats[callerKey] ||
        (stats[callerKey] = { total: 0, answered: 0, noAnswer: 0 })

      entry.total += 1

      const group = outcomeGroup(attempt.outcome)

      if (group === "answered") {
        entry.answered += 1
      } else if (group === "no_answer") {
        entry.noAnswer += 1
      }
    }

    return stats
  }, [attempts])

  const anyRunning = callers.some((caller) => caller.running)

  const pausedCallers = callers.filter(
    (caller) => !caller.running && caller.paused_reason === "answered"
  )

  function callerLabel(id?: string | null) {
    if (!id) {
      return ""
    }

    if (id === "laptop") {
      return "Laptop"
    }

    return callers.find((caller) => caller.id === id)?.name || id
  }

  const visibleCalled = useMemo(
    () =>
      attempts.filter(
        (attempt) =>
          calledFilter === "all" || outcomeGroup(attempt.outcome) === calledFilter
      ),
    [attempts, calledFilter]
  )

  const visibleOrders = useMemo(() => {
    const query = search.trim().toLowerCase()

    return orders.filter((order) => {
      if (listFilter === "available") {
        if (order.in_call_queue || callStatusOf(order) === "calling") {
          return false
        }
      }

      if (listFilter === "queued" && !order.in_call_queue) {
        return false
      }

      if (typeFilter === "pending" && isConfirmed(order)) {
        return false
      }

      if (typeFilter === "confirmed" && !isConfirmed(order)) {
        return false
      }

      if (!query) {
        return true
      }

      return [order.name, order.phone, order.city, order.address]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query)
    })
  }, [orders, search, listFilter, typeFilter])

  const ordersById = useMemo(() => {
    const map = new Map<string, QueueOrder>()

    orders.forEach((order) => map.set(String(order.id), order))

    return map
  }, [orders])

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })
  }

  const allVisibleSelected =
    visibleOrders.length > 0 &&
    visibleOrders.every((order) => selected.has(order.id))

  function toggleSelectAllVisible() {
    setSelected((current) => {
      const next = new Set(current)

      if (allVisibleSelected) {
        visibleOrders.forEach((order) => next.delete(order.id))
      } else {
        visibleOrders.forEach((order) => next.add(order.id))
      }

      return next
    })
  }

  async function updateOrders(ids: string[], patch: Record<string, unknown>) {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)

      const { error: updateError } = await supabaseClient
        .from("orders")
        .update(patch)
        .in("id", chunk)

      if (updateError) {
        throw updateError
      }
    }
  }

  async function runAction(
    key: string,
    action: () => Promise<string | void>
  ) {
    try {
      setBusy(key)
      setError("")

      const text = await action()

      await refresh(true)

      if (text) {
        showMessage(text)
      }
    } catch (err: any) {
      console.error(`Calling action "${key}" failed:`, err)

      showError(err?.message || "Something went wrong.")
    } finally {
      setBusy(null)
    }
  }

  function addToQueue(ids: string[], label: string) {
    const eligible = ids.filter((id) => {
      const order = ordersById.get(id)

      return (
        order && !order.in_call_queue && callStatusOf(order) !== "calling"
      )
    })

    if (eligible.length === 0) {
      showError("Nothing to add. Those orders are already in the queue.")
      return
    }

    runAction("add", async () => {
      await updateOrders(eligible, {
        in_call_queue: true,
        call_status: "not_called",
        call_attempts: 0,
        next_call_at: null,
      })

      setSelected(new Set())

      return `${eligible.length} order${eligible.length === 1 ? "" : "s"} added to the queue (${label}).`
    })
  }

  function removeFromQueue(ids: string[]) {
    const eligible = ids.filter((id) => {
      const order = ordersById.get(id)

      return order && order.in_call_queue && callStatusOf(order) !== "calling"
    })

    if (eligible.length === 0) {
      showError("Nothing to remove.")
      return
    }

    runAction("remove", async () => {
      await updateOrders(eligible, { in_call_queue: false })

      setSelected(new Set())

      return `${eligible.length} order${eligible.length === 1 ? "" : "s"} removed from the queue.`
    })
  }

  // False (with a message) when there is nobody to call right now.
  function somethingToCall() {
    if (remainingToday.length === 0 && callingNow.length === 0) {
      showError(
        queued.length === 0
          ? "Add orders to the queue before starting."
          : "Everyone in the queue has already been called today. They will be called again tomorrow."
      )

      return false
    }

    return true
  }

  // Each caller (phone) has its own Start / Stop.
  function startCaller(caller: Caller) {
    if (!somethingToCall()) {
      return
    }

    runAction(`start-${caller.id}`, async () => {
      const { error: startError } = await supabaseClient
        .from("callers")
        .update({
          running: true,
          paused_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", caller.id)

      if (startError) {
        throw startError
      }

      return `${caller.name} started. Its phone app will begin calling.`
    })
  }

  function stopCaller(caller: Caller) {
    runAction(`stop-${caller.id}`, async () => {
      const { error: stopError } = await supabaseClient
        .from("callers")
        .update({
          running: false,
          paused_reason: "manual",
          updated_at: new Date().toISOString(),
        })
        .eq("id", caller.id)

      if (stopError) {
        throw stopError
      }

      return `${caller.name} stopped. A call already in progress will finish.`
    })
  }

  // Start or stop both phones together.
  function setAllCallers(run: boolean) {
    if (run && !somethingToCall()) {
      return
    }

    runAction("all-callers", async () => {
      const { error: allError } = await supabaseClient
        .from("callers")
        .update({
          running: run,
          paused_reason: run ? null : "manual",
          updated_at: new Date().toISOString(),
        })
        .in(
          "id",
          callers.map((caller) => caller.id)
        )

      if (allError) {
        throw allError
      }

      return run
        ? "Both callers started."
        : "Both callers stopped. Calls already in progress will finish."
    })
  }

  // Which SIM this phone dials from: 0 = SIM 1, 1 = SIM 2.
  function changeCallerSim(caller: Caller, slot: number) {
    runAction(`sim-${caller.id}`, async () => {
      const { error: simError } = await supabaseClient
        .from("callers")
        .update({ sim_slot: slot, updated_at: new Date().toISOString() })
        .eq("id", caller.id)

      if (simError) {
        throw simError
      }

      return `${caller.name} will call from SIM ${slot + 1}.`
    })
  }

  /*
   * CONFIRM + BOOK SHIPMENT
   *
   * Books the courier right after the call, using the same courier routes,
   * rules and WhatsApp dispatch message as the Dispatch Board.
   */

  function bookOrder(order: QueueOrder) {
    if (order.dispatched) {
      showError("This order has already been booked.")
      return
    }

    if (order.order_status === "cancelled") {
      showError("Cancelled orders cannot be booked.")
      return
    }

    const proceed = window.confirm(
      `${isConfirmed(order) ? "Book shipment" : "Confirm and book shipment"} for ${order.name}?\n\n` +
        `${order.address}, ${order.city}\n` +
        `Cash on delivery: Rs. ${formatPrice(order.total)}\n\n` +
        `This sends the order to the courier.`
    )

    if (!proceed) {
      return
    }

    runAction(`book-${order.id}`, async () => {
      // 1) Confirm first if the customer has just agreed on the call
      if (!isConfirmed(order)) {
        const { error: confirmError } = await supabaseClient
          .from("orders")
          .update({ order_status: "confirmed" })
          .eq("id", order.id)

        if (confirmError) {
          throw confirmError
        }
      }

      // 2) Courier rules: Rain Suit / Rain Coat always PostEx + KHAN_ZAIB
      const isRainOrder = isRainCategoryOrder(order)

      const effectiveProvider = isRainOrder
        ? "postex"
        : order.courier_provider || "postex"

      const totalItems =
        order.items?.reduce(
          (sum, item) => sum + Number(item.quantity || 1),
          0
        ) || 1

      const payload: Record<string, any> = {
        orderId: order.id,
        orderRefNumber: `BIN-${String(order.id).slice(0, 8).toUpperCase()}`,
        invoicePayment: String(order.total),
        orderDetail: bookingDetails(order),
        customerName: order.name,
        customerPhone: order.phone,
        deliveryAddress: order.address,
        transactionNotes: "Allowed To Open",
        cityName: order.city,
        invoiceDivision: 1,
        items: totalItems,
        weight: Math.max(totalItems * 0.3, 0.5),
        orderType: "Normal",
        pickupAddressCode: "001",
        pickupAddress: "House # 44 5/f1 Orangi Town Karachi",
      }

      if (isRainOrder) {
        payload.accountKey = "KHAN_ZAIB"
      }

      const endpoint =
        effectiveProvider === "nextstep"
          ? "/api/nextstep/create"
          : "/api/postex/create"

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result?.statusMessage ||
            result?.message ||
            "Courier booking failed. The order is confirmed but not booked."
        )
      }

      const dist = result?.dist || {}

      const trackingNumber =
        dist?.trackingNumber ||
        dist?.tracking_number ||
        dist?.trackingNo ||
        dist?.order?.trackingNumber ||
        dist?.order?.tracking_number ||
        result?.trackingNumber ||
        result?.tracking_number ||
        null

      // 3) Save the booking on the order (and take it out of the calling queue)
      let { error: updateError } = await supabaseClient
        .from("orders")
        .update({
          dispatched: true,
          order_status: "confirmed",
          tracking_number: trackingNumber,
          courier_provider: effectiveProvider,
          in_call_queue: false,
        })
        .eq("id", order.id)

      // Same compatibility fallback as the Dispatch Board
      if (
        updateError &&
        updateError.message?.toLowerCase().includes("courier_provider")
      ) {
        const fallback = await supabaseClient
          .from("orders")
          .update({
            dispatched: true,
            order_status: "confirmed",
            tracking_number: trackingNumber,
            in_call_queue: false,
          })
          .eq("id", order.id)

        updateError = fallback.error
      }

      if (updateError) {
        throw new Error(
          `The courier booked this order${trackingNumber ? ` (tracking ${trackingNumber})` : ""}, but saving it failed: ${updateError.message}. Do not book it again; update it on the Dispatch Board.`
        )
      }

      // Close any call that is still open for this order
      await supabaseClient
        .from("call_attempts")
        .update({ outcome: "answered", ended_at: new Date().toISOString() })
        .eq("order_id", String(order.id))
        .eq("outcome", "calling")

      setEditingOrder(null)

      // 4) Dispatch WhatsApp message (a failure here never undoes the booking)
      if (!trackingNumber) {
        return "Shipment booked, but no tracking number was returned. WhatsApp was not sent."
      }

      try {
        const trackingLink =
          effectiveProvider === "nextstep"
            ? "https://nextstepcourier.com/"
            : "https://postex.pk/tracking"

        const whatsappResponse = await fetch("/api/whatsapp/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: order.phone,
            orderId: order.id,
            trackingNumber,
            courier: effectiveProvider === "nextstep" ? "NextStep" : "PostEx",
            trackingLink,
          }),
        })

        if (!whatsappResponse.ok) {
          return `Shipment booked. Tracking: ${trackingNumber}. WhatsApp notification failed.`
        }

        return `Shipment booked and WhatsApp sent. Tracking: ${trackingNumber}`
      } catch {
        return `Shipment booked. Tracking: ${trackingNumber}. WhatsApp notification could not be sent.`
      }
    })
  }

  // After a call is handled, clear the "answered" flag so the order leaves that list.
  function confirmAnswered(order: QueueOrder) {
    runAction(`confirm-${order.id}`, async () => {
      const { error: confirmError } = await supabaseClient
        .from("orders")
        .update({
          order_status: "confirmed",
          in_call_queue: false,
          call_status: "not_called",
          call_attempts: 0,
          next_call_at: null,
        })
        .eq("id", order.id)

      if (confirmError) {
        throw confirmError
      }

      return `Order of ${order.name} confirmed.`
    })
  }

  // For orders that were already confirmed: just clear them from the answered list.
  function markDone(order: QueueOrder) {
    runAction(`done-${order.id}`, async () => {
      await updateOrders([order.id], {
        in_call_queue: false,
        call_status: "not_called",
        call_attempts: 0,
        next_call_at: null,
      })

      return `${order.name} marked as done.`
    })
  }

  /*
   * EDIT ORDER (works during a call: changes name, phone, address, products, total)
   */

  function updateEditingItem(
    index: number,
    field: keyof OrderItem,
    value: string | number
  ) {
    if (!editingOrder) {
      return
    }

    const items = [...(editingOrder.items || [])]

    items[index] = {
      ...items[index],
      [field]: value,
    }

    setEditingOrder({ ...editingOrder, items })
  }

  function removeEditingItem(index: number) {
    if (!editingOrder) {
      return
    }

    setEditingOrder({
      ...editingOrder,
      items: (editingOrder.items || []).filter(
        (_, itemIndex) => itemIndex !== index
      ),
    })
  }

  function addEditingItem() {
    if (!editingOrder) {
      return
    }

    setEditingOrder({
      ...editingOrder,
      items: [
        ...(editingOrder.items || []),
        { name: "", price: 0, quantity: 1, color: "", size: "" },
      ],
    })
  }

  function saveEdit() {
    if (!editingOrder) {
      return
    }

    const order = editingOrder

    runAction(`edit-${order.id}`, async () => {
      const cleanedItems = (order.items || []).map((item) => ({
        ...item,
        price: Number(item.price || 0),
        quantity: Number(item.quantity || 1),
      }))

      const { error: editError } = await supabaseClient
        .from("orders")
        .update({
          name: order.name,
          phone: order.phone,
          email: order.email || null,
          city: order.city,
          address: order.address,
          total: Number(order.total),
          bike_specifications: order.bike_specifications || null,
          items: cleanedItems,
        })
        .eq("id", order.id)

      if (editError) {
        throw editError
      }

      setEditingOrder(null)

      return "Order updated."
    })
  }

  function callBackLater(order: QueueOrder) {
    runAction(`callback-${order.id}`, async () => {
      await updateOrders([order.id], {
        call_status: "callback",
        in_call_queue: true,
        next_call_at: new Date(Date.now() + 30 * 60000).toISOString(),
      })

      return `${order.name} will be called back in about 30 minutes.`
    })
  }

  function cancelAnswered(order: QueueOrder) {
    if (!window.confirm(`Cancel order of ${order.name}?`)) {
      return
    }

    runAction(`cancel-${order.id}`, async () => {
      const { error: cancelError } = await supabaseClient
        .from("orders")
        .update({ order_status: "cancelled", in_call_queue: false })
        .eq("id", order.id)

      if (cancelError) {
        throw cancelError
      }

      return `Order of ${order.name} cancelled.`
    })
  }

  /*
   * CALL MODE + LAPTOP CALLING
   *
   * In laptop mode the Android app is not used: you click "Call from laptop",
   * the computer's calling app (for example Phone Link) dials, and you tell the
   * page how the call went.
   */

  function changeMode(next: CallMode) {
    setMode(next)

    try {
      window.localStorage.setItem("calling_mode", next)
    } catch {
      // browser storage not available
    }

    // The phone apps must not dial by themselves while you are calling from the laptop.
    if (next === "laptop" && callers.some((caller) => caller.running)) {
      setAllCallers(false)
    }
  }

  // Runs when you click "Call from laptop" (the dial link opens by itself).
  function laptopDialStarted(order: QueueOrder) {
    const attemptNumber = Number(order.call_attempts || 0) + 1

    runAction(`laptop-${order.id}`, async () => {
      const { error: orderError } = await supabaseClient
        .from("orders")
        .update({
          call_status: "calling",
          call_attempts: attemptNumber,
          last_call_at: new Date().toISOString(),
          next_call_at: null,
          last_caller: "laptop",
        })
        .eq("id", order.id)

      if (orderError) {
        throw orderError
      }

      // sim_slot -1 means "dialed from the laptop"
      const { error: attemptError } = await supabaseClient
        .from("call_attempts")
        .insert({
          order_id: String(order.id),
          phone: order.phone,
          attempt_number: attemptNumber,
          sim_slot: -1,
          caller: "laptop",
          notes: "Dialed from laptop",
        })

      if (attemptError) {
        throw attemptError
      }
    })
  }

  function finishLaptopCall(
    order: QueueOrder,
    outcome: "answered" | "no_answer" | "callback" | "failed"
  ) {
    runAction(`finish-${order.id}`, async () => {
      const now = Date.now()
      const nowIso = new Date(now).toISOString()

      // Close the latest open call record for this order.
      const { data: openAttempts, error: openError } = await supabaseClient
        .from("call_attempts")
        .select("id")
        .eq("order_id", String(order.id))
        .eq("outcome", "calling")
        .order("started_at", { ascending: false })
        .limit(1)

      if (openError) {
        throw openError
      }

      if (openAttempts && openAttempts.length > 0) {
        const { error: closeError } = await supabaseClient
          .from("call_attempts")
          .update({ outcome, ended_at: nowIso })
          .eq("id", openAttempts[0].id)

        if (closeError) {
          throw closeError
        }
      }

      let patch: Record<string, unknown>

      if (outcome === "answered") {
        patch = { call_status: "answered", in_call_queue: false, next_call_at: null }
      } else if (outcome === "no_answer") {
        patch = {
          call_status: "no_answer",
          // One call per customer per day: try again tomorrow.
          next_call_at: new Date(startOfTomorrowPkt(now)).toISOString(),
        }
      } else if (outcome === "callback") {
        patch = {
          call_status: "callback",
          next_call_at: new Date(now + 30 * 60000).toISOString(),
        }
      } else {
        patch = { call_status: "failed", next_call_at: null }
      }

      await updateOrders([order.id], patch)

      return "Call saved."
    })
  }

  function saveSettings() {
    if (!settingsDraft) {
      return
    }

    const ring = Number(settingsDraft.ring)
    const maxTries = Number(settingsDraft.attempts)

    if (!(ring >= 20 && ring <= 120)) {
      showError("Ring time must be between 20 and 120 seconds.")
      return
    }

    if (!(maxTries >= 1 && maxTries <= 10)) {
      showError("Days of trying must be between 1 and 10.")
      return
    }

    runAction("settings", async () => {
      const { error: settingsError } = await supabaseClient
        .from("calling_state")
        .update({
          ring_timeout_seconds: ring,
          max_attempts: maxTries,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1)

      if (settingsError) {
        throw settingsError
      }

      return "Calling settings saved."
    })
  }

  return (
    <div className="min-h-screen bg-[#f6f5f2] p-3 sm:p-5 lg:p-6">
      <div className="mx-auto max-w-[1400px]">

        {/* HEADER */}

        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
              Calling Queue
            </h1>

            <p className="mt-1 text-sm text-gray-500">
              Auto-call pending and confirmed orders from your phone, one customer at a time
            </p>
          </div>

          <button
            onClick={() => refresh(false)}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>

        {message && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
            <CheckCircle2 className="h-5 w-5" />
            {message}
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="h-5 w-5" />
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex min-h-[400px] items-center justify-center rounded-xl border bg-white shadow-sm">
            <div className="flex items-center gap-2 text-gray-500">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading calling queue...
            </div>
          </div>
        ) : !state ? (
          <div className="rounded-xl border border-red-200 bg-white p-6 text-sm text-red-700 shadow-sm">
            Could not load the calling settings. Make sure you ran all three
            SQL migrations (calling-migration.sql, calling-migration-2.sql and
            calling-migration-3.sql) in Supabase.
          </div>
        ) : (
          <>
            {/* CONTROL */}

            <div className="mb-5 rounded-xl border bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-gray-500">
                  Call using:
                </span>

                <div className="inline-flex rounded-lg bg-gray-100 p-1">
                  <button
                    onClick={() => changeMode("phone")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold ${
                      mode === "phone"
                        ? "bg-white text-gray-900 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    Phone app (automatic)
                  </button>

                  <button
                    onClick={() => changeMode("laptop")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold ${
                      mode === "laptop"
                        ? "bg-white text-gray-900 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    <Laptop className="h-3.5 w-3.5" />
                    Laptop (click to dial)
                  </button>
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-gray-500">
                  Ring {state.ring_timeout_seconds}s · one call per customer per
                  day · up to {state.max_attempts} days · both phones share one
                  queue
                </span>

                {mode === "phone" && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setAllCallers(true)}
                      disabled={busy === "all-callers"}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start both
                    </button>

                    <button
                      onClick={() => setAllCallers(false)}
                      disabled={busy === "all-callers"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop both
                    </button>
                  </div>
                )}
              </div>

              {mode === "laptop" ? (
                <p className="max-w-xl rounded-lg bg-gray-50 p-3 text-xs text-gray-500">
                  Laptop mode: the phone apps are not used. Click{" "}
                  <span className="font-semibold">Call from laptop</span> for
                  each customer below.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {callers.map((caller) => {
                    const online =
                      !!caller.last_seen &&
                      now - new Date(caller.last_seen).getTime() <
                        ONLINE_WINDOW_MS

                    const pausedAnswered =
                      !caller.running && caller.paused_reason === "answered"

                    const stats = callerStats[caller.id] || {
                      total: 0,
                      answered: 0,
                      noAnswer: 0,
                    }

                    const activeCall = callingNow.find(
                      (order) => order.last_caller === caller.id
                    )

                    return (
                      <div
                        key={caller.id}
                        className={`rounded-xl border-2 p-3 ${
                          caller.running
                            ? "border-emerald-200"
                            : pausedAnswered
                              ? "border-amber-200"
                              : "border-gray-200"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-gray-900">
                            {caller.name}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              online ? "text-emerald-700" : "text-gray-400"
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                online ? "bg-emerald-500" : "bg-gray-300"
                              }`}
                            />
                            {online ? "Phone online" : "Phone offline"}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-bold ${
                              caller.running
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : pausedAnswered
                                  ? "border-amber-200 bg-amber-50 text-amber-700"
                                  : "border-gray-200 bg-gray-100 text-gray-600"
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                caller.running
                                  ? "animate-pulse bg-emerald-500"
                                  : pausedAnswered
                                    ? "bg-amber-500"
                                    : "bg-gray-400"
                              }`}
                            />
                            {caller.running
                              ? "Running"
                              : pausedAnswered
                                ? "Stopped: customer answered"
                                : "Stopped"}
                          </span>

                          <select
                            value={caller.sim_slot}
                            onChange={(e) =>
                              changeCallerSim(caller, Number(e.target.value))
                            }
                            title="Which SIM this phone calls from"
                            className="h-7 rounded-lg border border-gray-200 bg-white px-2 text-xs font-semibold text-gray-700 outline-none"
                          >
                            <option value={0}>Calls from SIM 1</option>
                            <option value={1}>Calls from SIM 2</option>
                          </select>
                        </div>

                        <p className="mt-2 text-xs font-semibold text-gray-700">
                          {activeCall
                            ? `Calling ${activeCall.name}`
                            : "Not on a call"}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          Today: {stats.total} called · {stats.answered}{" "}
                          answered · {stats.noAnswer} no answer
                        </p>

                        <div className="mt-3">
                          {caller.running ? (
                            <button
                              onClick={() => stopCaller(caller)}
                              disabled={busy === `stop-${caller.id}`}
                              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              {busy === `stop-${caller.id}` ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Square className="h-4 w-4" />
                              )}
                              Stop {caller.name}
                            </button>
                          ) : (
                            <button
                              onClick={() => startCaller(caller)}
                              disabled={busy === `start-${caller.id}`}
                              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {busy === `start-${caller.id}` ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Play className="h-4 w-4" />
                              )}
                              Start {caller.name}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {[
                  ["Not in queue", notInQueue.length, "text-gray-900"],
                  ["Remaining today", remainingToday.length, "text-amber-600"],
                  ["Calling now", callingNow.length, "text-sky-600"],
                  ["Called today", calledTodayStats.total, "text-gray-900"],
                  ["Answered today", calledTodayStats.answered, "text-emerald-600"],
                  ["No answer today", calledTodayStats.noAnswer, "text-orange-600"],
                  ["Gave up", gaveUp.length, "text-rose-600"],
                ].map(([label, value, color]) => (
                  <div key={label as string} className="rounded-lg bg-gray-50 p-3">
                    <p className="text-xs font-semibold text-gray-500">
                      {label}
                    </p>
                    <p className={`mt-1 text-2xl font-black ${color}`}>
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* CALLING NOW */}

            <div className="mb-5">
              {callingNow.length > 0 ? (
                <div className="space-y-4">
                  {callingNow.map((currentCall) => (
                <div
                  key={currentCall.id}
                  className="overflow-hidden rounded-xl border-2 border-sky-300 bg-white shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 bg-sky-50 px-4 py-2.5 text-sm font-bold text-sky-700">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <PhoneCall className="h-4 w-4 animate-pulse" />
                      Calling now · attempt{" "}
                      {Number(currentCall.call_attempts || 1)} of {maxAttempts}
                      {currentCall.last_caller && (
                        <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                          {callerLabel(currentCall.last_caller)}
                        </span>
                      )}
                      {isConfirmed(currentCall) && (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Confirmed order
                        </span>
                      )}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setEditingOrder({ ...currentCall })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit order
                      </button>

                      <button
                        onClick={() => bookOrder(currentCall)}
                        disabled={busy === `book-${currentCall.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-50"
                      >
                        {busy === `book-${currentCall.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Truck className="h-3.5 w-3.5" />
                        )}
                        {bookLabel(currentCall)}
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-3">
                    <div>
                      <p className="text-xl font-black text-gray-900">
                        {currentCall.name}
                      </p>

                      <p className="mt-1 text-lg font-bold text-blue-700">
                        {currentCall.phone}
                      </p>

                      <div className="mt-3 flex items-start gap-1.5 text-sm text-gray-600">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                        <span>
                          {currentCall.address},{" "}
                          <span className="font-semibold">
                            {currentCall.city}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="lg:col-span-2">
                      <p className="text-xs font-semibold text-gray-500">
                        Order
                      </p>

                      <p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
                        {itemsSummary(currentCall)}
                      </p>

                      <p className="mt-3 text-sm text-gray-500">
                        Cash on delivery:{" "}
                        <span className="text-lg font-black text-gray-900">
                          Rs. {formatPrice(currentCall.total)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {mode === "laptop" && (
                    <div className="flex flex-wrap items-center gap-2 border-t bg-gray-50 px-4 py-3">
                      <span className="text-xs font-semibold text-gray-500">
                        How did the call go?
                      </span>

                      <button
                        onClick={() => finishLaptopCall(currentCall, "answered")}
                        disabled={busy === `finish-${currentCall.id}`}
                        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Answered
                      </button>

                      <button
                        onClick={() => finishLaptopCall(currentCall, "no_answer")}
                        disabled={busy === `finish-${currentCall.id}`}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                      >
                        No answer
                      </button>

                      <button
                        onClick={() => finishLaptopCall(currentCall, "callback")}
                        disabled={busy === `finish-${currentCall.id}`}
                        className="rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                      >
                        Call back in 30 min
                      </button>

                      <button
                        onClick={() => finishLaptopCall(currentCall, "failed")}
                        disabled={busy === `finish-${currentCall.id}`}
                        className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Wrong number
                      </button>

                      <a
                        href={`tel:${toDialNumber(currentCall.phone)}`}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Dial again
                      </a>
                    </div>
                  )}
                </div>
                  ))}
                </div>
              ) : mode === "laptop" ? (
                nextDue ? (
                  <div className="rounded-xl border-2 border-orange-300 bg-white p-4 shadow-sm sm:p-5">
                    <p className="text-xs font-bold uppercase text-orange-600">
                      Next customer
                    </p>

                    <div className="mt-2 grid gap-4 lg:grid-cols-3">
                      <div>
                        <p className="text-xl font-black text-gray-900">
                          {nextDue.name}
                        </p>

                        <p className="mt-1 text-lg font-bold text-blue-700">
                          {nextDue.phone}
                        </p>

                        <p className="mt-2 text-sm text-gray-600">
                          {nextDue.address},{" "}
                          <span className="font-semibold">{nextDue.city}</span>
                        </p>
                      </div>

                      <div className="lg:col-span-2">
                        <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
                          {itemsSummary(nextDue)}
                        </p>

                        <p className="mt-2 text-sm text-gray-500">
                          Cash on delivery:{" "}
                          <span className="text-lg font-black text-gray-900">
                            Rs. {formatPrice(nextDue.total)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <a
                        href={`tel:${toDialNumber(nextDue.phone)}`}
                        onClick={() => laptopDialStarted(nextDue)}
                        className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-5 py-3 text-sm font-bold text-white hover:bg-orange-600"
                      >
                        <Phone className="h-4 w-4" />
                        Call from laptop
                      </a>

                      <button
                        onClick={() => setEditingOrder({ ...nextDue })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-3 text-xs font-bold text-gray-700 hover:bg-gray-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit order
                      </button>
                    </div>

                    <p className="mt-3 text-xs text-gray-500">
                      This opens your computer&apos;s calling app (for example
                      Phone Link), which dials through your phone. After the
                      call, press how it went.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-gray-300 bg-white p-5 text-center text-sm text-gray-500">
                    {queued.length > 0
                      ? "Everyone in the queue has been called today. The rest will be called tomorrow."
                      : "No one is due for a call right now. Add orders to the queue below."}
                  </div>
                )
              ) : (
                <div className="rounded-xl border border-dashed border-gray-300 bg-white p-5 text-center text-sm text-gray-500">
                  {anyRunning
                    ? remainingToday.length > 0
                      ? "Waiting for a phone app to pick up the next customer..."
                      : queued.length > 0
                        ? "Everyone in the queue has been called today. The rest will be called tomorrow."
                        : "No one is due for a call right now."
                    : pausedCallers.length > 0
                      ? `${pausedCallers.map((caller) => caller.name).join(" and ")} stopped because a customer answered. Handle them below, then press Start on that caller to continue.`
                      : "Both callers are stopped. Add orders below and press Start on a caller."}
                </div>
              )}
            </div>

            {/* ANSWERED, NEEDS ACTION */}

            {answeredOrders.length > 0 && (
              <div className="mb-5">
                <h2 className="mb-3 flex items-center gap-2 font-bold text-gray-900">
                  <PhoneIncoming className="h-5 w-5 text-emerald-600" />
                  Customers who answered ({answeredOrders.length})
                </h2>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {answeredOrders.map((order) => (
                    <div
                      key={order.id}
                      className="rounded-xl border-2 border-emerald-200 bg-white p-4 shadow-sm"
                    >
                      <p className="font-bold text-gray-900">{order.name}</p>

                      {order.last_caller && (
                        <p className="text-[11px] font-semibold text-emerald-700">
                          Answered on {callerLabel(order.last_caller)}
                        </p>
                      )}

                      <a
                        href={`tel:${order.phone}`}
                        className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-sm font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Phone className="h-4 w-4" />
                        {order.phone}
                      </a>

                      <p className="mt-3 line-clamp-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
                        {itemsSummary(order)}
                      </p>

                      <p className="mt-2 text-xs text-gray-500">
                        {order.address},{" "}
                        <span className="font-semibold">{order.city}</span>
                      </p>

                      <p className="mt-2 text-base font-black text-gray-900">
                        Rs. {formatPrice(order.total)}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {isConfirmed(order) ? (
                          <button
                            onClick={() => markDone(order)}
                            disabled={busy === `done-${order.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Done
                          </button>
                        ) : (
                          <button
                            onClick={() => confirmAnswered(order)}
                            disabled={busy === `confirm-${order.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirm order
                          </button>
                        )}

                        <button
                          onClick={() => callBackLater(order)}
                          disabled={busy === `callback-${order.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Call back later
                        </button>

                        <button
                          onClick={() => bookOrder(order)}
                          disabled={busy === `book-${order.id}`}
                          title="Send this order to the courier"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-50"
                        >
                          {busy === `book-${order.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Truck className="h-3.5 w-3.5" />
                          )}
                          {bookLabel(order)}
                        </button>

                        <button
                          onClick={() => setEditingOrder({ ...order })}
                          title="Edit order"
                          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>

                        <button
                          onClick={() => cancelAnswered(order)}
                          disabled={busy === `cancel-${order.id}`}
                          title="Cancel order"
                          className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ORDER SELECTION */}

            <div className="mb-5 rounded-xl border bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b p-3 lg:flex-row lg:items-center lg:justify-between">

                <div className="relative w-full lg:max-w-md">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />

                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, phone, city, address..."
                    className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pl-10 pr-3 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                  />
                </div>

                <div className="flex gap-2 overflow-x-auto">
                  {(
                    [
                      ["available", "Not in queue"],
                      ["queued", "In queue"],
                      ["all", "All orders"],
                    ] as [ListFilter, string][]
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => setListFilter(value)}
                      className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${
                        listFilter === value
                          ? "bg-gray-900 text-white"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-b bg-gray-50 px-3 py-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="h-4 w-4"
                  />
                  Select all shown ({visibleOrders.length})
                </label>

                <span className="text-xs text-gray-400">
                  {selected.size} selected
                </span>

                <select
                  value={typeFilter}
                  onChange={(e) =>
                    setTypeFilter(e.target.value as OrderTypeFilter)
                  }
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs font-semibold text-gray-700 outline-none"
                >
                  <option value="all">Pending + Confirmed</option>
                  <option value="pending">Pending only</option>
                  <option value="confirmed">Confirmed only</option>
                </select>

                <div className="ml-auto flex flex-wrap gap-2">
                  <button
                    onClick={() => addToQueue(Array.from(selected), "selected")}
                    disabled={selected.size === 0 || busy === "add"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add selected
                  </button>

                  <button
                    onClick={() =>
                      addToQueue(
                        notInQueuePending.map((order) => order.id),
                        "all pending"
                      )
                    }
                    disabled={notInQueuePending.length === 0 || busy === "add"}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-50 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add all pending ({notInQueuePending.length})
                  </button>

                  <button
                    onClick={() =>
                      addToQueue(
                        notInQueueConfirmed.map((order) => order.id),
                        "all confirmed"
                      )
                    }
                    disabled={notInQueueConfirmed.length === 0 || busy === "add"}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add all confirmed ({notInQueueConfirmed.length})
                  </button>

                  <button
                    onClick={() => removeFromQueue(Array.from(selected))}
                    disabled={selected.size === 0 || busy === "remove"}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" />
                    Remove selected
                  </button>
                </div>
              </div>

              {visibleOrders.length === 0 ? (
                <div className="p-10 text-center text-sm text-gray-500">
                  No orders match this view.
                </div>
              ) : (
                <div className="max-h-[560px] divide-y overflow-y-auto">
                  {visibleOrders.map((order) => {
                    const status = callStatusOf(order)
                    const style = STATUS_STYLES[status]

                    return (
                      <label
                        key={order.id}
                        className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-gray-50"
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(order.id)}
                          onChange={() => toggleSelected(order.id)}
                          className="mt-1 h-4 w-4 shrink-0"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-bold text-gray-900">
                              {order.name}
                            </span>

                            <span className="text-sm font-semibold text-blue-700">
                              {order.phone}
                            </span>

                            <span className="text-xs text-gray-500">
                              {order.city}
                            </span>
                          </div>

                          <p className="mt-1 line-clamp-1 text-xs text-gray-600">
                            {itemsSummary(order)}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-sm font-black text-gray-900">
                            Rs. {formatPrice(order.total)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {isConfirmed(order) && (
                              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Confirmed
                              </span>
                            )}

                            {order.in_call_queue && (
                              <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                                In queue
                              </span>
                            )}

                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style.classes}`}
                            >
                              {style.label}
                              {Number(order.call_attempts || 0) > 0
                                ? ` ${Number(order.call_attempts)}/${maxAttempts}`
                                : ""}
                            </span>
                          </div>

                          {order.next_call_at && order.in_call_queue && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                              <Clock3 className="h-3 w-3" />
                              Next: {formatWhen(order.next_call_at)}
                            </span>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>

            {/* REMAINING TODAY + CALLED TODAY (kept apart so you can see what is left) */}

            <div className="mb-5 grid gap-4 lg:grid-cols-2">

              {/* Remaining */}

              <div className="rounded-xl border bg-white shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
                  <span className="font-bold text-gray-900">
                    Remaining to call today
                  </span>

                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">
                    {remainingToday.length} left
                  </span>
                </div>

                {remainingToday.length === 0 ? (
                  <div className="p-6 text-center text-sm text-gray-500">
                    {queued.length === 0
                      ? "Nobody is in the queue."
                      : "Everyone in the queue has been called today."}
                  </div>
                ) : (
                  <div className="max-h-[440px] divide-y overflow-y-auto">
                    {remainingToday.map((order, index) => (
                      <div
                        key={order.id}
                        className="flex items-start gap-3 px-4 py-2.5 text-sm"
                      >
                        <span className="w-6 shrink-0 pt-0.5 text-xs font-bold text-gray-400">
                          {index + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-gray-900">
                            {order.name}
                          </p>

                          <p className="text-xs text-gray-500">
                            <span className="font-semibold text-blue-700">
                              {order.phone}
                            </span>{" "}
                            · {order.city}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-xs font-black text-gray-900">
                            Rs. {formatPrice(order.total)}
                          </p>

                          {isConfirmed(order) && (
                            <p className="text-[11px] font-semibold text-emerald-700">
                              Confirmed
                            </p>
                          )}

                          {Number(order.call_attempts || 0) > 0 && (
                            <p className="text-[11px] text-gray-500">
                              Tried {Number(order.call_attempts)} of {maxAttempts}{" "}
                              days
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Called today */}

              <div className="rounded-xl border bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  <span className="font-bold text-gray-900">
                    Called today{" "}
                    <span className="text-xs font-normal text-gray-400">
                      ·{" "}
                      {new Date(now).toLocaleDateString("en-PK", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        timeZone: "Asia/Karachi",
                      })}
                    </span>
                  </span>

                  <select
                    value={calledFilter}
                    onChange={(e) =>
                      setCalledFilter(e.target.value as CalledFilter)
                    }
                    className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs font-semibold text-gray-700 outline-none"
                  >
                    <option value="all">All calls</option>
                    <option value="answered">Answered</option>
                    <option value="no_answer">No answer</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 border-b bg-gray-50 px-4 py-2 text-xs font-semibold">
                  <span className="text-gray-700">
                    {calledTodayStats.total} called
                  </span>

                  <span className="text-emerald-700">
                    {calledTodayStats.answered} answered
                  </span>

                  <span className="text-orange-600">
                    {calledTodayStats.noAnswer} no answer
                  </span>
                </div>

                {visibleCalled.length === 0 ? (
                  <div className="p-6 text-center text-sm text-gray-500">
                    {attempts.length === 0
                      ? "No calls made yet today."
                      : "No calls match this filter."}
                  </div>
                ) : (
                  <div className="max-h-[440px] divide-y overflow-y-auto">
                    {visibleCalled.map((attempt) => {
                      const info = calledInfo[String(attempt.order_id)]
                      const orderState = info ? orderStateOf(info) : null

                      return (
                        <div
                          key={attempt.id}
                          className="flex items-start gap-3 px-4 py-2.5 text-sm"
                        >
                          <span className="w-16 shrink-0 pt-0.5 text-xs text-gray-500">
                            {formatTime(attempt.started_at)}
                          </span>

                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-gray-900">
                              {info?.name || attempt.phone}
                            </p>

                            <p className="text-xs text-gray-500">
                              {attempt.phone}
                              {info?.city ? ` · ${info.city}` : ""}
                              {attempt.caller
                                ? ` · ${callerLabel(attempt.caller)}`
                                : ""}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span
                              className={`text-xs font-bold uppercase ${
                                OUTCOME_CLASSES[attempt.outcome] ||
                                "text-gray-600"
                              }`}
                            >
                              {attempt.outcome.replace("_", " ")}
                              {attempt.talk_seconds > 0
                                ? ` · ${attempt.talk_seconds}s`
                                : ""}
                            </span>

                            {orderState && (
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${orderState.classes}`}
                              >
                                {orderState.label}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* SETTINGS */}

            {settingsDraft && (
              <div className="rounded-xl border bg-white p-4 shadow-sm">
                <h2 className="mb-3 flex items-center gap-2 font-bold text-gray-900">
                  <Settings className="h-4 w-4 text-gray-500" />
                  Calling rules
                </h2>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600">
                      Ring time (seconds)
                    </label>
                    <input
                      type="number"
                      value={settingsDraft.ring}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          ring: e.target.value,
                        })
                      }
                      className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600">
                      Days to keep trying each customer (one call per day)
                    </label>
                    <input
                      type="number"
                      value={settingsDraft.attempts}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          attempts: e.target.value,
                        })
                      }
                      className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                    />
                  </div>

                </div>

                <button
                  onClick={saveSettings}
                  disabled={busy === "settings"}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  {busy === "settings" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Save rules
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* EDIT ORDER MODAL (opens from the Calling now card and answered cards) */}

      {editingOrder && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">

            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="font-bold">Edit Order</h2>

                <p className="text-xs text-gray-400">
                  Changes are saved to the order. The call is not affected.
                </p>
              </div>

              <button
                onClick={() => setEditingOrder(null)}
                className="rounded-lg p-2 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  Customer Name
                </label>
                <input
                  value={editingOrder.name || ""}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, name: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  Phone
                </label>
                <input
                  value={editingOrder.phone || ""}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, phone: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  Email
                </label>
                <input
                  value={editingOrder.email || ""}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, email: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  City
                </label>
                <input
                  value={editingOrder.city || ""}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, city: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  Address
                </label>
                <textarea
                  value={editingOrder.address || ""}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, address: e.target.value })
                  }
                  rows={4}
                  className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-gray-600">
                    Total
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      setEditingOrder({
                        ...editingOrder,
                        total: itemsTotal(editingOrder.items || []),
                      })
                    }
                    className="text-[11px] font-semibold text-orange-600 hover:underline"
                  >
                    Use products total (Rs. {formatPrice(itemsTotal(editingOrder.items || []))})
                  </button>
                </div>

                <input
                  type="number"
                  value={editingOrder.total}
                  onChange={(e) =>
                    setEditingOrder({
                      ...editingOrder,
                      total: Number(e.target.value),
                    })
                  }
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">
                  Bike Specifications
                </label>
                <input
                  value={editingOrder.bike_specifications || ""}
                  onChange={(e) =>
                    setEditingOrder({
                      ...editingOrder,
                      bike_specifications: e.target.value,
                    })
                  }
                  placeholder="70cc, 125cc..."
                  className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-gray-600">
                    Products
                  </label>

                  <button
                    type="button"
                    onClick={addEditingItem}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add product
                  </button>
                </div>

                <div className="space-y-3">
                  {(editingOrder.items || []).length === 0 && (
                    <p className="rounded-lg border border-dashed border-gray-200 p-3 text-center text-xs text-gray-400">
                      No products on this order yet.
                    </p>
                  )}

                  {(editingOrder.items || []).map((item, index) => (
                    <div
                      key={item.id || index}
                      className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          value={item.name || ""}
                          onChange={(e) =>
                            updateEditingItem(index, "name", e.target.value)
                          }
                          placeholder="Product name"
                          className="h-9 w-full rounded-lg border bg-white px-3 text-sm font-medium outline-none focus:border-orange-400"
                        />

                        <button
                          type="button"
                          onClick={() => removeEditingItem(index)}
                          title="Remove this product"
                          className="shrink-0 rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                            Price
                          </label>
                          <input
                            type="number"
                            value={item.price ?? 0}
                            onChange={(e) =>
                              updateEditingItem(
                                index,
                                "price",
                                Number(e.target.value)
                              )
                            }
                            className="h-9 w-full rounded-lg border bg-white px-2 text-sm outline-none focus:border-orange-400"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                            Quantity
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity ?? 1}
                            onChange={(e) =>
                              updateEditingItem(
                                index,
                                "quantity",
                                Number(e.target.value)
                              )
                            }
                            className="h-9 w-full rounded-lg border bg-white px-2 text-sm outline-none focus:border-orange-400"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                            Color
                          </label>
                          <input
                            value={item.color || ""}
                            onChange={(e) =>
                              updateEditingItem(index, "color", e.target.value)
                            }
                            placeholder="e.g. Red"
                            className="h-9 w-full rounded-lg border bg-white px-2 text-sm outline-none focus:border-orange-400"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                            Size
                          </label>
                          <input
                            value={item.size || ""}
                            onChange={(e) =>
                              updateEditingItem(index, "size", e.target.value)
                            }
                            placeholder="e.g. L"
                            className="h-9 w-full rounded-lg border bg-white px-2 text-sm outline-none focus:border-orange-400"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2 border-t bg-gray-50 px-5 py-4">
              <button
                onClick={() => setEditingOrder(null)}
                className="flex-1 rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold"
              >
                Cancel
              </button>

              <button
                onClick={saveEdit}
                disabled={busy === `edit-${editingOrder.id}`}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === `edit-${editingOrder.id}` ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}