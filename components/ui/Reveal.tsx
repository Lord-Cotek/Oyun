"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

// useLayoutEffect warns on the server; fall back to useEffect there.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Scroll-triggered reveal: fades and rises its children into place the first
 * time they enter the viewport. Pass an incrementing `delay` to stagger a row
 * or list.
 *
 * Content is visible by default. The server renders it plainly, and it is only
 * held back once the browser has checked that it starts below the fold, so a
 * page with no script, a failed script or reduced motion still shows
 * everything. Anything already on screen at load just stays put. The observer
 * fires as soon as any part of the block enters the view, so a block taller
 * than the screen (a long liturgy, a marriage reading) still reveals.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
  once = true,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  once?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"static" | "hidden" | "shown">("static");

  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Already on screen: leave it alone rather than blink it out and back.
    if (el.getBoundingClientRect().top < window.innerHeight) return;

    setState("hidden");
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setState("shown");
          if (once) io.disconnect();
        } else if (!once) {
          setState("hidden");
        }
      },
      { threshold: 0, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [once]);

  const motion =
    state === "static"
      ? ""
      : `transition-all duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          state === "shown" ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"
        }`;

  return (
    <div
      ref={ref}
      style={state === "static" ? undefined : { transitionDelay: `${delay}ms` }}
      className={`${motion} ${className}`.trim()}
    >
      {children}
    </div>
  );
}
