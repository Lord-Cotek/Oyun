"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { SUPPORTER_ROLES } from "@/lib/roles";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { newSlug } from "@/lib/registry-db";
import { readLink, type LinkPreview } from "@/lib/link-preview";
import { isOn } from "@/lib/flags";
import {
  canKeepRegistry,
  canTakeMoney,
  isItemKind,
  isShipReach,
  PAY_DETAILS_MAX,
  PAY_LABEL_MAX,
  PAY_NOTE_MAX,
  SHIP_ADDRESS_MAX,
  SHIP_NAME_MAX,
  SHIP_NOTE_MAX,
  SHIP_PHONE_MAX,
  HOST_MAX,
  ITEMS_MAX,
  MESSAGE_MAX,
  NOTE_MAX,
  PRICE_MAX,
  QUANTITY_MAX,
  TITLE_MAX,
  readRota,
  THANK_NOTE_MAX,
} from "@/lib/registry";
import { sendRegistryThanksEmail } from "@/lib/email";
import { HOUR, allowAll } from "@/lib/rate-limit";
import { cleanCategory, essentialsFor } from "@/lib/registry-essentials";

type Result = { ok: true } | { ok: false; error: string };

/**
 * Every action here belongs to the two who keep the journey.
 *
 * The circle is who the registry is FOR — a list a grandmother could quietly
 * edit is a list nobody trusts. They get the public page like everybody else.
 * Checked here and not only in the page, because a server action is reachable
 * without a page in front of it.
 */
async function keeper() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/registry");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  if (!canKeepRegistry(active.role)) redirect("/journey");
  return {
    userId: session.user.id,
    journeyId: active.journey.id,
    // For the starter list, which follows the reader — lib/registry-essentials.ts.
    voice: session.user.voice,
    babyCount: active.journey.babyCount,
  };
}

/** The registry for this journey, or nothing — never somebody else's. */
async function mine(journeyId: string) {
  return prisma.registry.findUnique({
    where: { journeyId },
    select: { id: true, slug: true, closedAt: true, payDetails: true },
  });
}

/**
 * Trimmed, capped, and with the line endings settled.
 *
 * A browser submits a textarea with CRLF, so an address or a set of transfer
 * details typed over three lines is stored carrying stray carriage returns —
 * which travel on into whatever a guest copies out of the page and pastes
 * into a courier's form.
 */
const clean = (v: FormDataEntryValue | null, max: number): string =>
  String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, max);

function refresh(): void {
  revalidatePath("/registry");
  revalidatePath("/journey");
}

// ── The registry itself ───────────────────────────────────────────────────

export async function createRegistry(formData: FormData): Promise<Result> {
  const { journeyId } = await keeper();
  const title = clean(formData.get("title"), TITLE_MAX);
  const hostName = clean(formData.get("hostName"), HOST_MAX);
  if (!title) return { ok: false, error: "Give it a name first." };
  if (!hostName) return { ok: false, error: "Say who it is from." };

  const existing = await mine(journeyId);
  if (existing) return { ok: true };

  await prisma.registry.create({
    data: {
      journeyId,
      slug: newSlug(),
      title,
      hostName,
      message: clean(formData.get("message"), MESSAGE_MAX) || null,
    },
  });
  refresh();
  return { ok: true };
}

export async function updateRegistry(formData: FormData): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const title = clean(formData.get("title"), TITLE_MAX);
  const hostName = clean(formData.get("hostName"), HOST_MAX);
  if (!title || !hostName) {
    return { ok: false, error: "A name and who it is from, please." };
  }
  await prisma.registry.update({
    where: { id: r.id },
    data: {
      title,
      hostName,
      message: clean(formData.get("message"), MESSAGE_MAX) || null,
    },
  });
  refresh();
  return { ok: true };
}

/**
 * Her own transfer details — the whole of the money feature.
 *
 * What this is: three strings she typed, shown to a guest who asks for them.
 * A guest sends money to her the way they always would.
 *
 * What this is NOT, and must never quietly become: a payment. Nothing here
 * talks to a bank, takes a card, holds a balance or moves a penny. The day it
 * did, this would stop being a family app and become a regulated payments
 * product in every country it runs in — licensing, know-your-customer,
 * chargebacks, somebody's money sitting in an account that is not theirs.
 * That is a decision to take deliberately, with lawyers, and not one to
 * arrive at by adding a field.
 *
 * Clearing the details is allowed at any moment and takes the offer down with
 * them: cash cards stop offering anything the instant there is nothing to
 * offer.
 */
