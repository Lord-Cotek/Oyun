import { prisma } from "@/lib/prisma";
import { superAdminEmails } from "@/lib/admin";
import { CONFIRMED_BEFORE } from "@/lib/email-confirm";
import { activeSince, quietSince } from "@/lib/broadcast-reach";

/**
 * Everything the admin centre is allowed to know.
 *
 * ── Read the rule in lib/admin.ts first ──────────────────────────────────
 * An admin never reads a family's content. This file is where that stops
 * being a promise and becomes a shape: every query below names its fields one
 * by one, and none of them names a column that holds something a family
 * wrote. scripts/verify-admin-reach.mjs reads this file and fails if one ever
 * does, so widening a select here is a thing somebody has to do on purpose
 * and in the open.
 *
 * What counts as content, and is therefore absent: a post body, a letter, a
 * remembrance, a prayer request, a reading note, an encouragement, a shipping
 * address, transfer details, a registry item, an invitation message. Counts of
 * those are fine — "eleven entries" says nothing about any of them — and
 * counts are what support actually needs.
 */

export interface AdminOverview {
  users: number;
  journeys: number;
  memberships: number;
  posts: number;
  newUsers7: number;
  newUsers30: number;
  activeJourneys7: number;
  registries: number;
  admins: number;
}

function daysAgo(n: number): Date {
  return new Date(Date.now() - n * 86_400_000);
}

/** The shape of things. Numbers only — nothing here can name a person. */
export async function overview(): Promise<AdminOverview> {
  const [
    users,
    journeys,
    memberships,
    posts,
    newUsers7,
    newUsers30,
    activeJourneys7,
    registries,
    admins,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.journey.count(),
    prisma.membership.count(),
    prisma.post.count(),
    prisma.user.count({ where: { createdAt: { gte: daysAgo(7) } } }),
    prisma.user.count({ where: { createdAt: { gte: daysAgo(30) } } }),
    prisma.journey.count({
      where: { posts: { some: { createdAt: { gte: daysAgo(7) } } } },
    }),
    prisma.registry.count(),
    prisma.adminUser.count(),
  ]);
  return {
    users,
    journeys,
    memberships,
    posts,
    newUsers7,
    newUsers30,
    activeJourneys7,
    registries,
    admins,
  };
}

export interface FoundPerson {
  id: string;
  name: string | null;
  email: string | null;
  emailVerified: Date | null;
  hasPassword: boolean;
  createdAt: Date;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  memberships: {
    role: string;
    journeyId: string;
    journeyCreatedAt: Date;
    /** How many people are on that journey — not who they are. */
    people: number;
    /** How many entries it holds. Never what any of them say. */
    posts: number;
  }[];
  /** Invitations sent to this address that nobody has accepted. */
  pending: { id: string; role: string; journeyId: string; createdAt: Date }[];
}

/**
 * Find somebody by email, for when they write in.
 *
 * Exact match, lower-cased. Deliberately not a "contains" search: an admin
 * looking up a person has that person's address in front of them, and a
 * substring search over every account in the app is a browsing tool, which is
 * a different and much less defensible thing.
 */
