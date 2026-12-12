"use client";

import { useEffect, useState } from "react";

/**
 * The cover photograph behind the journey's hero, framed by its shape.
 *
 * Covers are the family's own photographs, so they come in every shape, and
 * one framing does not suit them all. A tall photo (a couple standing, a
 * bump) has the faces in its upper part: framed from the middle on a wide
 * hero, the faces are cut off. A wide photo is usually composed around its
 * middle: framed from higher up, it loses the person for sky. So the photo is
 * measured once it loads — tall ones are framed from a quarter of the way
 * down, everything else from the centre.
 *
 * It fades in once measured, so it never visibly jumps from one framing to
 * the other. Still a background, not an <img>, for the reason the page gives:
 * a photograph that fails to load paints nothing, and the band shows through.
 */
export function HeroPhoto({ url }: { url: string }) {
  const [shown, setShown] = useState<{ url: string; tall: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live) setShown({ url, tall: img.naturalHeight > img.naturalWidth * 1.05 });
    };
    img.src = url;
    return () => {
      live = false;
    };
  }, [url]);

  const ready = shown?.url === url;
  return (
    <div
      aria-hidden="true"
      data-framing={ready ? (shown.tall ? "tall" : "wide") : "loading"}
      className={`absolute inset-0 bg-cover transition-opacity duration-500 motion-reduce:transition-none ${
        ready ? "opacity-100" : "opacity-0"
      }`}
      style={{
        backgroundImage: `url("${encodeURI(url)}")`,
        backgroundPosition: ready && shown.tall ? "center 25%" : "center",
      }}
    />
  );
}
