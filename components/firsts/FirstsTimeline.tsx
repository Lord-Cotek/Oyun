"use client";

import { useState } from "react";
import { FirstStep, FirstStepFocus } from "@/components/ui/FirstStep";
import { MilestoneItem, type MilestoneData } from "@/components/care/MilestoneItem";

/**
 * The "firsts" timeline with an optional per-child filter (shown only when the
 * journey has more than one child). Client-side so filtering is instant.
 */
export function FirstsTimeline({
  milestones,
  children,
  viewerId,
  readOnly = false,
}: {
  milestones: MilestoneData[];
  children: { id: string; name: string }[];
  viewerId: string;
  /** The circle's view — see MilestoneItem. */
  readOnly?: boolean;
}) {
  const [childId, setChildId] = useState<string>("all");
  const filtered =
    childId === "all" ? milestones : milestones.filter((m) => m.childId === childId);

  return (
    <div>
      {children.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Chip active={childId === "all"} onClick={() => setChildId("all")}>
            All
          </Chip>
          {children.map((c) => (
            <Chip
              key={c.id}
              active={childId === c.id}
              onClick={() => setChildId(c.id)}
            >
              {c.name}
            </Chip>
          ))}
        </div>
      )}

      {filtered.length === 0 && readOnly ? (
        <p className="prose-serif-sm text-muted">
          No firsts kept yet. When the family keeps one, it will be here for you to see.
        </p>
      ) : filtered.length === 0 ? (
        <FirstStep
          action={
            <FirstStepFocus htmlFor="first-kind">
              {milestones.length === 0
                ? "Start with the first kick"
                : "Add a first for them"}
            </FirstStepFocus>
          }
        >
          {milestones.length === 0
            ? "The firsts go by faster than anyone believes, and nobody remembers the date afterwards. Put one in — it can be one you have already missed."
            : "Nothing kept for this little one yet. The others have theirs; this one can start today."}
        </FirstStep>
      ) : (
        <ol className="relative space-y-5 border-l border-border pl-5">
          {filtered.map((m) => (
            <MilestoneItem key={m.id} m={m} children={children} viewerId={viewerId} readOnly={readOnly} />
          ))}
        </ol>
      )}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3.5 py-1.5 font-mono text-xs transition-colors ${
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-border text-muted hover:border-accent/50 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
