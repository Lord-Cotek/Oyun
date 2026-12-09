import { NextResponse, type NextRequest } from "next/server";

/**
 * Somebody who is already signed in should not be shown the front door.
 *
 * ── The thing this fixes ─────────────────────────────────────────────────
 * The app added to an iPhone's home screen opens on the marketing page, and
 * a mother who uses this every day has to scroll past "what Oyun is" and tap
 * "I already have an account" to reach her own journey. Every single time.
 *
 * The manifest's start_url has said /journey for a long time, which is
 * right — but iOS pins the start URL when the app is ADDED to the home
 * screen and never reads the manifest again. Everybody who installed it
 * before is stuck on whatever page they installed from, for ever, and no
 * change to the manifest reaches them. So the fix has to be at the door
 * itself rather than in the manifest.
 *
 * ── Why middleware, and not a redirect inside the page ───────────────────
 * Because "/" is a static marketing page with its own metadata and canonical
 * URL, and calling auth() in it would make it dynamic for everybody —
 * rendering it per request, for every stranger and every crawler, to answer
 * a question only signed-in people ask.
 *
 * Here, the only requests that cost anything are the ones carrying a session
 * cookie. A crawler has none, a first-time visitor has none, and both are
 * served the same static page as before.
 *
 * ── Why the cookie is only looked AT, never opened ───────────────────────
 * This decides where to send somebody, not what they may see. Every page it
 * can send them to checks the session properly for itself, so the worst a
 * forged or stale cookie earns is a redirect to /journey, which bounces
 * straight to /sign-in. That means no secret, no token verification and no
 * database on this path — which matters, because this runs before every
 * request for the front page.
 */

/**
 * NextAuth's session cookie, under any of its names: plain over http in
 * development, `__Secure-` prefixed over https, and `.0`/`.1` suffixed when
 * the token is long enough to be split across several cookies.
 */
const SESSION_COOKIE = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/;

/** Where a signed-in person actually wants to be. */
const HOME = "/journey";

/**
 * How somebody signed in gets to the front page anyway — to read it, or to
 * copy the address for a friend. Without this there would be no way back to
 * it at all once you have an account, which is a small trap to set.
 */
const STAY = "stay";

/**
 * The rooms that show a loading screen while they are fetched (each has a
 * loading.tsx). For somebody signed out, the page's own redirect to sign-in
 * would arrive in the middle of that stream, which works but makes React log
 * an error on every such visit — on /journey, that is everybody whose
 * session ran out and who opens the app from the home screen. So somebody
 * with no session cookie at all is sent to sign-in here, before the stream
 * begins. Each page still checks the session properly for itself: this only
 * decides where to send somebody, never what they may see.
 */
const SIGNED_IN_ROOMS = [
  "/appointments",
  "/care",
  "/child",
  "/circle",
  "/firsts",
  "/help",
  "/journal",
  "/journey",
  "/letters",
  "/life",
  "/prayer",
  "/registry",
  "/search",
  "/settings",
  "/shared",
  "/worship",
];

export function middleware(req: NextRequest) {
  const signedIn = req.cookies
    .getAll()
    .some((c) => SESSION_COOKIE.test(c.name) && c.value.length > 0);

  const path = req.nextUrl.pathname;
  if (path !== "/") {
    const room = SIGNED_IN_ROOMS.some((r) => path === r || path.startsWith(`${r}/`));
    // Only a plain visit to one of the rooms; a form post, a file such as
    // the registry's QR code, or anything else goes on untouched.
    if (!room || path === "/registry/qr" || signedIn || (req.method !== "GET" && req.method !== "HEAD")) return NextResponse.next();
    const to = req.nextUrl.clone();
    to.pathname = "/sign-in";
    to.search = "";
    to.searchParams.set("callbackUrl", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(to);
  }

  if (req.nextUrl.searchParams.has(STAY)) return NextResponse.next();
  if (!signedIn) return NextResponse.next();

  const to = req.nextUrl.clone();
  to.pathname = HOME;
  to.search = "";
  return NextResponse.redirect(to);
}

/**
 * The front page, and the signed-in rooms above (with what is under them).
 *
 * Deliberately narrow: this runs before a request is served, so every path
 * added here is a cost paid on every visit to it — here, a look at the
 * cookie names and nothing more. Next needs the list written out literally.
 */
export const config = {
  matcher: [
    "/",
    "/appointments/:path*",
    "/care/:path*",
    "/child/:path*",
    "/circle/:path*",
    "/firsts/:path*",
    "/help/:path*",
    "/journal/:path*",
    "/journey/:path*",
    "/letters/:path*",
    "/life/:path*",
    "/prayer/:path*",
    "/registry",
    "/search/:path*",
    "/settings/:path*",
    "/shared/:path*",
    "/worship/:path*",
  ],
};
