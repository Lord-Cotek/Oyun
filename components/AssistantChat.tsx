"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { OyunMark } from "@/components/ui/OyunMark";
import { detectCrisis, moreUrgent, type CrisisKind } from "@/lib/crisis";
import { isGuestRoute } from "@/lib/assistant-routes";

type Msg = { role: "user" | "assistant"; content: string };

type Ctx = {
  authenticated: boolean;
  name?: string | null;
  role?: string | null;
  stageTitle?: string | null;
  /** How Oyun speaks to them — see lib/voice.ts. */
  voice?: string | null;
};

/**
 * Keep the launcher out of the way of the words.
 *
 * It is a fixed circle at the bottom right, so whatever sits there scrolls
 * underneath it — on the Oyun home page it covered the link in "No
 * appointments in the book. Put the next one in →", which is the whole point
 * of an empty state. Reserving a gutter cannot fix that, because the button
 * stays put while the page moves past it.
 *
 * So it gets out of the way while somebody is reading downwards, and comes
 * back the moment they stop or turn back. It never hides while it is open,
 * and never hides at the top of a page, where there is nothing to cover.
 */
function useHideOnScroll(open: boolean) {
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      setHidden(false);
      return;
    }
    function onScroll() {
      const y = window.scrollY;
      const down = y > lastY.current;
      lastY.current = y;
      setHidden(down && y > 120);
      if (idle.current) clearTimeout(idle.current);
      // Reading stopped — hand it back.
      idle.current = setTimeout(() => setHidden(false), 700);
    }
    lastY.current = window.scrollY;
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (idle.current) clearTimeout(idle.current);
    };
  }, [open]);

  return hidden;
}

/**
 * Agbebi, everywhere she belongs and nowhere else.
 *
 * ── Two gates, and only one of them is this file ─────────────────────────
 * She is mounted in the root layout, so she used to float over the guest
 * pages too — a registry link sent to a grandmother, a single shared post,
 * an invitation. Those are pages held by people with no account, and the
 * endpoint behind the button answered anybody who asked. The stop that
 * matters is the session check on /api/agbebi; this one is manners. See
 * lib/assistant-routes.
 *
 * ── And why she still appears when nobody is signed in ───────────────────
 * On the pages that are not guest doors — the page that sells Oyun, the
 * privacy and terms — she opens and says what she is and who she walks
 * with. That is worth more than a button that is not there, and it cannot
 * cost a token: the composer is not rendered until the server has said
 * there is a session behind this browser.
 */
