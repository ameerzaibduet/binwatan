"use client"

import { useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { trackTikTokEvent } from "@/lib/tiktok"

export default function SearchClient() {
  const searchParams = useSearchParams()
  const query = searchParams.get("q")

  useEffect(() => {
    if (query) trackTikTokEvent("Search", { search_string: query })
  }, [query])

  if (!query) {
    return <p>Please enter a search query.</p>
  }

  return (
    <div>
      <p className="text-lg">You searched for: <strong>{query}</strong></p>
    </div>
  )
}
