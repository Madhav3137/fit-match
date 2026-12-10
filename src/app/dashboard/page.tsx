"use client";

import * as React from "react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getStoredProfile } from "@/lib/storage/profile-storage";
import { MeasurementProfileData } from "@/lib/validation/profile-schema";
import { formatMeasurement } from "@/lib/units/converter";
import {
  getSavedAnalyses,
  removeSavedAnalysis,
  isHistoricalAnalysis,
  SavedProductRecord,
} from "@/lib/storage/saved-analyses-storage";
import {
  UserCheck,
  History,
  ArrowRight,
  ExternalLink,
  PlusCircle,
  ShieldCheck,
  Trash2,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Cloud,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";

export default function DashboardPage() {
  const { user, openModal } = useAuth();
  const [profile, setProfile] = React.useState<MeasurementProfileData | null>(null);
  const [savedAnalyses, setSavedAnalyses] = React.useState<SavedProductRecord[]>([]);
  const [totalCount, setTotalCount] = React.useState<number>(0);
  const [hasMore, setHasMore] = React.useState<boolean>(false);
  const [loadingMore, setLoadingMore] = React.useState<boolean>(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setActionError(null);
    if (user) {
      // Authoritative PostgreSQL data for authenticated users
      fetch("/api/profile")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setProfile(data.profile ?? null);
          else setProfile(getStoredProfile());
        })
        .catch(() => setProfile(getStoredProfile()));

      fetch("/api/analyses?limit=20&offset=0")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.analyses)) {
            setSavedAnalyses(data.analyses);
            setTotalCount(data.pagination?.total ?? data.analyses.length);
            setHasMore(Boolean(data.pagination?.hasMore));
          } else {
            const local = getSavedAnalyses();
            setSavedAnalyses(local);
            setTotalCount(local.length);
            setHasMore(false);
          }
        })
        .catch(() => {
          const local = getSavedAnalyses();
          setSavedAnalyses(local);
          setTotalCount(local.length);
          setHasMore(false);
        });
    } else {
      setProfile(getStoredProfile());
      const local = getSavedAnalyses();
      setSavedAnalyses(local);
      setTotalCount(local.length);
      setHasMore(false);
    }
  }, [user]);

  const handleLoadMore = async () => {
    if (!user || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/analyses?limit=20&offset=${savedAnalyses.length}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.analyses)) {
          setSavedAnalyses((prev) => [...prev, ...data.analyses]);
          setTotalCount(data.pagination?.total ?? totalCount);
          setHasMore(Boolean(data.pagination?.hasMore));
        }
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRemoveSaved = async (analysisId: string) => {
    setActionError(null);
    if (user) {
      try {
        const res = await fetch(`/api/analysis/${analysisId}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) {
          const err = await res.json().catch(() => null);
          setActionError(err?.error?.message || "Failed to delete analysis from account.");
          return;
        }
      } catch {
        setActionError("Network error while deleting analysis.");
        return;
      }
    }
    removeSavedAnalysis(analysisId);
    setSavedAnalyses((prev) => prev.filter((item) => item.analysisId !== analysisId));
    setTotalCount((prev) => Math.max(0, prev - 1));
  };

  return (
    <div className="flex-1 pt-32 pb-24 bg-[#080808]">
      <Container>
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-8 mb-10 border-b border-[#202020] gap-4">
          <div>
            <div className="text-[11px] font-mono tracking-technical text-[#888] uppercase">
              // USER DASHBOARD
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-tight text-white uppercase mt-0.5">
              Profile & Analysis Hub
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/analyze">
              <Button size="sm" className="flex items-center gap-2">
                <PlusCircle className="w-3.5 h-3.5" />
                <span>New Garment Link</span>
              </Button>
            </Link>
          </div>
        </div>

        {/* Guest Auth Banner */}
        {!user && (
          <div className="mb-8 p-4 bg-[#0d0d10] border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Cloud className="w-4 h-4 text-neutral-400 flex-shrink-0" />
              <div>
                <p className="text-xs font-mono tracking-wider text-neutral-200 uppercase">
                  Local Wardrobe Session
                </p>
                <p className="text-xs text-neutral-400">
                  You are currently browsing locally. Sign in to synchronize your sizing profile and analyses to persistent database storage.
                </p>
              </div>
            </div>
            <button
              onClick={() => openModal("login")}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-white text-black text-xs font-medium uppercase tracking-wider hover:bg-neutral-200 transition-colors self-start sm:self-auto"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Column: Universal Profile Summary */}
          <div className="lg:col-span-5 space-y-6">
            <div className="p-8 rounded-3xl border border-[#2e2e2e] bg-[#101010] space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#202020]">
                <div className="flex items-center gap-2.5">
                  <UserCheck className="w-4 h-4 text-white" />
                  <span className="text-xs font-mono uppercase tracking-wider text-white font-bold">
                    Universal Profile
                  </span>
                </div>
                <Badge variant={profile ? "active" : "outline"}>
                  {profile ? "CALIBRATED" : "NOT SET"}
                </Badge>
              </div>

              {profile ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Height</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.heightCm, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Chest / Bust</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.chestCm || undefined, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Waist</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.waistCm, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Hips</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.hipCm || undefined, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Shoulders</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.shoulderCm || undefined, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Inseam</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.inseamCm || undefined, "cm")}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-[#222] bg-[#141414]">
                      <span className="text-[10px] text-[#666] uppercase block">Outseam</span>
                      <span className="text-white font-semibold">
                        {formatMeasurement(profile.outseamCm || undefined, "cm")}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#222] bg-[#141414] flex items-center justify-between text-xs font-mono">
                    <span className="text-[10px] text-[#666] uppercase">Fit Preference</span>
                    <span className="text-white uppercase font-bold">
                      {profile.fitPreference || "Regular"}
                    </span>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Link href="/profile">
                      <Button variant="outline" size="sm" className="w-full">
                        Edit Profile Dimensions
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-2xl border border-dashed border-[#303030] text-center space-y-3">
                  <p className="text-xs text-[#888] leading-relaxed">
                    No universal measurement profile has been recorded in this browser session.
                  </p>
                  <Link href="/profile">
                    <Button variant="primary" size="sm">
                      Create Size Profile
                    </Button>
                  </Link>
                </div>
              )}

              <div className="pt-4 border-t border-[#1e1e1e] flex items-center gap-2 text-[10px] font-mono text-[#666]">
                <ShieldCheck className="w-3.5 h-3.5 text-neutral-400" />
                <span>
                  {user ? "AUTHENTICATED POSTGRESQL STORAGE" : "LOCAL BROWSER STORAGE (GUEST MODE)"}
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Past Analyses History */}
          <div className="lg:col-span-7 space-y-6">
            <div className="p-8 rounded-3xl border border-[#2e2e2e] bg-[#101010] space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#202020]">
                <div className="flex items-center gap-2.5">
                  <History className="w-4 h-4 text-white" />
                  <span className="text-xs font-mono uppercase tracking-wider text-white font-bold">
                    Saved Analyses History
                  </span>
                </div>
                <span className="text-[10px] font-mono text-[#666]">
                  {totalCount || savedAnalyses.length} ITEMS STORED
                </span>
              </div>

              {actionError && (
                <div className="p-3 rounded-xl border border-red-900/60 bg-red-950/20 text-red-300 text-xs font-mono">
                  {actionError}
                </div>
              )}

              {savedAnalyses.length > 0 ? (
                <div className="divide-y divide-[#1e1e1e]">
                  {savedAnalyses.map((item) => {
                    const isHistorical = isHistoricalAnalysis(item, profile?.updatedAt);
                    const prod = item.product;
                    const rec = item.recommendation;
                    const formattedDate = new Date(item.savedAt).toLocaleDateString();

                    return (
                      <div
                        key={item.analysisId}
                        className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 group"
                      >
                        <div className="flex items-start gap-3.5">
                          {/* Garment Image or Thumbnail */}
                          <div className="w-12 h-12 rounded-xl bg-[#161616] border border-[#262626] flex items-center justify-center overflow-hidden shrink-0">
                            {prod?.imageUrl ? (
                              <img
                                src={prod.imageUrl}
                                alt={prod.title || "Garment"}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] font-mono text-[#666] uppercase">
                                {prod?.category?.[0] || "G"}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-mono text-[#888] uppercase">
                                {prod?.brand || prod?.retailer || "Brand"}
                              </span>
                              <span className="text-[10px] text-[#555] font-mono">• {formattedDate}</span>
                              {isHistorical && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-mono text-amber-400 bg-amber-950/40 border border-amber-800/40 px-1.5 py-0.5 rounded">
                                  <Clock className="w-2.5 h-2.5" />
                                  <span>Historical Snapshot</span>
                                </span>
                              )}
                              {rec?.isVerified && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-1.5 py-0.5 rounded">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  <span>Verified Chart</span>
                                </span>
                              )}
                            </div>
                            <h4 className="text-sm font-semibold text-white tracking-tight group-hover:text-neutral-300 transition-colors">
                              {prod?.title || "Garment Item"}
                            </h4>
                            {isHistorical && (
                              <p className="text-[11px] text-amber-400/80 font-mono">
                                Profile updated since analysis. Re-run analysis for current match.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 self-end sm:self-auto">
                          <div className="text-right pr-2">
                            <span className="text-[10px] font-mono text-[#666] block uppercase">
                              Fit Size
                            </span>
                            <span className="text-lg font-bold font-mono text-white">
                              {rec?.recommendedSize || "—"}
                            </span>
                          </div>

                          {/* Reanalyze link button */}
                          <Link
                            href={
                              item.url
                                ? `/analyze?url=${encodeURIComponent(item.url)}${
                                    item.variantId ? `&variantId=${encodeURIComponent(item.variantId)}` : ""
                                  }`
                                : `/result/${item.analysisId}`
                            }
                          >
                            <button
                              type="button"
                              className="p-2 rounded-lg border border-[#2a2a2a] bg-[#141414] text-[#888] hover:text-white hover:border-neutral-500 transition-colors"
                              title="Re-run product analysis with current profile"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          </Link>

                          {/* Inspect analysis link */}
                          <Link href={`/result/${item.analysisId}`}>
                            <button
                              type="button"
                              className="p-2 rounded-lg border border-[#2a2a2a] bg-[#141414] text-[#888] hover:text-white hover:border-neutral-500 transition-colors"
                              title="Inspect recommendation"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </button>
                          </Link>

                          {/* Remove saved analysis */}
                          <button
                            type="button"
                            onClick={() => handleRemoveSaved(item.analysisId)}
                            className="p-2 rounded-lg border border-[#2a2a2a] bg-[#141414] text-[#888] hover:text-red-400 hover:border-red-900/50 transition-colors"
                            title="Remove from saved history"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {hasMore && (
                    <div className="pt-4 flex justify-center">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={loadingMore}
                        onClick={handleLoadMore}
                      >
                        {loadingMore ? "Loading..." : "Load More History"}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 rounded-2xl border border-dashed border-[#282828] text-center space-y-3">
                  <p className="text-xs text-[#888] leading-relaxed">
                    No past analyses found. Submit any fashion product URL to view brand-specific
                    sizing recommendations.
                  </p>
                  <Link href="/analyze">
                    <Button variant="secondary" size="sm">
                      Analyze a Product
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}

