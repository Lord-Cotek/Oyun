import Link from "next/link";
import { type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

/**
 * Settings, as one grouped list. Each row names a part of the account and
 * shows where it stands now (Faith, Email on, Due 12 Mar); tapping it opens
 * that part on a screen of its own (/settings?s=voice), so the phone's Back
 * button comes straight back here.
 */
export type SettingsRow = {
  key: string;
  label: string;
  icon?: IconName;
  value?: ReactNode;
  tone?: "danger" | "tender";
};
export type SettingsGroup = { title: string; rows: SettingsRow[] };

const TONE: Record<NonNullable<SettingsRow["tone"]>, string> = {
  danger: "text-negative",
  tender: "text-accent2",
};

export function SettingsList({ groups }: { groups: SettingsGroup[] }) {
  return (
    <div className="space-y-7">
      {groups
        .filter((g) => g.rows.length > 0)
        .map((g) => {
          const id = `sg-${g.title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
          return (
            <section key={g.title} aria-labelledby={id}>
              <h2 id={id} className="mb-2 px-1 font-mono text-xs uppercase tracking-widest text-muted">
                {g.title}
              </h2>
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {g.rows.map((r) => (
                  <li key={r.key} className="border-t border-border first:border-t-0">
                    <Link
                      href={`/settings?s=${r.key}`}
                      className="flex min-h-[3.25rem] items-center gap-3 px-4 py-3 transition-colors hover:bg-bg/60 focus-visible:bg-accent/10 focus-visible:outline-none"
                    >
                      {r.icon && (
                        <Icon name={r.icon} size={18} className={`shrink-0 ${r.tone ? TONE[r.tone] : "text-muted"}`} />
                      )}
                      <span className={`shrink-0 font-serif text-[0.95rem] ${r.tone ? TONE[r.tone] : "text-ink"}`}>
                        {r.label}
                      </span>
                      <span className="ml-auto min-w-0 truncate pl-2 text-right font-mono text-xs text-muted">
                        {r.value}
                      </span>
                      <span aria-hidden className="shrink-0 text-muted">
                        ›
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </div>
  );
}
