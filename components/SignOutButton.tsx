"use client";

import { signOutHere } from "@/lib/sign-out";

export function SignOutButton() {
  return (
    <button
      type="button"
      onClick={() => signOutHere("/")}
      className="rounded-md px-3 py-1.5 tracking-wide text-muted transition-colors hover:text-ink"
    >
      Sign out
    </button>
  );
}
