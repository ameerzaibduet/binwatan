"use client"

import { useState } from "react"
import clsx from "clsx"
import { Ruler } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  findRainSuitSize,
  RAIN_SUIT_MEASUREMENTS,
  RAIN_SUIT_SIZES,
  RAIN_SUIT_SIZE_LABELS,
  type RainSuitFit,
  type RainSuitSize,
} from "@/lib/rain-suit"

type Unit = "in" | "cm"

type Props = {
  selectedSize: RainSuitSize
  onSelect: (size: RainSuitSize) => void
}

const CM_PER_INCH = 2.54

const finderFields: { key: keyof RainSuitFit; label: string; hint: string }[] = [
  {
    key: "chest",
    label: "Chest",
    hint: "Lay the jacket flat, measure armpit to armpit, then double it.",
  },
  {
    key: "jacketLength",
    label: "Jacket length",
    hint: "Measure from the top of the shoulder, by the collar, down to the hem.",
  },
  {
    key: "pantLength",
    label: "Pant length",
    hint: "Measure the outer side from the waistband down to the hem.",
  },
]

const emptyValues: Record<keyof RainSuitFit, string> = {
  chest: "",
  jacketLength: "",
  pantLength: "",
}

function formatMeasurement(inches: number, unit: Unit) {
  return unit === "in" ? String(inches) : String(Math.round(inches * CM_PER_INCH))
}

function SizeFinderResult({
  size,
  selectedSize,
  onSelect,
}: {
  size: RainSuitSize | null | undefined
  selectedSize: RainSuitSize
  onSelect: (size: RainSuitSize) => void
}) {
  if (size === undefined) {
    return <p className="text-sm text-slate-600">Enter at least one measurement to see your size.</p>
  }

  if (size === null) {
    return (
      <p className="text-sm font-medium text-slate-900">
        That is bigger than our largest size, XXL. Please check your measurements.
      </p>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-slate-700">
        Your size is{" "}
        <strong className="text-lg text-slate-950">{RAIN_SUIT_SIZE_LABELS[size]}</strong>
      </p>
      <button
        type="button"
        onClick={() => onSelect(size)}
        disabled={selectedSize === size}
        className="h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-700 disabled:bg-emerald-50 disabled:text-emerald-700"
      >
        {selectedSize === size ? "Selected" : `Select ${RAIN_SUIT_SIZE_LABELS[size]}`}
      </button>
    </div>
  )
}

export default function RainSuitSizeGuide({ selectedSize, onSelect }: Props) {
  const [unit, setUnit] = useState<Unit>("in")
  const [values, setValues] = useState(emptyValues)

  const changeUnit = (next: Unit) => {
    if (next === unit) return
    const factor = next === "cm" ? CM_PER_INCH : 1 / CM_PER_INCH
    const convert = (value: string) => {
      const number = parseFloat(value)
      return number > 0 ? String(Math.round(number * factor * 10) / 10) : ""
    }
    setValues({
      chest: convert(values.chest),
      jacketLength: convert(values.jacketLength),
      pantLength: convert(values.pantLength),
    })
    setUnit(next)
  }

  const toInches = (value: string) => {
    const number = parseFloat(value)
    if (!(number > 0)) return undefined
    return unit === "cm" ? number / CM_PER_INCH : number
  }

  const recommendedSize = findRainSuitSize({
    chest: toInches(values.chest),
    jacketLength: toInches(values.jacketLength),
    pantLength: toInches(values.pantLength),
  })

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-slate-900 underline decoration-orange-400 decoration-2 underline-offset-4 hover:text-orange-600"
        >
          <Ruler className="size-4" aria-hidden />
          Find my size
        </button>
      </DialogTrigger>

      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] gap-6 overflow-y-auto rounded-2xl bg-white p-4 text-slate-950 sm:max-w-2xl sm:p-6">
        <div className="pr-8">
          <DialogTitle className="font-serif text-2xl font-bold">Rain suit size guide</DialogTitle>
          <DialogDescription className="mt-2 text-slate-600">
            Measure a jacket and pants that already fit you well over your clothes, then enter the
            numbers below.
          </DialogDescription>
        </div>

        <div role="group" aria-label="Measurement unit" className="flex w-fit rounded-xl bg-slate-100 p-1">
          {(["in", "cm"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={unit === option}
              onClick={() => changeUnit(option)}
              className={clsx(
                "h-10 rounded-lg px-4 text-sm font-semibold transition-colors",
                unit === option ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-950"
              )}
            >
              {option === "in" ? "Inches" : "Centimetres"}
            </button>
          ))}
        </div>

        <section aria-label="Size finder">
          <div className="grid gap-4 sm:grid-cols-3">
            {finderFields.map(({ key, label, hint }) => (
              <div key={key}>
                <label htmlFor={`size-${key}`} className="text-sm font-semibold">
                  {label}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id={`size-${key}`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={values[key]}
                    onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                    aria-describedby={`size-${key}-hint`}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-3 pr-11 text-base tabular-nums outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-500">
                    {unit}
                  </span>
                </div>
                <p id={`size-${key}-hint`} className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {hint}
                </p>
              </div>
            ))}
          </div>

          <div aria-live="polite" className="mt-4 flex min-h-16 flex-col justify-center rounded-xl bg-orange-50 px-4 py-2.5">
            <SizeFinderResult size={recommendedSize} selectedSize={selectedSize} onSelect={onSelect} />
          </div>
        </section>

        <section aria-labelledby="all-measurements">
          <h3 id="all-measurements" className="text-base font-bold">
            All measurements
          </h3>
          <p className="mt-1 text-sm text-slate-600">Tap a size to select it.</p>

          <table className="mt-3 w-full table-fixed border-collapse text-xs tabular-nums sm:text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-[32%] text-left font-semibold text-slate-600">
                  Size
                </th>
                {RAIN_SUIT_SIZES.map((size) => (
                  <th key={size} scope="col" className="p-0">
                    <button
                      type="button"
                      aria-label={`Select size ${size}`}
                      aria-pressed={selectedSize === size}
                      onClick={() => onSelect(size)}
                      className={clsx(
                        "h-11 w-full rounded-t-lg text-sm font-bold transition-colors",
                        selectedSize === size ? "bg-slate-900 text-white" : "text-slate-900 hover:bg-slate-100"
                      )}
                    >
                      {RAIN_SUIT_SIZE_LABELS[size]}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            {RAIN_SUIT_MEASUREMENTS.map((group) => (
              <tbody key={group.title}>
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={RAIN_SUIT_SIZES.length + 1}
                    className="border-b border-slate-200 pb-2 pt-4 text-left text-sm font-bold"
                  >
                    {group.title}
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.label} className="border-b border-slate-100">
                    <th scope="row" className="py-2.5 pr-1 text-left font-medium text-slate-700">
                      {row.label}
                    </th>
                    {RAIN_SUIT_SIZES.map((size, index) => (
                      <td
                        key={size}
                        className={clsx(
                          "py-2.5 text-center",
                          selectedSize === size ? "bg-orange-50 font-bold text-slate-950" : "text-slate-700"
                        )}
                      >
                        {formatMeasurement(row.values[index], unit)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </section>
      </DialogContent>
    </Dialog>
  )
}
