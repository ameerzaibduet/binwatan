"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowRight, PackageCheck, ShieldCheck, Truck } from "lucide-react"
import ProductCard from "@/components/ProductCard"
import { categoryBanners } from "@/components/PromoBanners"
import { Products } from "@/lib/products"
import { useProductVisibility } from "@/lib/use-hidden-products"

const categoryDetails: Record<string, { description: string }> = {
  parachute: {
    description:
      "Built for everyday weather protection with a lightweight feel, easy handling, and multiple color choices.",
  },
  rexine: {
    description:
      "Designed for customers who prefer a stronger surface finish with a refined look and reliable coverage.",
  },
  "car top cover": {
    description:
      "Practical top-cover protection for compact vehicles with a clean fit and dependable waterproof material.",
  },
  "rain suites": {
    description:
      "Waterproof rain suits in multiple colors and sizes — stay dry on the road with Small, Medium, and Large options.",
  },
}

export default function CategoryPage() {
  const { hiddenIds, ready } = useProductVisibility()
  const params = useParams()
  const rawParam = Array.isArray(params.name) ? params.name[0] : params.name
  const requestedCategory = decodeURIComponent(rawParam || "")
  const filteredProducts = Products.filter(
    (product) => product.category.toLowerCase() === requestedCategory.toLowerCase() && !hiddenIds.includes(product.id)
  )
  const categoryName = filteredProducts[0]?.category || requestedCategory
  const details = categoryDetails[categoryName.toLowerCase()] || {
    description:
      "Explore carefully selected products with practical protection, reliable delivery, and clear color choices.",
  }

  const CategoryBanner = categoryBanners[categoryName]
  // Until the hidden list loads, the header only reserves its space, so a hidden category never flashes.
  const showBanner = Boolean(CategoryBanner) && filteredProducts.length > 0

  // Next two other categories that have something to show.
  const bannerNames = Object.keys(categoryBanners)
  const start = bannerNames.indexOf(categoryName) + 1
  const otherBanners = ready
    ? [...bannerNames.slice(start), ...bannerNames.slice(0, start)]
        .filter(
          (name) =>
            name !== categoryName &&
            Products.some((product) => product.category === name && !hiddenIds.includes(product.id))
        )
        .slice(0, 2)
        .map((name) => ({ name, OtherBanner: categoryBanners[name] }))
    : []

  return (
    <main className="min-h-screen bg-[#fbfbfa] pb-20 text-slate-950">
      <div className="mx-auto max-w-7xl px-6 pt-6 lg:pt-8">
        {showBanner ? (
          <div className={ready ? "" : "invisible"}>
            <CategoryBanner page={{ title: categoryName, count: filteredProducts.length }} />
          </div>
        ) : (
          <div className="py-8">
            <h1 className="text-4xl font-black uppercase italic leading-[0.95] tracking-tighter lg:text-5xl">
              {categoryName}
            </h1>
            {filteredProducts.length > 0 && (
              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">{details.description}</p>
            )}
          </div>
        )}
      </div>

      <section className="mx-auto max-w-7xl px-6 py-14">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-orange-500">
              Collection
            </p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
              Available {categoryName}
            </h2>
          </div>
          <Link
            href="/products"
            className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-slate-800 transition-colors hover:text-orange-500"
          >
            View all products
            <ArrowRight className="size-4" />
          </Link>
        </div>

        <AnimatePresence mode="wait">
          {filteredProducts.length > 0 ? (
            <motion.div
              layout
              className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {filteredProducts.map((product) => (
                <motion.div
                  key={product.id}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                >
                  <ProductCard product={product} />
                </motion.div>
              ))}
            </motion.div>
          ) : (
            <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-500">
                No products found in this collection yet.
              </p>
            </div>
          )}
        </AnimatePresence>
      </section>

      {otherBanners.length > 0 && (
        <div className="mx-auto mb-14 max-w-7xl space-y-6 px-6">
          {otherBanners.map(({ name, OtherBanner }) => (
            <OtherBanner key={name} />
          ))}
        </div>
      )}

      <section className="mx-auto max-w-7xl px-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            {
              icon: Truck,
              title: "Fast delivery",
              desc: "Reliable delivery across Pakistan for every order.",
            },
            {
              icon: ShieldCheck,
              title: "Waterproof cover",
              desc: "Protection made for dust, rain, and daily outdoor use.",
            },
            {
              icon: PackageCheck,
              title: "Open parcel",
              desc: "Customers can check the parcel before accepting delivery.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-slate-200 bg-white p-6 shadow-[0_14px_40px_rgba(15,23,42,0.05)]"
            >
              <div className="mb-5 grid size-11 place-items-center rounded-md bg-orange-400 text-white">
                <item.icon className="size-5" />
              </div>
              <h3 className="text-base font-bold text-slate-950">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
