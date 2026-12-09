import type { Metadata } from "next";
import { DoulaHeader } from "@/components/doula/DoulaHeader";

export const metadata: Metadata = {
  title: { default: "For doulas", template: "%s · Oyun for doulas" },
  robots: { index: false, follow: false },
};

/** The doula's room, in its own frame — see components/doula/DoulaHeader.tsx. */
export default function DoulaLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DoulaHeader />
      {children}
    </>
  );
}
