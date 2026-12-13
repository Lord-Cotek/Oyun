"use client";

import { useState, useTransition } from "react";
import { Pressable } from "@/components/ui/Pressable";
import { PickPicture } from "@/components/ui/PickPicture";
import { ConfirmButton } from "@/components/ui/Confirm";
import {
  moveItem,
  previewLink,
  removeItem,
  setHave,
  setMostNeeded,
  updateItem,
} from "@/app/registry/actions";
import { CATEGORIES, cleanCategory, groupThings } from "@/lib/registry-essentials";
import {
  KIND_COPY,
  NOTE_MAX,
  PRICE_MAX,
  QUANTITY_MAX,
  TITLE_MAX,
  remaining,
  type ItemKind,
  shopHost,
  rotaDayLabel,
} from "@/lib/registry";

export interface HostItem {
  id: string;
  kind: ItemKind;
  title: string;
  note: string | null;
  url: string | null;
  imageUrl: string | null;
  price: string | null;
  quantity: number;
  mostNeeded: boolean;
  /** Its shelf, or null — lib/registry-essentials.ts. */
  category: string | null;
  /** "We already have this": kept on their list, not shown to guests. */
  have: boolean;
  claimed: number;
  /** Who has taken it, or null while she has asked to be surprised. */
  takers: { id: string; name: string | null; note: string | null }[] | null;
  /** On a rota: each day, and who (null name while she is being surprised). */
  rota: { iso: string; taken: boolean; name: string | null; note: string | null }[] | null;
}

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";
const label =
  "mb-1.5 block font-mono text-[0.6875rem] uppercase tracking-widest text-muted";

/**
 * The list, as she keeps it.
 *
 * Every row says three things: what it is, whether anybody has taken it, and
 * what she can do about it. The order matters — a mother opening this wants
 * to know what is still needed before she wants to know how to edit it.
 *
 * Most-needed rows float to the top, here and on the public page, because
 * "we genuinely need these three and the rest is lovely but optional" is the
 * single most useful thing a registry can say and every other registry buries
 * it under an alphabetical sort.
 */