export async function setPayDetails(formData: FormData): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const details = clean(formData.get("payDetails"), PAY_DETAILS_MAX);
  const label = clean(formData.get("payLabel"), PAY_LABEL_MAX);
  if (details && !label) {
    return { ok: false, error: "Say what sort of transfer it is." };
  }
  await prisma.registry.update({
    where: { id: r.id },
    data: {
      payLabel: details ? label : null,
      payDetails: details || null,
      payNote: details ? clean(formData.get("payNote"), PAY_NOTE_MAX) || null : null,
    },
  });
  refresh();
  return { ok: true };
}

/**
 * Where a parcel goes.
 *
 * ── What is checked here, and why it is checked here ─────────────────────
 * The address is the whole of it: a name, a phone and a note with no address
 * to attach them to is four sensitive strings sitting in a table for nothing,
 * so an empty address clears all four. Emptying it is how the family takes
 * the address down altogether, the same way an empty payDetails takes the
 * transfer details down.
 *
 * Clearing also puts the reach back to CIRCLE. If they ever type an address
 * again it starts narrow, rather than silently inheriting a decision they
 * made about a different address months ago.
 *
 * An unrecognised reach is refused outright rather than quietly narrowed.
 * Narrowing would be safe but silent, and a family who meant to open it and
 * were not told would find out from a guest who could not post them a cot.
 */
export async function setShipping(formData: FormData): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const address = clean(formData.get("shipAddress"), SHIP_ADDRESS_MAX);
  const reachRaw = String(formData.get("shipReach") ?? "CIRCLE");
  if (!isShipReach(reachRaw)) {
    return { ok: false, error: "Say who is allowed to see the address." };
  }

  await prisma.registry.update({
    where: { id: r.id },
    data: address
      ? {
          shipAddress: address,
          shipName: clean(formData.get("shipName"), SHIP_NAME_MAX) || null,
          shipPhone: clean(formData.get("shipPhone"), SHIP_PHONE_MAX) || null,
          shipNote: clean(formData.get("shipNote"), SHIP_NOTE_MAX) || null,
          shipReach: reachRaw,
        }
      : {
          shipAddress: null,
          shipName: null,
          shipPhone: null,
          shipNote: null,
          shipReach: "CIRCLE",
        },
  });
  refresh();
  return { ok: true };
}

/**
 * The surprise.
 *
 * Off, she is not shown who has taken what. It gives way when the registry is
 * closed — by then she is writing thank-you notes and needs the list. See
 * claimsVisibleToHost in lib/registry.ts.
 */
export async function setShowClaims(show: boolean): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  await prisma.registry.update({
    where: { id: r.id },
    data: { showClaims: show },
  });
  refresh();
  return { ok: true };
}

/**
 * Closing it, and opening it again.
 *
 * Closing stops the page taking claims; it does not take the page down.
 * Somebody will follow that link a year later wondering what they gave, and a
 * dead link is a worse answer than a finished list.
 */
export async function setClosed(closed: boolean): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  await prisma.registry.update({
    where: { id: r.id },
    data: { closedAt: closed ? new Date() : null },
  });
  refresh();
  return { ok: true };
}

/**
 * Opening the list to the circle, and taking it back.
 *
 * ── Why this is a separate act from making the list ──────────────────────
 * A registry gets its public link the moment it is created, so without this
 * a list two things long and still being argued about would appear in a
 * grandmother's nav the same afternoon. This is the family saying it is
 * ready.
 *
 * ── The one notification the circle ever gets about a registry ───────────
 * Sent here and nowhere else. The obvious alternative — telling everybody
 * each time something is added — would mean twenty notifications from one
 * evening of list-making, which turns a family app into a gift-nag and is
 * exactly the kind of pressure this app is built to avoid. So: one, when
 * the door opens, and then it is a page they visit when they want to.
 *
 * Sharing again after taking it back does not send a second one. Nobody
 * needs telling twice about the same list.
 */
