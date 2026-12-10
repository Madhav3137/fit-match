"use client";

import { motion } from "framer-motion";
import { MeasurementUnit } from "@/lib/units/converter";

interface UnitToggleProps {
  unit: MeasurementUnit;
  onChange: (unit: MeasurementUnit) => void;
}

export function UnitToggle({ unit, onChange }: UnitToggleProps) {
  return (
    <div
      role="group"
      aria-label="Measurement unit"
      className="inline-flex shrink-0 items-center gap-1 p-1 rounded-lg border border-[#303030] bg-[#121212] relative select-none"
    >
      <button
        type="button"
        onClick={() => onChange("cm")}
        aria-pressed={unit === "cm"}
        className={`relative z-10 px-4 py-1.5 text-xs font-mono uppercase tracking-wider whitespace-nowrap transition-colors duration-200 ${
          unit === "cm" ? "text-black font-semibold" : "text-[#888] hover:text-white"
        }`}
      >
        {unit === "cm" && (
          <motion.span
            layoutId="unit-toggle-pill"
            transition={{ type: "spring", stiffness: 450, damping: 35 }}
            className="absolute inset-0 rounded-md bg-white -z-10"
          />
        )}
        Centimeters (cm)
      </button>

      <button
        type="button"
        onClick={() => onChange("in")}
        aria-pressed={unit === "in"}
        className={`relative z-10 px-4 py-1.5 text-xs font-mono uppercase tracking-wider whitespace-nowrap transition-colors duration-200 ${
          unit === "in" ? "text-black font-semibold" : "text-[#888] hover:text-white"
        }`}
      >
        {unit === "in" && (
          <motion.span
            layoutId="unit-toggle-pill"
            transition={{ type: "spring", stiffness: 450, damping: 35 }}
            className="absolute inset-0 rounded-md bg-white -z-10"
          />
        )}
        Inches (in)
      </button>
    </div>
  );
}

