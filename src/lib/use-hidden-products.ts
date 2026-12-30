"use client"
import { useEffect, useState } from "react"

/** `ready` turns true once the hidden list has loaded, or failed to load (nothing is hidden then). */
export function useProductVisibility() {
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    fetch("/api/products/visibility").then((response) => response.json())
      .then((data) => setHiddenIds(Array.isArray(data.hiddenIds) ? data.hiddenIds : []))
      .catch(() => {})
      .finally(() => setReady(true))
  }, [])
  return { hiddenIds, ready }
}

export function useHiddenProducts() {
  return useProductVisibility().hiddenIds
}
