"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { isHousehold } from "@/lib/roles";
import { GROWTH_MAX, cleanGrowth, type GrowthInput } from "@/lib/growth";
import { COMMON_JABS, JAB_MAX, JAB_NAME_MAX, JAB_NOTE_MAX, JAB_SUGGESTED_NOTE, readDay } from "@/lib/jabs";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Growth and jabs are a child's health, kept by the two parents — the same
 * people the Nursery is for. The circle may come to see a child's page; it
 * never writes these, and is never shown them.
 */
async function parentOf(childId: string) {
  const session = await auth();
  if (!session?.user?.id) return null;
  const active = await getActiveMembership(session.user.id);
  if (!active || !isHousehold(active.role)) return null;
  const child = await prisma.child.findFirst({ where: { id: childId, journeyId: active.journey.id }, select: { id: true, birthDate: true } });
  if (!child) return null;
  return { userId: session.user.id, child };
}

const NOPE = { ok: false as const, error: "Only the two of you can change this." };

function refresh(childId: string) {
  revalidatePath(`/child/${childId}`);
}

// ── Growth ──────────────────────────────────────────────────────────────────

export async function addGrowth(childId: string, input: GrowthInput): Promise<Result<{ id: string }>> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  const clean = cleanGrowth(input);
  if (!clean.ok) return clean;
  const count = await prisma.growthEntry.count({ where: { childId } });
  if (count >= GROWTH_MAX) return { ok: false, error: "That is as many measurements as one child's page keeps. Remove an old one first." };
  const row = await prisma.growthEntry.create({ data: { childId, byId: a.userId, ...clean.data }, select: { id: true } });
  refresh(childId);
  return { ok: true, id: row.id };
}

export async function removeGrowth(childId: string, id: string): Promise<Result> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  await prisma.growthEntry.deleteMany({ where: { id, childId } });
  refresh(childId);
  return { ok: true };
}

// ── Jabs ────────────────────────────────────────────────────────────────────

export async function addJab(childId: string, input: { name: string; dueOn?: string | null; note?: string | null }): Promise<Result> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  const name = String(input.name ?? "").trim().slice(0, JAB_NAME_MAX);
  if (!name) return { ok: false, error: "Which jab is it?" };
  const count = await prisma.childJab.count({ where: { childId } });
  if (count >= JAB_MAX) return { ok: false, error: "The list is full. Remove one first." };
  const note = String(input.note ?? "").trim().slice(0, JAB_NOTE_MAX) || null;
  await prisma.childJab.create({ data: { childId, name, dueOn: readDay(input.dueOn), note } });
  refresh(childId);
  return { ok: true };
}

/**
 * The common list, as a head start — lib/jabs.ts. Names they already have
 * are left alone, so pressing it twice adds nothing twice. Dates are
 * suggested from the birth date only where there is one, and each says to
 * set it to the clinic's card.
 */
export async function addCommonJabs(childId: string): Promise<Result<{ added: number }>> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  const have = new Set((await prisma.childJab.findMany({ where: { childId }, select: { name: true } })).map((j) => j.name.toLowerCase()));
  const birth = a.child.birthDate;
  const add = COMMON_JABS.filter((j) => !have.has(j.name.toLowerCase())).slice(0, Math.max(0, JAB_MAX - have.size));
  if (add.length === 0) return { ok: true, added: 0 };
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  await prisma.childJab.createMany({
    data: add.map((j) => {
      const due = birth ? new Date(Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate()) + j.days * 86_400_000) : null;
      return {
        childId,
        name: j.name,
        dueOn: due,
        note: due ? JAB_SUGGESTED_NOTE : `Usually ${j.when.toLowerCase()} — set this to your clinic's card.`,
        // A suggested day already gone by is not reminded: it is a date on a
        // list, not one the clinic gave them.
        remindedAt: due && due.getTime() <= today ? new Date() : null,
      };
    }),
  });
  refresh(childId);
  return { ok: true, added: add.length };
}

export async function updateJab(
  childId: string,
  id: string,
  input: { name?: string; dueOn?: string | null; note?: string | null },
): Promise<Result> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  const row = await prisma.childJab.findFirst({ where: { id, childId }, select: { dueOn: true } });
  if (!row) return { ok: false, error: "That jab is no longer on the list." };
  const name = input.name === undefined ? undefined : String(input.name).trim().slice(0, JAB_NAME_MAX);
  if (name === "") return { ok: false, error: "Which jab is it?" };
  const dueOn = input.dueOn === undefined ? undefined : readDay(input.dueOn);
  // A new date is a new reminder: the old one was for the old day.
  const moved = dueOn !== undefined && (dueOn?.getTime() ?? null) !== (row.dueOn?.getTime() ?? null);
  await prisma.childJab.update({
    where: { id },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(dueOn !== undefined ? { dueOn } : {}),
      ...(input.note !== undefined ? { note: String(input.note ?? "").trim().slice(0, JAB_NOTE_MAX) || null } : {}),
      ...(moved ? { remindedAt: null } : {}),
    },
  });
  refresh(childId);
  return { ok: true };
}

/** Given — on the day typed, or today. Null takes the tick off. */
export async function setJabGiven(childId: string, id: string, givenOn: string | null): Promise<Result> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  const day = givenOn === null ? null : readDay(givenOn);
  if (givenOn !== null && !day) return { ok: false, error: "Which day was it given?" };
  if (day && day.getTime() > Date.now() + 36 * 3600_000) return { ok: false, error: "That day is still ahead." };
  await prisma.childJab.updateMany({ where: { id, childId }, data: { givenOn: day } });
  refresh(childId);
  return { ok: true };
}

export async function removeJab(childId: string, id: string): Promise<Result> {
  const a = await parentOf(childId);
  if (!a) return NOPE;
  await prisma.childJab.deleteMany({ where: { id, childId } });
  refresh(childId);
  return { ok: true };
}
