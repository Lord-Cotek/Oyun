import { growthScene, PALETTE, type SceneDetail, type PlacedFigure, type SkinTone } from "@/lib/growth-scene";
import { SEED_PATH, type GrowthStage } from "@/lib/growth-figure";

export type MarkStage = GrowthStage & { count?: number; tone?: string | null };

/**
 * The week, drawn: the baby, softly lit, growing week by week — inside, in a
 * warm womb; after the birth, on a dawn-lit hill. See lib/growth-figure.ts
 * for the figure and lib/growth-scene.ts for the scene.
 *
 * A server component with no client JavaScript: the picture arrives as part
 * of the page. The moving version is the player (JourneyPlayer), which only
 * runs when somebody asks it to.
 *
 * `aria-hidden` on purpose: the week, the count and the size are all said in
 * words next to it.
 */
/**
 * The widths the full picture is drawn at, all 176 high. The box is always
 * 176px tall but anything from a narrow phone to a wide laptop across, and a
 * 366-wide drawing stretched to fill a laptop-wide box is cut off top and
 * bottom. So the scene is composed at each of these widths and the box shows
 * the one that fits it (`.wm` in globals.css, by container query; a browser
 * without container queries shows the first, as before).
 */
const WIDTHS = [366, 470, 600, 770, 990] as const;

export function WeekMark({
  stage,
  /** Unique per instance, because the gradients are referenced by id. */
  id = "mark",
  className = "",
  detail = "full",
}: {
  stage: MarkStage;
  id?: string;
  className?: string;
  detail?: SceneDetail;
}) {
  const thumb = detail === "thumb";
  // Before the birth the scene is the womb, after it the dawn hill (growthScene).
  const bg = stage.born ? "#e3994f" : "#7a4518";

  if (thumb) {
    return (
      <div className={`relative overflow-hidden ${className}`} style={{ background: bg }}>
        <SceneSvg stage={stage} w={120} h={120} detail={detail} id={id} />
      </div>
    );
  }

  return (
    <div className={`wm relative h-44 w-full overflow-hidden ${className}`} style={{ background: bg }}>
      {WIDTHS.map((w) => (
        <SceneSvg key={w} stage={stage} w={w} h={176} detail={detail} id={`${id}-${w}`} variant={w} />
      ))}
    </div>
  );
}

