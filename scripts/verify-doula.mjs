/**
 * Doulas — the promises, checked on every deploy. See lib/doula.ts.
 *
 * A doula reads a family's records only as the mother chose; only the mother
 * chooses; either side can end it; and the words follow each reader's own
 * choice of how Oyun speaks to them. Each of those is written here as a case,
 * so a later change cannot break one quietly.
 *
 * Run with `npm run verify:doula`.
 */
import createJiti from "jiti";
import { fileURLToPath } from "node:url";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": root }, interopDefault: true });
const read = (f) => readFileSync(path.join(root, f), "utf8");
const strip = (x) => x.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
};
const BANNED = /\b(god|gods|lord|pray|prays|prayed|praying|prayer|prayers|bless|blessed|blessing|blessings|miracle|heaven|soul|faithful|divine|sacred|angel|angels|church|psalm|psalms|scripture|bible|jesus|christ|amen|worship|holy)\b/i;

console.log("Doula accounts and codes");
const R = jiti(path.join(root, "lib/doula-rules.ts"));
check(R.normaliseDoulaCode("dk7-3pmq") === "DK7-3PMQ" && R.normaliseDoulaCode(" D K 7 3 P M Q ") === "DK7-3PMQ", "a doula code is read forgivingly");
check(R.normaliseDoulaCode("K7Q-3PM") === null && R.normaliseDoulaCode("DK7-3PM") === null && R.normaliseDoulaCode("DO0-1ILQ") === null, "a clinic code, a short code or confusable letters are not taken for one");
check(R.doulaLine({ displayName: "Funke Adeyemi", practice: "Gentle Births", area: "Lagos" }) === "Funke Adeyemi · Gentle Births · Lagos" && R.doulaLine({ displayName: "Sarah", practice: null, area: "" }) === "Sarah", "she is introduced by her own details only");
check(R.cleanWebsite("javascript:alert(1)") === null && R.cleanWebsite("yourpractice.com") === "https://yourpractice.com/" && R.cleanWebsite("") === null, "a website is made safe");
const links = [{ id: "a", partnerSees: true }, { id: "b", partnerSees: false }];
check(R.visibleToFamily(links, "MOTHER").length === 2 && R.visibleToFamily(links, "PARTNER").map((l) => l.id).join() === "a" && R.visibleToFamily(links, "FRIEND").length === 0, "the mother sees every doula; her partner only those she let him into; nobody else any");
const off = R.readShareFlags({});
check(Object.values(off).every((v) => v === false), "nothing is shared unless it is chosen");
check(R.readShareFlags({ shareHealth: true, partnerSees: "yes" }).shareHealth === true && R.readShareFlags({ partnerSees: "yes" }).partnerSees === false, "only a plain yes counts");
check(R.SHARE_CHOICES.find((c) => c.key === "shareHealth").suggested === false && R.SHARE_CHOICES.find((c) => c.key === "shareLabour").suggested === false, "the health report and live contractions are never pre-ticked");
check(R.doulaVoiceNote("FAITH", false).includes("with Christian faith") && R.doulaVoiceNote("GENERAL", false).includes("without religious content") && R.doulaVoiceNote("FAITH", true) === "", "a doula who already uses Oyun is told her choice of voice carries over");
check(!BANNED.test(JSON.stringify(R.SHARE_CHOICES)), "the sharing choices carry no religious language");

console.log("Who may do what");
const fam = read("app/my-doula/actions.ts");
const fn = (src, name) => { const i = src.indexOf(`export async function ${name}`); const j = src.indexOf("\nexport async function", i + 10); return src.slice(i, j > 0 ? j : undefined); };
for (const n of ["lookUpDoula", "linkByCode", "acceptDoulaInvite", "declineDoulaInvite", "changeDoulaSharing", "stopDoula"]) {
  check(/const m = await mother\(\);\n  if \(!m\) return NOT_HERS;/.test(fn(fam, n)), `only the mother can ${n.replace(/([A-Z])/g, " $1").toLowerCase()}`);
}
check(/active\.role !== "MOTHER"\) return null/.test(fam), "and \"the mother\" means the mother of the journey she is in");
check(/where: \{ id: String\(linkId\), journeyId: m\.journeyId, endedAt: null \}/.test(fn(fam, "changeDoulaSharing")), "she can change only her own family's link");
check(/inv\.email !== email/.test(fam) && /!input\.token && !m\.confirmed/.test(fn(fam, "acceptDoulaInvite")), "an invitation is hers only by the address it was sent to, confirmed or from the email link");
const dou = read("app/doula/actions.ts");
check(/doulaId: doula\.id, endedAt: null/.test(fn(dou, "endFamily")), "a doula can end only her own families");
check(!/doulaLink\.(create|upsert|update)\b/.test(dou.replace(fn(dou, "endFamily"), "")), "a doula can never make a link or change what is shared");
{
  const inv = fn(dou, "inviteFamily");
  const after = inv.slice(inv.indexOf("const account = await confirmedAccountFor(email)"));
  check(after.length > 0 && !/return[^;]*\baccount\b/.test(after), "inviting tells the doula nothing about whether the mother has an account");
}

