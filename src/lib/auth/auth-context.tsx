"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { getStoredProfile } from "@/lib/storage/profile-storage";
import { getSavedAnalyses } from "@/lib/storage/saved-analyses-storage";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isModalOpen: boolean;
  modalTab: "login" | "register";
  openModal: (tab?: "login" | "register") => void;
  closeModal: () => void;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (email: string, password: string, name: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  syncLocalData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"login" | "register">("login");

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session");
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setUser(data.user);
        } else {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const syncLocalData = useCallback(async () => {
    try {
      const localProfile = getStoredProfile();
      const localAnalyses = getSavedAnalyses();

      if (localProfile || (localAnalyses && localAnalyses.length > 0)) {
        await fetch("/api/migration/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profile: localProfile || undefined,
            analyses: localAnalyses && localAnalyses.length > 0 ? localAnalyses : undefined,
          }),
        });
      }
    } catch {
      // Tolerated sync failure
    }
  }, []);

  const openModal = useCallback((tab: "login" | "register" = "login") => {
    setModalTab(tab);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });

        const data = await res.json();
        if (!res.ok) {
          return { success: false, error: data.error?.message || "Invalid credentials." };
        }

        setUser(data.user);
        setIsModalOpen(false);
        // Automatically sync local items after login
        await syncLocalData();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message || "Failed to log in." };
      }
    },
    [syncLocalData]
  );

  const register = useCallback(
    async (email: string, password: string, name: string) => {
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, name }),
        });

        const data = await res.json();
        if (!res.ok) {
          return { success: false, error: data.error?.message || "Failed to register." };
        }

        setUser(data.user);
        setIsModalOpen(false);
        // Automatically sync local items after registration
        await syncLocalData();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message || "Failed to register." };
      }
    },
    [syncLocalData]
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isModalOpen,
        modalTab,
        openModal,
        closeModal,
        login,
        register,
        logout,
        syncLocalData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

