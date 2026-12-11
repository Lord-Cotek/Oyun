import { prisma } from "@/lib/prisma";
import { superAdminEmails } from "@/lib/admin";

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
  active7: "Seen in the last 7 days",
  active30: "Seen in the last 30 days",
  dormant: "Not seen for 30 days",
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
    case "active7":
      and.push({ lastSeenAt: { gte: daysAgo(7) } });
      break;
    case "active30":
      and.push({ lastSeenAt: { gte: daysAgo(30) } });
      break;
    case "dormant":
      and.push({ OR: [{ lastSeenAt: { lt: daysAgo(30) } }, { lastSeenAt: null, createdAt: { lt: daysAgo(30) } }] });
      break;
    case "unconfirmed":
      and.push({ emailVerified: null });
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
  suspended: Date | null;
  lastSeen: Date | null;
  /** The newest of: last seen, their last diary entry, their last reading. */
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
  const [posts, readings, admins] = await Promise.all([
    prisma.post.groupBy({ by: ["authorId"], where: { authorId: { in: ids } }, _max: { createdAt: true } }),
    prisma.healthReading.groupBy({ by: ["recordedById"], where: { recordedById: { in: ids } }, _max: { createdAt: true } }),
    prisma.adminUser.findMany({ where: { email: { in: emails } }, select: { email: true } }),
  ]);
  const lastPost = new Map(posts.map((p) => [p.authorId, p._max.createdAt]));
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
      suspended: u.suspendedAt,
      lastSeen: u.lastSeenAt,
      lastActive: newest(u.lastSeenAt, lastPost.get(u.id), lastReading.get(u.id)),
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
