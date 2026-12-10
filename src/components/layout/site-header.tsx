"use client";

import * as React from "react";
import Link from "next/link";
import { Container } from "./container";
import { Button } from "../ui/button";
import { Magnetic } from "../motion/magnetic-button";
import { cn } from "@/lib/utils";
import { motion, useScroll } from "framer-motion";
import { useAuth } from "@/lib/auth/auth-context";
import { LogOut, Menu, X } from "lucide-react";

export function SiteHeader() {
  const [scrolled, setScrolled] = React.useState(false);
  const [hoveredNav, setHoveredNav] = React.useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const { scrollYProgress } = useScroll();
  const { user, openModal, logout } = useAuth();

  React.useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const navLinks = [
    { name: "How It Works", href: "/#how-it-works" },
    { name: "Retailers", href: "/#retailers" },
    { name: "Dashboard", href: "/dashboard" },
    { name: "FAQ", href: "/#faq" },
  ];

  return (
    <header
      className={cn(
        "fixed top-0 left-0 right-0 z-50 transition-all duration-300",
        scrolled || mobileMenuOpen
          ? "bg-[#060608]/95 backdrop-blur-md border-b border-neutral-800/80 py-3.5 shadow-xl"
          : "bg-transparent py-5"
      )}
    >
      <Container>
        <div className="flex items-center justify-between gap-4">
          {/* Brand Wordmark */}
          <Link href="/" className="group flex items-center gap-2.5 shrink-0">
            <span className="text-sm font-bold tracking-[0.24em] uppercase text-white group-hover:text-neutral-200 transition-colors">
              FITMATCH
            </span>
            <span className="text-[10px] font-mono tracking-widest text-neutral-400 uppercase hidden sm:inline-block whitespace-nowrap">
              // STUDIO
            </span>
          </Link>

          {/* Editorial Nav Links with Sliding Indicator (lg+ to prevent 768px crowding) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-7 relative"
            onMouseLeave={() => setHoveredNav(null)}
          >
            {navLinks.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                onMouseEnter={() => setHoveredNav(link.name)}
                className="relative py-1 text-[13px] tracking-wide uppercase text-neutral-300 hover:text-white font-medium transition-colors duration-150 whitespace-nowrap"
              >
                <span>{link.name}</span>
                {hoveredNav === link.name && (
                  <motion.div
                    layoutId="header-nav-indicator"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                    className="absolute -bottom-1 left-0 right-0 h-[1.5px] bg-white rounded-full"
                  />
                )}
              </Link>
            ))}
          </nav>

          {/* Right Action with Magnetic Pull */}
          <div className="flex items-center gap-2.5 shrink-0">
            {user ? (
              <div className="flex items-center gap-2">
                <Link
                  href="/profile"
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono tracking-wider text-neutral-300 hover:text-white border border-neutral-800 bg-[#0d0d10] transition-colors whitespace-nowrap"
                  title={user.email}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span className="max-w-[100px] truncate">{user.name || user.email}</span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="p-1.5 text-neutral-400 hover:text-white transition-colors"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openModal("login")}
                className="hidden sm:inline-flex text-[11px] font-mono tracking-widest uppercase text-neutral-400 hover:text-white py-1 px-2.5 transition-colors whitespace-nowrap"
              >
                Sign In
              </button>
            )}

            <Magnetic strength={0.2}>
              <Link href="/profile">
                <Button variant="outline" size="sm" className="hidden sm:inline-flex whitespace-nowrap">
                  Build Profile
                </Button>
              </Link>
            </Magnetic>

            <Magnetic strength={0.25}>
              <Link href="/analyze">
                <Button variant="primary" size="sm" className="whitespace-nowrap">
                  Paste Link
                </Button>
              </Link>
            </Magnetic>

            {/* Mobile & Tablet Menu Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-lg border border-neutral-800 bg-[#0d0d10] text-neutral-300 hover:text-white transition-colors"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden mt-4 pt-4 border-t border-neutral-800/80 flex flex-col gap-3 pb-2"
          >
            {navLinks.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-xs font-mono tracking-widest uppercase text-neutral-300 hover:text-white transition-colors"
              >
                {link.name}
              </Link>
            ))}
            <div className="pt-2 border-t border-neutral-800/60 flex flex-wrap items-center gap-3">
              <Link href="/profile" onClick={() => setMobileMenuOpen(false)}>
                <Button variant="outline" size="sm">
                  Build Profile
                </Button>
              </Link>
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="text-xs font-mono uppercase text-neutral-400 hover:text-white px-2 py-1"
                >
                  Sign Out ({user.name || user.email})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openModal("login");
                  }}
                  className="text-xs font-mono uppercase text-neutral-300 hover:text-white px-2 py-1"
                >
                  Sign In
                </button>
              )}
            </div>
          </nav>
        )}
      </Container>

      {/* High-Precision Scroll Progress Indicator */}
      <motion.div
        style={{ scaleX: scrollYProgress, transformOrigin: "left" }}
        className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-gradient-to-r from-neutral-600 via-white to-neutral-400 z-50 pointer-events-none"
      />
    </header>
  );
}