export function AssistantChat() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const hidden = useHideOnScroll(open);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [crisis, setCrisis] = useState<CrisisKind>(null);
  // The conversation is kept (app/api/agbebi/history): read once on opening.
  const [historyRead, setHistoryRead] = useState(false);
  const [afresh, setAfresh] = useState<"idle" | "sure">("idle");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && ctx === null) {
      fetch("/api/agbebi/context")
        .then((r) => r.json())
        .then((c: Ctx) => setCtx(c))
        .catch(() => setCtx({ authenticated: false }));
    }
  }, [open, ctx]);

  useEffect(() => {
    if (!open || historyRead || !ctx?.authenticated) return;
    setHistoryRead(true);
    fetch("/api/agbebi/history", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((d: { messages?: Msg[] }) => {
        // Only into an empty chat: never over something typed meanwhile.
        if (d.messages?.length) setMessages((m) => (m.length ? m : d.messages!));
      })
      .catch(() => {});
  }, [open, historyRead, ctx]);

  /** "Start afresh": this person's kept conversation, gone — after a second tap. */
  const startAfresh = useCallback(async () => {
    if (afresh === "idle") {
      setAfresh("sure");
      setTimeout(() => setAfresh("idle"), 4000);
      return;
    }
    setAfresh("idle");
    const res = await fetch("/api/agbebi/history", { method: "DELETE" }).catch(() => null);
    if (res?.ok) setMessages([]);
  }, [afresh]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, streaming]);

  /** Known to be signed out — not merely "not yet asked". */
  const signedOut = ctx !== null && !ctx.authenticated;

  const general = ctx?.voice === "GENERAL";
  const hello = general ? "Hello" : "Peace to you";
  const greeting = ctx?.name ? `${hello}, ${ctx.name}.` : `${hello}.`;
  const subgreeting = ctx?.stageTitle
    ? ctx.stageTitle
    : "I'm Agbebi. I'll walk with you.";

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || streaming || signedOut) return;

    const detected = detectCrisis(text);
    // A later, milder message must not swap "talk to someone now" for a
    // gentler banner that is still showing — keep the more urgent one.
    if (detected) setCrisis((cur) => (moreUrgent(detected, cur) ? detected : cur));

    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setStreaming(true);
    setMessages((m) => [...m, { role: "assistant", content: "" }]);

    try {
      const res = await fetch("/api/agbebi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        appendToLast(setMessages, err.error ?? "Agbebi is unavailable right now.");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        appendToLast(setMessages, decoder.decode(value, { stream: true }));
      }
    } catch {
      appendToLast(setMessages, "\n\n[Connection lost. Please try again.]");
    } finally {
      setStreaming(false);
    }
  }, [input, streaming, messages, signedOut]);

  // Below every hook, never above one: a guest door gets no companion at all.
  if (isGuestRoute(pathname)) return null;

  return (
    <>
      {/* Floating trigger — the quiet mark, not loud decoration. */}
      <button
        type="button"
        aria-label={open ? "Close Agbebi" : "Open Agbebi"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`fab-bottom fixed right-5 z-40 print:hidden flex h-14 w-14 items-center justify-center rounded-full border border-border bg-surface text-ink shadow-lg transition-all duration-300 hover:border-accent ${
          hidden
            ? "pointer-events-none translate-y-4 opacity-0"
            : "translate-y-0 opacity-100"
        }`}
      >
        <OyunMark size={30} title="Agbebi" className={open ? "opacity-70" : "animate-breathe"} />
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Agbebi, your companion"
          className="fab-panel-bottom fixed right-5 z-40 print:hidden flex h-[min(32rem,70dvh)] w-[min(24rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl animate-fade-up"
        >
          <header className="flex items-center gap-3 border-b border-border px-4 py-3">
            <OyunMark size={26} title="Agbebi" />
            <div className="min-w-0 flex-1">
              <p className="font-serif text-lg leading-tight text-ink">{greeting}</p>
              <p className="truncate font-mono text-xs text-muted">{subgreeting}</p>
            </div>
            {!signedOut && messages.length > 0 && !streaming && (
              <button
                type="button"
                onClick={() => void startAfresh()}
                className="tap shrink-0 font-mono text-[0.6875rem] text-muted underline underline-offset-4 hover:text-ink"
                aria-label={afresh === "sure" ? "Tap again to clear this conversation" : "Start afresh: clear this conversation"}
              >
                {afresh === "sure" ? "Sure?" : "Start afresh"}
              </button>
            )}
          </header>

          {crisis && <CrisisBanner kind={crisis} general={general} onDismiss={() => setCrisis(null)} />}

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {signedOut && <SignedOut />}
            {!signedOut && messages.length === 0 && (
              <div className="space-y-3 pt-2">
                <p className="font-serif text-lg text-ink">{greeting}</p>
                <p className="prose-serif-xs text-muted">
                  {general
                    ? "Ask for a word of encouragement, or just tell me how you are. I'm here for the whole journey — but I'm not a doctor. For anything medical, always turn to your care provider."
                    : "Ask for a prayer, a word of Scripture, or just tell me how you are. I'm here for the whole journey — but I'm not a doctor. For anything medical, always turn to your care provider."}
                </p>
              </div>
            )}
            {messages.map((m, i) => (
              <Bubble key={i} msg={m} streaming={streaming && i === messages.length - 1} />
            ))}
          </div>

          {signedOut ? (
            <div className="border-t border-border p-3">
              <Link
                href="/sign-in"
                className="flex min-h-11 items-center justify-center rounded-lg bg-accent px-3 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep"
              >
                Sign in
              </Link>
              <p className="mt-2 text-center font-mono text-[0.6875rem] text-muted">
                No account yet?{" "}
                <Link href="/sign-up" className="text-accent hover:underline">
                  Start a journey
                </Link>
              </p>
            </div>
          ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="border-t border-border p-3"
          >
            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                placeholder="Speak to Agbebi…"
                className="prose-serif-sm max-h-28 flex-1 resize-none rounded-lg border border-border bg-bg px-3 py-2 text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={streaming || input.trim().length === 0}
                className="rounded-lg bg-accent px-3 py-2 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-40"
              >
                {streaming ? "…" : "Send"}
              </button>
            </div>
          </form>
          )}
        </section>
      )}
    </>
  );
}

