"use client";

import { useEffect, useState } from "react";
import { isNativeShell } from "@/lib/shell";

const LOOK =
  "inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-xs font-medium text-on-accent hover:bg-accent-deep";

/**
 * Print, or save as a PDF from the same dialog.
 *
 * In the installed app there is no print dialog, so the button becomes a real
 * link to this page that opens in the phone's own browser (see
 * components/book/PrintButton.tsx). A doctor's link needs no sign-in there;
 * a family page may ask for one first.
 */
export function PrintButton({ label = "Print, or save as PDF" }: { label?: string }) {
  const [inShell, setInShell] = useState(false);
  const [href, setHref] = useState("");
  useEffect(() => {
    setInShell(isNativeShell());
    setHref(window.location.href);
  }, []);

  if (inShell && href) {
    return (
      <span className="inline-flex flex-col gap-1 print:hidden">
        <a href={href} target="_blank" rel="noopener noreferrer" className={LOOK}>
          Open in your browser to print ↗
        </a>
        <span className="font-mono text-[0.6875rem] text-muted">
          The app can&rsquo;t print; your browser can, and may ask you to sign in first.
        </span>
      </span>
    );
  }

  return (
    <button type="button" onClick={() => window.print()} className={LOOK}>
      {label}
    </button>
  );
}