export async function findPerson(rawEmail: string): Promise<FoundPerson | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      createdAt: true,
      suspendedAt: true,
      suspendedReason: true,
      memberships: {
        select: {
          role: true,
          journeyId: true,
          journey: {
            select: {
              createdAt: true,
              _count: { select: { memberships: true, posts: true } },
            },
          },
        },
      },
    },
  });
  if (!user) return null;

  // Whether a password is set, asked as a question rather than fetched: the
  // hash has no business travelling into this process to be turned into a
  // boolean. scripts/verify-admin-reach.mjs refuses the other way round.
  const hasPassword =
    (await prisma.user.count({
      where: { id: user.id, passwordHash: { not: null } },
    })) > 0;

  const pending = await prisma.invite.findMany({
    where: { email: { equals: email, mode: "insensitive" }, acceptedAt: null },
    select: { id: true, role: true, journeyId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    hasPassword,
    createdAt: user.createdAt,
    suspendedAt: user.suspendedAt,
    suspendedReason: user.suspendedReason,
    memberships: user.memberships.map((m) => ({
      role: String(m.role),
      journeyId: m.journeyId,
      journeyCreatedAt: m.journey.createdAt,
      people: m.journey._count.memberships,
      posts: m.journey._count.posts,
    })),
    pending: pending.map((p) => ({
      id: p.id,
      role: String(p.role),
      journeyId: p.journeyId,
      createdAt: p.createdAt,
    })),
  };
}

/**
 * An invitation nobody has accepted, with what is needed to send it again.
 *
 * admin-reach: allow token — the invitation's own link, which "send it again"
 * cannot rebuild without. It passes through the action and into the email, to
 * the address the invitation was made for, and is never rendered on a screen
 * in this centre. The same shape as a password reset: the operator causes a
 * link to be sent and never holds one.
 */
export async function pendingInvite(
  id: string,
): Promise<{ id: string; email: string; role: string; token: string; journeyId: string } | null> {
  const invite = await prisma.invite.findUnique({
    where: { id },
    select: { id: true, email: true, role: true, token: true, journeyId: true, acceptedAt: true },
  });
  if (!invite || invite.acceptedAt) return null;
  return {
    id: invite.id,
    email: invite.email,
    role: String(invite.role),
    token: invite.token,
    journeyId: invite.journeyId,
  };
}

/** The name a journey's owner goes by, for the invitation email's wording. */
export async function journeyOwnerName(journeyId: string): Promise<string> {
  const j = await prisma.journey.findUnique({
    where: { id: journeyId },
    select: { owner: { select: { name: true } } },
  });
  return j?.owner?.name?.trim() || "your family";
}

export interface AuditLine {
  id: string;
  actorEmail: string;
  action: string;
  subject: string | null;
  detail: string | null;
  createdAt: Date;
}

export async function recentAudit(take = 100): Promise<AuditLine[]> {
  return prisma.adminAudit.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      actorEmail: true,
      action: true,
      subject: true,
      detail: true,
      createdAt: true,
    },
  });
}

export async function listAdmins(): Promise<
  { id: string; email: string; label: string | null; addedBy: string | null; createdAt: Date; lastSeenAt: Date | null }[]
> {
  return prisma.adminUser.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      label: true,
      addedBy: true,
      createdAt: true,
      lastSeenAt: true,
    },
  });
}

export interface BroadcastRow {
  id: string;
  subject: string;
  body: string;
  audience: string;
  createdBy: string;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  sentCount: number;
  failedCount: number;
}

/**
 * What has been sent to everybody, and what is waiting.
 *
 * admin-reach: allow body — the broadcast's OWN text, typed by an operator in
 * this centre and about to be sent to everybody. It is the one body in this
 * file that is not a family's words, and the whole point of keeping it is
 * that somebody can ask months later what we told people.
 */
export async function listBroadcasts(take = 25): Promise<BroadcastRow[]> {
  return prisma.broadcast.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      subject: true,
      body: true,
      audience: true,
      createdBy: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      sentCount: true,
      failedCount: true,
    },
  });
}

export interface DeliveryRow {
  id: string;
  kind: string;
  to: string;
  ok: boolean;
  error: string | null;
  createdAt: Date;
}

/**
 * What we have tried to send, and what became of it.
 *
 * There is no subject and no body here to select, because the table does not
 * hold them — see the note on EmailDelivery. This reads the kind, the
 * address, and whether the provider took it.
 */
export async function recentDeliveries(take = 100): Promise<DeliveryRow[]> {
  return prisma.emailDelivery.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, kind: true, to: true, ok: true, error: true, createdAt: true },
  });
}

