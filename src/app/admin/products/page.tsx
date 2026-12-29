"use client"

import { useEffect, useMemo, useState } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { AlertTriangle, EyeOff, ImageOff, Pencil, Plus, Search, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import LoadingSpinner from "@/components/ui/LoadingSpinner"
import { formatPrice } from "@/lib/format-price"
import { Products as CatalogProducts } from "@/lib/products"

type AdminProduct = {
  id: string
  name: string
  price: number
  category: string
  image: string
  cardImage?: string
  description: string
  colors?: { name: string; default?: boolean }[]
}

type StatusFilter = "all" | "visible" | "hidden"

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "visible", label: "Visible" },
  { value: "hidden", label: "Hidden" },
]

const emptyForm = { name: "", price: "", category: "", image: "", description: "" }

const catalogIds = new Set(CatalogProducts.map((product) => product.id))

function readSavedProducts(): AdminProduct[] {
  try {
    const saved = JSON.parse(localStorage.getItem("products") || "[]")
    return Array.isArray(saved) ? saved.filter((product) => product?.id && !catalogIds.has(product.id)) : []
  } catch {
    return []
  }
}

function defaultColor(product: AdminProduct) {
  return product.colors?.find((color) => color.default)?.name || product.colors?.[0]?.name || ""
}

function ProductImage({ product }: { product: AdminProduct }) {
  const [failed, setFailed] = useState(false)
  const src = product.cardImage || product.image

  if (!src || failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-gray-500">
        <ImageOff size={24} aria-hidden />
        <span className="text-xs">No image</span>
      </div>
    )
  }

  return (
    <Image
      src={src}
      alt=""
      fill
      // Only catalog files are local; uploaded images live on an external host.
      unoptimized={!src.startsWith("/")}
      sizes="(min-width: 1280px) 240px, (min-width: 640px) 33vw, 50vw"
      className="object-cover"
      onError={() => setFailed(true)}
    />
  )
}

