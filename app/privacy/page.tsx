import type { Metadata } from "next";
import { LegalShell, LegalSection } from "@/components/LegalShell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Oyun handles your information.",
};

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated="18 December 2026">
      <p className="prose-serif-sm text-muted">
        Oyun (&ldquo;Oyun&rdquo;, the &ldquo;app&rdquo;) is owned and operated by{" "}
        <span className="text-ink">cotek app FZ-LLC</span> (&ldquo;we&rdquo;,
        &ldquo;us&rdquo;, &ldquo;our&rdquo;). This policy explains what we
        collect, why, and the choices you have. Questions? Email{" "}
        <a href="mailto:support@cotek.live" className="text-accent underline underline-offset-4">
          support@cotek.live
        </a>
        .
      </p>

      <LegalSection heading="Information we collect">
        <p>
          <span className="text-ink">Account details</span> — your name, email
          address, and a securely hashed password.
        </p>
        <p>
          <span className="text-ink">What you create</span> — the content you
          add in the app: check-ins and moods, letters, milestones and photos,
          requests for prayer or support and encouragements, your due date, and details you
          choose to enter about your pregnancy and children.
        </p>
        <p>
          <span className="text-ink">Your health log</span> — if you keep one:
          readings, symptoms and notes, medicines and the doses you mark, tests
          and vaccines, appointments and scans, and your baby&rsquo;s birth
          details, including an early arrival if you log one.
        </p>
        <p>
          <span className="text-ink">Your circle</span> — the people you invite
          (partner, accountability partner) and the roles you give them.
        </p>
        <p>
          <span className="text-ink">Photos and camera</span> — when you
          add a photo or video, the app opens your camera or photo library only
          at that moment and only with your permission. We receive just the
          photos you choose; we never read the rest of your library.
        </p>
        <p>
          <span className="text-ink">Technical data</span> — if you turn on
          notifications, a push token for your device and the kind of device
          (iPhone, Android or browser), used only to send the notifications you
          chose; and basic logs needed to run the service securely. You can turn
          notifications off at any time in Settings or in your phone&rsquo;s
          settings, and the token is deleted with your account.
        </p>
        <p>
          Because Oyun accompanies pregnancy and a child&rsquo;s earliest years,
          some of what you enter may be sensitive. You decide what to share, and
          we treat it with care.
        </p>
      </LegalSection>

      <LegalSection heading="How we use it">
        <p>
          To provide and maintain the app: to save your journey, sync it with
          the circle you invite, send the notifications and weekly digest you
          opt into, and keep your account secure. We do not sell your personal
          information, and we do not use it for advertising.
        </p>
      </LegalSection>

      <LegalSection heading="Sharing within your circle">
        <p>
          Oyun is built to be shared. Content is visible to the people you
          invite, according to their role. Private notes are kept private to
          you; your mood check-ins may be shared with the one supporting you, as
          the app describes. You control who is in your circle and can remove
          them at any time.
        </p>
      </LegalSection>

      <LegalSection heading="Sharing with your doctor or midwife">
        <p>
          Only if you choose to. You can enter your own doctor&rsquo;s or
          midwife&rsquo;s clinic code, or invite them by email — in which case
          we send one invitation to the address you give, and only an account
          with that address can accept it. Once you have agreed and they have
          accepted, they can see your health log
          (readings, symptoms and notes), your medicines and the doses you
          marked, your tests and vaccines, your stage and due date, and — unless
          you turn them off — your appointments and scans and the photographs on
          your readings and tests. They see a Life post only if you share that
          post. They never see your other posts, letters, moods, journal or
          circle.
        </p>
        <p>
          You can see each time they open your records, change what they see,
          and stop sharing at any time; it ends at once. Oyun does not monitor
          your readings or alert your doctor. A clinician account is for a
          health professional using what patients share for their care; we do
          not sell, share or use this information for anything else.
        </p>
      </LegalSection>

      <LegalSection heading="Service providers">
        <p>
          We use trusted providers to run the app, who process data on our
          behalf: hosting (Vercel), database (Neon), file storage (Vercel Blob, for photos), transactional email
          (Resend), and push notifications (web push and, in the installed apps,
          Google Firebase Cloud Messaging). When you talk with the Agbebi guide,
          your messages are sent to Anthropic to generate a reply — please
          don&rsquo;t include information you wouldn&rsquo;t want processed for
          that purpose.
        </p>
      </LegalSection>

      <LegalSection heading="Children">
        <p>
          Oyun accounts are for adults (18+). Any information about a child is
          entered by a parent or guardian who is responsible for it. We do not
          knowingly allow children to create their own accounts.
        </p>
      </LegalSection>

      <LegalSection heading="Retention and deletion">
        <p>
          We keep your information for as long as your account is active. You can
          delete your account and its data at any time in the app, under{" "}
          <span className="text-ink">Settings → Delete account</span>; this also
          removes your device&rsquo;s push token. You can also ask us to do it by
          emailing{" "}
          <a href="mailto:support@cotek.live" className="text-accent underline underline-offset-4">
            support@cotek.live
          </a>
          . Some records may be retained where required by law.
        </p>
      </LegalSection>

      <LegalSection heading="Your rights">
        <p>
          Depending on where you live, you may have the right to access,
          correct, export, or delete your personal data, and to object to
          certain processing. To exercise these, contact us at{" "}
          <a href="mailto:support@cotek.live" className="text-accent underline underline-offset-4">
            support@cotek.live
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          We take reasonable technical and organisational measures to protect
          your information. No online service can be perfectly secure, but we
          work to keep your data safe and to limit access to it.
        </p>
      </LegalSection>

      <LegalSection heading="Changes to this policy">
        <p>
          We may update this policy from time to time. When we do, we&rsquo;ll
          revise the &ldquo;last updated&rdquo; date above, and significant
          changes will be communicated in the app.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          cotek app FZ-LLC ·{" "}
          <a href="mailto:support@cotek.live" className="text-accent underline underline-offset-4">
            support@cotek.live
          </a>
        </p>
      </LegalSection>
    </LegalShell>
  );
}
