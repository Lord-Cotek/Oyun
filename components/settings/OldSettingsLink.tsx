"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Settings used to be one long page with anchors (/settings#voice). Those
 * links still live in old emails and bookmarks, so a hash that names a part
 * of the page is turned into that part's own screen.
 */
const OLD_ANCHOR: Record<string, string> = {
  voice: "voice",
  clinician: "clinician",
  doula: "doula",
};

export function OldSettingsLink() {
  const router = useRouter();
  useEffect(() => {
    const key = OLD_ANCHOR[window.location.hash.slice(1)];
    if (key) router.replace(`/settings?s=${key}`);
  }, [router]);
  return null;
}
