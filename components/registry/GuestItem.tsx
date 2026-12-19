"use client";

import { useState, useTransition } from "react";
import { Pressable } from "@/components/ui/Pressable";
import { claim, release, revealPayDetails } from "@/app/r/[slug]/actions";
import {
  GUEST_NAME_MAX,
  GUEST_NOTE_MAX,
  GUEST_CONTACT_MAX,
  KIND_COPY,
  kindTakesPost,
  remaining,
  rotaDayLabel,
  type ItemKind,
  type ShipReach,
  shopLabel,
  shopHost,
} from "@/lib/registry";
import type { PublicItem } from "@/lib/registry-db";
import { ShipReveal } from "@/components/registry/ShipReveal";

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";

/**
 * One thing on the list, as a guest sees it.
 *
 * ── What a guest is told about the other guests ──────────────────────────
 * That a thing is taken, and nothing whatever else. Not who took it, not how
 * much they spent, not what else they took. A registry that shows the names
 * turns a gift into a competition, and the friend who can only manage the
 * muslin squares should not have to read that somebody else bought the cot.
 *
 * ── Why the form is two fields and both optional ─────────────────────────
 * Somebody has opened a link their cousin sent them and is standing in a
 * queue. The button should be the whole interaction. A name is asked for
 * because a mother writing fourteen thank-you notes would rather have one
 * than a blank — and it is never required, because some people give quietly
 * and that is theirs to choose.
 */
