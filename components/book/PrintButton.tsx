"use client";

import { useEffect, useState } from "react";
import { isNativeShell } from "@/lib/shell";

const LOOK =
  "inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-xs font-medium text-on-accent transition-colors hover:bg-accent-deep";

/**
 * The print window, where "Save as PDF" is one of the printers.
 *
 * Inside the installed app window.print() does nothing — neither phone's web
 * view has a print dialog — so there it is a real link to this same page with
 * target=_blank, which the shell hands to the phone's own browser (the way
 * ExportButton does). That browser may not be signed in; it asks, then comes
 * back here, and Print works.
 */
export function PrintButton({ label = "Print, or save as PDF" }: { label?: string }) {
  const [inShell, setInShell] = useState(false);
  const [href, setHref] = useState("");
  // After mounting: the server cannot know which shell this is.
  useEffect(() => {
    setInShell(isNativeShell());
    setHref(window.location.href);
  }, []);

  if (inShell && href) {
    return (
      <span className="inline-flex flex-col gap-1">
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