export async function setSharedWithCircle(share: boolean): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await prisma.registry.findUnique({
    where: { journeyId },
    select: {
      id: true,
      title: true,
      hostName: true,
      sharedWithCircleAt: true,
      _count: { select: { items: true } },
    },
  });
  if (!r) return { ok: false, error: "There is no registry yet." };
  if (share && r._count.items === 0) {
    return {
      ok: false,
      error: "Put something on the list first — an empty one says nothing.",
    };
  }

  const firstTime = share && r.sharedWithCircleAt === null;
  await prisma.registry.update({
    where: { id: r.id },
    data: { sharedWithCircleAt: share ? new Date() : null },
  });

  if (firstTime) {
    try {
      const circle = await prisma.membership.findMany({
        where: { journeyId, role: { in: SUPPORTER_ROLES } },
        select: { userId: true },
      });
      await Promise.all(
        circle.map((m) =>
          notify({
            userId: m.userId,
            type: "registry",
            title: `${r.hostName} have put together a registry.`,
            body: "Have a look when you have a moment — there is no hurry.",
            href: "/registry",
            journeyId,
          }),
        ),
      );
    } catch {
      // A missed notice must never fail the sharing itself.
    }
  }

  refresh();
  return { ok: true };
}

// ── The items ─────────────────────────────────────────────────────────────

/**
 * Read a pasted link, so the form can fill itself in.
 *
 * Deliberately its own action rather than part of adding: she pastes, sees
 * what came back, corrects the name the shop got wrong, and only then adds.
 * The fetch and all its guards live in lib/link-preview.ts.
 */
export async function previewLink(url: string): Promise<LinkPreview> {
  await keeper();
  // Switched off from the admin centre when a retailer starts refusing us and
  // the wait becomes worse than the missing picture. She can still type the
  // name herself, which is what the message says.
  if (!(await isOn("link-preview"))) {
    return {
      url,
      title: null,
      imageUrl: null,
      price: null,
      wholeList: false,
      failed:
        "Reading shop links is paused just now — type the name yourself and it will work the same.",
    };
  }
  return readLink(url);
}

export async function addItem(input: {
  kind: string;
  title: string;
  note?: string;
  url?: string;
  imageUrl?: string;
  price?: string;
  quantity?: number;
  mostNeeded?: boolean;
  /** A rota's first day (yyyy-mm-dd) and how many days — a hand only. */
  rotaStart?: string;
  rotaDays?: number;
  /** Which shelf — things only. Optional, and anything unknown is no shelf. */
  category?: string | null;
}): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const title = (input.title ?? "").trim().slice(0, TITLE_MAX);
  if (!title) return { ok: false, error: "What is it called?" };
  const kind = isItemKind(input.kind) ? input.kind : "THING";
  // A "give money" card with nowhere to send it is a dead end dressed up as
  // a gift. Checked here as well as hidden in the form, because a form is not
  // a wall.
  if (kind === "CASH" && !canTakeMoney(r)) {
    return {
      ok: false,
      error: "Add how somebody can send money to you first.",
    };
  }

  // Only a hand can be a rota: nobody signs up for a day of a cot.
  const rota = kind === "HELP" ? readRota(input.rotaStart, input.rotaDays) : null;
  if (kind === "HELP" && (input.rotaStart || input.rotaDays) && !rota) {
    return { ok: false, error: "Give the rota a first day and how many days it runs." };
  }

  const count = await prisma.registryItem.count({ where: { registryId: r.id } });
  if (count >= ITEMS_MAX) {
    return {
      ok: false,
      error: `A registry holds ${ITEMS_MAX} things. Take something off first?`,
    };
  }

  await prisma.registryItem.create({
    data: {
      registryId: r.id,
      kind,
      title,
      note: (input.note ?? "").trim().slice(0, NOTE_MAX) || null,
      url: safeUrl(input.url),
      // Only ever what our own reader returned, and only http(s) — this ends
      // up in an <img> on a public page.
      imageUrl: safeUrl(input.imageUrl),
      price: (input.price ?? "").trim().slice(0, PRICE_MAX) || null,
      // On a rota, one place per day — so the ordinary "how many are left"
      // arithmetic keeps working, and the day itself is checked on claiming.
      quantity: rota ? rota.days : clampQuantity(input.quantity),
      rotaStart: rota?.start ?? null,
      rotaDays: rota?.days ?? null,
      mostNeeded: input.mostNeeded === true,
      position: count,
      category: kind === "THING" ? cleanCategory(input.category) : null,
    },
  });
  refresh();
  return { ok: true };
}

