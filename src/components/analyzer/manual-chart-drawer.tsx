"use client";

import * as React from "react";
import { Button } from "../ui/button";
import { GarmentCategory, MeasurementSemantics } from "@/lib/retailers/types";
import { X, Plus, Trash2, Info, AlertTriangle } from "lucide-react";
import { getStoredProfile } from "@/lib/storage/profile-storage";

interface ManualSizeRow {
  label: string;
  // body ranges
  chestMin?: number;
  chestMax?: number;
  waistMin?: number;
  waistMax?: number;
  hipMin?: number;
  hipMax?: number;
  inseamMin?: number;
  inseamMax?: number;
  outseamMin?: number;
  outseamMax?: number;
  // garment measures
  chest?: number;
  waist?: number;
  hip?: number;
  shoulder?: number;
  inseam?: number;
  outseam?: number;
  length?: number;
  semantics?: Partial<Record<string, MeasurementSemantics>>;
}

interface ManualChartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  productTitle: string;
  brand: string;
  initialCategory?: GarmentCategory;
  onChartSubmitted: (result: any) => void;
}

const DEFAULT_TOP_BODY_SIZES: ManualSizeRow[] = [
  { label: "S", chestMin: 88, chestMax: 94, waistMin: 74, waistMax: 80 },
  { label: "M", chestMin: 95, chestMax: 101, waistMin: 81, waistMax: 87 },
  { label: "L", chestMin: 102, chestMax: 108, waistMin: 88, waistMax: 94 },
  { label: "XL", chestMin: 109, chestMax: 115, waistMin: 95, waistMax: 101 },
];

const DEFAULT_TROUSER_BODY_SIZES: ManualSizeRow[] = [
  { label: "30", waistMin: 75, waistMax: 78, hipMin: 90, hipMax: 94, inseamMin: 78, inseamMax: 81, outseamMin: 102, outseamMax: 105 },
  { label: "32", waistMin: 80, waistMax: 83, hipMin: 95, hipMax: 99, inseamMin: 80, inseamMax: 83, outseamMin: 104, outseamMax: 107 },
  { label: "34", waistMin: 85, waistMax: 88, hipMin: 100, hipMax: 104, inseamMin: 81, inseamMax: 84, outseamMin: 105, outseamMax: 108 },
  { label: "36", waistMin: 90, waistMax: 93, hipMin: 105, hipMax: 109, inseamMin: 82, inseamMax: 85, outseamMin: 106, outseamMax: 109 },
];

const DEFAULT_TOP_GARMENT_SIZES: ManualSizeRow[] = [
  { label: "S", chest: 100, waist: 88, shoulder: 44, semantics: { chest: "circumference", waist: "circumference" } },
  { label: "M", chest: 106, waist: 94, shoulder: 46, semantics: { chest: "circumference", waist: "circumference" } },
  { label: "L", chest: 112, waist: 100, shoulder: 48, semantics: { chest: "circumference", waist: "circumference" } },
  { label: "XL", chest: 118, waist: 106, shoulder: 50, semantics: { chest: "circumference", waist: "circumference" } },
];

const DEFAULT_TROUSER_GARMENT_SIZES: ManualSizeRow[] = [
  { label: "30", waist: 79, hip: 96, inseam: 80, outseam: 104, semantics: { waist: "circumference", hip: "circumference" } },
  { label: "32", waist: 84, hip: 101, inseam: 81, outseam: 106, semantics: { waist: "circumference", hip: "circumference" } },
  { label: "34", waist: 89, hip: 106, inseam: 82, outseam: 107, semantics: { waist: "circumference", hip: "circumference" } },
  { label: "36", waist: 94, hip: 111, inseam: 83, outseam: 108, semantics: { waist: "circumference", hip: "circumference" } },
];

