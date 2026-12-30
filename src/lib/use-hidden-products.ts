"use client"
import { useEffect, useState } from "react"

// The menu and the page ask at the same time, so they share one request.
let pending: Promise<string[]> | null = null

function loadHiddenIds() {
  pending ??= fetch("/api/products/visibility")
    .then((response) => response.json())
    .then((data) => (Array.isArray(data.hiddenIds) ? data.hiddenIds : []))
    .catch(() => [])
    .finally(() => {
      pending = null
    })
  return pending
}

/** `ready` turns true once the hidden list has loaded, or failed to load (nothing is hidden then). */
export function useProductVisibility() {
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    loadHiddenIds().then((ids) => {
      setHiddenIds(ids)
      setReady(true)
    })
  }, [])
  return { hiddenIds, ready }
}

export function useHiddenProducts() {
  return useProductVisibility().hiddenIds
}