/**
 * Adding from the starter list — lib/registry-essentials.ts.
 *
 * `add` are wanted; `have` are things the family already owns, kept on their
 * own list ticked and never shown to a guest. Only entries on the list this
 * reader was shown are accepted, so the address bar cannot add anything the
 * picker did not offer. An entry already on the registry is passed over
 * rather than added twice. Nothing here touches an item that already exists.
 */
export async function addEssentials(input: {
  add: string[];
  have: string[];
}): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const { journeyId, voice, babyCount } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  if (r.closedAt) return { ok: false, error: "This registry is finished. Open it again to add to it." };

  const offered = new Map(
    essentialsFor(voice, babyCount).flatMap((s) => s.items.map((i) => [i.key, { item: i, category: s.category }] as const)),
  );
  const add = [...new Set(Array.isArray(input.add) ? input.add : [])].filter((k) => offered.has(k));
  const have = [...new Set(Array.isArray(input.have) ? input.have : [])].filter((k) => offered.has(k) && !add.includes(k));
  if (add.length + have.length === 0) return { ok: false, error: "Nothing chosen yet." };

  const existing = await prisma.registryItem.findMany({
    where: { registryId: r.id },
    select: { essential: true },
  });
  const onList = new Set(existing.map((e) => e.essential).filter(Boolean));
  const room = ITEMS_MAX - existing.length;
  const wanted = [...add.map((k) => ({ k, have: false })), ...have.map((k) => ({ k, have: true }))].filter((w) => !onList.has(w.k));
  if (wanted.length === 0) return { ok: true, added: 0, skipped: add.length + have.length };
  if (room <= 0) {
    return { ok: false, error: `A registry holds ${ITEMS_MAX} things. Take something off first?` };
  }
  const taking = wanted.slice(0, room);
  const now = new Date();
  await prisma.registryItem.createMany({
    data: taking.map((w, i) => {
      const e = offered.get(w.k)!;
      return {
        registryId: r.id,
        kind: e.item.kind ?? "THING",
        title: e.item.title.slice(0, TITLE_MAX),
        note: e.item.note?.slice(0, NOTE_MAX) ?? null,
        quantity: clampQuantity(e.item.quantity),
        mostNeeded: !w.have && e.item.mostNeeded === true,
        position: existing.length + i,
        category: (e.item.kind ?? "THING") === "THING" ? e.category : null,
        essential: w.k,
        haveAt: w.have ? now : null,
      };
    }),
  });
  refresh();
  return { ok: true, added: taking.length, skipped: add.length + have.length - taking.length };
}

/**
 * "We already have this", and taking that back.
 *
 * A thing the family has is not shown to guests. So it is refused once
 * somebody has said they are getting it: hiding it then would leave a person
 * holding a cot nobody is expecting — the same reason removeItem refuses.
 */
export async function setHave(id: string, have: boolean): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  const item = await prisma.registryItem.findFirst({
    where: { id, registryId: r.id },
    select: { id: true, kind: true, _count: { select: { claims: true } } },
  });
  if (!item) return { ok: false, error: "That is not on this list." };
  if (have && item._count.claims > 0) {
    return { ok: false, error: "Somebody is already getting this. Have a word with them first." };
  }
  await prisma.registryItem.update({
    where: { id: item.id },
    data: { haveAt: have ? new Date() : null, ...(have ? { mostNeeded: false } : {}) },
  });
  refresh();
  return { ok: true };
}

