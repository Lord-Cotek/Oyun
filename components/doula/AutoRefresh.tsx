"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Fetches the page afresh every so often while it is on screen — for a thread, or contractions as they are timed. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, Math.max(5, seconds) * 1000);
    const back = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [router, seconds]);
  return null;
}
