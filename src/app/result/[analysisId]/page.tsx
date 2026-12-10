"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { SizeHeroCard } from "@/components/results/size-hero-card";
import { FitBreakdownBars } from "@/components/results/fit-breakdown-bars";
import { SizeComparisonTable } from "@/components/results/size-comparison-table";
import { AlternativesList } from "@/components/results/alternatives-list";
import { ArrowLeft, RefreshCw, BookmarkCheck, LayoutDashboard, AlertCircle, Bookmark } from "lucide-react";
import { getStoredProfile } from "@/lib/storage/profile-storage";
import { matchSize } from "@/lib/sizing/matcher";
import { useAuth } from "@/lib/auth/auth-context";
import {
  saveAnalysisRecord,
  isAnalysisSaved,
  getSavedAnalysisById,
  removeSavedAnalysis,
} from "@/lib/storage/saved-analyses-storage";

export default function ResultPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const analysisId = params?.analysisId as string;

  const [loading, setLoading] = React.useState<boolean>(true);
  const [analysis, setAnalysis] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [isSavedToDash, setIsSavedToDash] = React.useState<boolean>(false);
  const [isSaving, setIsSaving] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!analysisId) return;

    async function loadAnalysis() {
      try {
        let loadedRecord: any = null;

        const res = await fetch(`/api/analysis/${analysisId}`);
        if (res.ok) {
          loadedRecord = await res.json();
        } else {
          // Fall back to client storage backup if server record is absent
          const localRecord = getSavedAnalysisById(analysisId);
          if (localRecord) {
            loadedRecord = localRecord;
          } else {
            const data = await res.json().catch(() => ({}));
            setError(data.error?.message || "Could not retrieve analysis details.");
            return;
          }
        }

        // Recompute recommendation if profile was updated or initially omitted
        if (loadedRecord) {
          const profile = getStoredProfile();
          if ((!loadedRecord.recommendation || loadedRecord.status === "ready_for_matching") && loadedRecord.chart?.chart && profile) {
            const recomputed = matchSize(profile as any, loadedRecord.chart.chart, profile.fitPreference);
            loadedRecord = {
              ...loadedRecord,
              recommendation: recomputed,
              status: recomputed.status,
            };
          }
          setAnalysis(loadedRecord);
          setIsSavedToDash(Boolean(loadedRecord.isSaved) || isAnalysisSaved(analysisId));
        }
      } catch (err: any) {
        const localRecord = getSavedAnalysisById(analysisId);
        if (localRecord) {
          setAnalysis(localRecord);
          setIsSavedToDash(true);
        } else {
          setError("Network error: " + err.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadAnalysis();
  }, [analysisId]);

  const handleToggleSaveToDashboard = async () => {
    if (!analysis || isSaving) return;
    setSaveError(null);
    setIsSaving(true);

    try {
      if (isSavedToDash) {
        if (user) {
          const res = await fetch(`/api/analysis/${analysis.analysisId}`, { method: "DELETE" });
          if (!res.ok && res.status !== 404) {
            const errData = await res.json().catch(() => null);
            setSaveError(errData?.error?.message || "Failed to remove analysis from account.");
            return;
          }
        }
        removeSavedAnalysis(analysis.analysisId);
        setIsSavedToDash(false);
      } else {
        const profile = getStoredProfile();
        if (user) {
          const res = await fetch("/api/analyses", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...analysis,
              url: analysis.url || analysis.product?.canonicalUrl || "",
              profile: profile || analysis.profile || undefined,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => null);
            setSaveError(errData?.error?.message || "Failed to save analysis to account.");
            return;
          }
        }
        saveAnalysisRecord({
          analysisId: analysis.analysisId,
          url: analysis.url || analysis.product?.canonicalUrl || "",
          variantId: analysis.product?.selectedVariantId,
          product: analysis.product,
          chart: analysis.chart,
          recommendation: analysis.recommendation,
          savedAt: new Date().toISOString(),
          profileUpdatedAtSnapshot: profile?.updatedAt,
        });
        setIsSavedToDash(true);
      }
    } catch {
      setSaveError("Network error while updating saved status.");
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 pt-32 pb-24 bg-[#080808]">
        <Container>
          <div className="max-w-4xl mx-auto space-y-8 animate-pulse">
            <div className="h-6 w-48 bg-[#181818] rounded" />
            <div className="h-80 w-full bg-[#121212] rounded-3xl border border-[#222]" />
            <div className="h-48 w-full bg-[#121212] rounded-3xl border border-[#222]" />
          </div>
        </Container>
      </div>
    );
  }

  if (error || !analysis || !analysis.recommendation) {
    return (
      <div className="flex-1 pt-32 pb-24 bg-[#080808]">
        <Container>
          <div className="max-w-xl mx-auto text-center space-y-6">
            <div className="p-4 rounded-full bg-red-950/40 border border-red-900/60 inline-flex text-red-400">
              <AlertCircle className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold uppercase text-white">
              Analysis Record Unavailable
            </h1>
            <p className="text-xs text-[#888] leading-relaxed">
              {error || "The requested analysis record does not contain active recommendation results."}
            </p>
            <div className="flex justify-center gap-4 pt-2">
              <Link href="/analyze">
                <Button size="md">Try Product Link Again</Button>
              </Link>
              <Link href="/profile">
                <Button variant="outline" size="md">Review Profile</Button>
              </Link>
            </div>
          </div>
        </Container>
      </div>
    );
  }

  const { product, recommendation } = analysis;

  return (
    <div className="flex-1 pt-32 pb-24 bg-[#080808]">
      <Container>
        <div className="max-w-4xl mx-auto space-y-10">
          {/* Header Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-8 border-b border-[#202020] gap-4">
            <Link
              href="/analyze"
              className="inline-flex items-center gap-2 text-xs font-mono text-[#888] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>ANALYZE ANOTHER GARMENT</span>
            </Link>

            <div className="flex items-center gap-3">
              <Button
                variant={isSavedToDash ? "primary" : "outline"}
                size="sm"
                disabled={isSaving}
                onClick={handleToggleSaveToDashboard}
                className="flex items-center gap-2"
              >
                {isSavedToDash ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    <span>Saved to Hub</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Save to Hub</span>
                  </>
                )}
              </Button>
              <Link href="/dashboard">
                <Button variant="secondary" size="sm" className="flex items-center gap-2">
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>Dashboard</span>
                </Button>
              </Link>
            </div>
          </div>

          {saveError && (
            <div className="p-3 rounded-xl border border-red-900/60 bg-red-950/20 text-red-300 text-xs font-mono">
              {saveError}
            </div>
          )}

          {/* 1. Dominant Recommended Size Hero Card */}
          <SizeHeroCard
            product={product}
            recommendation={recommendation}
          />

          {/* 2. Detailed Dimensional Comparison Matrix */}
          <SizeComparisonTable
            comparisonTable={recommendation.comparisonTable}
            recommendedSize={recommendation.recommendedSize}
            chartType={analysis.chart?.chart?.type}
          />

          {/* 3. Dimensional Metric Comparison Bars */}
          <FitBreakdownBars breakdowns={recommendation.fitBreakdown} />

          {/* 4. Alternative Candidate Sizes & Trade-Offs */}
          <AlternativesList alternatives={recommendation.alternatives} />

          {/* 4. Integrity & Fit Disclaimer */}
          <div className="p-6 rounded-2xl border border-[#222] bg-[#0c0c0c] text-xs text-[#707070] font-mono leading-relaxed space-y-1">
            <span className="text-white uppercase font-bold block">
              Algorithmic Fit Notice:
            </span>
            <p>{recommendation.disclaimer}</p>
          </div>

          {/* 5. Bottom Navigation Action */}
          <div className="pt-6 border-t border-[#202020] flex flex-col sm:flex-row items-center justify-between gap-4">
            <Link href="/profile" className="text-xs font-mono text-[#888] hover:text-white transition-colors">
              Need to adjust your measurements? Edit Profile →
            </Link>

            <Link href="/analyze">
              <Button size="lg" className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4" />
                <span>Analyze New Link</span>
              </Button>
            </Link>
          </div>
        </div>
      </Container>
    </div>
  );
}

