"use client";

import * as React from "react";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";

export function LuxuryCursor() {
  const [isVisible, setIsVisible] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);
  const [isClicking, setIsClicking] = React.useState(false);
  const [isDisabled, setIsDisabled] = React.useState(true);

  const isVisibleRef = React.useRef(false);

  const cursorX = useMotionValue(-100);
  const cursorY = useMotionValue(-100);
  const angle = useMotionValue(0);
  const scaleXVal = useMotionValue(1);
  const scaleYVal = useMotionValue(1);

  const springConfig = { damping: 26, stiffness: 320, mass: 0.4 };
  const smoothX = useSpring(cursorX, springConfig);
  const smoothY = useSpring(cursorY, springConfig);

  const effectiveScaleX = useTransform(scaleXVal, (v) => (isHovered ? 1 : v));
  const effectiveScaleY = useTransform(scaleYVal, (v) => (isHovered ? 1 : v));

  React.useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      prefersReducedMotion ||
      window.matchMedia("(pointer: coarse)").matches ||
      window.innerWidth < 768
    ) {
      setIsDisabled(true);
      return;
    }
    setIsDisabled(false);

    let prevX = -100;
    let prevY = -100;
    let hoveredFlag = false;

    const handleMouseMove = (e: MouseEvent) => {
      cursorX.set(e.clientX);
      cursorY.set(e.clientY);
      if (!isVisibleRef.current) {
        isVisibleRef.current = true;
        setIsVisible(true);
      }

      const vx = e.clientX - prevX;
      const vy = e.clientY - prevY;
      const speed = Math.sqrt(vx * vx + vy * vy);

      if (speed > 1) {
        angle.set(Math.atan2(vy, vx) * (180 / Math.PI));
        const factor = Math.min(1 + speed / 65, 1.45);
        scaleXVal.set(factor);
        scaleYVal.set(1 / factor);
      } else {
        scaleXVal.set(1);
        scaleYVal.set(1);
      }

      prevX = e.clientX;
      prevY = e.clientY;

      const target = e.target as HTMLElement | null;
      const nextHovered = Boolean(
        target &&
          (target.tagName === "BUTTON" ||
            target.tagName === "A" ||
            target.tagName === "INPUT" ||
            target.closest("button") ||
            target.closest("a") ||
            target.getAttribute("role") === "button")
      );
      if (nextHovered !== hoveredFlag) {
        hoveredFlag = nextHovered;
        setIsHovered(nextHovered);
      }
    };

    const handleMouseDown = () => setIsClicking(true);
    const handleMouseUp = () => setIsClicking(false);
    const handleMouseLeave = () => {
      isVisibleRef.current = false;
      setIsVisible(false);
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [cursorX, cursorY, angle, scaleXVal, scaleYVal]);

  if (isDisabled || !isVisible) return null;

  return (
    <>
      <motion.div
        aria-hidden="true"
        className="fixed top-0 left-0 w-1.5 h-1.5 bg-white rounded-full pointer-events-none z-[9999] mix-blend-difference"
        style={{
          x: cursorX,
          y: cursorY,
          translateX: "-50%",
          translateY: "-50%",
        }}
      />

      <motion.div
        aria-hidden="true"
        className="fixed top-0 left-0 rounded-full pointer-events-none z-[9998] border border-white/40"
        style={{
          x: smoothX,
          y: smoothY,
          translateX: "-50%",
          translateY: "-50%",
          rotate: angle,
          scaleX: effectiveScaleX,
          scaleY: effectiveScaleY,
        }}
        animate={{
          width: isHovered ? 52 : isClicking ? 22 : 32,
          height: isHovered ? 52 : isClicking ? 22 : 32,
          backgroundColor: isHovered
            ? "rgba(255, 255, 255, 0.08)"
            : "rgba(255, 255, 255, 0)",
          borderColor: isHovered
            ? "rgba(255, 255, 255, 0.85)"
            : "rgba(255, 255, 255, 0.35)",
        }}
        transition={{ type: "spring", stiffness: 400, damping: 25 }}
      />
    </>
  );
}
