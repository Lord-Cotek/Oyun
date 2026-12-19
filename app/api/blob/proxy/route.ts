import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

/**
 * Same-origin proxy for Vercel Blob images, used only so the family-tree
 * poster can embed profile photos as data URLs without tainting the export
 * canvas. Restricted to the Blob host, and to signed-in users.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const target = new URL(req.url).searchParams.get("url");
  if (!target) return new NextResponse("Missing url", { status: 400 });

  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return new NextResponse("Bad url", { status: 400 });
  }
  if (u.protocol !== "https:" || !ownBlobHost(u.hostname)) {
    return new NextResponse("Forbidden host", { status: 403 });
  }

  // Never from Next's fetch cache: a photo deleted a minute ago must stop
  // being served, not linger in a cache keyed on its address.
  const res = await fetch(u.toString(), { cache: "no-store" });
  if (!res.ok) return new NextResponse("Upstream error", { status: 502 });

  const buf = await res.arrayBuffer();
  return new NextResponse(buf, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "private, max-age=3600",
    },
  });
}

/**
 * Only this app's own blob store — not every Vercel customer's.
 *
 * Any *.blob.vercel-storage.com used to pass, which made this a way to fetch
 * anybody's public blob through our server. The store's host is
 * `<storeId>.public.blob.vercel-storage.com`, and the store id is the fourth
 * part of BLOB_READ_WRITE_TOKEN (`vercel_blob_rw_<storeId>_<secret>`), so the
 * app already knows it. BLOB_STORE_HOST overrides that if it is ever set. Only
 * when neither is known (a local checkout) does the old, wider rule stand.
 */
function ownBlobHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const pinned = process.env.BLOB_STORE_HOST?.trim().toLowerCase();
  if (pinned) return host === pinned;
  const storeId = process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3]?.toLowerCase();
  if (storeId) return host === `${storeId}.public.blob.vercel-storage.com`;
  return host.endsWith(".blob.vercel-storage.com");
}
