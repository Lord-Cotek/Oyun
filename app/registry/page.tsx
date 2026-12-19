import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { SUPPORTER_ROLES } from "@/lib/roles";
import {
  canKeepRegistry,
  circleSeesRegistry,
  canTakeMoney,
  claimsVisibleToHost,
  shipReachOf,
  type ItemKind,
  isoDay,
  rotaDayList,
} from "@/lib/registry";
import { registryUrl } from "@/lib/registry-db";
import { registryTitleFor } from "@/lib/babies";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHero } from "@/components/ui/PageHero";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { FirstStep } from "@/components/ui/FirstStep";
import { StartRegistry } from "@/components/registry/StartRegistry";
import { AddItem } from "@/components/registry/AddItem";
import { Essentials } from "@/components/registry/Essentials";
import { essentialsFor } from "@/lib/registry-essentials";
import { ITEMS_MAX } from "@/lib/registry";
import { ItemList, type HostItem } from "@/components/registry/ItemList";
import { ShareRegistry } from "@/components/registry/ShareRegistry";
import { RegistrySettings } from "@/components/registry/RegistrySettings";
import { PayDetails } from "@/components/registry/PayDetails";
import { ShipTo } from "@/components/registry/ShipTo";
import { ThankYous, ThankAll, type ThankYou } from "@/components/registry/ThankYous";

export const metadata: Metadata = {
  title: "Registry",
  description: "What you actually need, in one list anybody can open.",
  robots: { index: false },
};

