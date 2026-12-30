"use client"

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import styles from "./PromoBanners.module.css"

/** `active` while on screen (runs loops), `seen` once it has been on screen (plays entrances). */
function useOnScreen() {
  const ref = useRef<HTMLElement>(null)
  const [active, setActive] = useState(false)
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        setActive(entry.isIntersecting)
        if (entry.isIntersecting) setSeen(true)
      },
      { threshold: 0.2 }
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  return { ref, active, seen }
}

/** Set when a banner is the header of its own category page: it shows the category name instead of a link. */
type PageHeader = { title: string; count: number }
type BannerProps = { page?: PageHeader }

function Banner({
  page,
  sectionRef,
  active,
  seen,
  title,
  text,
  href,
  cta,
  className,
  buttonClassName,
  extra,
  children,
}: {
  page?: PageHeader
  sectionRef: RefObject<HTMLElement | null>
  active: boolean
  seen: boolean
  title: ReactNode
  text: string
  href: string
  cta: string
  className: string
  buttonClassName: string
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      ref={sectionRef}
      className={`relative isolate overflow-hidden rounded-lg lg:flex lg:h-[380px] ${className} ${seen ? styles.seen : ""} ${active ? styles.active : ""}`}
    >
      <div className="relative z-10 p-6 sm:p-8 lg:flex lg:w-[38%] lg:shrink-0 lg:flex-col lg:items-start lg:justify-center lg:p-12">
        {page ? (
          <h1 className="text-4xl font-black uppercase italic leading-[0.95] tracking-tighter lg:text-5xl">{page.title}</h1>
        ) : (
          <h2 className="text-4xl font-black uppercase italic leading-[0.95] tracking-tighter lg:text-5xl">{title}</h2>
        )}
        <p className="mt-4 max-w-sm text-base leading-relaxed">{text}</p>
        {extra}
        {page ? (
          <ul className="mt-6 flex flex-wrap gap-2 text-sm font-semibold">
            {[`${page.count} ${page.count === 1 ? "product" : "products"}`, "Free delivery", "Open parcel allowed"].map((fact) => (
              <li key={fact} className="rounded-md border border-current/30 px-3 py-1.5">{fact}</li>
            ))}
          </ul>
        ) : (
          <Link
            href={href}
            className={`mt-6 inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-bold transition-colors ${buttonClassName}`}
          >
            {cta} <ArrowRight size={16} aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

const orangeButton = "bg-[#F97316] text-[#101113] hover:bg-white"

const suits = ["maroon", "skyblue", "green", "navy"]

function RainBanner({ page }: BannerProps) {
  const { ref, active, seen } = useOnScreen()
  return (
    <Banner
      page={page}
      sectionRef={ref}
      active={active}
      seen={seen}
      title={<>Dress for <br />the rain.</>}
      text="Waterproof rain suits in small, medium and large."
      href="/category/Rain%20Suites"
      cta="Shop rain suits"
      className="bg-[#F97316] text-[#101113]"
      buttonClassName="bg-[#101113] text-white hover:bg-white hover:text-[#101113]"
    >
      {/* The photos end at the hood, so the figures stay flush with the top edge of this box. */}
      <div className="relative flex h-[250px] justify-center overflow-hidden sm:h-[340px] lg:h-auto lg:flex-1">
        {suits.map((color, i) => (
          <div
            key={color}
            className={`relative aspect-[335/760] h-[290px] shrink-0 sm:h-[400px] lg:h-[460px] ${i ? "-ml-10 sm:-ml-6 lg:-ml-8" : ""} ${styles.figure}`}
            style={{ "--i": i, "--from": i < 2 ? "-70px" : "70px" } as CSSProperties}
          >
            <Image src={`/banners/suit-${color}.webp`} alt={`Rain suit in ${color === "skyblue" ? "sky blue" : color}`} fill priority={Boolean(page)} sizes="(min-width: 1024px) 203px, 176px" />
          </div>
        ))}
        <div className={styles.rain} aria-hidden />
      </div>
    </Banner>
  )
}

const camo = [
  { file: "woodland", alt: "Woodland camo seat cover" },
  { file: "black-commando", alt: "Black Commando seat cover" },
  { file: "ranger", alt: "Ranger seat cover" },
  { file: "black-ranger", alt: "Black Ranger seat cover" },
  { file: "digital", alt: "Digital camo seat cover" },
]

function CamoBanner({ page }: BannerProps) {
  const { ref, active, seen } = useOnScreen()
  return (
    <Banner
      page={page}
      sectionRef={ref}
      active={active}
      seen={seen}
      title={<>Camo for <br />your bike.</>}
      text="Seat covers in Commando and Ranger patterns."
      href="/category/Comando%20Covers"
      cta="Shop commando covers"
      className="bg-[#23261c] text-white"
      buttonClassName={orangeButton}
    >
      <div className="flex h-[240px] gap-1 overflow-hidden sm:h-[320px] lg:h-auto lg:flex-1 lg:gap-1.5">
        {camo.map(({ file, alt }, i) => (
          <div
            key={file}
            className={`relative min-w-0 flex-1 overflow-hidden ${styles.strip}`}
            style={{ "--i": i, "--from": i % 2 ? "-45%" : "45%" } as CSSProperties}
          >
            <Image src={`/banners/camo-${file}.webp`} alt={alt} fill priority={Boolean(page)} sizes="(min-width: 1024px) 320px, 180px" className="object-cover" />
          </div>
        ))}
      </div>
    </Banner>
  )
}

function ShawlBanner({ page }: BannerProps) {
  const { ref, active, seen } = useOnScreen()
  return (
    <Banner
      page={page}
      sectionRef={ref}
      active={active}
      seen={seen}
      title={<>Warm for <br />winter.</>}
      text="Shawls with a woven border and free delivery."
      href="/category/Shawls"
      cta="Shop shawls"
      className="bg-[#3a2415] text-white"
      buttonClassName={orangeButton}
    >
      <div className="relative aspect-[3/2] overflow-hidden lg:aspect-auto lg:flex-1">
        {/* Taller than its frame: it pans from the gift box down to the shawl. */}
        <div className={`absolute inset-x-0 top-0 aspect-[900/1055] ${styles.pan}`}>
          <Image src="/banners/shawl.webp" alt="Cream shawl with a woven border in a Bin Watan gift box" fill priority={Boolean(page)} sizes="(min-width: 1280px) 760px, (min-width: 1024px) 62vw, 100vw" />
        </div>
      </div>
    </Banner>
  )
}

type ColorOption = { name: string; src: string; swatch: string }

function ColorBanner({
  page,
  options,
  alt,
  imageClassName = "",
  ...banner
}: BannerProps & {
  options: ColorOption[]
  alt: (color: string) => string
  imageClassName?: string
  title: ReactNode
  text: string
  href: string
  cta: string
  className: string
}) {
  const { ref, active, seen } = useOnScreen()
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState(false)

  // Rotates by itself until the visitor picks a color.
  useEffect(() => {
    if (!active || picked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const timer = setInterval(() => setIndex((current) => (current + 1) % options.length), 2800)
    return () => clearInterval(timer)
  }, [active, picked, options.length])

  return (
    <Banner
      {...banner}
      page={page}
      sectionRef={ref}
      active={active}
      seen={seen}
      buttonClassName={orangeButton}
      extra={
        <div className="mt-5 flex gap-3" role="group" aria-label="Color">
          {options.map((option, i) => (
            <button
              key={option.src}
              type="button"
              aria-label={option.name}
              aria-pressed={index === i}
              onClick={() => {
                setIndex(i)
                setPicked(true)
              }}
              className={`h-10 w-10 rounded-full border-2 outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-white ${index === i ? "border-white" : "border-white/30 hover:border-white/70"}`}
              style={{ backgroundColor: option.swatch }}
            />
          ))}
        </div>
      }
    >
      <div className="relative aspect-[6/5] overflow-hidden sm:aspect-[16/10] lg:aspect-auto lg:flex-1">
        {options.map((option, i) =>
          // The other colors are only downloaded once the banner is on screen.
          i === 0 || seen ? (
            <Image
              key={option.src}
              src={option.src}
              alt={index === i ? alt(option.name.toLowerCase()) : ""}
              fill
              priority={Boolean(page) && i === 0}
              sizes="(min-width: 1280px) 760px, (min-width: 1024px) 62vw, 100vw"
              className={`object-cover transition-opacity duration-700 ${imageClassName} ${index === i ? "opacity-100" : "opacity-0"}`}
            />
          ) : null
        )}
      </div>
    </Banner>
  )
}

const parachuteColors: ColorOption[] = [
  { name: "Black", src: "/banners/cover-black.webp", swatch: "#1c1c20" },
  { name: "Blue", src: "/banners/cover-blue.webp", swatch: "#1d3a78" },
  { name: "Maroon", src: "/banners/cover-maroon.webp", swatch: "#7a2740" },
  { name: "Green", src: "/banners/cover-green.webp", swatch: "#2f5140" },
]

export function ParachuteBanner({ page }: BannerProps) {
  return (
    <ColorBanner
      page={page}
      options={parachuteColors}
      alt={(color) => `Motorcycle with a ${color} parachute seat cover`}
      imageClassName="object-[50%_40%]"
      title={<>Pick your <br />color.</>}
      text="Waterproof parachute seat covers with a 1-year warranty."
      href="/category/parachute"
      cta="Shop bike covers"
      className="bg-[#101113] text-white"
    />
  )
}

const rexineColors: ColorOption[] = [
  { name: "Mustard", src: "/banners/rexine-mustard.webp", swatch: "#d9822b" },
  { name: "Blue", src: "/banners/rexine-blue.webp", swatch: "#1f4a63" },
  { name: "Black", src: "/banners/rexine-black.webp", swatch: "#1c1c20" },
]

function RexineBanner({ page }: BannerProps) {
  return (
    <ColorBanner
      page={page}
      options={rexineColors}
      alt={(color) => `Motorcycle with a ${color} Rexine seat cover`}
      title={<>Tough on <br />the road.</>}
      text="Waterproof Rexine seat covers with a 1-year warranty."
      href="/category/Rexine"
      cta="Shop Rexine covers"
      className="bg-[#2b2622] text-white"
    />
  )
}

const japaniColors: ColorOption[] = [
  { name: "Gray", src: "/banners/japani-gray.webp", swatch: "#6b7078" },
  { name: "Black", src: "/banners/japani-black.webp", swatch: "#1c1c20" },
]

function JapaniBanner({ page }: BannerProps) {
  return (
    <ColorBanner
      page={page}
      options={japaniColors}
      alt={(color) => `Motorcycle with a ${color} Japani Rexine seat cover`}
      title={<>Japani <br />Rexine.</>}
      text="Waterproof seat covers in gray and black, with a 1-year warranty."
      href="/category/Japani%20Rexine"
      cta="Shop Japani Rexine"
      className="bg-[#20262e] text-white"
    />
  )
}

const rainCoatColors: ColorOption[] = [
  { name: "Sky blue", src: "/banners/raincoat-skyblue.webp", swatch: "#2f86ea" },
  { name: "Maroon", src: "/banners/raincoat-maroon.webp", swatch: "#5c1426" },
  { name: "Black", src: "/banners/raincoat-black.webp", swatch: "#1c1c20" },
]

function RainCoatBanner({ page }: BannerProps) {
  return (
    <ColorBanner
      page={page}
      options={rainCoatColors}
      alt={(color) => `Full-length hooded rain coat in ${color}`}
      imageClassName="object-top"
      title={<>Covered, <br />head to toe.</>}
      text="Waterproof ladies rain coats in small, medium and large."
      href="/category/Rain%20Coat"
      cta="Shop rain coats"
      className="bg-[#0f1713] text-white"
    />
  )
}

/** One banner per category, in the order they are offered on category pages. */
export const categoryBanners: Record<string, (props: BannerProps) => ReactNode> = {
  Parachute: ParachuteBanner,
  "Rain Suites": RainBanner,
  Rexine: RexineBanner,
  Shawls: ShawlBanner,
  "Comando Covers": CamoBanner,
  "Japani Rexine": JapaniBanner,
  "Rain Coat": RainCoatBanner,
}
