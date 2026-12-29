// src/lib/openLibrary.ts — S42 (docs/2026-11-22_books_card_launch.md):
// a book card's cover and author, from Open Library (free, no key, no
// account). Server side only: the lookup sends the book's title, and its
// author and ISBN when the card has them — nothing about the person (no
// cookies, no client id, a generic User-Agent naming the app).
//
//   ISBN first:  covers.openlibrary.org/b/isbn/<isbn>-M.jpg?default=false
//   then:        openlibrary.org/search.json?q=title:(…)
//
// S50 (Brad, 2026-12-28: "check books while you're at it") — the search
// asks for every title a book has been published under. The plain `title=`
// search knew a translated book only by its first name, so "The Girl with
// the Dragon Tattoo" came back as a comic by someone else, "The Alchemist"
// as Ben Jonson's play, and "The Shadow of the Wind" with no cover.
//
// A miss is an answer too (the card keeps the poster placeholder). Answers
// are cached in memory for the instance (hits 30 days, misses 1 day) and
// the HTTP reads go through Next's fetch cache, like the TMDb bundles.

export type BookQuery = { title: string; author?: string | null; isbn?: string | null; year?: number | null };
// `found`: Open Library has a book of this exact (normalized) title — the
// book-card mint requires it (S43). A cover is not required for that.
// `outage`: Open Library didn't answer, so `found: false` says nothing (S44).
export type BookCover = { coverUrl: string | null; author: string | null; found?: boolean; outage?: true };

const UA = "Rekomendr/1.0 (+https://www.rekomendr.ai)";
const SEARCH = "https://openlibrary.org/search.json";
const COVERS = "https://covers.openlibrary.org/b";
// Hang protection (charter §2.11). S50: measured 2.4-6.7 s on 2026-12-28 (it
// was ~200-800 ms in November); at 4 s a third of the covers gave up. A
// cover holds nothing back, so it may take its time; a typed book's own
// check, which does, asks for less (WAIT_TYPED_MS).
const WAIT_MS = 9000;
export const WAIT_TYPED_MS = 4000;
const HIT_TTL = 30 * 864e5;
const MISS_TTL = 864e5;
const CACHE_MAX = 2000;

const cache = new Map<string, { at: number; value: BookCover }>();