/**
 * Changing something already on the list.
 *
 * ── Why the link and the picture are editable ────────────────────────────
 * Because lib/link-preview.ts opens by promising that everything it reads is
 * a suggestion she can change — and until now that was only true in the
 * thirty seconds before she pressed Add. Afterwards the two fields the reader
 * most often gets wrong were the two she could not touch: a whole list could
 * be renamed but not re-pointed, and an item whose shop published no picture
 * was stuck without one for good.
 *
 * Both go through safeUrl, the same guard the add path uses, because the
 * picture is rendered as a CSS background and the link is put in front of
 * guests. A value that is not http(s) is stored as nothing rather than
 * refused: she is clearing the field, which is a thing she is allowed to do.
 */
export async function updateItem(input: {
  id: string;
  title: string;
  note?: string;
  price?: string;
  quantity?: number;
  url?: string;
  imageUrl?: string;
  /** Left out entirely by anything that does not know about shelves: then the shelf is not touched. */
  category?: string | null;
}): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  const title = (input.title ?? "").trim().slice(0, TITLE_MAX);
  if (!title) return { ok: false, error: "It needs a name." };

  // A link that was typed but cannot be used is worth saying out loud. The
  // picture is not: an unreadable one simply leaves the card without a
  // photograph, which the card already handles.
  const typedUrl = (input.url ?? "").trim();
  const url = safeUrl(input.url);
  if (typedUrl && !url) {
    return { ok: false, error: "That link does not look like a web address." };
  }

  await prisma.registryItem.updateMany({
    where: { id: input.id, registryId: r.id },
    data: {
      title,
      note: (input.note ?? "").trim().slice(0, NOTE_MAX) || null,
      price: (input.price ?? "").trim().slice(0, PRICE_MAX) || null,
      quantity: clampQuantity(input.quantity),
      url,
      imageUrl: safeUrl(input.imageUrl),
      ...(input.category !== undefined ? { category: cleanCategory(input.category) } : {}),
    },
  });
  refresh();
  return { ok: true };
}

export async function setMostNeeded(
  id: string,
  most: boolean,
): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  await prisma.registryItem.updateMany({
    where: { id, registryId: r.id },
    data: { mostNeeded: most },
  });
  refresh();
  return { ok: true };
}

/**
 * Taking something off.
 *
 * If somebody has already said they are getting it, this says so and refuses
 * — deleting it would leave a person holding a cot nobody asked for, and the
 * cascade would take the record of who was getting it with it. She can close
 * the registry, or ask them.
 */
export async function removeItem(id: string): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const item = await prisma.registryItem.findFirst({
    where: { id, registryId: r.id },
    select: { id: true, _count: { select: { claims: true } } },
  });
  if (!item) return { ok: false, error: "That is not on this list." };
  if (item._count.claims > 0) {
    return {
      ok: false,
      error:
        "Somebody is already getting this. Have a word with them before it comes off.",
    };
  }
  await prisma.registryItem.delete({ where: { id: item.id } });
  refresh();
  return { ok: true };
}

/** Move one item up or down the list. */
export async function moveItem(id: string, dir: "up" | "down"): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };

  const items = await prisma.registryItem.findMany({
    where: { registryId: r.id },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, kind: true, category: true, mostNeeded: true, haveAt: true },
  });
  const at = items.findIndex((i) => i.id === id);
  if (at < 0) return { ok: false, error: "That is not on this list." };
  // It changes places with the nearest thing shown beside it: on the same
  // shelf, and marked "most needed" or not as it is. Swapping with whatever
  // came next in the whole list could move it past something drawn in a
  // different part of the page, and nothing would be seen to happen.
  const shelf = (i: (typeof items)[number]) => (i.kind === "THING" ? cleanCategory(i.category) ?? "" : "~");
  const beside = (a: (typeof items)[number], b: (typeof items)[number]) =>
    a.mostNeeded === b.mostNeeded && (a.haveAt === null) === (b.haveAt === null) && (!shelved || shelf(a) === shelf(b));
  // Shelves only count once the family has used one: a list with none is one
  // list, as it always was.
  const shelved = items.some((i) => i.kind === "THING" && cleanCategory(i.category) !== null);
  let to = -1;
  for (let i = dir === "up" ? at - 1 : at + 1; i >= 0 && i < items.length; i += dir === "up" ? -1 : 1) {
    if (beside(items[at], items[i])) {
      to = i;
      break;
    }
  }
  if (to < 0) return { ok: true };

  const reordered = [...items];
  [reordered[at], reordered[to]] = [reordered[to], reordered[at]];
  // Rewritten in full rather than swapping two rows: positions drift as
  // things are added and removed, and one pass leaves them honest.
  await prisma.$transaction(
    reordered.map((it, i) =>
      prisma.registryItem.update({ where: { id: it.id }, data: { position: i } }),
    ),
  );
  refresh();
  return { ok: true };
}

