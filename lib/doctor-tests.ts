import { prisma } from "@/lib/prisma";
import { appointmentTitle } from "@/lib/appointments";
import { SCHEDULE } from "@/data/prenatal-schedule";

/**
 * Her tests as her doctor sees them, newest first — one loader for the
 * Tests & reports tab and the overview, so the two can never disagree.
 *
 * Every test with a date, a result or a report is listed, whoever in the
 * household recorded it. A test she has not touched — only the typical
 * schedule's guess — is not her record and is left out. Reports come only
 * while she shares photographs and PDFs (`reports`); the visit a test was
 * done at is named only while she shares appointments (`appointments`).
 */
export type DoctorTest = {
  id: string;
  title: string;
  doneOn: Date | null;
  value: string | null;
  result: string | null;
  notes: string | null;
  visit: string | null;
  reports: { id: string; entryId: string | null; contentType: string; createdAt: Date }[];
  /** The day it was done or, for a report on a test with no date, when the report arrived. */
  when: Date | null;
  updatedAt: Date;
};

/** A test's name as she sees it: her own title, else the schedule's. */
export function testTitle(r: { title: string | null; key: string | null }): string {
  return r.title?.trim() || SCHEDULE.find((t) => t.key === r.key)?.title || "Test";
}

export async function loadDoctorTests(journeyId: string, opts: { reports: boolean; appointments: boolean; tz: string }): Promise<DoctorTest[]> {
  const rows = await prisma.prenatalCheck.findMany({
    where: { journeyId },
    select: { id: true, key: true, title: true, doneOn: true, result: true, resultValue: true, notes: true, appointmentId: true, updatedAt: true },
  });
  const apptIds = opts.appointments ? [...new Set(rows.map((r) => r.appointmentId).filter((x): x is string => !!x))] : [];
  const appts = apptIds.length
    ? await prisma.appointment.findMany({ where: { id: { in: apptIds }, journeyId, cancelledAt: null }, select: { id: true, at: true, title: true, kind: true } })
    : [];
  const apptLabel = new Map(appts.map((x) => [x.id, `${x.at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: opts.tz })} · ${appointmentTitle(x.kind, x.title)}`]));
  const files =
    opts.reports && rows.length
      ? await prisma.healthFile.findMany({
          where: { journeyId, entryType: "check", entryId: { in: rows.map((r) => r.id) } },
          orderBy: { createdAt: "desc" },
          select: { id: true, entryId: true, contentType: true, createdAt: true },
        })
      : [];
  const byCheck = new Map<string, typeof files>();
  for (const f of files) byCheck.set(f.entryId!, [...(byCheck.get(f.entryId!) ?? []), f]);
  const titleOf = testTitle;
  return rows
    .map((r) => {
      const reports = byCheck.get(r.id) ?? [];
      return {
        id: r.id,
        title: titleOf(r),
        doneOn: r.doneOn,
        value: r.resultValue?.trim() || null,
        result: r.result?.trim() || null,
        notes: r.notes?.trim() || null,
        visit: r.appointmentId ? apptLabel.get(r.appointmentId) ?? null : null,
        reports,
        when: r.doneOn ?? reports[0]?.createdAt ?? null,
        updatedAt: r.updatedAt,
      };
    })
    .filter((t) => t.doneOn || t.value || t.result || t.reports.length > 0)
    .sort((a, b) => (b.when?.getTime() ?? 0) - (a.when?.getTime() ?? 0));
}