/**
 * What she says to somebody who has not signed in.
 *
 * Not an error, and not a wall. Somebody reading the page that sells Oyun
 * has done nothing wrong by opening this; they are owed a straight answer
 * about who Agbebi is for, and a door.
 */
function SignedOut() {
  return (
    <div className="space-y-3 pt-2">
      <p className="font-serif text-lg text-ink">Hello.</p>
      <p className="prose-serif-xs text-muted">
        I'm Agbebi. I walk with families inside Oyun — with a
        word for whatever week you are in. Sign in and I'll know where you are
        in the journey, and we can talk properly.
      </p>
      <p className="prose-serif-xs text-muted">
        I'm not a doctor. For anything medical, always turn to your midwife or
        care provider.
      </p>
    </div>
  );
}

function Bubble({ msg, streaming }: { msg: Msg; streaming: boolean }) {
  const isUser = msg.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent/15 px-3.5 py-2 prose-serif-sm text-ink">
          {msg.content}
        </div>
      </div>
    );
  }

  const empty = msg.content.trim().length === 0;
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] rounded-2xl rounded-bl-md bg-accent2/[0.08] px-4 py-2.5 text-[0.92rem] leading-relaxed text-ink">
        {empty && streaming ? <TypingDots /> : <AgbebiText text={msg.content} />}
      </div>
    </div>
  );
}

/** Renders Agbebi's words warmly: soft paragraphs, tidy bullets, gentle bold —
 *  and quietly cleans up any stray markdown so it never reads as "AI output". */