export function GuestItem({
  slug,
  item,
  closed,
  shipsTo = false,
  shipReach = "CIRCLE",
}: {
  slug: string;
  item: PublicItem;
  closed: boolean;
  /** Whether the family has left an address at all. Never the address. */
  shipsTo?: boolean;
  shipReach?: ShipReach;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Fetched on a tap, never rendered with the page — see the note below. */
  const [pay, setPay] = useState<{
    label: string;
    details: string;
    note: string | null;
  } | null>(null);
  const [asking, startAsking] = useTransition();

  const copy = KIND_COPY[item.kind as ItemKind] ?? KIND_COPY.THING;
  const left = remaining(item.quantity, item.claimed);
  // Neither a whole list nor a fund is ever "taken": several people may give
  // towards the same cot, and several may buy from the same Amazon list.
  const gone = item.kind !== "LIST" && item.kind !== "CASH" && left <= 0;
  const taken = item.mine > 0;
  // ── Why a taken thing loses its shop link ────────────────────────────────
  // A bright shop button on something already taken is an invitation to buy
  // a second one — a family said a guest nearly did. So once it is gone the
  // link goes with it, for everyone except whoever is getting it: they still
  // need the shop, and this is where they come back to find it.
  const shopUrl = item.url && (!gone || taken) ? item.url : null;

  return (
    <div
      // ── Why this does NOT fill its cell ──────────────────────────────────
      // It used to: h-full and a flex column, so the claim button could sit on
      // the bottom edge and line up with its neighbour's. That reads well on
      // a row of similar cards and badly on a real one — a card with a short
      // note beside a card with a badge and two lines gets a hole between its
      // last word and its buttons, which is what a family saw on their own
      // registry.
      //
      // Ragged bottoms are the cheaper fault. A gap inside a card looks like
      // something failed to load; a card that ends where its words end looks
      // like a card.
      className={`surface-premium rounded-2xl border p-4 ${
        taken ? "border-accent/40 bg-accent/[0.04]" : "border-border"
      }`}
    >
      {/*
        The picture beside the words in a list, above them in a grid. Which of
        those is happening is CSS reading an attribute on <html> — see
        .reg-card__head in globals.css — so the card is not re-rendered, and
        not re-measured, when the reader changes their mind.
      */}
      <div className="reg-card__head">
        {item.imageUrl ? (
          // A background rather than an <img>: this picture is on a shop's
          // server, not ours, and a shop that takes it down should leave a
          // quiet empty square on a guest's screen, not a broken icon.
          // A picture of the thing is the most tapped-looking element on the
          // card whether or not it does anything, so when there is somewhere
          // for it to go, it goes there.
          shopUrl ? (
            <a
              href={shopUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              aria-label={shopLabel(item.kind, shopUrl)}
              className="reg-card__tile rounded-lg border border-border bg-bg bg-cover bg-center transition-opacity hover:opacity-90"
              style={{ backgroundImage: `url(${JSON.stringify(item.imageUrl)})` }}
            />
          ) : (
            <span
              aria-hidden
              className={`reg-card__tile rounded-lg border border-border bg-bg bg-cover bg-center ${gone && !taken ? "opacity-60" : ""}`}
              style={{ backgroundImage: `url(${JSON.stringify(item.imageUrl)})` }}
            />
          )
        ) : (
          // ── Why a tile is drawn for things that have no picture ─────────
          // Plenty of items are typed by hand, and plenty more are pasted
          // from a shop whose preview could not be read. In a list those used
          // to sit flush left while their neighbours were indented, and in a
          // grid a row of them would be a row of blank cards. So every item
          // gets a tile, and one without a photograph gets its own initial —
          // which at least tells the eye one card from the next while
          // scrolling, and never pretends to be a photograph of anything.
          <span
            aria-hidden
            className="reg-card__tile flex items-center justify-center rounded-lg border border-border bg-surface"
          >
            <span className="font-serif text-2xl text-muted">
              {initialOf(item.title)}
            </span>
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-words prose-serif-sm font-medium text-ink">{item.title}</p>
            {item.mostNeeded && (
              <span className="rounded-full border border-accent/40 bg-accent/[0.08] px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-accent">
                Most needed
              </span>
            )}
            {item.kind === "HELP" && (
              <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                Not a thing — a hand
              </span>
            )}
            {item.kind === "CASH" && (
              <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                Money towards it
              </span>
            )}
          </div>

          {item.note && (
            <p className="mt-1 prose-serif-xs text-muted">{item.note}</p>
          )}

          <p className="reg-facts mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            <Facts>
              {[
                item.price,
                item.rota
                  ? `A rota · ${item.rota.filter((d) => !d.taken).length} of ${item.rota.length} days free`
                  : item.kind !== "LIST" && item.kind !== "CASH" && item.quantity > 1 && !gone
                    ? `${left} still wanted`
                    : null,
                gone ? <span className="text-accent">{item.rota ? "Every day taken" : "Taken"}</span> : null,
                taken ? (
                  <span className="text-accent">
                    {item.rota && item.rota.find((d) => d.mine)
                      ? `You're coming ${rotaDayLabel(item.rota.find((d) => d.mine)!.iso)}`
                      : copy.claimed}
                  </span>
                ) : null,
              ]}
            </Facts>
          </p>

        </div>
      </div>

      {/*
        ── One row of actions, and anything that opens goes under it ────────
        A card used to stack three bordered blocks: the shop, then a line
        saying where the shop was, then the claim. On a phone that is most of
        a screen for one cot, and readers said as much.

        So the things a person can DO sit on one line — go and look at it, say
        you are getting it — with a single rule above them, and anything that
        expands (the transfer details, the address, the claim form) opens
        underneath rather than adding another block.

        The shop button carries the shop's name and nothing else. It used to
        read "Open the full list on amazon.ae", which wrapped to two lines in
        a grid column and said in six words what the arrow and the hostname
        say between them. The full sentence is still there for a screen
        reader, on aria-label, which is where it was always most useful.
      */}
      {(shopUrl || !closed) && (
        <div className="mt-3 border-t border-border/70 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {shopUrl && (
              <a
                href={shopUrl}
                target="_blank"
                // noreferrer as well as noopener: the shop has no business
                // being told which page sent this person, and that page is a
                // private link.
                rel="noopener noreferrer nofollow"
                aria-label={shopLabel(item.kind, shopUrl)}
                // Still filled, and still 44px for a thumb — looking at the
                // thing is the step BEFORE saying you will get it, and the
                // card should read in the order a person actually moves. It
                // is the words that got smaller, not the target.
                className="btn-primary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3.5 font-mono text-xs font-medium text-on-accent"
              >
                {shopHost(shopUrl)}
                <span aria-hidden>↗</span>
              </a>
            )}

            {item.kind === "CASH" && !pay && (
              <Pressable
                type="button"
                disabled={asking}
                onClick={() =>
                  startAsking(async () => {
                    const res = await revealPayDetails(slug);
                    if (res.ok) {
                      setPay({
                        label: res.label,
                        details: res.details,
                        note: res.note,
                      });
                    } else {
                      setError("They have not left a way to send money.");
                    }
                  })
                }
                className="btn-primary inline-flex min-h-11 items-center justify-center rounded-lg px-3.5 font-mono text-xs font-medium text-on-accent disabled:opacity-50"
              >
                {asking ? "One moment…" : "How to send it"}
              </Pressable>
            )}

            {!closed && !taken && !open && (
              <Pressable
                type="button"
                disabled={gone || pending}
                onClick={() => start(() => setOpen(true))}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-accent/50 px-3.5 font-mono text-xs text-accent transition-colors hover:bg-accent/[0.06] disabled:border-border disabled:text-muted disabled:opacity-60"
              >
                {gone ? "Already taken" : copy.claim}
              </Pressable>
            )}

            {!closed && taken && item.rota && !open && (
              <Pressable
                type="button"
                press="none"
                onClick={() => setOpen(true)}
                className="inline-flex min-h-11 items-center rounded-lg px-1 font-mono text-[0.6875rem] uppercase tracking-widest text-accent underline underline-offset-4"
              >
                Change my day
              </Pressable>
            )}

            {!closed && taken && (
              <form
                action={async (fd) => {
                  setError(null);
                  const res = await release(fd);
                  if (!res.ok) setError(res.error);
                }}
              >
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="itemId" value={item.id} />
                <Pressable
                  press="none"
                  type="submit"
                  className="inline-flex min-h-11 items-center rounded-lg px-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-accent"
                >
                  Actually, I can&rsquo;t
                </Pressable>
              </form>
            )}
          </div>

          {/*
            ── Why the details are asked for rather than printed ────────────
            These are somebody's bank details. Rendering them into the page
            would put them in front of everybody who ever opens the link, in
            every screenshot of it, and in whatever fetches the page to build
            a preview card. Fetched on a tap they reach only the people who
            meant to give.

            Anybody holding the link can still tap, and the family is told
            exactly that where they type them in. It is a smaller blast
            radius, not a wall, and the wording does not pretend otherwise.
          */}
          {pay && (
            <div className="mt-3 rounded-xl border border-border bg-bg p-3">
              <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                {pay.label}
              </p>
              <p className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-ink">
                {pay.details}
              </p>
              {pay.note && (
                <p className="mt-2 prose-serif-xs text-muted">{pay.note}</p>
              )}
              <p className="mt-2 prose-serif-xs text-muted">
                Send it to them directly — nothing is paid through this page.
              </p>
            </div>
          )}

          {/*
            The moment they need it: they have said they are getting this, and
            the next thing they do is stand at a checkout being asked where it
            goes. The page also offers it once near the top, for whoever wants
            it before they start — same component, same rules, and the server
            decides whether to answer.
          */}
          {!closed && taken && shipsTo && kindTakesPost(item.kind) && (
            <ShipReveal slug={slug} reach={shipReach} tone="inline" />
          )}

          {!closed && open && (
            <form
              action={async (fd) => {
                setError(null);
                const res = await claim(fd);
                if (res.ok) setOpen(false);
                else setError(res.error);
              }}
              className="mt-3 space-y-2.5"
            >
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="itemId" value={item.id} />
              {/*
                ── Taking some of them, not all ─────────────────────────────
                This has always worked — the server clamps what is asked to
                what is left — but it was a bare number box with no label
                beside it, so people did not know they could take two of the
                twelve and leave the rest. It says so now.
              */}
              {/* ── A rota: pick a day ─────────────────────────────────────
                  Every day on it, with the taken ones shown as taken and
                  never by whom. Their own day, if they have one, is chosen
                  already, so changing day is the same form. */}
              {item.rota && (
                <fieldset>
                  <legend className="mb-1.5 block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                    Which day can you do?
                  </legend>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {item.rota.map((d) => {
                      const off = d.taken && !d.mine;
                      return (
                        <label
                          key={d.iso}
                          className={`flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-2 font-mono text-xs ${
                            off
                              ? "border-border/60 text-muted line-through"
                              : "cursor-pointer border-border text-ink has-[:checked]:border-accent has-[:checked]:bg-accent/10"
                          }`}
                        >
                          <input
                            type="radio"
                            name="forDate"
                            value={d.iso}
                            required
                            disabled={off}
                            defaultChecked={d.mine}
                            className="accent-[color:var(--accent)]"
                          />
                          <span>{rotaDayLabel(d.iso)}</span>
                          {off && <span className="sr-only">(taken)</span>}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {!item.rota && item.kind !== "LIST" && item.kind !== "CASH" && left > 1 && (
                <div>
                  <label
                    htmlFor={`qty-${item.id}`}
                    className="mb-1 block font-mono text-[0.6875rem] uppercase tracking-widest text-muted"
                  >
                    How many are you getting?
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={`qty-${item.id}`}
                      type="number"
                      name="quantity"
                      min={1}
                      max={left}
                      defaultValue={1}
                      className={`${field} w-24`}
                    />
                    <span className="prose-serif-xs text-muted">
                      of {left} still wanted — take some and leave the rest for
                      somebody else.
                    </span>
                  </div>
                </div>
              )}
              <input
                name="name"
                maxLength={GUEST_NAME_MAX}
                placeholder="Your name (optional)"
                className={field}
              />
              <input
                name="note"
                maxLength={GUEST_NOTE_MAX}
                placeholder={
                  item.kind === "CASH"
                    ? "How much, if you want them to know (optional)"
                    : "A word for them (optional)"
                }
                className={field}
              />
              {/* Clearly optional, and said what it is for: the family may
                  write a thank-you, and this is the only use it is put to. */}
              <div>
                <input
                  name="contact"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  maxLength={GUEST_CONTACT_MAX}
                  placeholder="Email for a thank-you (optional)"
                  aria-describedby={`contact-why-${item.id}`}
                  className={field}
                />
                <p id={`contact-why-${item.id}`} className="mt-1 prose-serif-xs text-muted">
                  Only if you would like the family&rsquo;s thank-you by email. Used for nothing else.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Submit label={copy.claim} />
                <Pressable
                  press="none"
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-2 py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted hover:text-ink"
                >
                  Not now
                </Pressable>
              </div>
            </form>
          )}

          {error && <p className="mt-2 prose-serif-xs text-negative">{error}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * The letter drawn on a card that has no photograph.
 *
 * The first letter of the first word that starts with one, so "3 muslin
 * squares" reads as M rather than 3, and a title made entirely of digits or
 * punctuation falls back to a dot rather than rendering an empty tile.
 */
function initialOf(title: string): string {
  const letter = title.match(/\p{L}/u);
  return letter ? letter[0].toUpperCase() : "·";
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
          {node}
          {/* The separator trails its own fact rather than leading the next
              one. When these wrap — and in a narrow card they do — a line that
              begins with a stray "·" reads as a mistake, where a line that
              ends with one reads as "there is more below". */}
          {i < kept.length - 1 && (
            <span data-sep aria-hidden>
              ·
            </span>
          )}
        </span>
      ))}
    </>
  );
}

function Submit({ label }: { label: string }) {
  return (
    <Pressable
      type="submit"
      className="btn-primary rounded-lg px-4 py-2 font-mono text-xs font-medium text-on-accent"
    >
      {label}
    </Pressable>
  );
}