console.log("What a doula reads");
const page = read("app/doula/f/[link]/page.tsx");
check(/const link = await doulaAccess\(session\.user\.id, params\.link\);\n  if \(!link\)/.test(page), "every family page asks the one gate first");
check(page.indexOf("doulaView.create") > page.indexOf("if (!link)") && page.indexOf("doulaView.create") < page.indexOf("await motherTimeZone"), "each opening is recorded before anything is read");
check(/\{tab === "birth" && link\.shareBirthPrep &&/.test(page) && /\{tab === "appointments" && link\.shareAppointments &&/.test(page) && /\{tab === "health" && link\.shareHealth &&/.test(page), "each section is read only when she shares it, even if the address is typed");
check(/forDoulaAt: \{ not: null \}/.test(page), "a mood check only when she showed that one");
check(/photos: false/.test(page), "the health report reaches a doula without photographs");
const gate = read("lib/doula.ts");
check(/if \(!link \|\| link\.endedAt \|\| link\.doula\.userId !== userId\) return null;/.test(gate), "the gate refuses an ended link and anybody else's");
const roots = ["app", "lib", "components"];
const touching = [];
const walk = (d) => { for (const e of readdirSync(path.join(root, d))) { const f = path.join(d, e); if (statSync(path.join(root, f)).isDirectory()) walk(f); else if (/\.tsx?$/.test(e) && /doulaLink\./.test(read(f))) touching.push(f); } };
roots.forEach(walk);
check(touching.sort().every((f) => /^(app\/doula|app\/my-doula|app\/health\/mood|app\/health\/birth|lib\/doula|components\/SiteHeader|app\/api\/cron|lib\/notify|app\/health\/birth\/timer)/.test(f)), "only the doula and family rooms touch the links: " + touching.join(", "));

console.log("Lessons");
const L = jiti(path.join(root, "lib/doula-lessons.ts"));
check(L.lessonVisibleTo("BOTH", "MOTHER", false) && L.lessonVisibleTo("MOTHER", "MOTHER", false) && !L.lessonVisibleTo("PARTNER", "MOTHER", true), "the mother reads lessons for her and for both, not those only for her partner");
check(L.lessonVisibleTo("BOTH", "PARTNER", true) && L.lessonVisibleTo("PARTNER", "PARTNER", true) && !L.lessonVisibleTo("BOTH", "PARTNER", false) && !L.lessonVisibleTo("MOTHER", "PARTNER", true), "her partner reads only what is for him, and only if she let him in");
check(!L.lessonVisibleTo("BOTH", "FRIEND", true) && !L.lessonVisibleTo("BOTH", "GRANDPARENT", true), "nobody else in the circle reads them");
check(L.faithFold(true, "GENERAL") && !L.faithFold(true, "FAITH") && !L.faithFold(false, "GENERAL"), "faith content is folded for a reader who chose Oyun without it, and only then");
check(!BANNED.test(L.FAITH_FOLD_LABEL), "the fold's label is in plain words");
{
  const n = L.lessonNotice("Funke", "Praying through labour", true);
  check(!n.title.includes("Praying") && !n.body.includes("Praying") && L.lessonNotice("Funke", "Packing", false).body === "Packing", "a folded lesson's title is never said aloud in the bell");
}
check(L.embedFor("https://www.youtube.com/watch?v=dQw4w9WgXcQ") === "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" && L.embedFor("https://youtu.be/dQw4w9WgXcQ") === "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" && L.embedFor("https://vimeo.com/123456789") === "https://player.vimeo.com/video/123456789", "YouTube and Vimeo videos play in the page, YouTube without tracking");
check(L.embedFor("https://evil.example/watch?v=dQw4w9WgXcQ") === null && L.embedFor("javascript:alert(1)") === null && L.embedFor("https://youtube.com/watch?v=<script>") === null, "nothing else is embedded");
check(L.cleanLink("javascript:alert(1)") === null && L.cleanLink("example.com/page") === "https://example.com/page" && L.cleanBlobUrl("https://evil.example/x.pdf") === null, "links are made safe, and uploads must be the app's own storage");
{
  const b = L.blocksOf("## Early labour\nStay home.\n- Rest\n- Eat\n\n<b>bold</b>");
  check(b.length === 4 && b[0].kind === "h" && b[1].kind === "p" && b[2].kind === "ul" && b[2].items.length === 2 && b[3].text === "<b>bold</b>", "her words become headings, paragraphs and lists, and nothing else is interpreted");
}
check(!L.cleanLesson({ title: "" }).ok && !L.cleanLesson({ title: "x", kind: "FILE", mediaUrl: "https://a.public.blob.vercel-storage.com/x.mp4" }).ok && !L.cleanLesson({ title: "x", kind: "CHECKLIST", checklist: "" }).ok, "a lesson missing what its kind needs is not saved");
{
  const c = L.cleanLesson({ title: "  Bag  ", kind: "CHECKLIST", checklist: "Nappies\nNappies\n\nSnacks", url: "https://x.com", audience: "NOBODY", faith: "yes" });
  check(c.ok && c.data.title === "Bag" && c.data.checklist.join() === "Nappies,Snacks" && c.data.url === null && c.data.audience === "BOTH" && c.data.faith === false, "a checklist is tidied, stray fields dropped, unknown audience is both, and faith is a plain yes");
}
const lib = read("app/doula/library/actions.ts");
check(/where: \{ id: \{ in: ids \}, doulaId: doula\.id, endedAt: null \}/.test(fn(lib, "sendLesson")) && /where: \{ id: String\(input\.lessonId\), doulaId: doula\.id \}/.test(fn(lib, "sendLesson")), "a doula sends only her own lessons, only to her own live families");
check(/lessonVisibleTo\(lesson\.audience, m\.role, l\.partnerSees\)/.test(fn(lib, "sendLesson")) && /faithFold\(lesson\.faith, m\.user\.voice\)/.test(fn(lib, "sendLesson")), "the bell rings only for those it is for, in their own words");
check(/where: \{ id: String\(id\), doulaId: doula\.id \}/.test(fn(lib, "updateLesson")) && /id: String\(id\), doulaId: doula\.id/.test(fn(lib, "setLessonArchived")), "a doula changes only her own lessons");
check(/link: \{ journeyId: active\.journey\.id, endedAt: null \}/.test(fam) && /lessonVisibleTo\(send\.lesson\.audience, active\.role, send\.link\.partnerSees\)/.test(fam), "a family ticks only lessons sent to them, that are for them");
check(/me\.lesson\.checklist\.includes\(item\)/.test(fn(fam, "setLessonCheck")), "only items on the list can be ticked");
const fl = read("app/my-doula/lesson/[id]/page.tsx");
check(/link: \{ journeyId: active\.journey\.id, endedAt: null \}/.test(fl) && /lessonVisibleTo\(send\.lesson\.audience, role, send\.link\.partnerSees\)/.test(fl), "a lesson page opens only through a send to this family, for this reader");
check(/faithFold\(l\.faith, me\?\.voice\)/.test(fl) && /<details/.test(fl) && /FAITH_FOLD_LABEL/.test(fl), "and folds faith content for a reader who chose without");
check(/faithFold\(s\.lesson\.faith, me\?\.voice\) \? "A lesson with faith content"/.test(read("app/my-doula/page.tsx")), "the family's list does not name a folded lesson by its title");
check(/\{ href: "\/doula\/library", label: "Library"/.test(read("components/doula/DoulaHeader.tsx")), "the library is in her menu");

console.log("Words");
for (const f of ["app/doula/page.tsx", "app/doula/join/page.tsx", "app/my-doula/page.tsx", "app/my-doula/invite/[token]/page.tsx", "components/my-doula/ShareChoices.tsx", "components/doula/DoulaForms.tsx", "app/doula/f/[link]/page.tsx", "app/doula/library/page.tsx", "app/doula/library/new/page.tsx", "app/doula/library/[id]/page.tsx", "app/my-doula/lesson/[id]/page.tsx", "components/doula/LessonEditor.tsx", "components/doula/LessonView.tsx", "components/doula/SendLesson.tsx", "components/my-doula/LessonProgress.tsx", "lib/doula-lessons.ts"]) {
  check(!BANNED.test(strip(read(f))), `${f}: no religious language in Oyun's own words`);
}
check(/Oyun does not check it, and never says it has/.test(read("components/doula/DoulaForms.tsx")) && /Training, in her words/.test(read("app/my-doula/page.tsx")), "her training is shown as hers, never as checked by Oyun");
check(/not your doctor or midwife/.test(read("app/my-doula/page.tsx")) && /When to call/.test(read("app/my-doula/page.tsx")), "the family is told a doula is not a doctor, and where to turn");

if (failed) {
  console.error(`\n${failed} check(s) failed — the doula work would break a promise.`);
  process.exit(1);
}
console.log("\nThe doula work keeps its promises.");
