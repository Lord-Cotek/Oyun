"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  lookUpClinician,
  shareWithClinician,
  changeSharing,
  stopSharing,
  setPostForDoctor,
  inviteClinicianByEmail,
  resendClinicianInvite,
  cancelClinicianInvite,
} from "@/app/health/doctor/actions";
import { ConfirmButton } from "@/components/ui/Confirm";

const btn = "inline-flex min-h-11 items-center rounded-lg px-4 font-mono text-xs font-medium disabled:opacity-50";
const box = "mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]";

/** What is shared and what is not — the same list she agrees to, and keeps seeing. */
export function WhatIsShared({ photos, reports, appointments }: { photos: boolean; reports: boolean; appointments: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <p className="eyebrow mb-2 text-positive">Your doctor sees</p>
        <ul className="space-y-1.5 prose-serif-xs text-ink">
          <li>Your daily health log — readings, symptoms and notes</li>
          {photos && <li>Photographs you attached to your daily log</li>}
          <li>Medicines, and the doses you marked taken</li>
          <li>Tests and vaccines, newest first, with their results</li>
          {reports && <li>Your test reports — the PDFs, blood results and scan reports on your tests, whoever added them</li>}
          <li>Your stage and due date</li>
          {appointments && <li>Appointments and scans, with what came of them</li>}
          <li>Only the Life posts you choose, one by one, with their photos and videos</li>
        </ul>
      </div>
      <div>
        <p className="eyebrow mb-2 text-muted">Never</p>
        <ul className="space-y-1.5 prose-serif-xs text-muted">
          <li>Your other Life posts and photos</li>
          <li>Letters, your journal and your moods</li>
          <li>Your circle and anything they write</li>
          <li>Requests for prayer or support</li>
          {!appointments && <li>Appointments and scans</li>}
          {!photos && <li>Photographs on your daily log</li>}
          {!reports && <li>Your test reports (the results you wrote are still shown)</li>}
        </ul>
      </div>
    </div>
  );
}

/** Enter a code, see who it is and what they will see, then agree. */
export function ShareWithDoctor({ initialCode = "" }: { initialCode?: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [found, setFound] = useState<{ code: string; line: string; displayName: string } | null>(null);
  const [photos, setPhotos] = useState(true);
  const [reports, setReports] = useState(true);
  const [appointments, setAppointments] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <p className="rounded-lg border border-positive/40 bg-positive/[0.06] p-4 prose-serif-sm text-ink" role="status">
        Shared with {done}. You can change what they see, or stop, at any time on this page.
      </p>
    );
  }

  return (
    <div>
      {!found ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await lookUpClinician(code);
              if (r.ok) setFound({ code: r.code, line: r.line, displayName: r.displayName });
              else setError(r.error);
            });
          }}
        >
          <label className="block min-w-0 flex-1">
            <span className="eyebrow mb-2 block text-muted">Your doctor&rsquo;s clinic code</span>
            <input
              id="clinic-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="K7Q-3PM"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={12}
              className="w-full rounded-lg border border-border bg-bg px-4 py-3 font-mono text-lg uppercase tracking-[0.12em] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </label>
          <button type="submit" disabled={pending || !code.trim()} className={`${btn} bg-accent text-on-accent hover:bg-accent-deep`}>
            {pending ? "Looking…" : "Find"}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-accent/40 bg-accent/[0.06] p-4">
            <p className="eyebrow text-accent">Share with</p>
            <p className="mt-1 font-serif text-xl text-ink">{found.line}</p>
            <button type="button" onClick={() => { setFound(null); setAgreed(false); }} className="mt-1 font-mono text-[0.7rem] text-muted underline underline-offset-2">
              Not who you expected? Enter the code again
            </button>
          </div>
          <div className="space-y-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={appointments} onChange={(e) => setAppointments(e.target.checked)} className={box} />
              <span className="prose-serif-xs text-ink">Include appointments and scans</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={reports} onChange={(e) => setReports(e.target.checked)} className={box} />
              <span className="prose-serif-xs text-ink">Include my test reports — the PDFs, blood results and scan reports on my tests</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className={box} />
              <span className="prose-serif-xs text-ink">Include photographs on my daily log (a home test strip, a reading)</span>
            </label>
          </div>
          <WhatIsShared photos={photos} reports={reports} appointments={appointments} />
          <label className="flex items-start gap-2 rounded-lg border border-border p-3">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className={box} />
            <span className="prose-serif-xs text-ink">
              I want {found.displayName} to see the records above. I understand Oyun does not watch my readings or alert
              them — for anything urgent I contact my maternity unit or emergency services myself. I can stop sharing at
              any time.
            </span>
          </label>
          <button
            type="button"
            disabled={pending || !agreed}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await shareWithClinician({ code: found.code, withPhotos: photos, withTestReports: reports, withAppointments: appointments, agreed });
                if (!r.ok) setError(r.error ?? "That didn’t work.");
                else {
                  setDone(found.displayName);
                  router.refresh();
                }
              })
            }
            className={`${btn} w-full justify-center bg-accent text-on-accent hover:bg-accent-deep`}
          >
            {pending ? "Sharing…" : `Share with ${found.displayName}`}
          </button>
        </div>
      )}
      {error && <p className="mt-2 font-mono text-xs text-negative" role="alert">{error}</p>}
    </div>
  );
}