function SceneSvg({ stage, w, h, detail, id, variant }: { stage: MarkStage; w: number; h: number; detail: SceneDetail; id: string; variant?: number }) {
  const s = growthScene(stage, w, h, detail, 7, false, 0, { tone: stage.tone });
  const g = (name: string) => `gm-${name}-${id}`;
  return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="xMidYMid slice"
        className={`absolute inset-0 h-full w-full${variant ? " wm-v" : ""}`}
        data-w={variant}
        aria-hidden
        focusable="false"
      >
        <defs>
          {s.kind === "womb" ? (
            <radialGradient id={g("bg")} cx="50%" cy="50%" r="75%">
              {PALETTE.womb.stops.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
            </radialGradient>
          ) : (
            <linearGradient id={g("bg")} x1="0" y1="0" x2="0" y2="1">
              {PALETTE.sky.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
            </linearGradient>
          )}
          <radialGradient id={g("orb")}>
            {(s.kind === "womb" ? PALETTE.sacFill : PALETTE.sun).map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
          </radialGradient>
          <radialGradient id={g("glow")}>
            {PALETTE.glow.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
          </radialGradient>
          <linearGradient id={g("hill")} x1="0" y1="0" x2="0" y2="1">
            {PALETTE.hillFront.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
          </linearGradient>
          {/* The light across the body, in the figure's own units and turned
              with it, so it always falls from the top-left of the frame. */}
          {s.figures[0] && (
            <linearGradient id={g("skin")} gradientUnits="userSpaceOnUse" x1={s.figures[0].light[0]} y1={s.figures[0].light[1]} x2={s.figures[0].light[2]} y2={s.figures[0].light[3]}>
              {s.tone.skin.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
            </linearGradient>
          )}
          {s.seed && (
            <linearGradient id={g("seed")} gradientUnits="userSpaceOnUse" x1={s.seed.light[0]} y1={s.seed.light[1]} x2={s.seed.light[2]} y2={s.seed.light[3]}>
              {s.tone.skin.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
            </linearGradient>
          )}
        </defs>

        <rect width={w} height={h} fill={`url(#${g("bg")})`} />

        {s.kind === "world" && <circle cx={s.orb.cx} cy={s.orb.cy} r={s.orb.r} fill={`url(#${g("orb")})`} />}

        {s.strands.map((t, i) => (
          <path key={i} d={t.d} fill="none" stroke={PALETTE.light} strokeWidth={t.width} strokeLinecap="round" opacity={t.opacity} />
        ))}

        {s.kind === "womb" && (
          <>
            <circle cx={s.orb.cx} cy={s.orb.cy} r={s.orb.r} fill={`url(#${g("orb")})`} />
            <circle cx={s.orb.cx} cy={s.orb.cy} r={s.orb.r * 0.985} fill="none" stroke={PALETTE.light} strokeWidth={1} opacity={0.18} />
            <ellipse cx={s.orb.cx} cy={s.orb.cy} rx={s.orb.r * 0.78} ry={s.orb.r * 0.78} fill={`url(#${g("glow")})`} />
          </>
        )}

        {s.kind === "world" && (
          <>
            <path d={s.hills[0]} fill={PALETTE.hillBack} opacity={0.7} />
            <path d={s.hills[1]} fill={`url(#${g("hill")})`} />
            {s.shadow && <ellipse cx={s.shadow.cx} cy={s.shadow.cy} rx={s.shadow.rx} ry={s.shadow.ry} fill="#5b2f12" opacity={0.18} />}
            {s.figures[0] && (
              <ellipse
                cx={s.shadow?.cx ?? w / 2}
                cy={s.groundY - (s.figures[0].scale * 40)}
                rx={s.figures[0].scale * 60}
                ry={s.figures[0].scale * 60}
                fill={`url(#${g("glow")})`}
                opacity={0.55}
              />
            )}
          </>
        )}

        {s.seed && (
          <g transform={`translate(${s.seed.tx.toFixed(2)} ${s.seed.ty.toFixed(2)}) scale(${s.seed.scale.toFixed(4)}) rotate(${((s.seed.rot * 180) / Math.PI).toFixed(1)} 1.5 10)`} opacity={s.seed.alpha}>
            <path d={SEED_PATH} fill={`url(#${g("seed")})`} stroke={s.tone.outline} strokeWidth={detail === "thumb" ? 2.4 : 1.5} strokeLinejoin="round" />
          </g>
        )}

        {s.figures.map((fig, i) => (
          <Figure key={i} fig={fig} tone={s.tone} skin={`url(#${g("skin")})`} thumb={detail === "thumb"} />
        ))}

        {s.specks.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={PALETTE.light} opacity={p.opacity} />
        ))}
      </svg>
  );
}

function Figure({ fig, tone, skin, thumb }: { fig: PlacedFigure; tone: SkinTone; skin: string; thumb: boolean }) {
  const p = fig.paths;
  const sx = fig.flip ? -fig.scale : fig.scale;
  const turn = fig.rot ? ` rotate(${((fig.rot * 180) / Math.PI).toFixed(1)} ${fig.pivot[0].toFixed(1)} ${fig.pivot[1].toFixed(1)})` : "";
  return (
    <g transform={`translate(${fig.tx.toFixed(2)} ${fig.ty.toFixed(2)}) scale(${sx.toFixed(4)} ${fig.scale.toFixed(4)})${turn}`} opacity={fig.alpha}>
      {p.cord && <path d={p.cord} fill="none" stroke={PALETTE.cord} strokeWidth={2.6} strokeLinecap="round" opacity={p.cordOpacity} />}
      {p.layers.map((l, li) => (
        <g key={`l${li}`}>
          {/* The outline first, then the fill over it: only the layer's own
              outer edge shows, so a limb reads clearly over the body. */}
          {(l.strokes ?? l.paths).map((d, i) => (
            <path key={`o${i}`} d={d} fill="none" stroke={tone.outline} strokeWidth={thumb ? 2.6 : 1.7} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {l.paths.map((d, i) => (
            <path key={`f${i}`} d={d} fill={l.tone === "far" ? tone.far : skin} />
          ))}
        </g>
      ))}
      {p.blush && <circle cx={p.blush[0]} cy={p.blush[1]} r={p.blush[2]} fill={tone.blush} opacity={p.faceOpacity} />}
      {!thumb && p.eye && <circle cx={p.eye[0]} cy={p.eye[1]} r={p.eye[2]} fill={tone.faceLine} opacity={0.9 * p.faceOpacity} />}
      {!thumb && p.face.map((d, i) => (
        <path key={`e${i}`} d={d} fill="none" stroke={tone.faceLine} strokeWidth={0.9} strokeLinecap="round" opacity={0.75 * p.faceOpacity} />
      ))}
    </g>
  );
}
