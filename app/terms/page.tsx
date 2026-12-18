import type { Metadata } from "next";
import { LegalShell, LegalSection } from "@/components/LegalShell";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "The terms for using Oyun.",
};

export default function TermsPage() {
  return (
    <LegalShell title="Terms &amp; Conditions" updated="18 December 2026">
      <p className="prose-serif-sm text-muted">
        These terms govern your use of Oyun (the &ldquo;app&rdquo;), owned and
        operated by <span className="text-ink">cotek app FZ-LLC</span>{" "}
        (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By creating an account or using the
        app, you agree to them.
      </p>

      <LegalSection heading="Who can use Oyun">
        <p>
          You must be at least 18 years old and able to enter a binding
          agreement. You are responsible for your account and for keeping your
          password confidential.
        </p>
      </LegalSection>

      <LegalSection heading="Not medical, legal, or professional advice">
        <p>
          Oyun and the Agbebi guide offer encouragement — with Christian faith or
          without religious content, as you choose — and they are <span className="text-ink">not</span> medical, clinical,
          legal, or professional advice, and are not a substitute for your
          doctor or midwife. Take anything to do with your health, or your
          baby&rsquo;s, to them, and call your local emergency services in an
          emergency. Oyun is likewise never a replacement for the people around
          you — your family, your friends, and your faith community if you have
          one.
        </p>
        <p>
          Agbebi is an AI companion. Its replies may be imperfect or inaccurate;
          use discernment, and weigh everything against wise counsel.
        </p>
      </LegalSection>

      <LegalSection heading="Clinician accounts">
        <p>
          A clinician account is for doctors, midwives and other health
          professionals. By creating one you confirm that you are one, and that
          you will use what patients choose to share with you only for their
          care, in line with the professional and legal duties that apply to
          you where you practise.
        </p>
        <p>
          Oyun is not a monitoring or alerting service. It does not watch a
          patient&rsquo;s readings on your behalf or tell you about them, and
          patients are told so. What a patient shares is a record she keeps and
          lets you read; clinical decisions remain yours and hers.
        </p>
      </LegalSection>

      <LegalSection heading="Your content">
        <p>
          What you create in Oyun is yours. You grant us a limited licence to
          store, display, and process it only as needed to operate the app and
          to share it with the circle you invite. You are responsible for the
          content you add and for having the right to share it.
        </p>
      </LegalSection>

      <LegalSection heading="Acceptable use">
        <p>
          Please use Oyun lawfully and kindly. Don&rsquo;t misuse the service,
          attempt to disrupt it, access others&rsquo; accounts, or upload
          unlawful or harmful content. We may suspend or end access that breaks
          these terms.
        </p>
      </LegalSection>

      <LegalSection heading="Availability">
        <p>
          We work to keep Oyun available and dependable, but we provide it
          &ldquo;as is&rdquo; and cannot guarantee it will always be
          uninterrupted or error-free. Features may change over time.
        </p>
      </LegalSection>

      <LegalSection heading="Limitation of liability">
        <p>
          To the fullest extent permitted by law, cotek app FZ-LLC is not liable
          for any indirect, incidental, or consequential loss arising from your
          use of the app. Nothing in these terms excludes liability that cannot
          be excluded by law.
        </p>
      </LegalSection>

      <LegalSection heading="Termination">
        <p>
          You may stop using Oyun and delete your account at any time in Settings → Delete account,
          or ask us to by emailing{" "}
          <a href="mailto:support@cotek.live" className="text-accent underline underline-offset-4">
            support@cotek.live
          </a>
          . We may suspend or terminate accounts that violate these terms.
        </p>
      </LegalSection>

      <LegalSection heading="Governing law">
        <p>
          These terms are governed by the laws of the United Arab Emirates,
          without regard to conflict-of-law rules.
        </p>
      </LegalSection>

      <LegalSection heading="Changes">
        <p>
          We may update these terms; we&rsquo;ll revise the date above and note
          significant changes in the app. Continued use means you accept the
          updated terms.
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