/** One doctor she shares with: what they see, change it, or stop. */
export function SharedDoctor({
  linkId,
  line,
  displayName,
  since,
  photos: initialPhotos,
  reports: initialReports,
  appointments: initialAppointments,
  views,
}: {
  linkId: string;
  line: string;
  displayName: string;
  since: string;
  photos: boolean;
  reports: boolean;
  appointments: boolean;
  views: string[];
}) {
  const router = useRouter();
  const [photos, setPhotos] = useState(initialPhotos);
  const [reports, setReports] = useState(initialReports);
  const [appointments, setAppointments] = useState(initialAppointments);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = photos !== initialPhotos || reports !== initialReports || appointments !== initialAppointments;
  return (
    <div className="rounded-2xl border border-border bg-surface p-6">
      <p className="font-serif text-xl text-ink">{line}</p>
      <p className="mt-0.5 font-mono text-xs text-muted">Sharing since {since}</p>
      <div className="mt-4">
        <WhatIsShared photos={photos} reports={reports} appointments={appointments} />
      </div>
      <div className="mt-4 space-y-2 border-t border-border pt-4">
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={appointments} onChange={(e) => setAppointments(e.target.checked)} className={box} />
          <span className="prose-serif-xs text-ink">Appointments and scans</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={reports} onChange={(e) => setReports(e.target.checked)} className={box} data-testid="share-test-reports" />
          <span className="prose-serif-xs text-ink">Test reports — the PDFs, blood results and scan reports on your tests</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className={box} data-testid="share-log-photos" />
          <span className="prose-serif-xs text-ink">Photographs on your daily log</span>
        </label>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={!dirty || pending}
            onClick={() =>
              start(async () => {
                const r = await changeSharing(linkId, { withPhotos: photos, withTestReports: reports, withAppointments: appointments });
                setSaved(r.ok ? "Saved." : (r.error ?? "That didn’t save."));
                router.refresh();
              })
            }
            className={`${btn} border border-border text-ink hover:border-accent`}
          >
            {pending ? "Saving…" : "Save"}
          </button>
          {saved && <span className="font-mono text-xs text-positive" role="status">{saved}</span>}
          <div className="ml-auto">
            <ConfirmButton
              describe={`sharing with ${displayName}`}
              word="Stop sharing"
              sure="Stop — sure?"
              press="none"
              onConfirm={async () => {
                const r = await stopSharing(linkId);
                router.refresh();
                return r;
              }}
              className="font-mono text-xs text-negative underline-offset-2 hover:underline"
            />
          </div>
        </div>
      </div>
      <div className="mt-4 border-t border-border pt-4">
        <p className="eyebrow mb-2 text-muted">When they opened your records</p>
        {views.length ? (
          <ul className="space-y-1 font-mono text-xs text-ink">
            {views.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        ) : (
          <p className="prose-serif-xs text-muted">Not yet.</p>
        )}
      </div>
    </div>
  );
}

/** One of her Life posts, with a switch to show it to her doctor. */
export function PostForDoctor({ postId, on }: { postId: string; on: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={value}
      onClick={() =>
        start(async () => {
          const r = await setPostForDoctor(postId, !value);
          if (r.ok) {
            setValue(!value);
            router.refresh();
          }
        })
      }
      className={`${btn} shrink-0 ${value ? "border border-positive/50 bg-positive/10 text-positive" : "border border-border text-ink hover:border-accent"}`}
    >
      {value ? "Shared · take back" : "Share with doctor"}
    </button>
  );
}


const field =
  "w-full rounded-lg border border-border bg-bg px-4 py-3 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";

/**
 * Invite her doctor by email — see lib/clinician-invite.ts. The same list
 * and the same agreement as sharing by code; the difference is only that
 * Oyun writes to the doctor, and sharing begins when they accept.
 */
export function InviteDoctorByEmail() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState(true);
  const [reports, setReports] = useState(true);
  const [appointments, setAppointments] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ to: string; warning?: string } | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <div className="rounded-lg border border-positive/40 bg-positive/[0.06] p-4" role="status">
        <p className="prose-serif-sm text-ink">
          {done.warning ?? `Invitation sent to ${done.to}. As soon as they accept, they can see your records — and you’ll be told.`}
        </p>
        <button
          type="button"
          onClick={() => {
            setDone(null);
            setEmail("");
            setName("");
            setNote("");
            setAgreed(false);
          }}
          className="mt-2 font-mono text-[0.7rem] text-muted underline underline-offset-2"
        >
          Invite another doctor
        </button>
      </div>
    );
  }
  const who = name.trim() || "my doctor";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await inviteClinicianByEmail({ email, doctorName: name, note, withPhotos: photos, withTestReports: reports, withAppointments: appointments, agreed });
          if (!r.ok) setError(r.error ?? "That didn’t work.");
          else {
            setDone({ to: r.sentTo ?? email, warning: r.warning });
            router.refresh();
          }
        })
      }}
    >
      <label className="block">
        <span className="eyebrow mb-2 block text-muted">Your doctor&rsquo;s email</span>
        <input id="doctor-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="doctor@clinic.org" autoComplete="off" className={field} />
      </label>
      <label className="block">
        <span className="eyebrow mb-2 block text-muted">Their name (optional)</span>
        <input id="doctor-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Dr Adaeze Okafor" className={field} />
      </label>
      <label className="block">
        <span className="eyebrow mb-2 block text-muted">A note to them (optional)</span>
        <textarea id="doctor-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={2} placeholder="I’m your patient at the Tuesday clinic — here are my home readings." className={`${field} resize-y`} />
      </label>
      <div className="space-y-2">
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={appointments} onChange={(e) => setAppointments(e.target.checked)} className={box} />
          <span className="prose-serif-xs text-ink">Include appointments and scans</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={reports} onChange={(e) => setReports(e.target.checked)} className={box} />
          <span className="prose-serif-xs text-ink">Include my test reports — the PDFs, blood results and scan reports on my tests</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className={box} />
          <span className="prose-serif-xs text-ink">Include photographs on my daily log (a home test strip, a reading)</span>
        </label>
      </div>
      <WhatIsShared photos={photos} reports={reports} appointments={appointments} />
      <label className="flex items-start gap-2 rounded-lg border border-border p-3">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className={box} />
        <span className="prose-serif-xs text-ink">
          I want {who} to see the records above once they accept. Only the address I typed can accept. I understand Oyun
          does not watch my readings or alert them — for anything urgent I contact my maternity unit or emergency
          services myself. I can cancel the invitation or stop sharing at any time.
        </span>
      </label>
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <button type="submit" disabled={pending || !agreed || !email.trim()} className={`${btn} w-full justify-center bg-accent text-on-accent hover:bg-accent-deep`}>
        {pending ? "Sending…" : "Send invitation"}
      </button>
    </form>
  );
}