const when = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function RegistryPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/registry");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  /**
   * The circle comes here too, and is sent on.
   *
   * ── Why they are redirected rather than shown a read-only version ───────
   * This page is the management view: add, edit, reorder, the pay details in
   * an editable form, the share link, closing the list. A read-only twin of
   * it would mean a second version of every control, and every control added
   * later would be a new place to leak. The public page at /r/<slug> already
   * *is* the read-only registry — it claims, it honours the family's choice
   * about showing who is getting what, and it keeps bank details behind a
   * tap. One page, one rule, nothing to keep in step.
   *
   * They are sent nowhere at all until the family has opened the list to
   * them, which keeps a half-built list private. See circleSeesRegistry.
   */
  if (!canKeepRegistry(active.role)) {
    const open = await prisma.registry.findUnique({
      where: { journeyId: active.journey.id },
      select: { slug: true, sharedWithCircleAt: true, closedAt: true },
    });
    if (open && circleSeesRegistry(open)) redirect(`/r/${open.slug}`);
    redirect("/journey");
  }

  const { journey } = active;
  // How many people are actually walking with them, so the share control can
  // say who it would be telling rather than "your circle" in the abstract.
  const circleCount = await prisma.membership.count({
    where: { journeyId: journey.id, role: { in: SUPPORTER_ROLES } },
  });
  const registry = await prisma.registry.findUnique({
    where: { journeyId: journey.id },
    select: {
      slug: true,
      title: true,
      hostName: true,
      message: true,
      showClaims: true,
      closedAt: true,
      sharedWithCircleAt: true,
      payLabel: true,
      payDetails: true,
      payNote: true,
      shipName: true,
      shipAddress: true,
      shipPhone: true,
      shipNote: true,
      shipReach: true,
      items: {
        orderBy: [{ mostNeeded: "desc" }, { position: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          kind: true,
          title: true,
          note: true,
          url: true,
          imageUrl: true,
          price: true,
          quantity: true,
          mostNeeded: true,
          rotaStart: true,
          rotaDays: true,
          category: true,
          essential: true,
          haveAt: true,
          claims: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              name: true,
              note: true,
              quantity: true,
              forDate: true,
              createdAt: true,
              thankedAt: true,
              receivedAt: true,
              thankNote: true,
              contact: true,
            },
          },
        },
      },
    },
  });

  if (!registry) {
    const motherName = journey.owner.name?.trim()?.split(/\s+/)[0];
    return (
      <>
        <SiteHeader active="registry" />
        <main className="mx-auto max-w-3xl px-6 pb-10">
          <PageHero
            eyebrow="Registry"
            title="What you actually need."
            lede="One list, made of links from any shop — and of the things no shop sells. Share it as a single address, or a square anybody can point a phone at."
          />
          <div className="mt-8 space-y-6">
            <Card className="p-8">
              <Eyebrow className="mb-4">Before you start</Eyebrow>
              <div className="space-y-3 prose-serif-sm text-muted">
                <p>
                  Anything with a link can go on it — Amazon, Noon, Mumzworld,
                  a shop nobody has heard of — and a whole wishlist you already
                  keep somewhere else can go on as one card.
                </p>
                <p>
                  So can the things that are not in a shop at all: a week of
                  meals, an evening of cooking, a lift to the 34-week
                  appointment, somebody to hold the baby while you sleep. Those
                  are usually the ones people remember.
                </p>
                <p>
                  Not sure what a baby needs? Once it is started there is a
                  list of essentials to pick from, shelf by shelf — and you can
                  mark what you already have, so it works as your own checklist
                  even if you never share it.
                </p>
                <p>
                  Nobody needs an account to give. Nobody pays through this app
                  — every link goes to the shop itself, and no money passes
                  through Oyun.
                </p>
              </div>
            </Card>
            <Card className="p-8">
              <Eyebrow className="mb-4">Start one</Eyebrow>
              <StartRegistry
                suggestedTitle={registryTitleFor(journey.babyCount, journey.babyName)}
                suggestedHost={motherName ? `${motherName} and family` : "Our family"}
              />
            </Card>
          </div>
        </main>
      </>
    );
  }

  const url = registryUrl(registry.slug);
  // Drawn here, on the server, from our own address — nothing a person typed
  // reaches it, which is why the component may render it as markup.
  const qrSvg = await QRCode.toString(url, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#1b1714", light: "#ffffff" },
  });

  const closed = registry.closedAt !== null;
  const showClaims = claimsVisibleToHost(registry);
  const takesMoney = canTakeMoney(registry);

  const items: HostItem[] = registry.items.map((i) => ({
    id: i.id,
    kind: i.kind as ItemKind,
    title: i.title,
    note: i.note,
    url: i.url,
    imageUrl: i.imageUrl,
    price: i.price,
    quantity: i.quantity,
    mostNeeded: i.mostNeeded,
    category: i.category,
    have: i.haveAt !== null,
    claimed: i.claims.reduce((n, c) => n + c.quantity, 0),
    // Null, not an empty array, while she has asked to be surprised: the
    // names never leave the server in that case rather than being hidden by
    // the component, because a thing sent to a browser has been sent.
    takers: showClaims
      ? i.claims.map((c) => ({ id: c.id, name: c.name, note: c.note }))
      : null,
    // Each day, and who — or only "taken" while she has asked to be
    // surprised, by the same rule as the names above.
    rota:
      i.rotaStart && i.rotaDays
        ? rotaDayList(i.rotaStart, i.rotaDays).map((iso) => {
            const c = i.claims.find((x) => x.forDate && isoDay(x.forDate) === iso);
            return {
              iso,
              taken: !!c,
              name: c && showClaims ? c.name?.trim() || "Someone" : null,
              note: c && showClaims ? c.note : null,
            };
          })
        : null,
  }));

  const thanks: ThankYou[] = showClaims
    ? registry.items.flatMap((i) =>
        i.claims.map((c) => ({
          id: c.id,
          name: c.name,
          note: c.note,
          item: i.title,
          when: when(c.createdAt),
          thanked: c.thankedAt !== null,
          received: c.receivedAt !== null,
          thankNote: c.thankNote,
          // Whether, never what: the address stays on the server.
          canEmail: !!c.contact,
        })),
      )
    : [];
  const unthanked = thanks.filter((t) => !t.thanked).map((t) => t.id);

  // What is being asked for. A thing they already have is theirs to keep
  // track of, and is neither counted here nor shown to a guest.
  const asked = items.filter((i) => !i.have);
  const taken = asked.reduce((n, i) => n + i.claimed, 0);
  const wanted = asked.reduce(
    (n, i) => n + (i.kind === "LIST" ? 0 : i.quantity),
    0,
  );

  // The starter list, in this reader's own words — lib/registry-essentials.ts.
  const starter = essentialsFor(session.user.voice, journey.babyCount);
  const onList: Record<string, "want" | "have"> = {};
  for (const i of registry.items) if (i.essential) onList[i.essential] = i.haveAt ? "have" : "want";

  return (
    <>
      <SiteHeader active="registry" />
      <main className="mx-auto max-w-3xl px-6 pb-10">
        <PageHero
          eyebrow="Registry"
          title={registry.title}
          lede={
            closed
              ? "Finished. The link still opens — it simply stops asking."
              : "One list, one link. Add anything with an address, and the things no shop sells."
          }
          aside={
            <div className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
              <p>
                {asked.length} {asked.length === 1 ? "thing" : "things"} on the
                list
              </p>
              {wanted > 0 && (
                <p className="mt-1 text-accent">
                  {taken} of {wanted} spoken for
                </p>
              )}
            </div>
          }
        />

        <div className="mt-8 space-y-6">
          <Card className="p-6 md:p-8">
            <Eyebrow className="mb-4">Share it</Eyebrow>
            <ShareRegistry url={url} title={registry.title} qrSvg={qrSvg} />
            <div className="mt-4">
              <RegistrySettings
                title={registry.title}
                hostName={registry.hostName}
                message={registry.message}
                showClaims={registry.showClaims}
                closed={closed}
                sharedWithCircle={registry.sharedWithCircleAt !== null}
                circleCount={circleCount}
              />
            </div>
            <div className="mt-3">
              <PayDetails
                payLabel={registry.payLabel}
                payDetails={registry.payDetails}
                payNote={registry.payNote}
              />
            </div>
            <div className="mt-3">
              <ShipTo
                shipName={registry.shipName}
                shipAddress={registry.shipAddress}
                shipPhone={registry.shipPhone}
                shipNote={registry.shipNote}
                shipReach={shipReachOf(registry)}
              />
            </div>
          </Card>

          {!closed && (
            <div>
              <Eyebrow className="mb-4">Add something</Eyebrow>
              <div className="mb-4">
                <Essentials sections={starter} onList={onList} roomLeft={ITEMS_MAX - items.length} />
              </div>
              <AddItem takesMoney={takesMoney} />
            </div>
          )}

          <div>
            <Eyebrow className="mb-4">The list</Eyebrow>
            {items.length === 0 ? (
              <Card className="p-8">
                <FirstStep>
                  Nothing on it yet. Pick from the essentials above, paste a
                  link from whichever shop you were looking at — or write down
                  one thing that is not in a shop at all, like a week of meals.
                </FirstStep>
              </Card>
            ) : (
              <ItemList items={items} showClaims={showClaims} closed={closed} />
            )}
          </div>

          {thanks.length > 0 && (
            <div>
              <Eyebrow className="mb-4">Thank-yous</Eyebrow>
              <Card className="p-6 md:p-8">
                <ThankYous rows={thanks} />
                <ThankAll ids={unthanked} />
              </Card>
            </div>
          )}

          {!showClaims && (
            <Card className="p-6">
              <p className="prose-serif-sm text-muted">
                You have asked to be surprised, so who has taken what is kept
                back. It appears — all of it, for thank-yous — when you finish
                the registry.
              </p>
            </Card>
          )}
        </div>
      </main>
    </>
  );
}
