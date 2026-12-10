"use client";

import * as React from "react";
import { useInView, useMotionValue, useSpring, useReducedMotion } from "framer-motion";

interface AnimatedCounterProps {
  value: number;
  suffix?: string;
  prefix?: string;
  duration?: number;
  className?: string;
}

export function AnimatedCounter({
  value,
  suffix = "",
  prefix = "",
  className = "",
}: AnimatedCounterProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px" });
  const prefersReducedMotion = useReducedMotion();

  const motionVal = useMotionValue(prefersReducedMotion ? value : 0);
  const springVal = useSpring(motionVal, {
    damping: 35,
    stiffness: 70,
    mass: 1,
  });

  const [displayValue, setDisplayValue] = React.useState(prefersReducedMotion ? value : 0);

  React.useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayValue(value);
      return;
    }
    if (inView) {
      motionVal.set(value);
    }
  }, [inView, value, motionVal, prefersReducedMotion]);

  React.useEffect(() => {
    if (prefersReducedMotion) return;
    const unsubscribe = springVal.on("change", (latest) => {
      setDisplayValue(Math.round(latest));
    });
    return () => unsubscribe();
  }, [springVal, prefersReducedMotion]);

  return (
    <span ref={ref} className={className}>
      {prefix}
      {displayValue}
      {suffix}
    </span>
  );
}
