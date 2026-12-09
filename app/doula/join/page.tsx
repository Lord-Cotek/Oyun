import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf, doulaVoiceNote } from "@/lib/doula";
import { BecomeDoulaForm, DoulaJoinForm } from "@/components/doula/DoulaForms";

export const metadata: Metadata = { title: "Create a doula account" };

/**
 * Setting up as a doula. Somebody already in Oyun — a mother, a partner, a
 * friend in a circle — adds a doula account to the one they have, and is told
 * how Oyun will speak to her there (her choice carries over). Somebody new
 * creates an account and chooses for herself.
 */
export default async function DoulaJoin() {
  const session = await auth();
  if (session?.user?.id && (await doulaOf(session.user.id))) redirect("/doula");
  const me = session?.user?.id
    ? await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, voice: true } })
    : null;
  return (
    <main className="mx-auto max-w-lg px-6 py-12">
      <div className="rounded-2xl border border-border bg-surface p-8">
        <p className="eyebrow text-accent">For doulas</p>
        <h1 className="mt-2 font-serif text-3xl leading-snug text-ink">
          {me ? "Set up your doula account." : "Create your doula account."}
        </h1>
        <p className="mt-3 prose-serif-sm text-muted">
          Invite the families you support, send them lessons, videos and classes, and see what each mother chooses to
          share with you — her birth preferences, appointments and more. You get a short code to give families too.
        </p>
        {me ? <BecomeDoulaForm name={me.name ?? ""} voiceNote={doulaVoiceNote(me.voice, false)} /> : <DoulaJoinForm />}
        {!me && (
          <p className="mt-4 text-center prose-serif-xs text-muted">
            Already use Oyun?{" "}
            <Link href="/sign-in?callbackUrl=/doula/join" className="text-accent underline underline-offset-4">
              Sign in first
            </Link>{" "}
            and add a doula account to the one you have.
          </p>
        )}
      </div>
      <p className="mt-4 text-center prose-serif-xs text-muted">
        <Link href="/doulas" className="underline underline-offset-4">
          How Oyun works for doulas
        </Link>
      </p>
    </main>
  );
}
