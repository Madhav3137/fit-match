"use client";

import { motion } from "framer-motion";
import { ProductExtractionResult, ChartExtractionResult } from "@/lib/retailers/types";
import { Badge } from "../ui/badge";
import { AlertCircle, Tag, CheckCircle2, Layers } from "lucide-react";
import { TRANSITION_EASE } from "@/lib/motion/variants";

interface ProductPreviewCardProps {
  product: ProductExtractionResult;
  chart?: ChartExtractionResult;
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string) => void;
  onOpenManualModal?: () => void;
}

export function ProductPreviewCard({
  product,
  chart,
  selectedVariantId,
  onSelectVariant,
  onOpenManualModal,
}: ProductPreviewCardProps) {
  const needsManualChart = !chart || chart.status === "manual_required" || chart.status === "not_found";
  const activeVariantId = selectedVariantId || product.selectedVariantId;

  return (
    <motion.div
      initial={{ opacity: 0, y: 25 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: TRANSITION_EASE }}
      className="rounded-3xl border border-[#303030] bg-[#111111] p-6 sm:p-8 space-y-6 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-[#222]">
        <div className="flex items-center gap-2">
          <Tag className="w-3.5 h-3.5 text-[#888]" />
          <span className="text-[10px] font-mono tracking-technical text-[#888] uppercase">
            PRODUCT METADATA EXTRACTED
          </span>
        </div>
        <Badge variant={product.status === "success" ? "active" : "beta"}>
          {product.retailer}
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        {/* Product Image / Line-Art Placeholder with Shutter Reveal */}
        <div className="md:col-span-4 aspect-square rounded-2xl border border-[#242424] bg-[#0c0c0c] flex items-center justify-center overflow-hidden relative group">
          {product.imageUrl ? (
            <motion.img
              initial={{ scale: 1.1, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.8, ease: TRANSITION_EASE }}
              src={product.imageUrl}
              alt={product.title || "Garment product"}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-4 text-center">
              <svg
                viewBox="0 0 100 120"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-16 h-20 text-[#444]"
              >
                {/* Garment Line-art icon */}
                <path
                  d="M 30 20 L 40 28 L 60 28 L 70 20 L 88 38 L 74 50 L 74 100 L 26 100 L 26 50 L 12 38 Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="text-[10px] font-mono text-[#555] mt-2 uppercase tracking-widest">
                {product.category || "GARMENT"}
              </span>
            </div>
          )}
        </div>

        {/* Product Metadata Info */}
        <div className="md:col-span-8 space-y-4">
          <div>
            <span className="text-[11px] font-mono text-[#666] uppercase tracking-wider block">
              {product.brand || product.retailer}
            </span>
            <h3 className="text-xl sm:text-2xl font-bold text-white tracking-tight mt-0.5">
              {product.title || "Unnamed Apparel"}
            </h3>
            {product.description && (
              <p className="text-xs text-[#888] line-clamp-2 mt-2 leading-relaxed font-sans">
                {product.description}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 text-xs font-mono">
            <div className="p-3 rounded-xl border border-[#222] bg-[#161616]">
              <span className="text-[10px] text-[#666] block uppercase tracking-wider">Category</span>
              <span className="text-white font-medium uppercase">
                {product.category || "Other"}
              </span>
            </div>
            <div className="p-3 rounded-xl border border-[#222] bg-[#161616]">
              <span className="text-[10px] text-[#666] block uppercase tracking-wider">Chart Status</span>
              <span
                className={`text-xs font-semibold uppercase ${
                  needsManualChart ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {needsManualChart ? "MANUAL ENTRY" : "VERIFIED"}
              </span>
            </div>
          </div>

          {/* Product Variants Selector (if available) */}
          {product.variants && product.variants.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#777] uppercase tracking-wider">
                <Layers className="w-3 h-3 text-[#666]" />
                <span>Available Product Variants ({product.variants.length})</span>
              </div>
              <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto pr-1">
                {product.variants.map((v) => {
                  const isSelected = activeVariantId ? v.id === activeVariantId : false;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectVariant?.(v.id)}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded-lg border transition-colors ${
                        isSelected
                          ? "border-white bg-white text-black font-semibold"
                          : "border-[#2b2b2b] bg-[#161616] text-[#999] hover:border-[#444] hover:text-white"
                      }`}
                    >
                      {v.title || v.size || v.id}
                      {v.price ? ` · $${v.price}` : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Chart Status Banner */}
      {needsManualChart ? (
        <div className="p-4 sm:p-5 rounded-2xl border border-amber-900/40 bg-amber-950/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-200/90 leading-relaxed">
              <span className="font-semibold block text-amber-300">
                Size Chart Requires Confirmation
              </span>
              Retailer size data is served via dynamic dialogs. Confirm or supply size table
              measurements below to proceed with mathematical recommendation.
            </div>
          </div>
          {onOpenManualModal && (
            <button
              type="button"
              onClick={onOpenManualModal}
              className="px-4 py-2 text-xs font-mono uppercase tracking-wider rounded-xl bg-white text-black font-semibold hover:bg-neutral-200 shrink-0 transition-colors shadow-sm"
            >
              Configure Chart
            </button>
          )}
        </div>
      ) : (
        <div className="p-4 rounded-2xl border border-emerald-900/40 bg-emerald-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-300 font-mono">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Product-specific size dimensions successfully resolved from retailer feed.</span>
          </div>
          {chart?.chart?.sizes && chart.chart.sizes.length > 0 && (
            <span className="text-[11px] text-emerald-400/80 bg-emerald-950/40 px-2.5 py-1 rounded-md border border-emerald-800/40 self-start sm:self-auto">
              {chart.chart.sizes.length} sizes extracted ({chart.chart.sizes.map((s) => s.label).join(", ")})
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
}