export function ItemList({
  items,
  showClaims,
  closed,
}: {
  items: HostItem[];
  /** False while she has asked to be surprised — counts only, no names. */
  showClaims: boolean;
  closed: boolean;
}) {
  if (items.length === 0) return null;

  // What they still want, and what they have said they already own.
  const wanted = items.filter((i) => !i.have);
  const have = items.filter((i) => i.have);
  const things = wanted.filter((i) => i.kind === "THING");
  const others = wanted.filter((i) => i.kind !== "THING");
  const shelves = groupThings(things);
  // A list where nothing has been put on a shelf is one list, in the family's
  // own order, exactly as it was before shelves existed.
  const shelved = shelves.some((g) => g.label !== null);

  const rows = (list: HostItem[]) => (
    <ul className="space-y-3">
      {list.map((item, i) => (
        // The anchor a notification lands on — "somebody is getting the
        // cot" should arrive at the cot. notif-target gives it the same
        // quiet pulse every other arrival in the app gets.
        <li key={item.id} id={`item-${item.id}`} className="notif-target">
          <Row
            item={item}
            showClaims={showClaims}
            closed={closed}
            // Up and Down change places with the nearest row of the same
            // standing in this part of the page — see moveItem.
            first={!list.slice(0, i).some((x) => x.mostNeeded === item.mostNeeded)}
            last={!list.slice(i + 1).some((x) => x.mostNeeded === item.mostNeeded)}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      {!shelved && wanted.length > 0 && rows(wanted)}
      {shelved &&
        shelves.map((g) => (
          <section key={g.key} aria-label={g.label ?? undefined}>
            <h3 className="mb-2.5 flex items-baseline justify-between gap-3 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
              <span>{g.label}</span>
              <span>{g.items.length}</span>
            </h3>
            {rows(g.items)}
          </section>
        ))}
      {shelved && others.length > 0 && (
        <section aria-label="A hand, money and other lists">
          <h3 className="mb-2.5 flex items-baseline justify-between gap-3 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            <span>A hand, money and other lists</span>
            <span>{others.length}</span>
          </h3>
          {rows(others)}
        </section>
      )}
      {have.length > 0 && (
        <details className="rounded-2xl border border-border bg-surface/60 p-4" open={wanted.length === 0}>
          <summary className="cursor-pointer font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            We already have · {have.length}
          </summary>
          <p className="mb-3 mt-2 prose-serif-xs text-muted">
            Kept here for you. Nobody opening the registry sees these or is asked for them.
          </p>
          {rows(have)}
        </details>
      )}
    </div>
  );
}

function Row({
  item,
  showClaims,
  closed,
  first,
  last,
}: {
  item: HostItem;
  showClaims: boolean;
  closed: boolean;
  first: boolean;
  last: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [note, setNote] = useState(item.note ?? "");
  const [price, setPrice] = useState(item.price ?? "");
  const [quantity, setQuantity] = useState(item.quantity);
  const [url, setUrl] = useState(item.url ?? "");
  const [imageUrl, setImageUrl] = useState(item.imageUrl ?? "");
  const [category, setCategory] = useState(cleanCategory(item.category) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [reading, startReading] = useTransition();

  const left = remaining(item.quantity, item.claimed);

  return (
    <div className="surface-premium rounded-2xl border border-border p-4">
      <div className="flex gap-3.5">
        {item.imageUrl && (
          // A background, not an <img>: the picture lives on somebody else's
          // server and may be gone by Tuesday. A background that 404s is an
          // empty square; an <img> that 404s is a broken-image icon.
          <span
            aria-hidden
            className="h-16 w-16 shrink-0 rounded-lg border border-border bg-bg bg-cover bg-center"
            style={{ backgroundImage: `url(${JSON.stringify(item.imageUrl)})` }}
          />
        )}
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="space-y-4">
              {/*
                ── Why every box has a label over it now ────────────────────
                This was six unlabelled boxes in a stack, and one of them was
                broken: the price and the quantity shared a flex row, both
                carried `field` (which is w-full), and the quantity added
                `w-24 shrink-0`. Tailwind emits .w-full after .w-24, so the
                quantity won the width AND refused to shrink — the price
                field was crushed to a sliver on a real registry.

                Fixed the way the Add form already did it: the width belongs
                to the wrapper, never to an input that also carries `field`.
                The labels are the same words as the Add form uses, so the
                two forms read as one thing rather than two.
              */}
              <div>
                <label htmlFor={`t-${item.id}`} className={label}>
                  What it is
                </label>
                <input
                  id={`t-${item.id}`}
                  value={title}
                  maxLength={TITLE_MAX}
                  onChange={(e) => setTitle(e.target.value)}
                  className={field}
                />
              </div>

              <div>
                <label htmlFor={`n-${item.id}`} className={label}>
                  A word about it <span className="normal-case">(optional)</span>
                </label>
                <textarea
                  id={`n-${item.id}`}
                  value={note}
                  rows={2}
                  maxLength={NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  className={`${field} resize-none`}
                />
              </div>

              {/* A whole list has neither a single price nor a count. */}
              {item.kind !== "LIST" && (
                <div className="flex flex-wrap gap-3">
                  {item.kind !== "HELP" && (
                    <div className="min-w-[8rem] flex-1">
                      <label htmlFor={`p-${item.id}`} className={label}>
                        {item.kind === "CASH" ? "A suggested amount" : "About how much"}
                      </label>
                      <input
                        id={`p-${item.id}`}
                        value={price}
                        maxLength={PRICE_MAX}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="AED 249"
                        className={field}
                      />
                    </div>
                  )}
                  {item.kind !== "CASH" && (
                    <div className="w-28">
                      <label htmlFor={`q-${item.id}`} className={label}>
                        How many
                      </label>
                      <input
                        id={`q-${item.id}`}
                        type="number"
                        min={1}
                        max={QUANTITY_MAX}
                        value={quantity}
                        onChange={(e) => setQuantity(Number(e.target.value) || 1)}
                        className={field}
                      />
                    </div>
                  )}
                </div>
              )}

              {/*
                ── The two fields that used to be unreachable ───────────────
                lib/link-preview.ts opens by promising that everything it
                reads is a suggestion she can change. That was true for
                thirty seconds and then never again: the link and the picture
                were fixed at the moment of adding, so a whole list could be
                renamed but not re-pointed, and an item whose shop published
                no photograph stayed without one for good.
              */}
              <div>
                <label htmlFor={`u-${item.id}`} className={label}>
                  {item.kind === "LIST" ? "The list's address" : "Link from the shop"}
                </label>
                <input
                  id={`u-${item.id}`}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://…"
                  inputMode="url"
                  className={field}
                />
              </div>

              <div>
                <label htmlFor={`i-${item.id}`} className={label}>
                  Picture address <span className="normal-case">(optional)</span>
                </label>
                <input
                  id={`i-${item.id}`}
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://…"
                  inputMode="url"
                  className={field}
                />
                {/* ── For everything a shop never listed ──────────────────
                    Reading the picture off a shop page covers most of a
                    list and none of the rest: the cot being handed down,
                    the money towards the baby's room, anything typed by
                    hand. For those the box above asked her to find a
                    photograph already published somewhere and paste its
                    address, which nobody is going to do. */}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {imageUrl.trim() && (
                    <span
                      aria-hidden
                      className="h-12 w-12 shrink-0 rounded-lg border border-border bg-bg bg-cover bg-center"
                      style={{ backgroundImage: `url(${JSON.stringify(imageUrl.trim())})` }}
                    />
                  )}
                  <PickPicture
                    folder="registry"
                    onPicked={setImageUrl}
                    label={imageUrl.trim() ? "Choose another" : "Choose a picture"}
                  />
                  {imageUrl.trim() && (
                    <button
                      type="button"
                      onClick={() => setImageUrl("")}
                      className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative"
                    >
                      No picture
                    </button>
                  )}
                </div>
                {url.trim() && (
                  <Pressable
                    press="none"
                    type="button"
                    disabled={reading}
                    onClick={() =>
                      startReading(async () => {
                        setError(null);
                        setSaid(null);
                        const p = await previewLink(url.trim());
                        // Only ever fills what is empty or was found. She has
                        // typed in this form; a "read it again" that wipes
                        // her own wording is not a help.
                        let filled = 0;
                        if (p.title && !title.trim()) {
                          setTitle(p.title);
                          filled++;
                        }
                        if (p.imageUrl) {
                          setImageUrl(p.imageUrl);
                          filled++;
                        }
                        if (p.price && !price.trim()) {
                          setPrice(p.price);
                          filled++;
                        }
                        setSaid(
                          p.failed
                            ? p.failed
                            : filled > 0
                              ? "Read it. Have a look, then save."
                              : "Nothing new came back — what you have is what the shop gives.",
                        );
                      })
                    }
                    className="mt-2 inline-flex min-h-11 items-center font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-accent disabled:opacity-50"
                  >
                    {reading ? "Reading the link…" : "Read the link again"}
                  </Pressable>
                )}
              </div>

              {item.kind === "THING" && (
                <div>
                  <label htmlFor={`cat-${item.id}`} className={label}>
                    Where it belongs (optional)
                  </label>
                  <select
                    id={`cat-${item.id}`}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className={field}
                  >
                    <option value="">Not sorted</option>
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {said && <p className="prose-serif-xs text-muted">{said}</p>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="prose-serif-sm font-medium text-ink">{item.title}</p>
                {item.have && (
                  <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                    ✓ Have it
                  </span>
                )}
                {item.mostNeeded && (
                  <span className="rounded-full border border-accent/40 bg-accent/[0.08] px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-accent">
                    Most needed
                  </span>
                )}
                {item.kind !== "THING" && (
                  <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                    {KIND_COPY[item.kind].label}
                  </span>
                )}
              </div>
              {item.note && (
                <p className="mt-1 prose-serif-xs text-muted">{item.note}</p>
              )}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                <Facts>
                  {[
                    item.price,
                    item.kind !== "LIST" && item.quantity > 1
                      ? `${item.quantity} wanted`
                      : null,
                    <Taken
                      key="taken"
                      item={item}
                      left={left}
                      showClaims={showClaims}
                    />,
                  ]}
                </Facts>
              </p>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="tap mt-1 font-mono text-[0.6875rem] text-muted underline underline-offset-2 hover:text-accent"
                >
                  {shopHost(item.url)} ↗
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {error && <p className="mt-2 prose-serif-xs text-negative">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
        {editing ? (
          <>
            <Pressable
              press="none"
              type="button"
              disabled={pending || !title.trim()}
              onClick={() =>
                start(async () => {
                  const res = await updateItem({
                    id: item.id,
                    title,
                    note,
                    price,
                    quantity,
                    url,
                    imageUrl,
                    // Things only; anything else keeps no shelf.
                    ...(item.kind === "THING" ? { category: category || null } : {}),
                  });
                  if (res.ok) setEditing(false);
                  else setError(res.error);
                })
              }
              className="-mx-2 px-2 py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
            >
              Save
            </Pressable>
            <Pressable
              press="none"
              type="button"
              onClick={() => {
                setEditing(false);
                setTitle(item.title);
                setNote(item.note ?? "");
                setPrice(item.price ?? "");
                setQuantity(item.quantity);
                setUrl(item.url ?? "");
                setImageUrl(item.imageUrl ?? "");
                setCategory(cleanCategory(item.category) ?? "");
                setError(null);
                setSaid(null);
              }}
              className="py-2 underline underline-offset-4 hover:text-ink"
            >
              Cancel
            </Pressable>
          </>
        ) : (
          !closed && (
            <>
              <Pressable
                press="none"
                type="button"
                onClick={() => setEditing(true)}
                className="py-2 underline underline-offset-4 hover:text-accent"
              >
                Edit
              </Pressable>
              {!item.have && (
                <Pressable
                  press="none"
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(() => setMostNeeded(item.id, !item.mostNeeded).then(() => {}))
                  }
                  className="-mx-2 px-2 py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
                >
                  {item.mostNeeded ? "Not urgent" : "Most needed"}
                </Pressable>
              )}
              {/* Things only, and only while nobody is getting it — setHave
                  refuses otherwise, so the button is not offered. */}
              {item.kind === "THING" && (item.have || item.claimed === 0) && (
                <Pressable
                  press="none"
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      setError(null);
                      const res = await setHave(item.id, !item.have);
                      if (!res.ok) setError(res.error);
                    })
                  }
                  className="-mx-2 px-2 py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
                >
                  {item.have ? "Still need it" : "We have this"}
                </Pressable>
              )}
              {!first && (
                <Pressable
                  press="none"
                  type="button"
                  disabled={pending}
                  aria-label={`Move ${item.title} up`}
                  onClick={() => start(() => moveItem(item.id, "up").then(() => {}))}
                  className="-mx-2 px-2 py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
                >
                  Up
                </Pressable>
              )}
              {!last && (
                <Pressable
                  press="none"
                  type="button"
                  disabled={pending}
                  aria-label={`Move ${item.title} down`}
                  onClick={() => start(() => moveItem(item.id, "down").then(() => {}))}
                  className="-mx-2 px-2 py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
                >
                  Down
                </Pressable>
              )}
              <ConfirmButton
                press="none"
                disabled={pending}
                describe={`${item.title} from the registry`}
                onConfirm={async () => {
                  const res = await removeItem(item.id);
                  if (!res.ok) {
                    setError(res.error);
                    return { ok: false };
                  }
                }}
                className="py-2 underline underline-offset-4 hover:text-negative disabled:opacity-50"
              />
            </>
          )
        )}
      </div>

      {/* Who, when she is allowed to know. The names are the whole point of
          keeping this: they are what thank-you notes are written from. */}
      {/* ── A rota, day by day ───────────────────────────────────────────
          The point of it: who is bringing dinner on Thursday, at a glance,
          and which evenings nobody has yet. */}
      {item.rota && (
        <ul className="mt-3 grid grid-cols-1 gap-1 border-t border-border/70 pt-2.5 sm:grid-cols-2">
          {item.rota.map((d) => (
            <li key={d.iso} className="flex items-baseline gap-2 prose-serif-xs">
              <span className="w-24 shrink-0 font-mono text-xs text-muted">
                {rotaDayLabel(d.iso)}
              </span>
              {d.taken ? (
                <span className="min-w-0 text-ink">
                  {d.name ?? "Taken"}
                  {d.note ? <span className="text-muted"> — {d.note}</span> : null}
                </span>
              ) : (
                <span className="text-muted italic">nobody yet</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {!item.rota && showClaims && item.takers && item.takers.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-border/70 pt-2.5">
          {item.takers.map((t) => (
            <li key={t.id} className="prose-serif-xs text-muted">
              <span className="text-ink">{t.name?.trim() || "Someone"}</span>
              {t.note ? ` — ${t.note}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A row of small facts with a dot between them.
 *
 * Built from an array rather than written out with separators in the markup,
 * because every one of these is optional — a price, a count, a state — and
 * hand-placed dots leave a leading "·" on the day the price is missing.
 */
function Facts({ children }: { children: (React.ReactNode | null | false)[] }) {
  const kept = children.filter(Boolean);
  if (kept.length === 0) return null;
  return (
    <>
      {kept.map((node, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden>·</span>}
          {node}
        </span>
      ))}
    </>
  );
}

/** How much of this is spoken for, said the way a person would say it. */
function Taken({
  item,
  left,
  showClaims,
}: {
  item: HostItem;
  left: number;
  showClaims: boolean;
}) {
  if (item.kind === "LIST") {
    return item.claimed > 0 ? (
      <span className="text-accent">
        {item.claimed} {item.claimed === 1 ? "person has" : "people have"} taken
        something from it
      </span>
    ) : null;
  }
  if (item.claimed === 0) return <span>Nobody yet</span>;
  if (left === 0) {
    return (
      <span className="text-accent">
        {showClaims ? "Taken" : "Spoken for"}
      </span>
    );
  }
  return (
    <span className="text-accent">
      {item.claimed} of {item.quantity} taken
    </span>
  );
}

/** "amazon.ae", so a link says where it goes before anybody taps it. */