/** The same, for one address — so "did she get it?" is answered in one place. */
export async function deliveriesFor(email: string, take = 20): Promise<DeliveryRow[]> {
  return prisma.emailDelivery.findMany({
    where: { to: { equals: email, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, kind: true, to: true, ok: true, error: true, createdAt: true },
  });
}

/** How the last day went, for the overview. */
export async function deliveryHealth(): Promise<{ sent: number; failed: number }> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [sent, failed] = await Promise.all([
    prisma.emailDelivery.count({ where: { createdAt: { gte: since }, ok: true } }),
    prisma.emailDelivery.count({ where: { createdAt: { gte: since }, ok: false } }),
  ]);
  return { sent, failed };
}

export interface ConcernRow {
  id: string;
  email: string;
  kind: string;
  said: string;
  state: string;
  createdAt: Date;
  handledBy: string | null;
  handledAt: Date | null;
  outcome: string | null;
}

/**
 * The queue of people who have written to us.
 *
 * admin-reach: allow said — the reporter's OWN words, written to this centre
 * on purpose because they wanted an answer. It is the one thing in this file
 * a person addressed TO us, which is the whole difference between reading a
 * concern and reading a diary. Nothing here points at anything they wrote
 * anywhere else, and there is no way to open one from this screen.
 *
 * admin-reach: allow outcome — the ADMIN'S own note about how it was
 * settled, typed in this centre by the person reading it.
 */
export async function listConcerns(state: string | null, take = 50): Promise<ConcernRow[]> {
  return prisma.concern.findMany({
    where: state ? { state } : {},
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      email: true,
      kind: true,
      said: true,
      state: true,
      createdAt: true,
      handledBy: true,
      handledAt: true,
      outcome: true,
    },
  });
}

/** How many are waiting, for the overview and the tab. */
export async function openConcernCount(): Promise<number> {
  return prisma.concern.count({ where: { state: "OPEN" } });
}

/**
 * Whether a reset link is still good for this address.
 *
 * ── Why the token itself is never selected ───────────────────────────────
 * Because a reset link IS the account for the hour it lives. An operator who
 * could read one could walk into somebody's family. What is useful in support
 * is only whether one is outstanding and until when — "I sent it twenty
 * minutes ago, it has forty left" answers the question without the answer
 * being a key.
 */
export async function resetPending(email: string): Promise<Date | null> {
  const row = await prisma.passwordResetToken.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, expires: { gt: new Date() } },
    orderBy: { expires: "desc" },
    select: { expires: true },
  });
  return row?.expires ?? null;
}

/* ── Everyone: the super admins' list of accounts ─────────────────────────
 *
 * Who has an account and in what state — never what anybody wrote. The same
 * wall as the rest of this file: every field is named, none of them holds a
 * person's words. Super admins only, behind the password, and every opening,
 * search and export is written down (see app/admintc/everyone). A plain admin
 * still finds a person by their exact address and nothing more.
 */

export const DIRECTORY_KINDS = {
  mother: "Mothers",
  partner: "Partners",
  circle: "Circle (family, friends)",
  doula: "Doulas",
  clinician: "Clinicians",
  none: "No journey yet",
} as const;
export const DIRECTORY_STATUS = {
  active7: "Active in the last 7 days",
  active30: "Active in the last 30 days",
  dormant: "Nothing for 30 days",
  unconfirmed: "Email not confirmed",
  suspended: "Suspended",
} as const;
export const DIRECTORY_SORT = {
  joined: "Joined",
  seen: "Last seen",
  name: "Name",
  email: "Email",
} as const;
export type DirectoryKind = keyof typeof DIRECTORY_KINDS;
export type DirectoryStatus = keyof typeof DIRECTORY_STATUS;
export type DirectorySort = keyof typeof DIRECTORY_SORT;

export interface DirectoryQuery {
  q: string;
  kind: DirectoryKind | null;
  status: DirectoryStatus | null;
  sort: DirectorySort;
  dir: "asc" | "desc";
  page: number;
}

