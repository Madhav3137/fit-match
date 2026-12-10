"use client";

import React, { useState } from "react";
import { useAuth } from "@/lib/auth/auth-context";
import { X, Lock, Mail, User as UserIcon, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AuthModal() {
  const { isModalOpen, closeModal, modalTab, login, register } = useAuth();
  const [tab, setTab] = useState<"login" | "register">(modalTab);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Sync tab with context modalTab when modal opens
  React.useEffect(() => {
    setTab(modalTab);
    setError(null);
  }, [modalTab, isModalOpen]);

  if (!isModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (tab === "login") {
        const res = await login(email, password);
        if (!res.success) {
          setError(res.error || "Invalid email or password.");
        }
      } else {
        if (!name.trim()) {
          setError("Name is required.");
          setLoading(false);
          return;
        }
        const res = await register(email, password, name.trim());
        if (!res.success) {
          setError(res.error || "Failed to create account.");
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/85 backdrop-blur-md transition-opacity"
        onClick={closeModal}
      />

      {/* Modal Dialog */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="relative w-full max-w-md bg-[#0a0a0c] border border-neutral-800 p-8 shadow-2xl z-10"
      >
        {/* Close Button */}
        <button
          onClick={closeModal}
          className="absolute top-5 right-5 text-neutral-400 hover:text-white transition-colors p-1"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Brand Header */}
        <div className="mb-6">
          <span className="text-[10px] font-mono tracking-[0.25em] text-neutral-500 uppercase block mb-1">
            FITMATCH // ACCESS
          </span>
          <h2 id="auth-modal-title" className="text-xl font-bold tracking-tight text-white uppercase">
            {tab === "login" ? "Sign In to Studio" : "Create Account"}
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            {tab === "login"
              ? "Access your persistent measurement profile and saved wardrobe."
              : "Synchronize your body dimensions and deterministic size analyses."}
          </p>
        </div>

        {/* Tab Toggle */}
        <div className="flex border-b border-neutral-800 mb-6">
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`flex-1 pb-3 text-xs font-mono tracking-widest uppercase text-center transition-colors border-b-2 ${
              tab === "login"
                ? "border-white text-white font-semibold"
                : "border-transparent text-neutral-500 hover:text-neutral-300"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("register");
              setError(null);
            }}
            className={`flex-1 pb-3 text-xs font-mono tracking-widest uppercase text-center transition-colors border-b-2 ${
              tab === "register"
                ? "border-white text-white font-semibold"
                : "border-transparent text-neutral-500 hover:text-neutral-300"
            }`}
          >
            Register
          </button>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-5 p-3 bg-red-950/40 border border-red-500/30 flex items-start gap-2.5 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === "register" && (
            <div>
              <label className="block text-[11px] font-mono tracking-wider text-neutral-400 uppercase mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alexander McQueen"
                  className="w-full bg-[#121215] border border-neutral-800 text-white text-sm pl-10 pr-4 py-2.5 focus:outline-none focus:border-white transition-colors placeholder:text-neutral-600"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-mono tracking-wider text-neutral-400 uppercase mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@atelier.com"
                className="w-full bg-[#121215] border border-neutral-800 text-white text-sm pl-10 pr-4 py-2.5 focus:outline-none focus:border-white transition-colors placeholder:text-neutral-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-mono tracking-wider text-neutral-400 uppercase mb-1.5">
              Password {tab === "register" && <span className="text-[10px] text-neutral-500">(min. 8 characters)</span>}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-[#121215] border border-neutral-800 text-white text-sm pl-10 pr-4 py-2.5 focus:outline-none focus:border-white transition-colors placeholder:text-neutral-600"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full py-3 mt-2 bg-white text-black hover:bg-neutral-200 font-medium tracking-wide uppercase text-xs flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Processing...</span>
              </>
            ) : tab === "login" ? (
              "Sign In"
            ) : (
              "Create Account"
            )}
          </Button>
        </form>

        {/* Security Note */}
        <p className="text-[10px] font-mono tracking-tight text-neutral-500 text-center mt-6">
          Encrypted sessions. Zero third-party analytics. Verified server storage.
        </p>
      </div>
    </div>
  );
}

