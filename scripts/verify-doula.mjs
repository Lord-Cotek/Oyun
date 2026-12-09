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

console.log("Courses and classes");
const C = jiti(path.join(root, "lib/doula-courses.ts"));
{
  const preg30 = { born: false, week: 30, weeksSinceBirth: null, loss: false };
  const born3 = { born: true, week: null, weeksSinceBirth: 3, loss: false };
  const lost = { born: false, week: 30, weeksSinceBirth: null, loss: true };
  check(C.isReleased("NOW", null, preg30) && C.isReleased("WEEK", 30, preg30) && !C.isReleased("WEEK", 31, preg30), "a lesson reaches a family at its week, not before");
  check(C.isReleased("WEEK", 36, born3) && C.isReleased("BIRTH", 3, born3) && !C.isReleased("BIRTH", 4, born3) && !C.isReleased("BIRTH", 0, preg30), "a family that has had the baby has every pregnancy week; after-birth lessons wait for the weeks");
  check(!C.isReleased("WEEK", 4, lost) && !C.isReleased("BIRTH", 0, lost) && C.isReleased("NOW", null, lost), "after a loss nothing more arrives on a schedule");
  const d = new Date("2027-06-01T00:00:00Z");
  const p = C.familyPosition(d, "ACTIVE", new Date(d.getTime() - 10 * 7 * 86_400_000));
  const q = C.familyPosition(d, "ACTIVE", new Date(d.getTime() + 15 * 86_400_000));
  check(p.week === 30 && !p.born && q.born && q.weeksSinceBirth === 2 && C.familyPosition(d, "LOSS", d).loss, "a family's week is read from the due date as everywhere in Oyun");
  check(C.cleanRelease("WEEK", 2).releaseAt === 4 && C.cleanRelease("WEEK", "x").releaseAt === 28 && C.cleanRelease("BIRTH", -3).releaseAt === 0 && C.cleanRelease("SOON", 5).release === "NOW", "release settings are made sensible");
}
check(C.OUTLINES.length >= 2 && C.OUTLINES.every((o) => o.items.length > 3 && o.items.every((i) => i.headings.length > 0)), "the starter outlines are there, headings only");
check(!BANNED.test(JSON.stringify(C.OUTLINES)), "and in plain words");
check(C.starterBody(["A", "B"]) === "## A\n\n## B" && L.isOnlyHeadings(C.starterBody(["A", "B"])) && !L.isOnlyHeadings("## A\nWords"), "a starter lesson is headings with nothing under them");
check(!L.cleanLesson({ title: "x", kind: "ARTICLE", body: "## A\n\n## B" }).ok && L.cleanLesson({ title: "x", kind: "ARTICLE", body: "## A", draft: true }).ok, "headings alone can't be made ready, only kept as still being written");
const ca = read("app/doula/courses/actions.ts");
check(/draft: true/.test(fn(ca, "createCourse")), "Oyun's outline makes drafts, never finished lessons");
check(/where: \{ id: \{ in: ids \}, doulaId: doula\.id, endedAt: null \}/.test(fn(ca, "enrolFamilies")), "a course goes only to her own live families");
const rel = read("lib/doula-release.ts");
check(/lesson: \{ draft: false, archivedAt: null \}/.test(rel) && /link: \{ endedAt: null \}/.test(rel) && /course: \{ archivedAt: null \}/.test(rel), "drafts, put-away lessons and courses, and ended links release nothing");
check(/code !== "P2002"/.test(rel) && /remindedAt: null, cancelledAt: null \}, data: \{ remindedAt: now \}/.test(rel), "nothing is released or reminded twice");
check(/lessonVisibleTo\(l\.audience, m\.role, e\.link\.partnerSees\)/.test(rel) && /faithFold\(mine\[0\]\.faith, m\.user\.voice\)/.test(rel), "course lessons are told only to those they are for, in their own words");
check(/if \(lesson\.draft\) return/.test(fn(lib, "sendLesson")), "a draft can't be sent by hand either");
check(/releaseCourses\(\{ budget \}\)/.test(read("app/api/cron/daily/route.ts")) && /remindDoulaClasses\(\)/.test(read("app/api/cron/morning/route.ts")), "the daily run releases lessons and the hourly run reminds classes");
{
  const seats = [{ linkId: "a", answer: "YES", people: 3 }, { linkId: "b", answer: "YES", people: 1 }, { linkId: "c", answer: "NO", people: 4 }];
  check(C.placesLeft(5, seats) === 1 && C.placesLeft(null, seats) === null, "places are counted in people who said yes");
  check(C.canTakeSeats(5, seats, "d", 1) && !C.canTakeSeats(5, seats, "d", 2) && C.canTakeSeats(5, seats, "a", 2) && C.canTakeSeats(5, seats, "a", 4) && !C.canTakeSeats(5, seats, "a", 5), "a family can take only the places left, and always keep or lower its own");
}
{
  const t = C.wallTimeToInstant("2027-03-28T01:30", "Europe/London"), u = C.wallTimeToInstant("2027-07-01T18:30", "Europe/London"), v = C.wallTimeToInstant("2027-07-01T18:30", "Africa/Lagos");
  check(u.toISOString() === "2027-07-01T17:30:00.000Z" && v.toISOString() === "2027-07-01T17:30:00.000Z" && C.instantToWallTime(u, "Europe/London") === "2027-07-01T18:30" && !!t, "a class time is read on her own clock, through a clock change");
  check(C.wallTimeToInstant("tomorrow", "UTC") === null, "and a nonsense time is refused");
}
{
  const n = C.classNotice("Funke", "invite", "Praying for the birth", "Thu", true);
  check(!/Praying/.test(n.body) && C.classNotice("Funke", "invite", "Breathing", "Thu", false).body.startsWith("Breathing"), "a class with faith content isn't named in the bell for those who chose without");
}
const cl = read("app/doula/classes/actions.ts");
check(/where: \{ id: \{ in: ids \}, doulaId: doula\.id, endedAt: null \}/.test(fn(cl, "inviteToClass")) && /doulaId: doula\.id/.test(fn(cl, "updateClass")) && /doulaId: doula\.id, cancelledAt: null/.test(fn(cl, "cancelClass")), "a doula invites only her own families, and changes only her own classes");
check(/OR: \[\{ answer: null \}, \{ answer: "YES" \}\]/.test(cl) && !/NOT: \{ answer/.test(cl), "a change or cancellation reaches families who haven't answered yet, not only those going");
check(/remindedAt: null/.test(fn(cl, "updateClass")) && /tellFamilies\(before\.id, "changed"/.test(fn(cl, "updateClass")), "moving a class tells the families and reminds them afresh");
const ans = fn(fam, "answerClass");
check(/link: \{ journeyId: active\.journey\.id, endedAt: null \}/.test(ans) && /lessonVisibleTo\(seat\.class\.audience, active\.role, seat\.link\.partnerSees\)/.test(ans), "a family answers only for a class it was invited to, that is for them");
check(/isolationLevel: "Serializable"/.test(ans) && /canTakeSeats/.test(ans), "two families can't take the last place");
const room = read("app/my-doula/page.tsx");
check(/k\.showNames && names\.length/.test(room) && !/email/.test(room.slice(room.indexOf("const seats ="), room.indexOf("const classesFor"))), "families see each other only if she chose, and then first names only");
check(/k\.onlineUrl && !k\.cancelledAt/.test(room), "the meeting link is for invited families, and goes when the class is cancelled");
check(["/doula/courses", "/doula/classes"].every((h) => read("components/doula/DoulaHeader.tsx").includes(`href: "${h}"`)), "courses and classes are in her menu");

console.log("Contractions, messages and visit notes");
check(R.labourStarting(null, new Date()) && R.labourStarting(new Date(Date.now() - 3 * 3_600_000), new Date()) && !R.labourStarting(new Date(Date.now() - 20 * 60_000), new Date()), "her doula is told when she starts timing after a gap — not at every contraction");
const lab = read("lib/doula-labour.ts");
check(/where: \{ journeyId, endedAt: null, shareLabour: true \}/.test(lab), "only a doula she shares contractions with is told");
const timer = read("app/health/birth/timer/actions.ts");
check(/await tellDoulasLabour\(a\.journeyId, c\.id, c\.startedAt\)\.catch\(\(\) => \{\}\);/.test(timer), "and telling her can never stop the timer");
check(/\{tab === "labour" && link\.shareLabour &&/.test(page) && /doulaLinks: \{ some: \{ id: linkId, shareLabour: true, endedAt: null \} \}/.test(page), "contractions are read only when she shares them, and the query says so itself");
check(/at: \{ gt: new Date\(Date\.now\(\) - 5 \* 60_000\) \}/.test(page), "a page refreshing itself is one opening, not many");
check(!/body: text|body: input\.body|text\.slice/.test(read("app/doula/talk-actions.ts").replace(/doulaMessage\.create\(\{ data: \{[^}]*\} \}\)/g, "")) && R.messageNotice("Funke").body === "Open Oyun to read it.", "a bell says there is a message, never what it says");
check(R.cleanMessage("  \n ") === null && R.cleanMessage("a".repeat(3000)).length === 2000, "an empty message isn't sent and a long one is trimmed");
check(R.cleanVisitDay("2027-02-30") === null && R.cleanVisitDay("2027-02-28").toISOString() === "2027-02-28T12:00:00.000Z", "a visit day is a real day, the same everywhere");
const talk = read("app/doula/talk-actions.ts");
for (const n of ["sendDoulaMessage", "saveVisit", "deleteVisit"]) check(/const link = await doulaAccess\(userId, String\((linkId|input\.linkId)\)\);\n  if \(!link\) return GONE;/.test(fn(talk, n)), `${n}: only her own live families`);
check(/where: \{ id: String\(input\.id\), linkId: link\.id \}/.test(fn(talk, "saveVisit")) && /where: \{ id: String\(id\), linkId: link\.id \}/.test(fn(talk, "deleteVisit")), "a visit note is changed only through its own family");
check(/m\.role === "PARTNER" && !link\.partnerSees/.test(fn(talk, "sendDoulaMessage")) && /m\.role === "PARTNER" && !link\.partnerSees/.test(fn(talk, "saveVisit")), "her partner hears only if she let him in");
const fm = fn(fam, "sendFamilyMessage");
check(/where: \{ id: String\(linkId\), journeyId: active\.journey\.id, endedAt: null \}/.test(fm) && /active\.role === "PARTNER" && !link\.partnerSees/.test(fm), "a family writes only in its own live thread, her partner only if let in");
const fmp = read("app/my-doula/messages/[link]/page.tsx");
check(/where: \{ id: params\.link, journeyId: active\.journey\.id, endedAt: null \}/.test(fmp) && /role === "PARTNER" && !link\.partnerSees/.test(fmp), "and reads only that thread");
check(/sharedAt: \{ not: null \}/.test(read("app/my-doula/page.tsx")), "the family reads only the visit notes she shared");
const labourFile = read("lib/doula-labour.ts");
check(!/email:\s*true/.test(labourFile), "her labour reaches her doula by push and the bell, never by email");
check(/href: `\/doula\/f\/\$\{link\.id\}\?tab=messages`, email: true \}/.test(fm) || /tab=messages`, email: true/.test(read("app/my-doula/actions.ts")), "a family's message can reach the doula by email too, with no words in it");
check(/workOnly \? \(/.test(read("app/settings/page.tsx")) && /doula-house-note/.test(read("components/settings/SettingsForms.tsx")), "a doula is told which switch brings her families' word");
check(/Can my doula use Oyun with us\?/.test(read("app/help/page.tsx")) && /I&rsquo;m a doula/.test(read("app/help/page.tsx")), "the help page explains doulas, for families and for doulas");

console.log("Words");
for (const f of ["app/doula/page.tsx", "app/doula/join/page.tsx", "app/my-doula/page.tsx", "app/my-doula/invite/[token]/page.tsx", "components/my-doula/ShareChoices.tsx", "components/doula/DoulaForms.tsx", "app/doula/f/[link]/page.tsx", "app/doula/library/page.tsx", "app/doula/library/new/page.tsx", "app/doula/library/[id]/page.tsx", "app/my-doula/lesson/[id]/page.tsx", "components/doula/LessonEditor.tsx", "components/doula/LessonView.tsx", "components/doula/SendLesson.tsx", "components/my-doula/LessonProgress.tsx", "lib/doula-lessons.ts", "lib/doula-courses.ts", "lib/doula-release.ts", "app/doula/courses/page.tsx", "app/doula/courses/[id]/page.tsx", "app/doula/classes/page.tsx", "app/doula/classes/[id]/page.tsx", "components/doula/CourseForms.tsx", "components/doula/ClassForms.tsx", "components/my-doula/ClassAnswer.tsx", "app/doula/talk-actions.ts", "lib/doula-labour.ts", "app/my-doula/messages/[link]/page.tsx", "components/doula/Thread.tsx", "components/doula/MessageBox.tsx", "components/doula/VisitForm.tsx"]) {
  check(!BANNED.test(strip(read(f))), `${f}: no religious language in Oyun's own words`);
}
check(/Oyun does not check it, and never says it has/.test(read("components/doula/DoulaForms.tsx")) && /Training, in her words/.test(read("app/my-doula/page.tsx")), "her training is shown as hers, never as checked by Oyun");
check(/not your doctor or midwife/.test(read("app/my-doula/page.tsx")) && /When to call/.test(read("app/my-doula/page.tsx")), "the family is told a doula is not a doctor, and where to turn");

if (failed) {
  console.error(`\n${failed} check(s) failed — the doula work would break a promise.`);
  process.exit(1);
}
console.log("\nThe doula work keeps its promises.");
