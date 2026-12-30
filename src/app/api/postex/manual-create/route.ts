import { NextResponse } from "next/server"
import axios from "axios"
import { POSTEX_ACCOUNTS } from "@/lib/postexAccounts"
import { supabaseServer } from "@/utils/supabase/server"

export async function POST(req: Request) {
  let bookedTrackingNumber: string | null = null
  let sentToPostEx = false
  try {
    const body = await req.json()

    const token = POSTEX_ACCOUNTS[body.postexAccount]
    if (!token) {
      return NextResponse.json({ error: "Invalid PostEx account" }, { status: 400 })
    }

    const referenceId = String(body.referenceId || body.orderRefNumber || "").trim()
    const required = ["customerName", "customerPhone", "deliveryAddress", "cityName"]
    const missing = required.find((key) => !String(body[key] || "").trim())
    if (!referenceId || missing || !Number.isFinite(Number(body.invoicePayment)) || Number(body.items || 1) < 1 || Number(body.weight || 1) <= 0) {
      return NextResponse.json({ error: missing ? `Missing required field: ${missing}` : "Reference, valid amount, item count, and weight are required." }, { status: 400 })
    }

    const [byReference, byOrderReference] = await Promise.all([
      supabaseServer.from("manual_orders").select("id,tracking_number").eq("reference_id", referenceId).limit(1).maybeSingle(),
      supabaseServer.from("manual_orders").select("id,tracking_number").eq("order_ref_number", referenceId).limit(1).maybeSingle(),
    ])
    const duplicateError = byReference.error || byOrderReference.error
    const duplicate = byReference.data || byOrderReference.data
    if (duplicateError) throw duplicateError
    if (duplicate) {
      return NextResponse.json({
        error: `Reference ${referenceId} is already recorded${duplicate.tracking_number ? ` with tracking ${duplicate.tracking_number}` : ""}.`,
        duplicate: true,
        trackingNumber: duplicate.tracking_number,
      }, { status: 409 })
    }

    // 📦 PostEx Payload
    const payload = {
      orderRefNumber: referenceId,
      invoicePayment: String(body.invoicePayment),
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      deliveryAddress: body.deliveryAddress,
      cityName: body.cityName,
      items: Number(body.items),
      weight: Number(body.weight),
      orderType: "Normal",
      pickupAddressCode: "001",
      transactionNotes: "Allowed To Open",
      orderDetail: body.orderDetail,
    }

    sentToPostEx = true
    const response = await axios.post(
      "https://api.postex.pk/services/integration/api/order/v3/create-order",
      payload,
      {
        headers: {
          token,
          "Content-Type": "application/json",
        },
      }
    )

    const trackingNumber = response.data?.dist?.trackingNumber || null
    if (String(response.data?.statusCode) !== "200" || !trackingNumber) {
      return NextResponse.json({
        error: response.data?.statusMessage || "PostEx did not return a tracking number; the order was not saved.",
        postex: response.data,
      }, { status: 502 })
    }
    bookedTrackingNumber = trackingNumber

    // 💾 Save in Supabase
    const insertPayload: Record<string, unknown> = {
        postex_account: body.postexAccount,
        reference_id: referenceId,
        order_ref_number: referenceId,

        customer_name: body.customerName,
        customer_phone: body.customerPhone,
        delivery_address: body.deliveryAddress,
        city_name: body.cityName,

        invoice_payment: body.invoicePayment,
        items: body.items,
        weight: body.weight,

        order_detail: body.orderDetail,
        transaction_notes: "Allowed To Open",

        tracking_number: trackingNumber,
        dispatched: true,
        raw_response: response.data,
        courier_provider: "postex",
      }

    let { error } = await supabaseServer.from("manual_orders").insert(insertPayload)

    if (error?.message?.includes("courier_provider")) {
      delete insertPayload.courier_provider
      ;({ error } = await supabaseServer.from("manual_orders").insert(insertPayload))
    }

    if (error) throw error

    return NextResponse.json({
      success: true,
      trackingNumber,
    })

  } catch (err: any) {
    console.error("Manual Order Error:", err)
    return NextResponse.json(
      {
        error: bookedTrackingNumber
          ? `PostEx booked tracking ${bookedTrackingNumber}, but saving it to your database failed. Do not retry until this tracking number is checked in PostEx.`
          : err.response?.data?.statusMessage || err.message || "Server Error",
        trackingNumber: bookedTrackingNumber,
        // The request left, but PostEx gave no usable reply: it may or may not have been booked.
        uncertain: sentToPostEx && !bookedTrackingNumber && (!err.response || (err.response.status >= 500 && !err.response.data?.statusMessage)),
      },
      { status: 500 }
    )
  }
}
