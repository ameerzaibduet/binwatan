import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

const TIKTOK_ENDPOINT = "https://business-api.tiktok.com/open_api/v1.3/event/track/"
const TIKTOK_PIXEL_IDS = ["DCKD7EJC77U9I29AVIJ0", "DCKI12JC77UDIBEMSBQG"]
const ALLOWED_EVENTS = new Set([
  "ViewContent",
  "AddToWishlist",
  "Search",
  "AddPaymentInfo",
  "AddToCart",
  "InitiateCheckout",
  "PlaceAnOrder",
  "CompleteRegistration",
  "Purchase",
])

type IncomingEvent = {
  event?: unknown
  event_id?: unknown
  event_time?: unknown
  properties?: unknown
  user?: unknown
  page?: unknown
}

const cleanHash = (value: unknown) => {
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  return normalized ? createHash("sha256").update(normalized).digest("hex") : undefined
}

const cleanPhoneHash = (value: unknown) => {
  if (typeof value !== "string") return undefined
  let digits = value.replace(/\D/g, "")
  if (digits.startsWith("0092")) digits = digits.slice(2)
  else if (digits.startsWith("0")) digits = `92${digits.slice(1)}`
  return digits ? createHash("sha256").update(digits).digest("hex") : undefined
}

export async function POST(request: NextRequest) {
  const token = process.env.TIKTOK_EVENTS_ACCESS_TOKEN
  if (!token) {
    return NextResponse.json({ error: "TikTok Events API is not configured" }, { status: 503 })
  }

  let body: IncomingEvent
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  if (typeof body.event !== "string" || !ALLOWED_EVENTS.has(body.event)) {
    return NextResponse.json({ error: "Unsupported event" }, { status: 400 })
  }

  const eventId = typeof body.event_id === "string" ? body.event_id.slice(0, 128) : ""
  if (!eventId) return NextResponse.json({ error: "event_id is required" }, { status: 400 })

  const props = body.properties && typeof body.properties === "object"
    ? body.properties as Record<string, unknown>
    : {}
  const incomingUser = body.user && typeof body.user === "object"
    ? body.user as Record<string, unknown>
    : {}
  const incomingPage = body.page && typeof body.page === "object"
    ? body.page as Record<string, unknown>
    : {}

  const user: Record<string, unknown> = {
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || undefined,
    user_agent: request.headers.get("user-agent") || undefined,
    ttclid: typeof incomingUser.ttclid === "string" ? incomingUser.ttclid.slice(0, 512) : undefined,
    ttp: typeof incomingUser.ttp === "string" ? incomingUser.ttp.slice(0, 512) : undefined,
    email: cleanHash(incomingUser.email),
    phone: cleanPhoneHash(incomingUser.phone),
  }
  const pageUrl = typeof incomingPage.url === "string" && incomingPage.url.startsWith("http")
    ? incomingPage.url.slice(0, 2048)
    : undefined

  const results = await Promise.all(TIKTOK_PIXEL_IDS.map(async (pixelId) => {
    const upstream = await fetch(TIKTOK_ENDPOINT, {
      method: "POST",
      headers: { "Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({
        event_source: "web",
        event_source_id: pixelId,
        data: [{
          event: body.event,
          event_id: eventId,
          event_time: typeof body.event_time === "number" ? body.event_time : Math.floor(Date.now() / 1000),
          user,
          page: { url: pageUrl },
          properties: props,
        }],
      }),
      cache: "no-store",
    })
    if (!upstream.ok) return false
    const result = await upstream.json()
    return result?.code === 0
  }))

  if (results.some((ok) => !ok)) {
    console.error("TikTok Events API delivery failed for one or more pixels")
    return NextResponse.json({ error: "TikTok rejected the event" }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