/** The two ways to share, one at a time: write to them, or type their code. */
export function ShareChooser({ initialCode = "" }: { initialCode?: string }) {
  const [mode, setMode] = useState<"email" | "code">(initialCode ? "code" : "email");
  const tab = (m: "email" | "code", text: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      aria-pressed={mode === m}
      className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 font-mono text-xs transition-colors ${
        mode === m ? "bg-ink text-bg" : "border border-border text-ink hover:border-accent"
      }`}
    >
      {text}
    </button>
  );
  return (
    <div>
      <div className="mb-5 flex gap-2" role="group" aria-label="How to share">
        {tab("email", "Invite by email")}
        {tab("code", "I have their clinic code")}
      </div>
      {mode === "email" ? (
        <>
          <p className="mb-4 prose-serif-xs text-muted">
            Oyun emails your doctor or midwife an invitation. They create a free account (or sign in) and can see your
            records straight away — no code needed. If they already use Oyun with that address, it also appears in
            their app.
          </p>
          <InviteDoctorByEmail />
        </>
      ) : (
        <>
          <p className="mb-4 prose-serif-xs text-muted">
            If your doctor already uses Oyun, ask for their clinic code. You&rsquo;ll see their name and exactly what
            they will see before anything is shared.
          </p>
          <ShareWithDoctor initialCode={initialCode} />
        </>
      )}
    </div>
  );
}

/** An invitation still waiting for her doctor: send it again, or take it back. */
export function PendingInvite({
  inviteId,
  email,
  doctorName,
  sent,
  until,
  expired,
  canManage,
}: {
  inviteId: string;
  email: string;
  doctorName: string | null;
  sent: string;
  until: string;
  expired: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="rounded-2xl border border-dashed border-border bg-surface p-5">
      <p className="font-serif text-lg text-ink">{doctorName?.trim() || email}</p>
      <p className="mt-0.5 font-mono text-xs text-muted">
        {doctorName?.trim() ? `${email} · ` : ""}
        {expired ? `Sent ${sent} · expired — not accepted` : `Sent ${sent} · waiting for them to accept · open until ${until}`}
      </p>
      <p className="mt-2 prose-serif-xs text-muted">Nothing is shared until they accept.</p>
      {canManage && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await resendClinicianInvite(inviteId);
                setSaid(r.ok ? { ok: !r.warning, text: r.warning ?? "Sent again — the earlier link no longer works." } : { ok: false, text: r.error ?? "That didn’t work." });
                router.refresh();
              })
            }
            className={`${btn} border border-border text-ink hover:border-accent`}
          >
            {pending ? "Sending…" : "Send again"}
          </button>
          <ConfirmButton
            describe={`the invitation to ${email}`}
            word="Cancel invitation"
            sure="Cancel — sure?"
            press="none"
            onConfirm={async () => {
              const r = await cancelClinicianInvite(inviteId);
              router.refresh();
              return r;
            }}
            className="font-mono text-xs text-negative underline-offset-2 hover:underline"
          />
          {said && <span className={`font-mono text-xs ${said.ok ? "text-positive" : "text-negative"}`} role="status">{said.text}</span>}
        </div>
      )}
    </div>
  );
}
