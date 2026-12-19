import { prisma } from "@/lib/prisma";
import { isHousehold } from "@/lib/roles";
import type { Role } from "@prisma/client";
import { Card } from "@/components/ui/Card";
import { GrowthCard } from "@/components/child/GrowthCard";
import { JabsCard } from "@/components/child/JabsCard";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * A child's growth and jabs, on their page. Health, so the two parents only:
 * when the circle is let in to see a child's page, this part stays theirs.
 * Kept as its own component so the page itself only places it.
 */
export async function ChildCare({ child, role }: { child: { id: string; name: string; birthDate: Date | null }; role: Role }) {
  if (!isHousehold(role)) return null;
  const [growth, jabs] = await Promise.all([
    prisma.growthEntry.findMany({ where: { childId: child.id }, orderBy: { measuredOn: "asc" }, take: 200 }),
    prisma.childJab.findMany({ where: { childId: child.id }, orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }], take: 100 }),
  ]);
  return (
    <>
      <Card>
        <GrowthCard
          childId={child.id}
          name={child.name}
          birthDate={day(child.birthDate)}
          rows={growth.map((g) => ({ id: g.id, measuredOn: day(g.measuredOn)!, weightG: g.weightG, lengthMm: g.lengthMm, headMm: g.headMm, note: g.note }))}
        />
      </Card>
      <Card>
        <JabsCard
          childId={child.id}
          hasBirthDate={!!child.birthDate}
          rows={jabs.map((j) => ({ id: j.id, name: j.name, dueOn: day(j.dueOn), givenOn: day(j.givenOn), note: j.note }))}
        />
      </Card>
    </>
  );
}