export default function ProductVisibilityPage() {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [savedProducts, setSavedProducts] = useState<AdminProduct[]>([])
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const [visibilityReady, setVisibilityReady] = useState(false)
  const [pendingIds, setPendingIds] = useState<string[]>([])
  const [loadError, setLoadError] = useState("")
  const [actionError, setActionError] = useState("")

  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [category, setCategory] = useState("all")

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState("")
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (localStorage.getItem("isAdmin") !== "true") {
      router.replace("/admin-login")
      return
    }

    setAuthorized(true)
    setSavedProducts(readSavedProducts())

    fetch("/api/products/visibility")
      .then((response) => {
        if (!response.ok) throw new Error("Request failed")
        return response.json()
      })
      .then((data) => {
        if (data.setupRequired) {
          setLoadError("Visibility can't be saved yet. Run supabase/product_visibility.sql in Supabase, then reload this page.")
          return
        }
        setHiddenIds(Array.isArray(data.hiddenIds) ? data.hiddenIds : [])
        setVisibilityReady(true)
      })
      .catch(() => setLoadError("Could not load which products are hidden. Check your connection and reload this page."))
  }, [router])

  const products = useMemo<AdminProduct[]>(() => [...savedProducts, ...CatalogProducts], [savedProducts])
  const categories = useMemo(() => Array.from(new Set(products.map((product) => product.category))), [products])

  // Everything except the status filter, so the tab counts match what each tab will show.
  const matching = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return products.filter((product) => {
      if (category !== "all" && product.category !== category) return false
      const text = `${product.name} ${product.category} ${defaultColor(product)} ${product.price}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [products, search, category])

  const hiddenCount = matching.filter((product) => hiddenIds.includes(product.id)).length
  const counts: Record<StatusFilter, number> = {
    all: matching.length,
    visible: matching.length - hiddenCount,
    hidden: hiddenCount,
  }
  const shown = matching.filter((product) => {
    if (status === "all") return true
    return hiddenIds.includes(product.id) === (status === "hidden")
  })

  const persist = (next: AdminProduct[]) => {
    setSavedProducts(next)
    localStorage.setItem("products", JSON.stringify(next))
  }

  const toggleVisibility = async (product: AdminProduct) => {
    const isVisible = hiddenIds.includes(product.id)
    setActionError("")
    setPendingIds((current) => [...current, product.id])
    try {
      const response = await fetch("/api/products/visibility", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": localStorage.getItem("adminPassword") || "admin123",
        },
        body: JSON.stringify({ productId: product.id, isVisible }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          response.status === 401
            ? "Your admin session is not valid. Log out, log in again, and retry."
            : data.error || "Could not update visibility."
        )
      }
      setHiddenIds((current) =>
        isVisible ? current.filter((id) => id !== product.id) : [...current, product.id]
      )
    } catch (error) {
      setActionError(
        error instanceof Error && error.name !== "TypeError"
          ? error.message
          : "Could not reach the server. Check your connection and retry."
      )
    } finally {
      setPendingIds((current) => current.filter((id) => id !== product.id))
    }
  }

  const openForm = (product?: AdminProduct) => {
    setEditingId(product?.id ?? null)
    setForm(
      product
        ? {
            name: product.name,
            price: String(product.price),
            category: product.category,
            image: product.image,
            description: product.description || "",
          }
        : emptyForm
    )
    setFormError("")
    setFormOpen(true)
  }

  const handleChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    const formData = new FormData()
    formData.append("file", file)
    formData.append("upload_preset", process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "")

    setFormError("")
    setUploading(true)
    try {
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: "POST", body: formData }
      )
      const data = await response.json()
      if (!response.ok || !data.secure_url) throw new Error("Upload failed")
      setForm((current) => ({ ...current, image: data.secure_url }))
    } catch {
      setFormError("The image could not be uploaded. Try again.")
    } finally {
      setUploading(false)
    }
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const price = Number(form.price)
    if (!form.name.trim() || !form.category.trim() || !form.image || !(price > 0)) {
      setFormError("Add a name, a price, a category and an image.")
      return
    }

    const details = {
      name: form.name.trim(),
      price,
      category: form.category.trim(),
      image: form.image,
      description: form.description,
    }
    persist(
      editingId
        ? savedProducts.map((product) => (product.id === editingId ? { ...product, ...details } : product))
        : [{ id: Date.now().toString(), ...details }, ...savedProducts]
    )
    setFormOpen(false)
  }

  const handleDelete = (product: AdminProduct) => {
    if (!confirm(`Delete "${product.name}"? This cannot be undone.`)) return
    persist(savedProducts.filter((item) => item.id !== product.id))
  }

  const clearFilters = () => {
    setSearch("")
    setStatus("all")
    setCategory("all")
  }

  if (!authorized) return <LoadingSpinner message="Loading products..." />

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 md:text-3xl">Product Visibility</h1>
          <p className="mt-1 text-sm text-gray-600">Switch a product off to hide it from your store.</p>
        </div>
        <Button onClick={() => openForm()} className="bg-gray-900 text-white hover:bg-gray-700">
          <Plus /> Add product
        </Button>
      </div>

      {loadError && (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p>{loadError}</p>
        </div>
      )}

      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div role="group" aria-label="Filter by visibility" className="flex rounded-lg bg-gray-200/70 p-1">
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={status === filter.value}
              onClick={() => setStatus(filter.value)}
              className={`flex-1 whitespace-nowrap rounded-md px-4 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-orange-500 ${
                status === filter.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {filter.label}
              {(visibilityReady || filter.value === "all") && (
                <span className="ml-1.5 tabular-nums text-gray-500">{counts[filter.value]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
          <Input
            type="search"
            aria-label="Search products"
            placeholder="Search by name, color or price"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 bg-white pl-9"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className="h-10 rounded-md border border-input bg-white px-3 text-sm text-gray-900 outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        >
          <option value="all">All categories</option>
          {categories.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-16 text-center">
          <p className="font-medium text-gray-900">
            {status === "hidden" && !search && category === "all" ? "No hidden products" : "No products match these filters"}
          </p>
          <Button variant="outline" className="mt-4" onClick={clearFilters}>Show all products</Button>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
          {shown.map((product) => {
            const isHidden = hiddenIds.includes(product.id)
            const isPending = pendingIds.includes(product.id)
            const isSaved = !catalogIds.has(product.id)
            const color = defaultColor(product)

            return (
              <li
                key={product.id}
                className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white"
              >
                <div className="relative aspect-square bg-gray-100">
                  <div className={`absolute inset-0 transition ${isHidden ? "opacity-40 grayscale" : ""}`}>
                    <ProductImage key={product.cardImage || product.image} product={product} />
                  </div>
                  {isHidden && (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white">
                      <EyeOff size={13} aria-hidden /> Hidden
                    </span>
                  )}
                  {isSaved && (
                    <div className="absolute right-2 top-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => openForm(product)}
                        aria-label={`Edit ${product.name}`}
                        className="rounded-md bg-white p-2 text-gray-700 shadow-sm outline-none hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(product)}
                        aria-label={`Delete ${product.name}`}
                        className="rounded-md bg-white p-2 text-red-600 shadow-sm outline-none hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-3 sm:p-4">
                  <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{product.name}</h2>
                  <p className="mt-1 text-xs text-gray-600">
                    {product.category}
                    {color && <span className="capitalize">, {color}</span>}
                  </p>
                  <p className="mt-2 text-sm font-semibold tabular-nums text-gray-900">{formatPrice(product.price)}</p>
                </div>

                {isSaved ? (
                  <p className="border-t border-gray-100 px-3 py-3 text-xs text-gray-600 sm:px-4">Saved in this browser only</p>
                ) : (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={visibilityReady && !isHidden}
                    aria-busy={isPending}
                    aria-label={`Show ${product.name}${color ? `, ${color},` : ""} in store`}
                    disabled={!visibilityReady || isPending}
                    onClick={() => toggleVisibility(product)}
                    className="flex min-h-11 items-center justify-between gap-2 border-t border-gray-100 px-3 py-2.5 text-left outline-none transition-colors hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-60 sm:px-4"
                  >
                    <span className={`text-xs font-medium ${isHidden ? "text-gray-600" : "text-gray-900"}`}>
                      {isPending ? "Saving..." : !visibilityReady ? (loadError ? "Unavailable" : "Loading...") : isHidden ? "Hidden" : "Visible"}
                    </span>
                    <span
                      aria-hidden
                      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
                        visibilityReady && !isHidden ? "bg-emerald-600" : "bg-gray-300"
                      }`}
                    >
                      <span
                        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                          visibilityReady && !isHidden ? "translate-x-4" : ""
                        }`}
                      />
                    </span>
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {actionError && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-start gap-3 rounded-xl bg-gray-900 p-4 text-sm text-white shadow-lg">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-400" aria-hidden />
          <p className="flex-1">{actionError}</p>
          <button type="button" onClick={() => setActionError("")} aria-label="Dismiss" className="rounded p-0.5 text-gray-300 hover:text-white">
            <X size={16} />
          </button>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit product" : "Add product"}</DialogTitle>
            <DialogDescription>
              Products added here are saved in this browser only. They do not appear in your store.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Name</span>
              <Input name="name" value={form.name} onChange={handleChange} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Price (PKR)</span>
                <Input name="price" type="number" min="1" step="any" value={form.price} onChange={handleChange} />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Category</span>
                <Input name="category" list="product-categories" value={form.category} onChange={handleChange} />
                <datalist id="product-categories">
                  {categories.map((name) => <option key={name} value={name} />)}
                </datalist>
              </label>
            </div>
            <div className="flex items-center gap-4">
              {form.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.image} alt="Product preview" className="h-16 w-16 rounded-lg border object-cover" />
              )}
              <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
                <span>{uploading ? "Uploading image..." : "Image"}</span>
                <Input type="file" accept="image/*" onChange={handleImageUpload} disabled={uploading} />
              </label>
            </div>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Description</span>
              <textarea
                name="description"
                rows={3}
                value={form.description}
                onChange={handleChange}
                className="w-full rounded-md border border-input p-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              />
            </label>
            {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
            <Button type="submit" disabled={uploading} className="w-full bg-gray-900 text-white hover:bg-gray-700">
              {editingId ? "Save changes" : "Add product"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
