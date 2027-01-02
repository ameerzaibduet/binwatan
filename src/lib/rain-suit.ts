import { Products } from "@/lib/products"
import { Product } from "@/types/product"

export const RAIN_SUIT_SIZES = ["Small", "Medium", "Large", "XL", "XXL"] as const

export type RainSuitSize = (typeof RAIN_SUIT_SIZES)[number]

export const RAIN_SUIT_SIZE_LABELS: Record<RainSuitSize, string> = {
  Small: "S",
  Medium: "M",
  Large: "L",
  XL: "XL",
  XXL: "XXL",
}

// Inches. Each list follows the order of RAIN_SUIT_SIZES.
const CHEST = [42, 44, 46, 48, 50]
const JACKET_LENGTH = [27, 28, 29, 30, 31]
const PANT_LENGTH = [39, 40, 41, 42, 43]

export const RAIN_SUIT_MEASUREMENTS = [
  {
    title: "Jacket",
    rows: [
      { label: "Jacket length", values: JACKET_LENGTH },
      { label: "Chest", values: CHEST },
      { label: "Shoulder", values: [17.5, 18, 18.5, 19, 19.5] },
      { label: "Sleeve length", values: [25, 25.5, 26, 26.5, 27] },
      { label: "Sleeve open", values: [4.5, 4.5, 5, 5, 5.5] },
      { label: "Bottom open", values: [20, 21, 22, 23, 24] },
    ],
  },
  {
    title: "Pants",
    rows: [
      { label: "Pant length", values: PANT_LENGTH },
      { label: "Waist (relaxed)", values: [26, 28, 30, 32, 34] },
      { label: "Waist (stretched)", values: [40, 42, 44, 46, 48] },
      { label: "Hip", values: [42, 44, 46, 48, 50] },
      { label: "Thigh", values: [25, 26, 27, 28, 29] },
      { label: "Bottom open", values: [8, 8.5, 9, 9.5, 10] },
    ],
  },
]

export type RainSuitFit = {
  chest?: number
  jacketLength?: number
  pantLength?: number
}

/**
 * Smallest size that covers every given garment measurement (inches).
 * Returns undefined when nothing was given and null when XXL is too small.
 */
export function findRainSuitSize(fit: RainSuitFit): RainSuitSize | null | undefined {
  const checks = [
    { value: fit.chest, sizes: CHEST },
    { value: fit.jacketLength, sizes: JACKET_LENGTH },
    { value: fit.pantLength, sizes: PANT_LENGTH },
  ].filter((check) => check.value !== undefined)

  if (checks.length === 0) return undefined

  // Absorbs rounding when a measurement was entered in centimetres.
  const tolerance = 0.05
  const size = RAIN_SUIT_SIZES.find((_, index) =>
    checks.every((check) => check.value! <= check.sizes[index] + tolerance)
  )
  return size ?? null
}

export function isRainSuitProduct(product: Product) {
  const category = product.category.toLowerCase().trim()

  return (
    category === "rain suites" ||
    category === "Rain Coat"
  )
}

export function cartContainsRainSuit(cart: { id: string }[]) {
  return cart.some((item) => {
    const product = Products.find((p) => p.id === item.id)
    return product ? isRainSuitProduct(product) : false
  })
}