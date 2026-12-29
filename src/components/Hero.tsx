"use client"

import Link from "next/link"
import { motion } from "framer-motion"
import { ArrowRight, CloudRain } from "lucide-react"

export default function Hero() {
  return (
    <section className="relative w-full overflow-hidden bg-[#101113] lg:aspect-[2/1]">
      {/* Models' hoods are cropped by the top edge of the artwork, so keep it flush with the top of the section. */}
      <picture>
        <source media="(min-width: 1000px)" srcSet="/hero-desktop.webp" width={1920} height={960} />
        <img
          src="/hero-mobile.webp"
          alt="Motorcycles with beige and black Bin Watan seat covers, and men's rain suits in maroon and navy, in the rain"
          width={1080}
          height={1000}
          fetchPriority="high"
          className="block h-auto w-full lg:absolute lg:inset-0 lg:h-full lg:object-cover lg:object-top"
        />
      </picture>

      <div className="relative z-10 px-6 pb-12 pt-6 text-center lg:absolute lg:inset-y-0 lg:left-0 lg:flex lg:w-[37%] lg:items-center lg:p-0 lg:pl-[5%] lg:text-left">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F97316]/30 bg-[#F97316]/10 px-3 py-1">
            <CloudRain size={14} className="text-[#F97316]" />
            <span className="text-xs font-bold uppercase tracking-widest text-[#F97316]">Rain Ready</span>
          </div>

          <h1 className="mb-5 text-5xl font-black uppercase italic leading-[0.95] tracking-tighter text-white sm:text-6xl lg:text-[4.6vw]">
            Ride dry. <br />
            <span className="text-[#F97316]">Ride in style.</span>
          </h1>

          <p className="mx-auto mb-7 max-w-md text-base leading-relaxed text-gray-300 lg:mx-0 lg:max-w-[26vw] xl:text-lg">
            Waterproof seat covers for your bike. Full-body rain suits for you.
          </p>

          <div className="flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
            <Link
              href="/category/parachute"
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#F97316] px-5 py-3 text-sm font-bold text-[#101113] transition-colors hover:bg-white"
            >
              Bike Covers <ArrowRight size={16} />
            </Link>
            <Link
              href="/category/Rain%20Suites"
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-white/40 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-white hover:text-[#101113]"
            >
              Rain Suits <ArrowRight size={16} />
            </Link>
          </div>

          <div className="mt-8 flex justify-center gap-8 border-t border-white/15 pt-6 lg:justify-start">
            <div>
              <div className="text-xl font-bold text-white">100k+</div>
              <div className="text-xs text-gray-400">Customers</div>
            </div>
            <div>
              <div className="text-xl font-bold text-white">4.7/4K</div>
              <div className="text-xs text-gray-400">User Rating</div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
