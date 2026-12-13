"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { switchJourney } from "@/app/journey/switch-actions";

type JourneyItem = {
  id: string;
  label: string;
  role: string;
  isOwner: boolean;
};

import { ROLE_SHORT as ROLE_LABEL } from "@/lib/roles";

export function JourneySwitcher({
  journeys,
  activeId,
  canStartOwn,
  clinician = false,
  doula = false,
  current = "journey",
}: {
  journeys: JourneyItem[];
  activeId: string | null;
  canStartOwn: boolean;
  /** Keeps a clinician account too — the way across to their patients. */
  clinician?: boolean;
  /** Keeps a doula account too — the way across to her families. */
  doula?: boolean;
  /**
   * Which of her accounts this page belongs to. On the family pages it is
   * a journey; in the doula's and the clinician's own rooms it is that
   * account, so the button names it and no journey is ticked.
   */
  current?: "journey" | "doula" | "clinician";
}) {
  const [open, setOpen] = useState(false);
  const [, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Nothing to offer: a single journey they own → the brand already says it.
  if (current === "journey" && journeys.length <= 1 && !canStartOwn && !clinician && !doula) return null;

  const inJourney = current === "journey";
  const active = inJourney ? journeys.find((j) => j.id === activeId) ?? journeys[0] : undefined;
  const nowLabel = current === "doula" ? "My mamas" : current === "clinician" ? "My patients" : active?.label ?? "Journey";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={inJourney ? `Switch journey — now ${nowLabel}` : `Switch account — now ${nowLabel}`}
        className="flex min-h-11 max-w-[9rem] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink transition-colors hover:border-accent sm:max-w-[12rem]"
      >
        <span className="truncate">{nowLabel}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
          {journeys.length > 0 && (
          <p className="border-b border-border px-4 py-2.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            Your journeys
          </p>
          )}
          {journeys.length > 0 && (
          <ul className="max-h-72 overflow-y-auto py-1">
            {journeys.map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    // From her doula or clinician room every journey is a
                    // way out, the one last open included: the action opens
                    // it and takes her to its home.
                    if (!inJourney || j.id !== activeId) start(() => switchJourney(j.id));
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-bg ${
                    inJourney && j.id === activeId ? "bg-accent/[0.06]" : ""
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-sm text-ink">
                      {j.label}
                    </span>
                    <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                      {j.isOwner ? "Your journey" : ROLE_LABEL[j.role] ?? j.role}
                    </span>
                  </span>
                  {inJourney && j.id === activeId && (
                    <span className="shrink-0 font-mono text-[0.6875rem] text-accent">✓</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          )}
          {canStartOwn && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/onboarding");
              }}
              className="block w-full border-t border-border px-4 py-3 text-left font-mono text-xs text-accent transition-colors hover:bg-bg"
            >
              + Start your own journey
            </button>
          )}
          {/* A doctor or midwife who is also here for herself: her patients
              are a different room, one tap from her own journey. */}
          {clinician && (
            <button
              type="button"
              aria-current={current === "clinician" ? "page" : undefined}
              onClick={() => {
                setOpen(false);
                if (current !== "clinician" || pathname !== "/doctor") router.push("/doctor");
              }}
              className={`flex w-full items-center justify-between gap-3 border-t border-border px-4 py-3 text-left transition-colors hover:bg-bg ${
                current === "clinician" ? "bg-accent/[0.06]" : ""
              }`}
            >
              <span className="min-w-0">
                <span className="block font-mono text-sm text-ink">My patients</span>
                <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Your clinician account</span>
              </span>
              {current === "clinician" && <span className="shrink-0 font-mono text-[0.6875rem] text-accent">✓</span>}
            </button>
          )}
          {/* A doula who is also on a journey of her own: her families are a
              different room, one tap away. */}
          {doula && (
            <button
              type="button"
              aria-current={current === "doula" ? "page" : undefined}
              onClick={() => {
                setOpen(false);
                if (current !== "doula" || pathname !== "/doula") router.push("/doula");
              }}
              className={`flex w-full items-center justify-between gap-3 border-t border-border px-4 py-3 text-left transition-colors hover:bg-bg ${
                current === "doula" ? "bg-accent/[0.06]" : ""
              }`}
            >
              <span className="min-w-0">
                <span className="block font-mono text-sm text-ink">My mamas</span>
                <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Your doula account</span>
              </span>
              {current === "doula" && <span className="shrink-0 font-mono text-[0.6875rem] text-accent">✓</span>}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
