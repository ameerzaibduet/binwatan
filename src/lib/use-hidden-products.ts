"use client"
import { useEffect, useState } from "react"
export function useHiddenProducts() {
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  useEffect(() => {
    fetch("/api/products/visibility").then((response) => response.json())
      .then((data) => setHiddenIds(Array.isArray(data.hiddenIds) ? data.hiddenIds : []))
      .catch(() => {})
  }, [])
  return hiddenIds
}