export function ManualChartDrawer({
  isOpen,
  onClose,
  productTitle,
  brand,
  initialCategory = "top",
  onChartSubmitted,
}: ManualChartDrawerProps) {
  const [category, setCategory] = React.useState<GarmentCategory>(initialCategory);
  const [chartType, setChartType] = React.useState<"body_ranges" | "garment_measures">("body_ranges");
  const [unit, setUnit] = React.useState<"cm" | "in">("cm");
  const [hasUserEdited, setHasUserEdited] = React.useState(false);
  const [confirmedRetailerSource, setConfirmedRetailerSource] = React.useState(false);
  const [sizes, setSizes] = React.useState<ManualSizeRow[]>(
    initialCategory === "trousers" ? DEFAULT_TROUSER_BODY_SIZES : DEFAULT_TOP_BODY_SIZES
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    setCategory(initialCategory);
    setHasUserEdited(false);
    setConfirmedRetailerSource(false);
    setSizes(
      chartType === "garment_measures"
        ? initialCategory === "trousers"
          ? DEFAULT_TROUSER_GARMENT_SIZES
          : DEFAULT_TOP_GARMENT_SIZES
        : initialCategory === "trousers"
          ? DEFAULT_TROUSER_BODY_SIZES
          : DEFAULT_TOP_BODY_SIZES
    );
  }, [isOpen, initialCategory, chartType]);

  const parseNumericInput = (raw: string): number | undefined => {
    if (raw.trim() === "") return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  // Update sizes when category or chartType flips
  const handleCategoryChange = (cat: GarmentCategory) => {
    setCategory(cat);
    setHasUserEdited(false);
    if (chartType === "garment_measures") {
      setSizes(cat === "trousers" ? DEFAULT_TROUSER_GARMENT_SIZES : DEFAULT_TOP_GARMENT_SIZES);
    } else {
      setSizes(cat === "trousers" ? DEFAULT_TROUSER_BODY_SIZES : DEFAULT_TOP_BODY_SIZES);
    }
  };

  const handleChartTypeChange = (type: "body_ranges" | "garment_measures") => {
    setChartType(type);
    setHasUserEdited(false);
    if (type === "garment_measures") {
      setSizes(category === "trousers" ? DEFAULT_TROUSER_GARMENT_SIZES : DEFAULT_TOP_GARMENT_SIZES);
    } else {
      setSizes(category === "trousers" ? DEFAULT_TROUSER_BODY_SIZES : DEFAULT_TOP_BODY_SIZES);
    }
  };

  const addRow = () => {
    setHasUserEdited(true);
    if (chartType === "body_ranges") {
      setSizes((prev) => [
        ...prev,
        category === "trousers"
          ? { label: `Size ${prev.length + 1}`, waistMin: 80, waistMax: 84, hipMin: 98, hipMax: 102, inseamMin: 79, inseamMax: 82 }
          : { label: `Size ${prev.length + 1}`, chestMin: 100, chestMax: 106, waistMin: 85, waistMax: 91 },
      ]);
    } else {
      setSizes((prev) => [
        ...prev,
        category === "trousers"
          ? { label: `Size ${prev.length + 1}`, waist: 82, hip: 102, inseam: 80 }
          : { label: `Size ${prev.length + 1}`, chest: 108, waist: 95 },
      ]);
    }
  };

  const removeRow = (index: number) => {
    setHasUserEdited(true);
    setSizes((prev) => prev.filter((_, i) => i !== index));
  };

  const updateRow = (index: number, field: keyof ManualSizeRow, value: any) => {
    setHasUserEdited(true);
    setSizes((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const updateSemantics = (index: number, dim: string, sem: MeasurementSemantics) => {
    setHasUserEdited(true);
    setSizes((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              semantics: { ...row.semantics, [dim]: sem },
            }
          : row
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!hasUserEdited && !confirmedRetailerSource) {
      alert("Notice: You are using illustrative example presets. Please edit the values or check the confirmation box below to verify these match your retailer's published size guide.");
      return;
    }

    if (chartType === "body_ranges") {
      // Validate min/max ranges
      for (const s of sizes) {
        const pairs = [
          { name: "Chest", min: s.chestMin, max: s.chestMax },
          { name: "Waist", min: s.waistMin, max: s.waistMax },
          { name: "Hips", min: s.hipMin, max: s.hipMax },
          { name: "Inseam", min: s.inseamMin, max: s.inseamMax },
          { name: "Outseam", min: s.outseamMin, max: s.outseamMax },
        ];

        let hasRange = false;
        for (const p of pairs) {
          const hasMin = p.min !== undefined && p.min !== null && !isNaN(p.min) && p.min > 0;
          const hasMax = p.max !== undefined && p.max !== null && !isNaN(p.max) && p.max > 0;

          if (hasMin !== hasMax) {
            alert(`Incomplete ${p.name} range for size "${s.label}". Please provide both minimum and maximum bounds.`);
            return;
          }
          if (hasMin && hasMax) {
            if (p.min! > p.max!) {
              alert(`Reversed ${p.name} range for size "${s.label}": minimum (${p.min}) cannot exceed maximum (${p.max}).`);
              return;
            }
            hasRange = true;
          }
        }

        if (!hasRange) {
          alert(`Size "${s.label}" must include at least one complete measurement range.`);
          return;
        }
      }
    } else {
      // Validate garment single measures
      for (const s of sizes) {
        const items = [
          s.chest,
          s.waist,
          s.hip,
          s.shoulder,
          s.inseam,
          s.outseam,
          s.length,
        ];
        const hasMeasure = items.some((v) => v !== undefined && v !== null && !isNaN(v) && v > 0);
        if (!hasMeasure) {
          alert(`Size "${s.label}" must include at least one valid garment measurement.`);
          return;
        }
      }
    }

    setIsSubmitting(true);

    try {
      const storedProf = getStoredProfile();

      // Format clean payload strictly conforming to chartType schema
      const sanitizedSizes = sizes.map((s) => {
        if (chartType === "body_ranges") {
          return {
            label: s.label,
            chestMin: s.chestMin,
            chestMax: s.chestMax,
            waistMin: s.waistMin,
            waistMax: s.waistMax,
            hipMin: s.hipMin,
            hipMax: s.hipMax,
            inseamMin: s.inseamMin,
            inseamMax: s.inseamMax,
            outseamMin: s.outseamMin,
            outseamMax: s.outseamMax,
          };
        } else {
          return {
            label: s.label,
            chest: s.chest,
            waist: s.waist,
            hip: s.hip,
            shoulder: s.shoulder,
            inseam: s.inseam,
            outseam: s.outseam,
            length: s.length,
            semantics: s.semantics,
          };
        }
      });

      const res = await fetch("/api/analyze/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productTitle,
          brand,
          category,
          chartType,
          unit,
          profileData: storedProf || undefined,
          fitPreference: storedProf?.fitPreference || "regular",
          sizes: sanitizedSizes,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        onChartSubmitted(data);
        onClose();
      } else {
        alert(data.error?.message || "Failed to submit manual chart.");
      }
    } catch (err: any) {
      alert("Error submitting manual chart: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const isTrouser = category === "trousers";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manual chart calibration"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#303030] bg-[#101010] p-6 sm:p-8 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#222]">
          <div>
            <div className="text-[10px] font-mono tracking-technical text-[#888] uppercase">
              // MANUAL CHART CALIBRATION
            </div>
            <h3 className="text-xl font-bold tracking-tight text-white uppercase mt-0.5">
              Input Size Chart for {brand}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-neutral-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Example Presets Notice Banner */}
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#141414] border border-[#262626] text-[11px] font-mono text-[#aaa]">
          <Info className="w-4 h-4 text-[#888] shrink-0 mt-0.5" />
          <div>
            <span className="text-white font-semibold uppercase">Illustrative Presets Notice:</span> The initial values below are illustrative starting templates. Please replace or adjust them with actual published numbers from {brand}&apos;s sizing table.
          </div>
        </div>

        {/* Configuration Row: Mode & Unit Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-2 border-b border-[#1c1c1c]">
          {/* Chart Semantics Mode */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-mono tracking-technical uppercase text-[#888]">
              Chart Semantics
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleChartTypeChange("body_ranges")}
                className={`py-1.5 px-2.5 text-xs font-mono uppercase rounded-lg border transition-all ${
                  chartType === "body_ranges"
                    ? "border-white bg-[#1a1a1a] text-white font-bold"
                    : "border-[#262626] bg-[#121212] text-[#888] hover:border-[#444] hover:text-white"
                }`}
              >
                Body Ranges (Min–Max)
              </button>
              <button
                type="button"
                onClick={() => handleChartTypeChange("garment_measures")}
                className={`py-1.5 px-2.5 text-xs font-mono uppercase rounded-lg border transition-all ${
                  chartType === "garment_measures"
                    ? "border-white bg-[#1a1a1a] text-white font-bold"
                    : "border-[#262626] bg-[#121212] text-[#888] hover:border-[#444] hover:text-white"
                }`}
              >
                Garment Measures (Specs)
              </button>
            </div>
          </div>

          {/* Unit Toggle */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-mono tracking-technical uppercase text-[#888]">
              Measurement Unit
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUnit("cm")}
                className={`py-1.5 px-2.5 text-xs font-mono uppercase rounded-lg border transition-all ${
                  unit === "cm"
                    ? "border-white bg-[#1a1a1a] text-white font-bold"
                    : "border-[#262626] bg-[#121212] text-[#888] hover:border-[#444] hover:text-white"
                }`}
              >
                Centimeters (cm)
              </button>
              <button
                type="button"
                onClick={() => setUnit("in")}
                className={`py-1.5 px-2.5 text-xs font-mono uppercase rounded-lg border transition-all ${
                  unit === "in"
                    ? "border-white bg-[#1a1a1a] text-white font-bold"
                    : "border-[#262626] bg-[#121212] text-[#888] hover:border-[#444] hover:text-white"
                }`}
              >
                Inches (in)
              </button>
            </div>
          </div>
        </div>

        {/* Category Selector */}
        <div className="space-y-2">
          <label className="text-xs font-mono tracking-technical uppercase text-[#888]">
            Garment Category
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(["top", "trousers", "outerwear", "dress"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleCategoryChange(cat)}
                className={`py-2 px-3 text-xs font-mono uppercase rounded-lg border transition-all ${
                  category === cat
                    ? "border-white bg-[#1a1a1a] text-white font-bold"
                    : "border-[#262626] bg-[#121212] text-[#888] hover:border-[#444] hover:text-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Size Table Matrix */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono tracking-technical uppercase text-[#888]">
              {chartType === "body_ranges" ? "Body Size Bounds" : "Finished Garment Dimensions"} ({unit.toUpperCase()})
            </span>
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-300 hover:text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Size Row</span>
            </button>
          </div>

          <div className="border border-[#262626] rounded-xl overflow-x-auto bg-[#0c0c0c]">
            <table className="w-full min-w-[560px] text-left text-xs font-mono">
              <thead className="bg-[#141414] text-[#888] border-b border-[#222]">
                <tr>
                  <th className="p-3 w-20">Size</th>
                  {chartType === "body_ranges" ? (
                    !isTrouser ? (
                      <>
                        <th className="p-3">Chest Range (Min - Max)</th>
                        <th className="p-3">Waist Range (Min - Max)</th>
                      </>
                    ) : (
                      <>
                        <th className="p-3">Waist Range (Min - Max)</th>
                        <th className="p-3">Hips Range (Min - Max)</th>
                        <th className="p-3">Inseam (Min - Max)</th>
                        <th className="p-3">Outseam (Min - Max)</th>
                      </>
                    )
                  ) : (
                    !isTrouser ? (
                      <>
                        <th className="p-3">Chest Garment Dimension</th>
                        <th className="p-3">Waist Garment Dimension</th>
                        <th className="p-3">Shoulder Width</th>
                      </>
                    ) : (
                      <>
                        <th className="p-3">Waistband Dimension</th>
                        <th className="p-3">Hip Dimension</th>
                        <th className="p-3">Inseam Length</th>
                        <th className="p-3">Outseam Length</th>
                      </>
                    )
                  )}
                  <th className="p-3 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e1e1e]">
                {sizes.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#121212] transition-colors">
                    {/* Size Label */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={row.label}
                        onChange={(e) => updateRow(idx, "label", e.target.value)}
                        className="w-16 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white font-bold text-center focus:border-white focus:outline-none"
                      />
                    </td>

                    {chartType === "body_ranges" ? (
                      !isTrouser ? (
                        <>
                          {/* Chest Range */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.chestMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "chestMin", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.chestMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "chestMax", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[10px] text-[#555]">{unit}</span>
                            </div>
                          </td>

                          {/* Waist Range */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.waistMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "waistMin", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.waistMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "waistMax", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[10px] text-[#555]">{unit}</span>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          {/* Trouser Waist */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.waistMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "waistMin", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.waistMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "waistMax", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                            </div>
                          </td>

                          {/* Trouser Hips */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.hipMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "hipMin", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.hipMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "hipMax", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                            </div>
                          </td>

                          {/* Trouser Inseam */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.inseamMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "inseamMin", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.inseamMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "inseamMax", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                            </div>
                          </td>

                          {/* Trouser Outseam */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.outseamMin ?? ""}
                                placeholder="Min"
                                onChange={(e) => updateRow(idx, "outseamMin", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[#555]">-</span>
                              <input
                                type="number"
                                value={row.outseamMax ?? ""}
                                placeholder="Max"
                                onChange={(e) => updateRow(idx, "outseamMax", parseNumericInput(e.target.value))}
                                className="w-14 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                            </div>
                          </td>
                        </>
                      )
                    ) : (
                      // GARMENT MEASURES SINGLE INPUTS
                      !isTrouser ? (
                        <>
                          {/* Chest */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.chest ?? ""}
                                placeholder="Chest"
                                onChange={(e) => updateRow(idx, "chest", parseNumericInput(e.target.value))}
                                className="w-20 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <select
                                value={row.semantics?.chest || "circumference"}
                                onChange={(e) => updateSemantics(idx, "chest", e.target.value as MeasurementSemantics)}
                                className="bg-[#141414] border border-[#2a2a2a] text-[10px] text-[#888] rounded px-1 py-1 focus:text-white"
                              >
                                <option value="circumference">Circumference</option>
                                <option value="flat_width">Flat Width</option>
                              </select>
                            </div>
                          </td>

                          {/* Waist */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.waist ?? ""}
                                placeholder="Waist"
                                onChange={(e) => updateRow(idx, "waist", parseNumericInput(e.target.value))}
                                className="w-20 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <select
                                value={row.semantics?.waist || "circumference"}
                                onChange={(e) => updateSemantics(idx, "waist", e.target.value as MeasurementSemantics)}
                                className="bg-[#141414] border border-[#2a2a2a] text-[10px] text-[#888] rounded px-1 py-1 focus:text-white"
                              >
                                <option value="circumference">Circumference</option>
                                <option value="flat_width">Flat Width</option>
                              </select>
                            </div>
                          </td>

                          {/* Shoulder */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.shoulder ?? ""}
                                placeholder="Shoulder"
                                onChange={(e) => updateRow(idx, "shoulder", parseNumericInput(e.target.value))}
                                className="w-20 bg-[#181818] border border-[#303030] rounded px-2 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[10px] text-[#555]">{unit}</span>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          {/* Trouser Waist */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.waist ?? ""}
                                placeholder="Waist"
                                onChange={(e) => updateRow(idx, "waist", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <select
                                value={row.semantics?.waist || "circumference"}
                                onChange={(e) => updateSemantics(idx, "waist", e.target.value as MeasurementSemantics)}
                                className="bg-[#141414] border border-[#2a2a2a] text-[10px] text-[#888] rounded px-1 py-1 focus:text-white"
                              >
                                <option value="circumference">Full</option>
                                <option value="flat_width">Flat</option>
                              </select>
                            </div>
                          </td>

                          {/* Trouser Hip */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.hip ?? ""}
                                placeholder="Hip"
                                onChange={(e) => updateRow(idx, "hip", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <select
                                value={row.semantics?.hip || "circumference"}
                                onChange={(e) => updateSemantics(idx, "hip", e.target.value as MeasurementSemantics)}
                                className="bg-[#141414] border border-[#2a2a2a] text-[10px] text-[#888] rounded px-1 py-1 focus:text-white"
                              >
                                <option value="circumference">Full</option>
                                <option value="flat_width">Flat</option>
                              </select>
                            </div>
                          </td>

                          {/* Trouser Inseam */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.inseam ?? ""}
                                placeholder="Inseam"
                                onChange={(e) => updateRow(idx, "inseam", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[10px] text-[#555]">{unit}</span>
                            </div>
                          </td>

                          {/* Trouser Outseam */}
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={row.outseam ?? ""}
                                placeholder="Outseam"
                                onChange={(e) => updateRow(idx, "outseam", parseNumericInput(e.target.value))}
                                className="w-16 bg-[#181818] border border-[#303030] rounded px-1.5 py-1 text-white text-center focus:border-white focus:outline-none"
                              />
                              <span className="text-[10px] text-[#555]">{unit}</span>
                            </div>
                          </td>
                        </>
                      )
                    )}

                    <td className="p-2.5 text-center">
                      {sizes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeRow(idx)}
                          className="text-[#555] hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] font-mono text-[#888] pt-1">
            {chartType === "body_ranges"
              ? isTrouser
                ? "NOTE: Enter true Inseam (crotch seam to hem) and Outseam (waistband to hem). Both are evaluated independently."
                : "NOTE: Provide body measurements ranges corresponding to published retailer sizing."
              : "NOTE: Garment dimensions are evaluated with category-specific ease models (circumference vs flat-width specified explicitly)."}
          </p>

          {/* User Confirmation Checkbox if presets were untouched */}
          {!hasUserEdited && (
            <label className="flex items-center gap-2 pt-2 cursor-pointer text-[11px] font-mono text-[#aaa]">
              <input
                type="checkbox"
                checked={confirmedRetailerSource}
                onChange={(e) => setConfirmedRetailerSource(e.target.checked)}
                className="rounded border-[#444] bg-[#181818] text-white focus:ring-0"
              />
              <span>I confirm these values match the retailer&apos;s published size chart (not unedited presets).</span>
            </label>
          )}
        </div>

        {/* Footer CTAs */}
        <div className="flex items-center justify-between pt-4 border-t border-[#222]">
          <span className="text-[10px] font-mono text-[#666]">
            CHART SAVED AS MANUAL UNVERIFIED ESTIMATE • {unit.toUpperCase()}
          </span>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSubmitting}
              onClick={handleSubmit}
            >
              {isSubmitting ? "Submitting..." : "Apply Size Chart"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