/** Ticking off a thank-you. Hers alone, and only on her own registry. */
export async function setThanked(
  claimId: string,
  thanked: boolean,
): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  await prisma.registryClaim.updateMany({
    where: { id: claimId, item: { registryId: r.id } },
    data: { thankedAt: thanked ? new Date() : null },
  });
  refresh();
  return { ok: true };
}

/**
 * The gift arrived (a thing) or the day was done (a rota). Hers to tick, for
 * her own list; a guest is never told either way.
 */
export async function setReceived(claimId: string, received: boolean): Promise<Result> {
  const { journeyId } = await keeper();
  const r = await mine(journeyId);
  if (!r) return { ok: false, error: "There is no registry yet." };
  await prisma.registryClaim.updateMany({
    where: { id: String(claimId).slice(0, 64), item: { registryId: r.id } },
    data: { receivedAt: received ? new Date() : null },
  });
  refresh();
  return { ok: true };
}

/**
 * A thank-you for one gift.
 *
 * Saved, it shows to that guest on their own registry link — nobody else's,
 * because the link knows each guest only by the token their browser holds.
 * `send` also emails it, but only when the guest left an address for exactly
 * this and only because one of the two of them pressed Send: never on save,
 * never in bulk. Sending ticks the gift off as thanked.
 */
export async function saveThankNote(
  claimId: string,
  note: string,
  send = false,
): Promise<Result & { emailed?: boolean }> {
  const { userId, journeyId } = await keeper();
  const r = await prisma.registry.findUnique({
    where: { journeyId },
    select: { id: true, slug: true, hostName: true, title: true },
  });
  if (!r) return { ok: false, error: "There is no registry yet." };
  const c = await prisma.registryClaim.findFirst({
    where: { id: String(claimId).slice(0, 64), item: { registryId: r.id } },
    select: { id: true, name: true, contact: true, item: { select: { title: true } } },
  });
  if (!c) return { ok: false, error: "That gift is no longer on the list." };
  const text = clean(note, THANK_NOTE_MAX);
  if (send && !text) return { ok: false, error: "Write the thank-you first." };
  if (send && !c.contact) return { ok: false, error: "They did not leave an email address. It shows on their link instead." };

  await prisma.registryClaim.update({ where: { id: c.id }, data: { thankNote: text || null } });
  if (!send) {
    refresh();
    return { ok: true };
  }
  if (!(await allowAll([[`reg-thanks:${userId}`, 30, HOUR], [`reg-thanks-day:${userId}`, 100, 24 * HOUR]]))) {
    return { ok: false, error: "That is a lot of emails in a short while. It is saved; send it again later." };
  }
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://oyun.cotek.app";
  const emailed = await sendRegistryThanksEmail({
    to: c.contact!,
    guestName: c.name,
    hostName: r.hostName.trim() || r.title,
    itemTitle: c.item.title,
    note: text,
    url: `${site}/r/${r.slug}`,
    replyTo: me?.email ?? null,
  }).catch(() => false);
  if (!emailed) return { ok: false, error: "It is saved and shows on their link, but the email could not be sent just now. Try Send again in a moment." };
  await prisma.registryClaim.update({ where: { id: c.id }, data: { thankedAt: new Date() } });
  refresh();
  return { ok: true, emailed: true };
}

// ── Small guards ──────────────────────────────────────────────────────────

function clampQuantity(n: number | undefined): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(QUANTITY_MAX, Math.max(1, Math.trunc(n as number)));
}

/**
 * A URL fit to put on a public page.
 *
 * Both of these end up in an href or an <img src> that a stranger's browser
 * will follow, so `javascript:` and `data:` are turned away here as well as
 * in the reader — this one takes whatever the form posts, and a form is not
 * a wall.
 */
function safeUrl(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString().slice(0, 2000);
  } catch {
    return null;
  }
}