export const normTitle = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, "")
    .replace(/(?:[;,]\s*or,?|\s+or,)\s+(the|a|an)\s.*$/, "") // "Moby Dick; or, The Whale" (S46)
    .replace(/[:(].*$/, "") // a subtitle or "(Book 1)" doesn't decide the match
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const cleanIsbn = (s: string | null | undefined) => {
  const v = (s ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  return v.length === 10 || v.length === 13 ? v : null;
};

// What the search is asked for: the title without its subtitle, and without
// the marks that mean something in Open Library's own query language.
const searchWords = (title: string) =>
  title
    .replace(/\s*[:(].*$/, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[!-&(-\/:-@\[-`{-~\u00A1-\u00BF\u2000-\u206F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// `key` is never read here, but without it Open Library sends every
// `editions` list empty (found S50): the English cover of S47 never ran.
const FIELDS =
  "key,title,author_name,author_alternative_name,cover_i,first_publish_year,edition_count,readinglog_count,cover_edition_key,language,editions,editions.key,editions.title,editions.language,editions.cover_i";

const searchUrl = (ask: Record<string, string>) =>
  `${SEARCH}?${new URLSearchParams({
    ...ask,
    limit: "20",
    fields: FIELDS,
    lang: "en", // which edition `editions` shows first; it leaves no book out
  }).toString()}`;

// The exact URLs a lookup reads — what leaves the server (validate-s42
// asserts nothing but the title, author and ISBN is in them). The second
// search is asked only when the first knows no such book. A title of one
// small word ("It", which took 9-13 s on its own) asks beside its author
// first.
export function bookLookupUrls(q: BookQuery): string[] {
  const urls: string[] = [];
  const isbn = cleanIsbn(q.isbn);
  if (isbn) urls.push(`${COVERS}/isbn/${isbn}-M.jpg?default=false`);
  const words = searchWords(q.title) || q.title.trim();
  const asks = [searchUrl({ q: `title:(${words})` })];
  if (q.author && q.author.trim()) asks.push(searchUrl({ title: q.title.trim(), author: q.author.trim() }));
  return [...urls, ...(words.length <= 3 ? asks.reverse() : asks)];
}

type Doc = {
  title?: string;
  author_name?: string[];
  author_alternative_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  edition_count?: number;
  readinglog_count?: number; // how many readers keep it on a list
  cover_edition_key?: string; // the edition cover_i was taken from
  language?: string[]; // every language the work has been printed in
  // The edition that best answers the search, English first.
  editions?: { docs?: { key?: string; title?: string; language?: string[]; cover_i?: number }[] };
};

const isId = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
const edition = (d: Doc) => d.editions?.docs?.[0];
const englishEdition = (d: Doc) => (d.editions?.docs ?? []).find((e) => Array.isArray(e.language) && e.language.includes("eng"));
// "El Principito / The Little Prince" is one edition with both names on it.
const editionNamed = (d: Doc, want: string) =>
  (d.editions?.docs ?? []).some((e) => typeof e.title === "string" && e.title.split(/\s+\/\s+/).some((t) => normTitle(t) === want));
const workNamed = (d: Doc, want: string) => typeof d.title === "string" && normTitle(d.title) === want;

// S50 — an author's name in our letters. Open Library files some under
// their own script ("村上春樹", "孙武 (Sun Tzu)") with every spelling beside
// it; the one used most is the one people know.
const LETTER = /[A-Za-z\u00C0-\u024F]/;
const OTHER_SCRIPT = /[\u0370-\u1DFF\u1F00-\u1FFF\u2C00-\uFFFF]/;
const inLatin = (s: string) => LETTER.test(s) && !OTHER_SCRIPT.test(s);
export function authorName(d: Pick<Doc, "author_name" | "author_alternative_name"> | null | undefined): string | null {
  const name = typeof d?.author_name?.[0] === "string" ? d.author_name[0].trim() : "";
  if (!name) return null;
  if (inLatin(name)) return name;
  const beside = name.match(/\(([^)]+)\)/)?.[1]?.trim();
  if (beside && inLatin(beside)) return beside;
  const spelled = new Map<string, { n: number; as: string | null }>();
  for (const raw of d?.author_alternative_name ?? []) {
    const alt = typeof raw === "string" ? raw.trim() : "";
    if (!alt || !inLatin(alt) || alt.includes(",")) continue;
    const at = spelled.get(alt.toLowerCase()) ?? { n: 0, as: null };
    at.n++;
    if (!at.as && /^[A-Z\u00C0-\u00DE][a-z\u00DF-\u024F]+(?:[ -][A-Z\u00C0-\u00DE][a-z\u00DF-\u024F]+){0,3}$/.test(alt)) at.as = alt;
    spelled.set(alt.toLowerCase(), at);
  }
  let best: { n: number; as: string | null } | null = null;
  spelled.forEach((v) => {
    if (v.as && (!best || v.n > best.n)) best = v;
  });
  return (best as { as: string | null } | null)?.as ?? null;
}

// Is this the author's book? By surname, in any spelling on file; null when
// the file holds only letters we can't compare.
const nameWords = (s: string) => normTitle(s.replace(/[:(]/g, " ")).split(" ").filter((w) => w && !/^(jr|sr|ii|iii|phd|md)$/.test(w));
function byAuthor(d: Doc, author: string): boolean | null {
  const last = nameWords(author).pop();
  const known = [...(d.author_name ?? []), ...(d.author_alternative_name ?? [])].filter((n) => typeof n === "string" && LETTER.test(n));
  if (!last || !known.length) return null;
  return known.some((n) => nameWords(n).includes(last));
}

// The search's best match: same title (normalized, under any name it was
// published by) with a cover, nearest in year when the card has one; never
// a different book with a cover, nor another author's of the same name.
// S46 — among those, the one people read: "Moby Dick" is Melville's novel,
// not a comic of it that the search happened to list first. S50 — readers'
// lists decide it ("The Alchemist" is Coelho's, 11,004 lists to 768, though
// Jonson's play has more editions); editions settle a tie.
export function pickDoc(docs: Doc[], q: BookQuery): Doc | null {
  const want = normTitle(q.title);
  let same = docs.filter((d) => workNamed(d, want) || editionNamed(d, want));
  if (q.author?.trim()) {
    const by = same.map((d) => byAuthor(d, q.author as string));
    const sure = same.filter((_, i) => by[i] === true);
    same = sure.length ? sure : same.filter((_, i) => by[i] === null);
    // Only a study guide carries the exact name (4 readers), while the
    // author's own book, which the search put first, is filed under its
    // other one: Sorcerer's Stone / Philosopher's Stone, 26,098 readers.
    const top = docs[0];
    if (sure.length && !same.includes(top) && byAuthor(top, q.author) === true && readers(top) > 100 * Math.max(1, ...sure.map(readers))) same = [top];
  }
  const covered = same.filter((d) => isId(d.cover_i) || isId(edition(d)?.cover_i));
  if (covered.length === 0) return same[0] ?? null;
  if (q.year) {
    const near = covered.filter((d) => d.first_publish_year && Math.abs(d.first_publish_year - (q.year as number)) <= 1);
    if (near.length) return mostRead(near);
  }
  return mostRead(covered);
}

const readers = (d: Doc) => d.readinglog_count ?? 0;
const mostRead = (docs: Doc[]): Doc =>
  docs.reduce((a, b) => ((readers(b) - readers(a) || (b.edition_count ?? 0) - (a.edition_count ?? 0)) > 0 ? b : a));

const coverById = (n: unknown) => (isId(n) ? `${COVERS}/id/${n}-M.jpg` : null);

async function get(url: string, init: RequestInit = {}, waitMs = WAIT_MS): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), waitMs);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      credentials: "omit",
      headers: { "User-Agent": UA, Accept: "application/json" },
      // Next's data cache, as the TMDb reads use.
      next: { revalidate: 7 * 86400 },
    } as RequestInit);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const EDITION = /^OL\d+M$/;

// The cover a reader here would know it by.
// S50 — a book found by its English name but filed under another ("Män som
// hatar kvinnor") wears that English edition's cover.
// S47 — otherwise cover_i can still be any edition's: Moby-Dick's was a
// French comic's, however right the book itself was. When that edition says
// it isn't in English and Open Library offers an English one with a cover,
// that cover is used. Anything unanswered keeps cover_i.
async function coverFor(doc: Doc, want: string, waitMs: number): Promise<string | null> {
  const own = coverById(doc.cover_i);
  const best = englishEdition(doc);
  const bestCover = coverById(best?.cover_i);
  if (bestCover && (!own || !workNamed(doc, want))) return bestCover;
  // S52 — printed in English only: no other cover it could be wearing, so no
  // second question (Open Library asks for one a second).
  if (own && doc.language?.length && doc.language.every((l) => l === "eng")) return own;
  const from = doc.cover_edition_key ?? "";
  const key = (best?.key ?? "").replace(/^\/books\//, "");
  if (!own || !EDITION.test(from) || !EDITION.test(key) || key === from) return own ?? coverById(edition(doc)?.cover_i);
  const r = await get(`https://openlibrary.org/books/${from}.json`, {}, waitMs);
  const data = r?.ok ? await r.json().catch(() => null) : null;
  const langs: unknown[] = Array.isArray(data?.languages) ? data.languages.map((l: any) => l?.key) : [];
  if (!langs.length || langs.includes("/languages/eng")) return own;
  if (bestCover) return bestCover;
  const url = `${COVERS}/olid/${key}-M.jpg`;
  const has = await get(`${url}?default=false`, { method: "HEAD" }, waitMs);
  return has?.ok ? url : own;
}

export async function lookupBook(q: BookQuery, now = Date.now(), waitMs = WAIT_MS): Promise<BookCover> {
  const key = `${normTitle(q.title)}|${normTitle(q.author ?? "")}|${cleanIsbn(q.isbn) ?? ""}|${q.year ?? ""}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.value.coverUrl ? HIT_TTL : MISS_TTL)) return hit.value;

  const urls = bookLookupUrls(q);
  const isbnUrl = cleanIsbn(q.isbn) ? (urls.shift() as string) : null;
  let coverUrl: string | null = null;
  let author: string | null = q.author?.trim() || null;
  let found = false;
  if (isbnUrl) {
    const r = await get(isbnUrl, { method: "HEAD" }, waitMs);
    if (r?.ok) {
      coverUrl = isbnUrl.replace("?default=false", "");
      found = true;
    }
  }
  if (!coverUrl || !author) {
    let doc: Doc | null = null;
    for (const url of urls) {
      const r = await get(url, {}, waitMs);
      // An outage is not a miss: don't remember it.
      if (!r || !r.ok) return { coverUrl, author, found, outage: true };
      const data = await r.json().catch(() => null);
      doc = pickDoc(Array.isArray(data?.docs) ? data.docs : [], q);
      if (doc) break;
    }
    if (doc) {
      found = true;
      if (!coverUrl) coverUrl = await coverFor(doc, normTitle(q.title), waitMs);
      if (!author) author = authorName(doc);
    }
  }
  const value = { coverUrl, author, found };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: now, value });
  return value;
}

// ---------------------------------------------------------------------------
// S52 (Brad, 2026-12-28: "add that real-book check") — is this a book at all?
// A Books search could name one that doesn't exist ("Rogue Heist" by
// "Various", "Ocean's Eleven Style: The Score"); films and shows have been
// checked against TMDb since S1.5.
//
// Asked without editions, which is what makes the cover lookup slow: 0.2-1.7
// s for nine in ten, 1 s in the middle (2026-12-28), against 2-7. A translated
// book still answers, because the search reads every title a work has had:
// "Norwegian Wood" comes back as ノルウェイの森, by its own author.
//
//   true  — a book by this author answers to this title.
//   false — Open Library answered, and there's none: not a book, or not
//           this author's (the card would credit the wrong person).
//   null  — no answer, or nothing to tell by. Not a no.
//
// Checked on 168 picks from 28 live searches, 2025's books among them: every
// real book passes (one, "Saga, Volume 1", only since volume numbers are left
// off), and the six refused were two inventions, two real books under a
// made-up name, two wrongly credited. So do Beowulf by "Anonymous", Lao Tzu,
// Richard Bachman, Sorcerer's Stone, "It" and 1984.
// ---------------------------------------------------------------------------
const NOBODY = /^(various( authors)?|anonymous|anon\.?|unknown( author)?|n\/a|(multiple|several) authors)$/i;
// A name match this widely read with an author we can't match is our miss,
// not the writer's.
const WELL_READ = 200;
const realCache = new Map<string, { at: number; real: boolean }>();

// "Saga, Volume 1" is filed as "Saga, Vol. 1", "Saga Volume One" and "Saga":
// the number is left off, and the author asked for beside what remains.
const VOLUME = /[\s,:(-]+(?:volume|vol\.?|book|part|no\.|#)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|[ivx]+)\s*(?:[:),\u2013\u2014-].*)?$/i;
const withoutVolume = (title: string) => title.replace(VOLUME, "").trim() || title.trim();

const realUrl = (title: string, author: string | null) => {
  const bare = withoutVolume(title);
  const words = searchWords(bare) || bare;
  const beside = words.length <= 3 || bare !== title.trim();
  const ask: Record<string, string> = beside && author && !NOBODY.test(author) ? { title: words, author } : { q: `title:(${words})` };
  return `${SEARCH}?${new URLSearchParams({ ...ask, limit: "20", fields: "key,title,author_name,author_alternative_name,readinglog_count" }).toString()}`;
};

export function judgeReal(docs: Doc[], title: string, rawAuthor: string | null | undefined): boolean | null {
  const want = normTitle(withoutVolume(title));
  if (!want) return null;
  const named = docs.filter((d) => workNamed(d, want));
  const author = rawAuthor?.trim() || null;
  if (!author || NOBODY.test(author)) {
    if (named.length) return true;
    // "By Various" and no such title; or no author, and nothing at all.
    return author || !docs.length ? false : null;
  }
  if (docs.some((d) => byAuthor(d, author) === true)) return true;
  if (named.some((d) => byAuthor(d, author) === null)) return true;
  if (named.some((d) => readers(d) >= WELL_READ)) return null;
  return false;
}

export async function isRealBook(title: string, author?: string | null, waitMs = 6000, now = Date.now()): Promise<boolean | null> {
  const key = `${normTitle(title)}|${normTitle(author ?? "")}`;
  const hit = realCache.get(key);
  if (hit && now - hit.at < (hit.real ? HIT_TTL : MISS_TTL)) return hit.real;
  const r = await get(realUrl(title, author?.trim() || null), {}, waitMs);
  const data = r?.ok ? await r.json().catch(() => null) : null;
  if (!Array.isArray(data?.docs)) return null;
  const real = judgeReal(data.docs, title, author);
  if (real === null) return null;
  if (realCache.size >= CACHE_MAX) realCache.delete(realCache.keys().next().value as string);
  realCache.set(key, { at: now, real });
  return real;
}
