/**
 * Bring the database up to the schema — but only from a production build.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 * The build used to run `prisma db push` on every deploy, and a preview
 * deploy (any branch, any pull request) builds with the same DATABASE_URL as
 * production. So an experiment on a branch could change the live database
 * that every family is using, before anybody had decided to ship it.
 *
 * Now: on Vercel, only VERCEL_ENV=production touches the database. A preview
 * builds and runs against whatever the database already is; if its schema is
 * ahead, the preview is what breaks, never production. Off Vercel (a laptop,
 * a CI box) it runs as before, because there the person running it chose to.
 *
 * Any data scripts named on the command line run first, in order, under the
 * same rule — see scripts/move-classes.mjs for why one has to come before
 * the schema push.
 *
 * `prisma db push` is never given --accept-data-loss: a change that would
 * drop a column or a table stops the deploy instead of taking the data.
 */
import { spawnSync } from "node:child_process";

const onVercel = !!process.env.VERCEL;
const env = process.env.VERCEL_ENV ?? "";

if (onVercel && env !== "production") {
  console.log(`[db-sync] ${env || "non-production"} build — leaving the database exactly as it is.`);
  process.exit(0);
}

function run(cmd, args) {
  console.log(`[db-sync] ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error(`[db-sync] stopped: ${cmd} ${args.join(" ")} failed.`);
    process.exit(r.status ?? 1);
  }
}

/**
 * ── A second lock on the same door ───────────────────────────────────────
 * `db push` without --accept-data-loss already refuses most destructive
 * changes, but not all: an enum change is done by renaming the old type and
 * dropping it, and a preview of an old branch once tried to drop eighteen
 * tables. So before pushing, ask Prisma for the exact SQL it would run and
 * stop the deploy if any of it destroys something. A real removal is then a
 * decision made by a person with a backup, not a side effect of a merge.
 */
const DESTRUCTIVE = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+COLUMN\b/i,
  /\bDROP\s+TYPE\b/i,
  /\bALTER\s+TYPE\b[^;]*\b(DROP|RENAME)\b/i,
];

function guardAgainstDrops() {
  const args = [
    "prisma", "migrate", "diff",
    "--from-url", process.env.DATABASE_URL ?? "",
    "--to-schema-datamodel", "prisma/schema.prisma",
    "--script",
  ];
  console.log("[db-sync] npx prisma migrate diff --from-url $DATABASE_URL --to-schema-datamodel prisma/schema.prisma --script");
  if (!process.env.DATABASE_URL) {
    console.error("[db-sync] stopped: DATABASE_URL is not set, so the change could not be checked.");
    process.exit(1);
  }
  const r = spawnSync("npx", args, { encoding: "utf8", shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    console.error("[db-sync] stopped: could not work out what the schema change would do.");
    process.exit(r.status ?? 1);
  }
  // Prisma's own comments ("-- DropTable", warnings) are not SQL.
  const sql = (r.stdout ?? "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
  const bad = sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s && DESTRUCTIVE.some((re) => re.test(s)));
  if (bad.length) {
    console.error("[db-sync] STOPPED: this schema change would destroy data in the live database:");
    for (const s of bad) console.error(`  ${s.replace(/\s+/g, " ")};`);
    console.error("[db-sync] Nothing was changed. If this is really meant, back up first and apply it by hand.");
    process.exit(1);
  }
  console.log("[db-sync] change checked: nothing is dropped or renamed.");
}

for (const script of process.argv.slice(2)) run("node", [script]);
guardAgainstDrops();
run("npx", ["prisma", "db", "push", "--skip-generate"]);
