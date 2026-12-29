type OrderItem = {
  name?: string | null
  category?: string | null
}

export function getWebsitePostExAccount(items: unknown): "Khan Zaib" | "Website default" {
  if (!Array.isArray(items)) return "Website default"
  const usesKhanZaib = (items as OrderItem[]).some((item) => {
    const category = String(item?.category || "").toLowerCase()
    const name = String(item?.name || "").toLowerCase()
    return [category, name].some((value) => value.includes("rain suit") || value.includes("rain coat"))
  })
  return usesKhanZaib ? "Khan Zaib" : "Website default"
}
