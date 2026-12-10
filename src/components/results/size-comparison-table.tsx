"use client";

import * as React from "react";
import { SizeComparisonDimension } from "@/lib/sizing/types";
import { Table, ShieldAlert, CheckCircle2, ArrowRightLeft } from "lucide-react";

interface SizeComparisonTableProps {
  comparisonTable?: SizeComparisonDimension[];
  recommendedSize?: string;
  chartType?: "body_ranges" | "garment_measures";
  unit?: "cm" | "in";
}

export function SizeComparisonTable({
  comparisonTable,
  recommendedSize,
  chartType = "garment_measures",
}: SizeComparisonTableProps) {
  if (!comparisonTable || comparisonTable.length === 0) {
    return (
      <div className="p-8 rounded-3xl border border-[#262626] bg-[#0d0d0d] space-y-4">
        <div className="flex items-center gap-2.5 text-xs font-mono text-[#888] uppercase">
          <ArrowRightLeft className="w-4 h-4 text-[#666]" />
          <span>DIMENSIONAL COMPARISON</span>
        </div>
        <div className="p-6 rounded-2xl border border-dashed border-[#303030] text-center space-y-2">
          <p className="text-xs text-[#888] leading-relaxed">
            Detailed measurement comparison matrix is unavailable for this chart specification.
          </p>
        </div>
      </div>
    );
  }

  // Filter to dimensions that have at least user body value or garment measure
  const relevantRows = comparisonTable.filter(
    (row) => row.userBodyCm !== null || row.recommendedGarmentMeasureCm !== null
  );

  return (
    <div className="p-6 sm:p-8 rounded-3xl border border-[#262626] bg-[#0d0d0d] space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#202020] gap-3">
        <div>
          <span className="text-[10px] font-mono tracking-technical text-[#888] uppercase block">
            ANALYTICAL BREAKDOWN
          </span>
          <h3 className="text-base font-semibold text-white uppercase tracking-tight mt-0.5">
            Dimensional Comparison Matrix
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {recommendedSize && (
            <span className="text-[10px] font-mono text-white px-2.5 py-1 rounded-md bg-white/10 border border-white/20 uppercase font-bold">
              Target: Size {recommendedSize}
            </span>
          )}
          <span className="text-[10px] font-mono text-[#666] px-2 py-1 rounded bg-[#161616] border border-[#262626]">
            VALUES IN CM
          </span>
        </div>
      </div>

      {/* Responsive Table Wrapper */}
      <div className="overflow-x-auto -mx-6 sm:mx-0 px-6 sm:px-0">
        <table className="w-full text-left border-collapse text-xs font-mono min-w-[640px]">
          <thead>
            <tr className="border-b border-[#222] text-[10px] text-[#777] uppercase tracking-wider">
              <th scope="col" className="pb-3 font-semibold">Dimension</th>
              <th scope="col" className="pb-3 font-semibold text-right">Your Body</th>
              <th scope="col" className="pb-3 font-semibold text-right">
                {chartType === "garment_measures" ? "Garment Spec" : "Size Midpoint"}
              </th>
              <th scope="col" className="pb-3 font-semibold text-right">
                {chartType === "garment_measures" ? "Ease Allowance" : "Target Range"}
              </th>
              <th scope="col" className="pb-3 font-semibold text-right">Fit Delta</th>
              <th scope="col" className="pb-3 font-semibold text-center">Interpretation</th>
              <th scope="col" className="pb-3 font-semibold text-right text-[#555]">Smaller Size</th>
              <th scope="col" className="pb-3 font-semibold text-right text-[#555]">Larger Size</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1a1a1a]">
            {relevantRows.map((row) => {
              const isUnavailable = row.fitStatus === "unavailable";
              const isIdeal = row.fitStatus === "ideal";
              const isSnug = row.fitStatus === "snug";
              const isLoose = row.fitStatus === "loose";

              return (
                <tr key={row.dimension} className="hover:bg-white/[0.02] transition-colors">
                  {/* Dimension Name & Semantics */}
                  <td className="py-3.5 pr-3">
                    <span className="text-white font-semibold uppercase block">
                      {row.label}
                    </span>
                    <span className="text-[9px] text-[#666] block">
                      {row.semantics === "flat_width"
                        ? row.isDoubled
                          ? "Flat width (doubled)"
                          : "Flat width"
                        : "Circumference"}
                    </span>
                  </td>

                  {/* User Body Measure */}
                  <td className="py-3.5 px-3 text-right">
                    {row.userBodyCm !== null ? (
                      <span className="text-white font-medium">{row.userBodyCm} cm</span>
                    ) : (
                      <span className="text-[#555]">—</span>
                    )}
                  </td>

                  {/* Recommended Garment / Size Spec */}
                  <td className="py-3.5 px-3 text-right">
                    {row.recommendedGarmentMeasureCm !== null ? (
                      <span className="text-neutral-200 font-medium">
                        {row.recommendedGarmentMeasureCm} cm
                      </span>
                    ) : (
                      <span className="text-[#555]">—</span>
                    )}
                  </td>

                  {/* Ease Allowance or Target Range */}
                  <td className="py-3.5 px-3 text-right">
                    {row.appliedEaseCm !== null && row.appliedEaseCm !== undefined ? (
                      <span className="text-neutral-400">
                        +{row.appliedEaseCm} cm
                      </span>
                    ) : row.recommendedBodyRange ? (
                      <span className="text-neutral-400">
                        {row.recommendedBodyRange.min}–{row.recommendedBodyRange.max} cm
                      </span>
                    ) : (
                      <span className="text-[#555]">—</span>
                    )}
                  </td>

                  {/* Fit Delta */}
                  <td className="py-3.5 px-3 text-right font-medium">
                    {row.deltaCm !== null ? (
                      <span
                        className={
                          isIdeal
                            ? "text-emerald-400"
                            : isSnug
                            ? "text-amber-400"
                            : "text-blue-400"
                        }
                      >
                        {row.deltaCm > 0 ? `+${row.deltaCm}` : row.deltaCm} cm
                      </span>
                    ) : (
                      <span className="text-[#555]">—</span>
                    )}
                  </td>

                  {/* Fit Status Badge */}
                  <td className="py-3.5 px-3 text-center">
                    {isIdeal ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-emerald-950/60 text-emerald-300 border border-emerald-800/60">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        <span>Ideal</span>
                      </span>
                    ) : isSnug ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-amber-950/60 text-amber-300 border border-amber-800/60">
                        <span>Snug</span>
                      </span>
                    ) : isLoose ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-blue-950/60 text-blue-300 border border-blue-800/60">
                        <span>Roomy</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-[#181818] text-[#777] border border-[#282828]">
                        <span>Unavailable</span>
                      </span>
                    )}
                  </td>

                  {/* Adjacent Smaller Size */}
                  <td className="py-3.5 px-3 text-right text-[#666]">
                    {row.adjacentSmallerMeasureCm !== null
                      ? `${row.adjacentSmallerMeasureCm} cm`
                      : "—"}
                  </td>

                  {/* Adjacent Larger Size */}
                  <td className="py-3.5 pl-3 text-right text-[#666]">
                    {row.adjacentLargerMeasureCm !== null
                      ? `${row.adjacentLargerMeasureCm} cm`
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footnote on Measurement Semantics & Scientific Verification */}
      <div className="pt-4 border-t border-[#1e1e1e] flex flex-col sm:flex-row items-start sm:items-center justify-between text-[10px] font-mono text-[#666] gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          <span>
            Flat-width measurements are normalized before comparison. Unmodeled or unmeasured
            dimensions remain unavailable without estimation.
          </span>
        </div>
        <span className="text-[#555]">FITMATCH EASE ENGINE</span>
      </div>
    </div>
  );
}

