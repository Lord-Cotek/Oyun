"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/Confirm";
import { addCommonJabs, addJab, removeJab, setJabGiven, updateJab } from "@/app/child/care-actions";
import { JAB_NAME_MAX, JAB_NOTE_MAX, JAB_SAID } from "@/lib/jabs";

export interface JabRow {
  id: string;
  name: string;
  dueOn: string | null;
  givenOn: string | null;
  note: string | null;
}

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-base text-ink placeholder:text-muted focus:border-accent focus:outline-none sm:text-sm";
const label = "eyebrow mb-1.5 block text-muted";
const quiet = "tap font-mono text-[0.6875rem] text-muted underline underline-offset-4 hover:text-ink";

const fmt = (day: string) =>
  new Date(`${day}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Jabs — the family's own list from the clinic's card, ticked as given.
 * See lib/jabs.ts for why there is no schedule of Oyun's own. The day
 * before one is due, the two of them are told (lib/family-notices.ts).
 */
export function JabsCard({ childId, rows, hasBirthDate }: { childId: string; rows: JabRow[]; hasBirthDate: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const today = new Date().toLocaleDateString("en-CA");
  const due = rows.filter((r) => !r.givenOn).sort((a, b) => (a.dueOn ?? "9999") < (b.dueOn ?? "9999") ? -1 : 1);
  const given = rows.filter((r) => r.givenOn).sort((a, b) => (a.givenOn! < b.givenOn! ? 1 : -1));

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "That didn't work.");
      else after?.();
      router.refresh();
    });
  };

  // Render functions, not components: called inline so a re-render never
  // remounts a half-typed form.
  function jabForm(row: JabRow | undefined, onDone: () => void) {
    return (
      <form
        action={(fd) =>
          run(
            () =>
              row
                ? updateJab(childId, row.id, { name: String(fd.get("name") ?? ""), dueOn: String(fd.get("dueOn") ?? ""), note: String(fd.get("note") ?? "") })
                : addJab(childId, { name: String(fd.get("name") ?? ""), dueOn: String(fd.get("dueOn") ?? ""), note: String(fd.get("note") ?? "") }),
            onDone,
          )
        }
        className="space-y-3 rounded-lg border border-border bg-bg/40 p-3"
      >
        <label className="block">
          <span className={label}>Which jab</span>
          <input name="name" required maxLength={JAB_NAME_MAX} defaultValue={row?.name} placeholder="As written on the card" className={field} />
        </label>
        <label className="block">
          <span className={label}>Due on</span>
          <input type="date" name="dueOn" defaultValue={row?.dueOn ?? ""} className={`${field} [color-scheme:dark]`} />
        </label>
        <label className="block">
          <span className={label}>Note</span>
          <input name="note" maxLength={JAB_NOTE_MAX} defaultValue={row?.note ?? ""} placeholder="Optional" className={field} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-sm text-on-accent disabled:opacity-60">
            {row ? "Save" : "Add it"}
          </button>
          <button type="button" onClick={onDone} className="inline-flex min-h-11 items-center rounded-lg px-3 font-mono text-sm text-muted hover:text-ink">
            Not now
          </button>
        </div>
      </form>
    );
  }

  function item(r: JabRow) {
    if (editing === r.id) return <li key={r.id}>{jabForm(r, () => setEditing(null))}</li>;
    const late = !r.givenOn && r.dueOn && r.dueOn < today;
    return (
      <li key={r.id} className="rounded-lg border border-border bg-bg/50 px-3 py-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`font-serif text-base ${r.givenOn ? "text-muted" : "text-ink"}`}>{r.name}</p>
            <p className={`mt-0.5 font-mono text-xs ${late ? "text-accent" : "text-muted"}`}>
              {r.givenOn ? `Given ${fmt(r.givenOn)}` : r.dueOn ? `Due ${fmt(r.dueOn)}${late ? " — passed; check with your clinic" : ""}` : "No date yet"}
            </p>
            {r.note && <p className="mt-0.5 prose-serif-xs text-muted">{r.note}</p>}
          </div>
          {r.givenOn ? (
            <span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-widest text-positive">Given</span>
          ) : (
            <button
              type="button"
              onClick={() => setGiving(giving === r.id ? null : r.id)}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-positive/40 px-3 font-mono text-xs text-positive hover:bg-positive/[0.08]"
            >
              Given
            </button>
          )}
        </div>
        {giving === r.id && (
          <form
            action={(fd) => run(() => setJabGiven(childId, r.id, String(fd.get("givenOn") ?? today)), () => setGiving(null))}
            className="mt-2 flex flex-wrap items-end gap-2"
          >
            <label className="block">
              <span className={label}>Given on</span>
              <input type="date" name="givenOn" defaultValue={today} max={today} className={`${field} [color-scheme:dark]`} />
            </label>
            <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-sm text-on-accent disabled:opacity-60">
              Tick it off
            </button>
          </form>
        )}
        <div className="mt-1.5 flex flex-wrap gap-x-4">
          <button type="button" onClick={() => setEditing(r.id)} className={quiet}>
            Edit
          </button>
          {r.givenOn && (
            <button type="button" onClick={() => run(() => setJabGiven(childId, r.id, null))} className={quiet}>
              Not given after all
            </button>
          )}
          <ConfirmButton
            press="none"
            describe={`${r.name} from the list`}
            onConfirm={async () => {
              const res = await removeJab(childId, r.id);
              router.refresh();
              return res;
            }}
            className={`${quiet} hover:text-negative`}
          />
        </div>
      </li>
    );
  }

  return (
    <div data-testid="jabs-card">
      <p className="eyebrow mb-4">Jabs</p>
      {rows.length === 0 && (
        <p className="prose-serif-sm text-muted">
          Nothing on the list yet. Add each one from your clinic&rsquo;s card, or start from the common list and change it to match.
        </p>
      )}
      {due.length > 0 && <ul className="space-y-2">{due.map(item)}</ul>}
      {given.length > 0 && (
        <>
          <p className="mb-2 mt-4 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Given</p>
          <ul className="space-y-2">{given.map(item)}</ul>
        </>
      )}

      {error && <p className="mt-3 prose-serif-xs text-negative">{error}</p>}
      {said && <p className="mt-3 prose-serif-xs text-ink" role="status">{said}</p>}

      <div className="mt-4">
        {adding ? (
          jabForm(undefined, () => setAdding(false))
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex min-h-11 items-center rounded-lg border border-accent/60 px-4 font-mono text-xs text-accent hover:bg-accent/[0.06]"
            >
              Add a jab
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const res = await addCommonJabs(childId);
                  if (res.ok) setSaid(res.added === 0 ? "Everything on the common list is already here." : `Added ${res.added}. Check each date against your clinic's card.`);
                  return res;
                })
              }
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent hover:text-accent"
            >
              Start from a common list
            </button>
          </div>
        )}
      </div>
      <p className="mt-3 prose-serif-xs text-muted">
        {JAB_SAID}
        {!hasBirthDate && " Add the birth date to the profile and suggested dates can be filled in."}
        {" "}The common list is the set the World Health Organization recommends for every child; your country may add, drop or move some.
      </p>
    </div>
  );
}
