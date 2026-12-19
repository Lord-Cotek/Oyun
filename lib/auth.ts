import { type NextAuthOptions, getServerSession } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { redeemSignInCode } from "@/lib/sign-in-code";
import { MINUTE, allowAll, callerIp } from "@/lib/rate-limit";

/** NextAuth hands credentials a plain header object; the limiter wants .get(). */
function headerGetter(h: unknown): { get(name: string): string | null } {
  const rec = (h ?? {}) as Record<string, string | string[] | undefined>;
  return {
    get: (name) => {
      const v = rec[name] ?? rec[name.toLowerCase()];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
  };
}

/**
 * How long somebody stays signed in without having to think about it.
 *
 * ── Why a year, and not the default thirty days ──────────────────────────
 * This is a family's own diary on their own phone, not a bank. Nobody opens
 * it every week: a father checks in around a scan, a grandmother at a
 * birthday, somebody comes back in March to read what was written in
 * January. Thirty days of quiet is an ordinary gap here, and being asked for
 * a password because of it is the app forgetting you, not protecting you.
 *
 * It rolls: every visit pushes the year out again, so an account that is
 * used at all is never signed out by time. Signing out is a thing a person
 * does on purpose, from the menu.
 */
const A_YEAR = 365 * 24 * 60 * 60;

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: A_YEAR,
    // Re-sign at most daily. The cookie's expiry moves out with it, which is
    // what makes the year rolling rather than fixed from the first sign-in.
    updateAge: 24 * 60 * 60,
  },
  jwt: { maxAge: A_YEAR },
  pages: {
    signIn: "/sign-in",
  },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password ?? "";
        if (!email || !password) return null;
        // Ten tries an address and thirty a device in fifteen minutes — far
        // past anybody mistyping, well short of anybody guessing.
        const ip = callerIp(headerGetter(req?.headers));
        if (
          !(await allowAll([
            [`signin:email:${email}`, 10, 15 * MINUTE],
            [`signin:ip:${ip}`, 30, 15 * MINUTE],
          ]))
        ) {
          return null;
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.passwordHash) return null;
        // A suspended account is refused here and, for anybody already
        // signed in, in the session callback below.
        if (user.suspendedAt) return null;

        const ok = await verifyPassword(password, user.passwordHash);
        if (!ok) return null;

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
    // ── Or a code sent by email ──────────────────────────────────────────
    // Optional, for the people who have forgotten a password they rarely
    // use. The password above stays the ordinary way in. See
    // lib/sign-in-code.ts.
    CredentialsProvider({
      id: "email-code",
      name: "Email code",
      credentials: {
        email: { label: "Email", type: "email" },
        code: { label: "Code", type: "text" },
      },
      async authorize(credentials, req) {
        const email = credentials?.email?.trim().toLowerCase();
        const code = credentials?.code ?? "";
        if (!email || !code) return null;
        const ip = callerIp(headerGetter(req?.headers));
        if (!(await allowAll([[`code-use:ip:${ip}`, 30, 15 * MINUTE]]))) return null;
        const user = await redeemSignInCode(email, code);
        return user ? { id: user.id, email: user.email, name: user.name } : null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        // ── Which "generation" of sign-ins this token belongs to ──────────
        // A password reset bumps User.sessionVersion, and the session
        // callback below turns away any token from an older generation — so
        // a reset signs out every other phone, which is the point of
        // resetting a password you think somebody else knows. Read once, at
        // sign-in; never on the hot path. Fails to 0, which every account
        // that has never reset is anyway.
        const row = await prisma.user
          .findUnique({ where: { id: user.id }, select: { sessionVersion: true } })
          .catch(() => null);
        token.sv = row?.sessionVersion ?? 0;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        // ── Why a query on every session read ─────────────────────────────
        // The session is a JWT, so a suspended account would otherwise stay
        // signed in until the token expired — which can be days, and the
        // reason to suspend an account is almost always something happening
        // now. One lookup by primary key is cheap beside the several queries
        // every page already makes, and correctness here is worth more than
        // the microseconds.
        //
        // Leaving the id off is deliberate: every guard in the app asks for
        // session?.user?.id, so a suspended account lands wherever a signed
        // out one would, with no new code path to get wrong.
        // ── And why it must FAIL OPEN ─────────────────────────────────────
        // If this lookup throws, the account has told us nothing about
        // itself — the database is simply not answering. Treating silence as
        // "suspended" signs out every family in the app for as long as the
        // blip lasts, and what they see is the sign-in page, and signing in
        // fails too because that needs the database as well. The app does
        // not look poorly; it looks like it threw them out and locked the
        // door. Some would reset a password they never needed to change.
        //
        // Measured, not assumed: before this, stopping the database bounced
        // a signed-in user straight to /sign-in.
        //
        // So a throw keeps the session. The cost of being wrong that way is
        // that a suspended person keeps reading for another few seconds
        // until the database answers again; the cost of the other way is
        // everybody losing their place. A row that comes back NULL is a
        // different thing — that account is genuinely gone — and still ends
        // the session.
        let live: {
          suspendedAt: Date | null;
          voice: "FAITH" | "GENERAL";
          lastSeenAt: Date | null;
          sessionVersion: number | null;
        } | null = null;
        try {
          live = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: { suspendedAt: true, voice: true, lastSeenAt: true, sessionVersion: true },
          });
        } catch (err) {
          console.error("[auth] could not check the account; keeping the session", err);
          session.user.id = token.id as string;
          return session;
        }
        // A token minted before the last password reset is from an older
        // generation (see the jwt callback): treated exactly like a
        // suspension, in the same single read. Tokens from before this check
        // existed carry no version and count as 0.
        const stale = ((token.sv as number | undefined) ?? 0) < (live?.sessionVersion ?? 0);
        if (!live || live.suspendedAt || stale) {
          // Removed rather than blanked: NextAuth types `user` as always
          // present, and a user object with an empty id is a thing a future
          // guard could mistake for somebody.
          delete (session as { user?: unknown }).user;
          return session;
        }
        session.user.id = token.id as string;
        // How Oyun speaks to them — read fresh with the suspension check, so
        // a change in Settings shows on the very next page. See lib/voice.ts.
        session.user.voice = live.voice;
        // When they were last here, for the super admins' list of accounts.
        // At most once every fifteen minutes, so a busy page costs one write
        // a quarter-hour rather than one a click; never allowed to fail the
        // session it rides on.
        if (!live.lastSeenAt || Date.now() - live.lastSeenAt.getTime() > SEEN_EVERY) {
          await prisma.user
            .update({ where: { id: token.id as string }, data: { lastSeenAt: new Date() } })
            .catch(() => {});
        }
      }
      return session;
    },
  },
};

const SEEN_EVERY = 15 * 60_000;

/** Convenience wrapper — the canonical way to read the session server-side. */
export function auth() {
  return getServerSession(authOptions);
}
