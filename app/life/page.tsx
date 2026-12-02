import type { Metadata } from "next";
import { tagOptions } from "@/lib/post-tags";
import { PhotoGrid } from "@/components/feed/PhotoGrid";
import { DownloadYear } from "@/components/feed/DownloadYear";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { loadFeed } from "@/lib/feed-query";
import { YearStrip } from "@/components/feed/YearStrip";
import { StorySoFar } from "@/components/journey/StorySoFar";
import { diaryYears, storySoFar } from "@/lib/story";
import { seesHouseholdOnly } from "@/lib/post-visibility";
import { isHousehold } from "@/lib/roles";
import { SiteHeader } from "@/components/SiteHeader";
import { Arches } from "@/components/ui/Marks";
import { Feed } from "@/components/feed/Feed";
import {
  sharePost,
  revokeShare,
  hideHello,
  attributeHello,
} from "@/app/life/share-actions";
import {
  createPost,
  editPost,
  editPostMedia,
  deletePost,
  addComment,
  deleteComment,
  toggleReaction,
  toggleCommentReaction,
  setPostAudience,
  setPostTags,
  untagMyself,
} from "./actions";

export const metadata: Metadata = {
  title: "Life",
  description: "Life shared with your circle.",
  robots: { index: false },
};

export default async function LifePage({
  searchParams,
}: {
  searchParams: { year?: string; view?: string };
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/life");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");

  // A year out of the URL is a number or it is nothing — anything else falls
  // back to the latest entries rather than showing an empty diary.
  const asked = Number(searchParams.year);
  const year =
    Number.isInteger(asked) && asked > 1900 && asked < 2200 ? asked : undefined;
  // "Photos" shows every picture from the entries this person can see, as a
  // grid; the diary is the default. Same query, so the same rules.
  const photos = searchParams.view === "photos";

  // ── Why "Our story so far" is the household's alone ───────────────────
  // Six numbers, and only one of them — the diary count — was ever scoped to
  // who was reading. The other five counted rooms a supporter cannot open:
  // an accountability partner was told "33 letters written to keep" about
  // letters they cannot read, and "1 appointment been to" about a room they
  // cannot enter. Not content, but the volume and rhythm of a family's life,
  // handed to somebody under a heading that says "Our story" — which, from
  // their side of it, was not true either.
  //
  // Not computed at all for them, rather than computed and hidden: six counts
  // nobody will see is six queries nobody needs.
  const ours = isHousehold(active.role);

  const [posts, years, story, circle] = await Promise.all([
    loadFeed(active.journey.id, session.user.id, active.role, photos ? 200 : 40, year),
    diaryYears(active.journey.id, active.role),
    ours
      ? storySoFar(active.journey.id, active.journey.createdAt, active.role)
      : null,
    // ── Who a word from outside could turn out to be ──────────────────
    // Only for the household: they are the only people shown words from
    // outside at all, and the only ones who can recognise anybody. For
    // everybody else this is a list of names with nothing to do, so it is
    // not fetched rather than fetched and ignored.
    ours
      ? prisma.membership.findMany({
          where: { journeyId: active.journey.id },
          orderBy: { createdAt: "asc" },
          select: { user: { select: { id: true, name: true } } },
        })
      : null,
  ]);

  // Who could be tagged in a post — see lib/tags.ts.
  const taggable = await tagOptions(active.journey.id, session.user.id);
  return (
    <>
      <SiteHeader active="life" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        {/* ── Life, on a band ───────────────────────────────────────────
            Every room but home opens on a band; this one is the exception
            that proves the rule. It is FULL of photographs already — they
            are the content, a few inches below — so putting one more at the
            top would be the app competing with the family for the same
            screen. The band steps back and lets the pictures be the colour.

            Kept short on purpose: the diary is opened daily and the compose
            box is the action, and a tall hero pushes it off a phone. */}
        <section className="band-1 relative -mx-6 animate-fade-up overflow-hidden px-6 py-7 md:mx-0 md:rounded-3xl">
          <Arches className="on-band" />
          <div className="relative">
            <p className="font-serif text-lg italic opacity-75 on-band">Life</p>
            <h1 className="mt-1 max-w-[15ch] font-serif text-[1.9rem] leading-[1.12] on-band md:max-w-xl md:text-4xl">
              Shared, as it happens.
            </h1>
            <p className="mt-2.5 max-w-prose prose-serif-sm opacity-80 on-band">
              {session.user.voice === "GENERAL"
                ? "A quiet place for the ones walking with you — how you are, some good news, something to be carried, a small moment worth keeping."
                : "A quiet place for the ones walking with you — how you are, a praise, a prayer to be carried, a small moment worth keeping."}
            </p>
          </div>
        </section>

        <YearStrip years={years} active={year} />

        <div className="mt-4 flex gap-2" role="tablist" aria-label="How to see it">
          {[
            { label: "Diary", on: !photos, href: year ? `/life?year=${year}` : "/life" },
            { label: "Photos", on: photos, href: year ? `/life?year=${year}&view=photos` : "/life?view=photos" },
          ].map((t) => (
            <Link
              key={t.label}
              href={t.href}
              role="tab"
              aria-selected={t.on}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 font-mono text-xs transition-colors ${
                t.on ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-ink"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>

        {story?.worthTelling && (
          <div className="mt-5 max-w-2xl">
            <StorySoFar story={story} general={session.user.voice === "GENERAL"} />
          </div>
        )}

        <div className="mt-8 max-w-2xl">
          {year && (
            <p className="mb-4 prose-serif-sm text-muted">
              {posts.length === 0 ? (
                <>Nothing was written in {year}.</>
              ) : (
                <>
                  {posts.length}{" "}
                  {posts.length === 1 ? "entry" : "entries"} from {year}, newest
                  first.
                </>
              )}
            </p>
          )}
          {photos && !year && years.length > 0 && posts.some((p) => p.media.length > 0) && (
            <p className="mb-4 font-mono text-[0.68rem] text-muted">Choose a year above to download its photos.</p>
          )}
          {year && isHousehold(active.role) && posts.length > 0 && (
            <Link
              href={`/book/${year}`}
              className="mb-4 inline-flex min-h-11 items-center font-mono text-xs text-accent underline underline-offset-4"
            >
              Make {year} into a book to keep →
            </Link>
          )}
          {photos && year && (
            <DownloadYear
              year={year}
              title={(active.journey.babyName?.trim() || "Our journey")}
              items={posts.flatMap((p) => p.media.map((m) => ({ url: m.url, at: p.at, type: m.type === "video" ? ("video" as const) : ("image" as const) })))}
            />
          )}
          {photos ? (
            <PhotoGrid
              posts={posts
                .filter((p) => p.media.length > 0)
                .map((p) => ({ id: p.id, body: p.body, author: p.author, when: p.when, media: p.media }))}
            />
          ) : (
          <Feed
            plain={session.user.voice === "GENERAL"}
            posts={posts}
            onCreate={createPost}
            onEdit={editPost}
            onEditMedia={editPostMedia}
            onDelete={deletePost}
            onComment={addComment}
            onDeleteComment={deleteComment}
            onReact={toggleReaction}
            onReactToComment={toggleCommentReaction}
            onSetAudience={setPostAudience}
            tagOptions={taggable}
            onSetTags={setPostTags}
            onUntagMe={untagMyself}
            onSharePost={sharePost}
            onRevokeShare={revokeShare}
            onHideHello={hideHello}
            onAttributeHello={ours ? attributeHello : undefined}
            circle={
              circle?.map((m) => ({
                id: m.user.id,
                name: m.user.name ?? "Someone",
              })) ?? []
            }
            canKeepToHousehold={seesHouseholdOnly(active.role)}
            composerPlaceholder="Share something with your circle…"
          />
          )}
        </div>
      </main>
    </>
  );
}