function AgbebiText({ text }: { text: string }) {
  const blocks = text
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <div className="space-y-2.5">
      {blocks.map((block, i) => {
        const lines = block.split("\n").map((l) => l.trim());
        const isList = lines.every((l) => /^([-*•]|\d+[.)])\s+/.test(l));
        if (isList && lines.length > 1) {
          return (
            <ul key={i} className="space-y-1">
              {lines.map((l, j) => (
                <li key={j} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span>{renderInline(l.replace(/^([-*•]|\d+[.)])\s+/, ""))}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {block.split("\n").map((l, j) => (
              <span key={j}>
                {renderInline(l.replace(/^([-*•]|\d+[.)])\s+/, "• "))}
                {j < block.split("\n").length - 1 && <br />}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** Turns **bold** into real bold and drops stray emphasis markers. */
function renderInline(s: string) {
  const parts = s.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-medium text-ink">
        {p}
      </strong>
    ) : (
      <span key={i}>{p.replace(/\*/g, "")}</span>
    ),
  );
}

function TypingDots() {
  return (
    <span className="flex items-center gap-1 py-1" aria-label="Agbebi is writing">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent2 motion-reduce:animate-none"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
    </span>
  );
}

/**
 * What the banner says for each tripwire in lib/crisis.ts.
 *
 * The words never promise secrecy — Oyun cannot know who else reads this
 * phone, and a helpline's own rules are theirs to explain. They point to a
 * person now, the local emergency number (we do not know which country she
 * is in, so we do not name one), and /health/when-to-call.
 */
function bannerWords(kind: Exclude<CrisisKind, null>, general: boolean) {
  switch (kind) {
    case "selfharm":
      return {
        eyebrow: "Please talk to someone now",
        body: "What you've written matters, and you matter. Please tell someone you trust right now — a partner, a friend, family — and call your doctor, midwife or a crisis line today. If you might act on these thoughts, or are not safe, call your local emergency number now.",
        tail: general
          ? "I'm here with you, but you need a person beside you."
          : "I'm here to pray with you, but you need a person beside you.",
      };
    case "harmbaby":
      return {
        eyebrow: "Please talk to someone now",
        body: "Thank you for saying it — that takes courage, and having these thoughts does not make you a bad parent. If you feel you might act on them, put the baby down somewhere safe, like the cot, step away, and call your local emergency number. Then tell someone you trust and your doctor, midwife or health visitor today.",
        tail: "You do not have to carry this on your own.",
      };
    case "infant":
      return {
        eyebrow: "Get help for your baby now",
        body: "If your baby is not breathing, is blue or grey, is fitting, is floppy or won't wake, call your local emergency number now — don't wait for a reply here. A newborn with a fever, or a baby who is choking, needs help straight away too.",
        tail: "I can't take the place of the people who can see your baby.",
      };
    case "lowmood":
      return {
        eyebrow: "You are not alone",
        body: "What you're feeling is real and common, especially after a birth, and it can get better with help. Please tell someone you trust today, and speak to your midwife, health visitor or doctor this week. If you ever feel you might harm yourself or the baby, call your local emergency number.",
        tail: general
          ? "I'm here with you, but please don't carry this alone."
          : "I'm here to pray with you, but please don't carry this alone.",
      };
    case "loss":
      return {
        eyebrow: "You are not alone",
        body: general
          ? "I am so sorry. Please reach out to your doctor or midwife, and lean on the people who love you."
          : "I am so sorry. God is near to the brokenhearted (Psalm 34:18). Please reach out to your doctor or midwife, and lean on your church family.",
        tail: general
          ? "I can sit with you, but you should not carry this alone."
          : "I can sit with you and pray, but you should not carry this alone.",
      };
    default:
      return {
        eyebrow: "Please reach for care",
        body: "What you're describing may need care right away. Please contact your doctor, midwife, or emergency services now — don't wait.",
        tail: general
          ? "I'm here with you, but I can't take the place of your care provider."
          : "I'm here to pray with you, but I can't take the place of your care provider.",
      };
  }
}

function CrisisBanner({
  kind,
  onDismiss,
  general = false,
}: {
  kind: CrisisKind;
  onDismiss: () => void;
  /** Without religious content — see lib/voice.ts. */
  general?: boolean;
}) {
  if (!kind) return null;
  const words = bannerWords(kind, general);
  // The loss banner is about grief, not a sign to watch for.
  const showSigns = kind !== "loss";
  return (
    <div role="alert" className="border-b border-accent2/40 bg-accent2/10 px-4 py-3">
      <p className="eyebrow mb-1 text-accent2">{words.eyebrow}</p>
      <p className="font-mono text-xs leading-relaxed text-ink">
        {words.body} {words.tail}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {showSigns && (
          <Link
            href="/health/when-to-call"
            className="tap font-mono text-xs text-ink underline underline-offset-2"
          >
            When to call &rarr;
          </Link>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="tap font-mono text-xs text-muted underline underline-offset-2 hover:text-ink"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

function appendToLast(
  setMessages: React.Dispatch<React.SetStateAction<Msg[]>>,
  chunk: string,
) {
  setMessages((m) => {
    const copy = [...m];
    const last = copy[copy.length - 1];
    if (last && last.role === "assistant") {
      copy[copy.length - 1] = { ...last, content: last.content + chunk };
    }
    return copy;
  });
}
