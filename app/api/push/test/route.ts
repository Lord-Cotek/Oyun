import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fcmEnabled, sendNativeToUser } from "@/lib/fcm";
import { pushEnabled, sendPushToUser } from "@/lib/push";
import { allow, HOUR } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Send me a test": one notification to the signed-in person's own phones and
 * browsers, never anybody else's, so they (and we) can see push arrive end to
 * end. Nothing goes in the bell. The answer says, device by device, whether
 * Firebase or the browser's push service took it, using error codes only,
 * never a token.
 */
export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });

  if (!(await allow(`push-test:${userId}`, 10, HOUR))) {
    return NextResponse.json({ ok: false, error: "Too many tests. Try again in an hour." }, { status: 429 });
  }

  const payload = {
    title: "Oyun: test notification",
    body: "If you can see this, notifications reach this device.",
    href: "/settings?s=notifications",
  };
  const [native, web] = await Promise.all([
    sendNativeToUser(userId, payload).catch(() => []),
    sendPushToUser(userId, payload).catch(() => []),
  ]);
  const devices = await prisma.nativePushToken
    .groupBy({ by: ["platform"], where: { userId }, _count: true })
    .catch(() => []);

  return NextResponse.json({
    ok: true,
    nativeReady: fcmEnabled(),
    webReady: pushEnabled(),
    phones: devices.map((d) => ({ platform: d.platform, count: d._count })),
    native,
    web,
  });
}