/** Read the list's filters from a URL, refusing anything it does not know. */
export function readDirectoryQuery(p: Record<string, string | undefined>): DirectoryQuery {
  const pick = <T extends string>(v: string | undefined, of: Record<T, string>): T | null =>
    v && Object.prototype.hasOwnProperty.call(of, v) ? (v as T) : null;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(p.page ?? "1", 10) || 1));
  return {
    q: (p.q ?? "").trim().slice(0, 100),
    kind: pick(p.kind, DIRECTORY_KINDS),
    status: pick(p.status, DIRECTORY_STATUS),
    sort: pick(p.sort, DIRECTORY_SORT) ?? "joined",
    dir: p.dir === "asc" ? "asc" : "desc",
    page,
  };
}

/** The filters in words, for the audit line. */
export function describeDirectoryQuery(f: DirectoryQuery): string {
  return [
    f.q ? `search "${f.q}"` : null,
    f.kind ? DIRECTORY_KINDS[f.kind] : null,
    f.status ? DIRECTORY_STATUS[f.status] : null,
    `by ${DIRECTORY_SORT[f.sort].toLowerCase()} ${f.dir}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

const CIRCLE_ROLES = ["ACCOUNTABILITY", "FAMILY", "FRIEND"] as const;

function directoryWhere(f: DirectoryQuery) {
  const and: object[] = [];
  if (f.q) {
    and.push({
      OR: [
        { name: { contains: f.q, mode: "insensitive" } },
        { email: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  switch (f.kind) {
    case "mother":
      and.push({ memberships: { some: { role: "MOTHER" } } });
      break;
    case "partner":
      and.push({ memberships: { some: { role: "PARTNER" } } });
      break;
    case "circle":
      and.push({ memberships: { some: { role: { in: [...CIRCLE_ROLES] } } } });
      break;
    case "doula":
      and.push({ doula: { isNot: null } });
      break;
    case "clinician":
      and.push({ clinician: { isNot: null } });
      break;
    case "none":
      and.push({ memberships: { none: {} }, doula: { is: null }, clinician: { is: null } });
      break;
  }
  switch (f.status) {
    // Active means any sign of them: a visit, or something written or logged
    // (see activeSince). A visit alone would undercount everyone whose last
    // visit came before visits were kept.
    case "active7":
      and.push({ OR: activeSince(daysAgo(7)) });
      break;
    case "active30":
      and.push({ OR: activeSince(daysAgo(30)) });
      break;
    case "dormant":
      and.push({ createdAt: { lt: daysAgo(30) } }, ...quietSince(daysAgo(30)));
      break;
    // Accounts made before confirmation began are trusted as they always
    // were (lib/email-confirm.ts), so they are not "unconfirmed" here either.
    case "unconfirmed":
      and.push({ emailVerified: null, createdAt: { gte: CONFIRMED_BEFORE } });
      break;
    case "suspended":
      and.push({ suspendedAt: { not: null } });
      break;
  }
  return and.length ? { AND: and } : {};
}

function directoryOrder(f: DirectoryQuery) {
  switch (f.sort) {
    case "seen":
      return [{ lastSeenAt: { sort: f.dir, nulls: "last" as const } }, { createdAt: "desc" as const }];
    case "name":
      return [{ name: { sort: f.dir, nulls: "last" as const } }, { createdAt: "desc" as const }];
    case "email":
      return [{ email: f.dir }];
    default:
      return [{ createdAt: f.dir }];
  }
}

export interface DirectoryRow {
  id: string;
  name: string | null;
  email: string | null;
  joined: Date;
  confirmed: Date | null;
  /** Never confirmed, but made before confirmation began, so trusted as before. */
  confirmedAsOld: boolean;
  suspended: Date | null;
  lastSeen: Date | null;
  /** The newest of: last seen, their last diary entry, reply or reading. */
  lastActive: Date | null;
  roles: string[];
  journeys: number;
  doula: boolean;
  clinician: boolean;
  admin: boolean;
  voice: string;
  timeZone: string | null;
}

async function directoryRows(where: object, orderBy: object[], skip: number, take: number): Promise<DirectoryRow[]> {
  const users = await prisma.user.findMany({
    where,
    orderBy: orderBy as never,
    skip,
    take,
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      emailVerified: true,
      suspendedAt: true,
      lastSeenAt: true,
      voice: true,
      timeZone: true,
      memberships: { select: { role: true } },
      doula: { select: { id: true } },
      clinician: { select: { id: true } },
    },
  });
  if (!users.length) return [];
  const ids = users.map((u) => u.id);
  const emails = users.map((u) => u.email?.toLowerCase()).filter((e): e is string => !!e);
  // When they last DID something, for the people last seen before the
  // seen-time existed: the day of their last entry or reading, not what it said.
  const [posts, replies, readings, admins] = await Promise.all([
    prisma.post.groupBy({ by: ["authorId"], where: { authorId: { in: ids } }, _max: { createdAt: true } }),
    prisma.postComment.groupBy({ by: ["authorId"], where: { authorId: { in: ids } }, _max: { createdAt: true } }),
    prisma.healthReading.groupBy({ by: ["recordedById"], where: { recordedById: { in: ids } }, _max: { createdAt: true } }),
    prisma.adminUser.findMany({ where: { email: { in: emails } }, select: { email: true } }),
  ]);
  const lastPost = new Map(posts.map((p) => [p.authorId, p._max.createdAt]));
  const lastReply = new Map(replies.map((p) => [p.authorId, p._max.createdAt]));
  const lastReading = new Map(readings.map((r) => [r.recordedById, r._max.createdAt]));
  const supers = new Set(superAdminEmails());
  const adminEmails = new Set(admins.map((a) => a.email));
  const newest = (...ds: (Date | null | undefined)[]) =>
    ds.reduce<Date | null>((m, d) => (d && (!m || d > m) ? d : m), null);
  return users.map((u) => {
    const email = u.email?.toLowerCase() ?? "";
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      joined: u.createdAt,
      confirmed: u.emailVerified,
      confirmedAsOld: !u.emailVerified && u.createdAt < CONFIRMED_BEFORE,
      suspended: u.suspendedAt,
      lastSeen: u.lastSeenAt,
      lastActive: newest(u.lastSeenAt, lastPost.get(u.id), lastReply.get(u.id), lastReading.get(u.id)),
      roles: [...new Set(u.memberships.map((m) => m.role as string))],
      journeys: u.memberships.length,
      doula: !!u.doula,
      clinician: !!u.clinician,
      admin: !!email && (adminEmails.has(email) || supers.has(email)),
      voice: u.voice,
      timeZone: u.timeZone,
    };
  });
}

export const DIRECTORY_PAGE = 50;

/** One page of the list, with how many match in all. */
export async function directory(f: DirectoryQuery): Promise<{ rows: DirectoryRow[]; total: number }> {
  const where = directoryWhere(f);
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    directoryRows(where, directoryOrder(f), (f.page - 1) * DIRECTORY_PAGE, DIRECTORY_PAGE),
  ]);
  return { rows, total };
}

/** Every match, for the CSV — capped, and the cap is said in the file name. */
export const DIRECTORY_EXPORT_CAP = 50_000;
export async function directoryAll(f: DirectoryQuery): Promise<DirectoryRow[]> {
  const where = directoryWhere(f);
  const out: DirectoryRow[] = [];
  for (let skip = 0; skip < DIRECTORY_EXPORT_CAP; skip += 1000) {
    const batch = await directoryRows(where, directoryOrder(f), skip, Math.min(1000, DIRECTORY_EXPORT_CAP - skip));
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return out;
}

/** The quick counts above the list. */
export async function directoryCounts(): Promise<Record<"all" | DirectoryStatus, number>> {
  const n = (status: DirectoryStatus | null) =>
    prisma.user.count({ where: directoryWhere({ q: "", kind: null, status, sort: "joined", dir: "desc", page: 1 }) });
  const [all, active7, active30, dormant, unconfirmed, suspended] = await Promise.all([
    n(null),
    n("active7"),
    n("active30"),
    n("dormant"),
    n("unconfirmed"),
    n("suspended"),
  ]);
  return { all, active7, active30, dormant, unconfirmed, suspended };
}

/** Since when "last seen" has been kept — the earliest one recorded. */
export async function seenSince(): Promise<Date | null> {
  const first = await prisma.user.findFirst({ where: { lastSeenAt: { not: null } }, orderBy: { lastSeenAt: "asc" }, select: { lastSeenAt: true } });
  return first?.lastSeenAt ?? null;
}

// ── The fuller picture ─────────────────────────────────────────────────────
// Growth by week, how far people get, what they use, where in the road they
// are, where in the world, and what is waiting. Every number here is a count;
// nothing selected below is something a person wrote. Shown to every admin,
// because none of it can name anybody.

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
export const GROWTH_WEEKS = 12;

/** Monday 00:00 UTC of the week that holds `d`. */
function mondayOf(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
}

export interface WeekCount {
  /** Monday the week began (UTC). */
  start: Date;
  /** Accounts made that week. */
  joined: number;
  /** Different people who did something that week. */
  active: number;
}

/**
 * The last twelve weeks, the current one last and still running.
 *
 * "Active" is the people who did something we can see the trace of — wrote,
 * replied, reacted, logged a reading, a dose or a feed, checked
 * in, or messaged a doula — plus anyone whose last visit fell that week.
 * Somebody who only opened the app and read, in a week before their latest
 * visit, leaves no trace and is not counted, so earlier weeks read slightly
 * low. Mood checks are never read here, not even as a count: they are
 * hers, her doctor's and her doula's (see the care checks). Counted per week, so a person is once in a week however much they did.
 */
export async function growth(): Promise<WeekCount[]> {
  const first = new Date(mondayOf(new Date()).getTime() - (GROWTH_WEEKS - 1) * WEEK_MS);
  const out: WeekCount[] = [];
  for (let i = 0; i < GROWTH_WEEKS; i++) {
    const from = new Date(first.getTime() + i * WEEK_MS);
    const to = new Date(from.getTime() + WEEK_MS);
    const at = { gte: from, lt: to };
    const [joined, ...groups] = await Promise.all([
      prisma.user.count({ where: { createdAt: at } }),
      prisma.user.findMany({ where: { lastSeenAt: at }, select: { id: true } }),
      prisma.post.groupBy({ by: ["authorId"], where: { createdAt: at } }),
      prisma.postComment.groupBy({ by: ["authorId"], where: { createdAt: at } }),
      prisma.postReaction.groupBy({ by: ["userId"], where: { createdAt: at } }),
      prisma.healthReading.groupBy({ by: ["recordedById"], where: { createdAt: at } }),
      prisma.medicationDose.groupBy({ by: ["recordedById"], where: { takenAt: at } }),
      prisma.babyLog.groupBy({ by: ["recordedById"], where: { createdAt: at } }),
      prisma.checkIn.groupBy({ by: ["userId"], where: { createdAt: at } }),
      prisma.doulaMessage.groupBy({ by: ["fromId"], where: { createdAt: at } }),
    ]);
    const people = new Set<string>();
    for (const g of groups) {
      for (const r of g as Record<string, string | null>[]) {
        const id = r.id ?? r.authorId ?? r.userId ?? r.recordedById ?? r.fromId;
        if (id) people.add(id);
      }
    }
    out.push({ start: from, joined, active: people.size });
  }
  return out;
}

export interface FunnelStep {
  label: string;
  people: number;
}

/**
 * How far people get. Each step is inside the one before it, so the numbers
 * only ever fall and the drop between two steps is real.
 */
export async function funnel(): Promise<FunnelStep[]> {
  const since30 = daysAgo(30);
  const confirmed = { OR: [{ emailVerified: { not: null } }, { createdAt: { lt: CONFIRMED_BEFORE } }] };
  const onJourney = { memberships: { some: {} } };
  const withSomeone = {
    memberships: {
      some: {
        journey: {
          OR: [
            { invites: { some: {} } },
            { memberships: { some: { role: { not: "MOTHER" as const } } } },
            { doulaLinks: { some: {} } },
            { clinicianLinks: { some: {} } },
          ],
        },
      },
    },
  };
  const active = { OR: activeSince(since30) };
  const [all, c, j, w, a] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: confirmed }),
    prisma.user.count({ where: { AND: [confirmed, onJourney] } }),
    prisma.user.count({ where: { AND: [confirmed, onJourney, withSomeone] } }),
    prisma.user.count({ where: { AND: [confirmed, onJourney, withSomeone, active] } }),
  ]);
  return [
    { label: "Made an account", people: all },
    { label: "Confirmed their email", people: c },
    { label: "Started or joined a journey", people: j },
    { label: "Has someone else on it", people: w },
    { label: "Active in the last 30 days", people: a },
  ];
}

export interface FeatureUse {
  journeys: number;
  accounts: number;
  /** Journeys using each thing; see the labels on the page. */
  healthLog30: number;
  medicines: number;
  tests: number;
  testFiles: number;
  babyLog30: number;
  doctorJourneys: number;
  doctorLinks: number;
  clinicians: number;
  doulaJourneys: number;
  doulas: number;
  /** Accounts. */
  push: number;
  emailOff: number;
  /** Emails over the last seven days. */
  mailSent7: number;
  mailFailed7: number;
}

export async function featureUse(): Promise<FeatureUse> {
  const since30 = daysAgo(30);
  const since7 = daysAgo(7);
  const [
    journeys,
    accounts,
    healthLog30,
    medicines,
    tests,
    testFiles,
    babyLog30,
    doctorJourneys,
    doctorLinks,
    clinicians,
    doulaJourneys,
    doulas,
    push,
    emailOff,
    mailSent7,
    mailFailed7,
  ] = await Promise.all([
    prisma.journey.count(),
    prisma.user.count(),
    prisma.journey.count({ where: { healthReadings: { some: { createdAt: { gte: since30 } } } } }),
    prisma.journey.count({ where: { medicationPlans: { some: { stoppedAt: null } } } }),
    prisma.journey.count({
      where: { prenatalChecks: { some: { OR: [{ doneOn: { not: null } }, { result: { not: null } }] } } },
    }),
    prisma.healthFile.count({ where: { entryType: "check" } }),
    prisma.journey.count({ where: { babyLogs: { some: { createdAt: { gte: since30 } } } } }),
    prisma.journey.count({ where: { clinicianLinks: { some: { endedAt: null } } } }),
    prisma.clinicianLink.count({ where: { endedAt: null } }),
    prisma.clinician.count(),
    prisma.journey.count({ where: { doulaLinks: { some: { endedAt: null } } } }),
    prisma.doula.count(),
    prisma.user.count({
      where: { OR: [{ pushSubscriptions: { some: {} } }, { nativePushTokens: { some: {} } }] },
    }),
    prisma.user.count({ where: { notifyByEmail: false } }),
    prisma.emailDelivery.count({ where: { ok: true, createdAt: { gte: since7 } } }),
    prisma.emailDelivery.count({ where: { ok: false, createdAt: { gte: since7 } } }),
  ]);
  return {
    journeys,
    accounts,
    healthLog30,
    medicines,
    tests,
    testFiles,
    babyLog30,
    doctorJourneys,
    doctorLinks,
    clinicians,
    doulaJourneys,
    doulas,
    push,
    emailOff,
    mailSent7,
    mailFailed7,
  };
}

export interface StageCount {
  label: string;
  journeys: number;
}

/**
 * Where each journey is on the road, by its due date the way lib/stage.ts
 * reads it: the second trimester from week 13, the third from week 28, and
 * after the due date (which becomes the birth date) the first two years.
 */
export async function journeyStages(): Promise<StageCount[]> {
  const now = Date.now();
  const inDays = (n: number) => new Date(now + n * DAY_MS);
  const live = { status: "ACTIVE" as const, completedAt: null };
  const [t1, t2, t3, after, done, loss] = await Promise.all([
    prisma.journey.count({ where: { ...live, dueDate: { gt: inDays(27 * 7) } } }),
    prisma.journey.count({ where: { ...live, dueDate: { gt: inDays(12 * 7), lte: inDays(27 * 7) } } }),
    prisma.journey.count({ where: { ...live, dueDate: { gt: new Date(now), lte: inDays(12 * 7) } } }),
    prisma.journey.count({ where: { ...live, dueDate: { lte: new Date(now) } } }),
    prisma.journey.count({ where: { status: "ACTIVE", completedAt: { not: null } } }),
    prisma.journey.count({ where: { status: "LOSS" } }),
  ]);
  return [
    { label: "First trimester", journeys: t1 },
    { label: "Second trimester", journeys: t2 },
    { label: "Third trimester", journeys: t3 },
    { label: "Baby here, first two years", journeys: after },
    { label: "Past the second birthday", journeys: done },
    { label: "Remembering a loss", journeys: loss },
  ];
}

export interface Places {
  /** Biggest time zones first, then everything else folded into one. */
  zones: { zone: string; people: number }[];
  /** By the first part of the time zone: Africa, Europe, America… */
  regions: { region: string; people: number }[];
  unset: number;
  faith: number;
  general: number;
}

/**
 * Where people are, as near as the app knows: the time zone their phone or
 * browser gave. Not a country — Europe/London covers more than England — but
 * close enough to see where Oyun is being used. And the voice they read in.
 */
export async function places(top = 8): Promise<Places> {
  const [byZone, byVoice] = await Promise.all([
    prisma.user.groupBy({ by: ["timeZone"], _count: { _all: true } }),
    prisma.user.groupBy({ by: ["voice"], _count: { _all: true } }),
  ]);
  let unset = 0;
  const zones: { zone: string; people: number }[] = [];
  const regions = new Map<string, number>();
  for (const z of byZone) {
    const n = z._count._all;
    if (!z.timeZone) {
      unset += n;
      continue;
    }
    zones.push({ zone: z.timeZone, people: n });
    const region = z.timeZone.includes("/") ? z.timeZone.split("/")[0] : "UTC or unnamed";
    regions.set(region, (regions.get(region) ?? 0) + n);
  }
  zones.sort((a, b) => b.people - a.people || a.zone.localeCompare(b.zone));
  const shown = zones.slice(0, top);
  const rest = zones.slice(top).reduce((s, z) => s + z.people, 0);
  if (rest > 0) shown.push({ zone: `${zones.length - top} other time zones`, people: rest });
  const voice = (v: "FAITH" | "GENERAL") => byVoice.find((x) => x.voice === v)?._count._all ?? 0;
  return {
    zones: shown,
    regions: [...regions.entries()]
      .map(([region, people]) => ({ region, people }))
      .sort((a, b) => b.people - a.people || a.region.localeCompare(b.region)),
    unset,
    faith: voice("FAITH"),
    general: voice("GENERAL"),
  };
}

export interface Attention {
  unconfirmedWeek: number;
  suspended: number;
  concerns: number;
  mailFailedDay: number;
  errorsDay: number;
  jobsFailedDay: number;
}

/** What somebody here could act on today. */
export async function needsAttention(): Promise<Attention> {
  const day = daysAgo(1);
  const [unconfirmedWeek, suspended, concerns, mailFailedDay, errorsDay, jobsFailedDay] =
    await Promise.all([
      prisma.user.count({ where: { emailVerified: null, createdAt: { lt: daysAgo(7), gte: CONFIRMED_BEFORE } } }),
      prisma.user.count({ where: { suspendedAt: { not: null } } }),
      openConcernCount(),
      prisma.emailDelivery.count({ where: { ok: false, createdAt: { gte: day } } }),
      prisma.errorEvent.count({ where: { at: { gte: day } } }),
      prisma.cronRun.count({ where: { ok: false, startedAt: { gte: day } } }),
    ]);
  return { unconfirmedWeek, suspended, concerns, mailFailedDay, errorsDay, jobsFailedDay };
}
