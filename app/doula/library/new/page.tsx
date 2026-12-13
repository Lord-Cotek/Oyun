import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { doulaOf } from "@/lib/doula";
import { LessonEditor } from "@/components/doula/LessonEditor";

export const metadata: Metadata = { title: "New lesson" };
export const dynamic = "force-dynamic";

export default async function NewLesson() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/library/new");
  if (!(await doulaOf(session.user.id))) redirect("/doula/join");
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <Link href="/doula/library" className="tap font-mono text-xs text-muted hover:text-ink">
        ← Your library
      </Link>
      <h1 className="mt-3 font-serif text-3xl text-ink">New lesson</h1>
      <div className="mt-6">
        <LessonEditor />
      </div>
    </main>
  );
}
