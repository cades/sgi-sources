import { type Db, indexStatus, searchIndex } from "./db.ts";
import { type FetchText, SourceError } from "./http.ts";
import { formatRef, parseRef, type Ref } from "./refs.ts";
import {
  dictionaryUrl,
  type GoshoField,
  type GoshoPageId,
  goshoPageUrl,
  goshoSearchUrl,
  parseDictionarySearch,
  parseGoshoPage,
  parseGoshoSearch,
  parseSutraPage,
  parseSutraSearch,
  sutraPageUrl,
  sutraSearchUrl,
} from "./sources/sgilibrary.ts";
import { daisakuikeda } from "./sources/daisakuikeda.ts";
import type { IndexedSite } from "./sources/indexed-site.ts";
import { indexedSite } from "./sources/indexed-sites.ts";
import { sokaglobal } from "./sources/sokaglobal.ts";
import { parseTwsgiArticle, parseTwsgiSearch, twsgiBuddhaUrl, twsgiNewsUrl, twsgiSearchUrl } from "./sources/twsgi.ts";

export const SEARCH_SOURCES = ["gosho", "lotus_sutra", "twsgi", "sokaglobal", "daisakuikeda"] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

const SNIPPET_CHARS = 160;
const PREVIEW_CHARS = 80;
const PART_CHARS = 5000;
const PASSAGE_MAX_CHARS = 400;
const PASSAGE_CONTEXT_CHARS = 150;
/** The furthest page `search` accepts, so `searchAll` stops there too. */
export const MAX_SEARCH_PAGE = 50;

const GOSHO = { source: "御書", category: "原典" } as const;
const SUTRA = { source: "法華經並開結", category: "原典" } as const;
const DICTIONARY = { source: "佛教哲學大辭典", category: "辭典" } as const;
const TWSGI = { source: "台灣創價學會", category: "台灣學會消息" } as const;
const OFFICIAL_GUIDANCE = "官方指導";
const INDEX_PAGE_SIZE = 10;

const GOSHO_FIELDS: [GoshoField, string][] = [
  ["name", "篇名"],
  ["classical", "文言文"],
  ["vernacular", "白話文"],
];

export function snippetAround(text: string, query: string, size = SNIPPET_CHARS): string {
  const flat = text.replace(/\s*\n\s*/g, " ");
  const positions = query.split(/\s+/).map((term) => flat.indexOf(term)).filter((index) => index >= 0);
  const start = positions.length ? Math.max(0, Math.min(...positions) - 40) : 0;
  const end = start + size;
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

export function splitParts(text: string, max = PART_CHARS): string[] {
  const parts: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    for (let offset = 0; offset < Math.max(line.length, 1); offset += max) {
      const piece = line.slice(offset, offset + max);
      if (current && current.length + 1 + piece.length > max) {
        parts.push(current);
        current = piece;
      } else {
        current = current ? `${current}\n${piece}` : piece;
      }
    }
  }
  if (current || parts.length === 0) parts.push(current);
  return parts;
}

/** The paragraphs of `text` that mention `term`; a long paragraph is cut down to the text around each mention. */
export function passagesWith(text: string, term: string): string[] {
  return text
    .split("\n")
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.includes(term))
    .flatMap((paragraph) => {
      if (paragraph.length <= PASSAGE_MAX_CHARS) return [paragraph];
      const spans: [number, number][] = [];
      for (let at = paragraph.indexOf(term); at >= 0; at = paragraph.indexOf(term, at + term.length)) {
        const start = Math.max(0, at - PASSAGE_CONTEXT_CHARS);
        const end = Math.min(paragraph.length, at + term.length + PASSAGE_CONTEXT_CHARS);
        const previous = spans.at(-1);
        if (previous && start <= previous[1]) previous[1] = end;
        else spans.push([start, end]);
      }
      return spans.map(([start, end]) => `${start > 0 ? "…" : ""}${paragraph.slice(start, end)}${end < paragraph.length ? "…" : ""}`);
    });
}

const volumeLabel = (volume: string) => (volume === "別冊" ? "別冊" : `第 ${volume} 冊`);

function splitGoshoTitle(raw: string) {
  const match = raw.match(/^\((\w+)\)\s*(.*)$/);
  return match ? { number: match[1], title: match[2] } : { number: null, title: raw };
}

/** sgilibrary returns page 1 again when asked past the last page, so a page that comes back different is empty. */
const onRequestedPage = <T>(returnedPage: number, requestedPage: number, items: T[]) =>
  returnedPage === requestedPage ? items : [];

async function searchGosho(fetchText: FetchText, query: string, page: number) {
  const fields = await Promise.all(
    GOSHO_FIELDS.map(async ([field, label]) => {
      const result = parseGoshoSearch(await fetchText(goshoSearchUrl(query, field, page)));
      return { label, total: result.total, totalPages: result.totalPages, hits: onRequestedPage(result.page, page, result.hits) };
    }),
  );

  type Group = { number: string | null; title: string; volume: string; pages: Set<number>; matchedIn: Set<string>; snippet: string; preview: string };
  const groups = new Map<string, Group>();
  for (const { label, hits } of fields) {
    for (const hit of hits) {
      const { number, title } = splitGoshoTitle(hit.title);
      const key = `${hit.volume}|${title}`;
      const group = groups.get(key) ?? { number, title, volume: hit.volume, pages: new Set(), matchedIn: new Set(), snippet: "", preview: "" };
      group.number ??= number;
      group.pages.add(hit.page);
      group.matchedIn.add(label);
      if (label === "篇名") group.preview ||= snippetAround(hit.snippet, "", SNIPPET_CHARS);
      else group.snippet ||= snippetAround(hit.snippet, query);
      groups.set(key, group);
    }
  }

  const results = [...groups.values()].map((group) => {
    const pages = [...group.pages].sort((a, b) => a - b);
    const refs = pages.map((p) => formatRef({ kind: "gosho", volume: group.volume, page: p }));
    return {
      ...GOSHO,
      title: group.title,
      number: group.number,
      location: `${volumeLabel(group.volume)}，第 ${pages.join("、")} 頁`,
      matched_in: [...group.matchedIn],
      snippet: group.snippet || group.preview,
      refs,
      url: goshoPageUrl({ volume: group.volume, page: pages[0] }),
    };
  });
  const totals = Object.fromEntries(fields.map(({ label, total }) => [label, total]));
  const hasMore = fields.some(({ totalPages }) => page < totalPages);
  return { summary: { source: GOSHO.source, totals, has_more: hasMore }, results };
}

async function searchSutra(fetchText: FetchText, query: string, page: number) {
  const result = parseSutraSearch(await fetchText(sutraSearchUrl(query, page)));
  const results = onRequestedPage(result.page, page, result.hits).map((hit) => ({
    ...SUTRA,
    title: !hit.chapter || hit.chapter.includes(hit.sutra) ? hit.chapter || hit.sutra : `${hit.sutra} ${hit.chapter}`,
    location: `${hit.scroll ? `卷 ${hit.scroll}，` : ""}第 ${hit.page} 頁`,
    refs: [formatRef({ kind: "sutra", page: hit.page })],
    url: sutraPageUrl(hit.page),
  }));
  return { summary: { source: SUTRA.source, totals: { 原文: result.total }, has_more: page < result.totalPages }, results };
}

async function searchTwsgi(fetchText: FetchText, query: string, page: number) {
  const result = parseTwsgiSearch(await fetchText(twsgiSearchUrl(query, page)));
  const onPage = result.page === page;
  const results = onRequestedPage(result.page, page, result.hits).map((hit) => ({
    ...TWSGI,
    title: hit.title,
    date: hit.date,
    refs: [formatRef({ kind: "twsgi-news", id: hit.id })],
    url: twsgiNewsUrl(hit.id),
  }));
  return { summary: { source: TWSGI.source, has_more: onPage && result.hasMore }, results };
}

type SearchOutcome = { summary: { source: string } & Record<string, unknown>; results: object[] };
type Searcher = (fetchText: FetchText, query: string, page: number, db: Db | null) => Promise<SearchOutcome>;

/** `printed_in` only when the page is known, so its absence never reads as "not in the book". */
function printedIn(site: IndexedSite, refPath: string) {
  const location = site.printedIn?.(refPath);
  return location ? { printed_in: location } : {};
}

const NO_INDEX_NOTE = "沒有建這個網站的索引，所以沒有搜尋；查不到不代表網站上沒有";

function indexStatusNote({ checked, pending }: { checked: boolean; pending: number }) {
  if (!checked) return "索引還沒建立，查不到不代表網站上沒有";
  if (pending > 0) return `索引建立中，還有 ${pending} 頁沒抓，查不到不代表網站上沒有`;
  return null;
}

const searchIndexedSite =
  (site: IndexedSite): Searcher =>
  async (_fetchText, query, page, db) => {
    if (!db) return { summary: { source: site.label, has_more: false, index: NO_INDEX_NOTE }, results: [] };
    const [found, status] = await Promise.all([
      searchIndex(db, site.id, query, page, INDEX_PAGE_SIZE),
      indexStatus(db, site.id, Date.now()),
    ]).catch((error: unknown) => {
      if (String(error).includes("no such table")) return [{ hits: [], hasMore: false }, { checked: false, pending: 0 }] as const;
      throw error;
    });
    const note = indexStatusNote(status);
    return {
      summary: { source: site.label, has_more: found.hasMore, ...(note ? { index: note } : {}) },
      results: found.hits.map((hit) => ({
        source: site.label,
        category: OFFICIAL_GUIDANCE,
        title: hit.title,
        section: hit.section,
        date: hit.date,
        published_in: hit.source,
        ...printedIn(site, hit.key.slice(site.id.length + 1)),
        snippet: hit.excerpt.replace(/\s*\n\s*/g, " "),
        refs: [hit.key],
        url: hit.url,
      })),
    };
  };

const SEARCHERS: Record<SearchSource, Searcher> = {
  gosho: searchGosho,
  lotus_sutra: searchSutra,
  twsgi: searchTwsgi,
  sokaglobal: searchIndexedSite(sokaglobal),
  daisakuikeda: searchIndexedSite(daisakuikeda),
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function search(
  fetchText: FetchText,
  { query, sources = [...SEARCH_SOURCES], page = 1 }: { query: string; sources?: readonly SearchSource[]; page?: number },
  db: Db | null = null,
) {
  const outcomes = await Promise.all(
    [...new Set(sources)].map(async (source) => {
      try {
        return await SEARCHERS[source](fetchText, query, page, db);
      } catch (error) {
        return { summary: { source, error: errorMessage(error) }, results: [] };
      }
    }),
  );
  return {
    query,
    page,
    sources: outcomes.map(({ summary }) => summary),
    results: outcomes.flatMap(({ results }) => results),
  };
}

type GoshoResult = Awaited<ReturnType<typeof searchGosho>>["results"][number];

const goshoPageOf = (ref: string) => parseRef(ref) as Extract<Ref, { kind: "gosho" }>;
const volumeOrder = (volume: string) => (volume === "別冊" ? Number.MAX_SAFE_INTEGER : Number(volume));

/** Each results page groups a letter on its own, so a letter found on several pages comes back several times. */
function mergeGoshoLetters(results: GoshoResult[]): GoshoResult[] {
  const letters = new Map<string, GoshoResult>();
  for (const result of results) {
    const { volume } = goshoPageOf(result.refs[0]);
    const key = `${volume}|${result.title}`;
    const seen = letters.get(key);
    if (!seen) {
      letters.set(key, result);
      continue;
    }
    const pages = [...new Set([...seen.refs, ...result.refs].map((ref) => goshoPageOf(ref).page))].sort((a, b) => a - b);
    letters.set(key, {
      ...seen,
      number: seen.number ?? result.number,
      location: `${volumeLabel(volume)}，第 ${pages.join("、")} 頁`,
      matched_in: [...new Set([...seen.matched_in, ...result.matched_in])],
      refs: pages.map((page) => formatRef({ kind: "gosho", volume, page })),
      url: goshoPageUrl({ volume, page: pages[0] }),
    });
  }
  return [...letters.values()].sort((a, b) => {
    const [first, second] = [goshoPageOf(a.refs[0]), goshoPageOf(b.refs[0])];
    return volumeOrder(first.volume) - volumeOrder(second.volume) || first.page - second.page;
  });
}

const withoutSnippet = ({ snippet: _snippet, ...rest }: { snippet?: unknown }) => rest;

/** Every page of results for each source, as a list to pick from: titles, places and refs, without snippets. */
export async function searchAll(
  fetchText: FetchText,
  { query, sources = [...SEARCH_SOURCES] }: { query: string; sources?: readonly SearchSource[] },
  db: Db | null = null,
) {
  const outcomes = await Promise.all(
    [...new Set(sources)].map(async (source) => {
      const results: object[] = [];
      let firstSummary: SearchOutcome["summary"] | undefined;
      for (let page = 1; ; page++) {
        const found = await search(fetchText, { query, sources: [source], page }, db);
        const summary: SearchOutcome["summary"] = found.sources[0];
        firstSummary ??= summary;
        results.push(...found.results);
        const hasMore = summary.has_more === true;
        if (hasMore && page < MAX_SEARCH_PAGE) continue;
        const failedPartway = "error" in summary && page > 1;
        return {
          summary: { ...firstSummary, ...("error" in summary ? { error: summary.error } : {}), has_more: hasMore || failedPartway, pages: page },
          results: source === "gosho" ? mergeGoshoLetters(results as GoshoResult[]) : results,
        };
      }
    }),
  );
  return {
    query,
    sources: outcomes.map(({ summary }) => summary),
    results: outcomes.flatMap(({ results }) => results.map(withoutSnippet)),
  };
}

const goshoRef = (id: GoshoPageId | null) => (id ? formatRef({ kind: "gosho", ...id }) : null);

async function readGosho(fetchText: FetchText, ref: Extract<Ref, { kind: "gosho" }>) {
  const page = parseGoshoPage(await fetchText(goshoPageUrl(ref)));
  if (!page) throw new SourceError(`御書沒有這一頁：${formatRef(ref)}`);
  const atStart = page.page <= page.letterRange.first;
  const atEnd = page.page >= page.letterRange.last;
  return {
    ...GOSHO,
    ref: formatRef(ref),
    url: goshoPageUrl(ref),
    title: page.title,
    number: page.number,
    date: page.date,
    age: page.age,
    recipient: page.recipient,
    location: `${volumeLabel(page.volume)}，第 ${page.page} 頁（本篇第 ${page.letterRange.first}–${page.letterRange.last} 頁）`,
    classical: page.classical,
    vernacular: page.vernacular,
    prev: atStart ? null : goshoRef(page.prev),
    next: atEnd ? null : goshoRef(page.next),
    previous_letter_last_page: atStart ? goshoRef(page.prev) : null,
    next_letter_first_page: atEnd ? goshoRef(page.next) : null,
  };
}

async function readSutra(fetchText: FetchText, ref: Extract<Ref, { kind: "sutra" }>) {
  const page = parseSutraPage(await fetchText(sutraPageUrl(ref.page)));
  if (!page) throw new SourceError(`法華經沒有這一頁：${formatRef(ref)}`);
  return {
    ...SUTRA,
    ref: formatRef(ref),
    url: sutraPageUrl(ref.page),
    sutra: page.sutra,
    scroll: page.scroll,
    chapter: page.chapter,
    chapter_no: page.chapterNo,
    location: `第 ${page.page} 頁`,
    original: page.original,
    vernacular: page.vernacular,
    prev: page.prev ? formatRef({ kind: "sutra", page: page.prev }) : null,
    next: page.next ? formatRef({ kind: "sutra", page: page.next }) : null,
  };
}

async function readTwsgi(fetchText: FetchText, ref: Extract<Ref, { kind: "twsgi-news" | "twsgi-buddha" }>, part: number, partChars: number) {
  const url = ref.kind === "twsgi-news" ? twsgiNewsUrl(ref.id) : twsgiBuddhaUrl(ref.id);
  const article = parseTwsgiArticle(await fetchText(url));
  if (!article) throw new SourceError(`找不到這篇文章：${formatRef(ref)}`);
  const parts = splitParts(article.body, partChars);
  if (part > parts.length) throw new SourceError(`這篇只有 ${parts.length} 段`);
  return {
    ...TWSGI,
    ref: formatRef(ref),
    url,
    title: article.title,
    date: article.date,
    part,
    parts: parts.length,
    body: parts[part - 1],
  };
}

async function readIndexed(fetchText: FetchText, ref: Extract<Ref, { kind: "indexed" }>, part: number, partChars: number) {
  const site = indexedSite(ref.site);
  const url = site?.fetchUrlFor(ref.path);
  if (!site || !url) throw new SourceError(`看不懂「${formatRef(ref)}」`);
  const article = site.articleFor(ref.path, await fetchText(url));
  if (!article) throw new SourceError(`這一頁沒有可讀的內文：${formatRef(ref)}`);
  const parts = splitParts(article.body, partChars);
  if (part > parts.length) throw new SourceError(`這篇只有 ${parts.length} 段`);
  const asRef = (link: string | null) => {
    const path = link ? site.refPathFor(new URL(link)) : null;
    return path ? formatRef({ kind: "indexed", site: site.id, path }) : link;
  };
  const isLastPart = part === parts.length;
  return {
    source: site.label,
    category: OFFICIAL_GUIDANCE,
    ref: formatRef(ref),
    url: article.url ?? url,
    title: article.title,
    section: article.section,
    date: article.date,
    published_in: article.source,
    ...printedIn(site, ref.path),
    part,
    parts: parts.length,
    body: parts[part - 1],
    ...(isLastPart && article.footnotes.length ? { footnotes: article.footnotes } : {}),
    prev: asRef(article.prev),
    next: asRef(article.next),
  };
}

async function readParts(fetchText: FetchText, input: string, part: number, partChars: number) {
  const ref = parseRef(input);
  switch (ref.kind) {
    case "gosho":
      return readGosho(fetchText, ref);
    case "sutra":
      return readSutra(fetchText, ref);
    case "twsgi-news":
    case "twsgi-buddha":
      return readTwsgi(fetchText, ref, part, partChars);
    case "indexed":
      return readIndexed(fetchText, ref, part, partChars);
  }
}

export const read = (fetchText: FetchText, { ref, part = 1 }: { ref: string; part?: number }) =>
  readParts(fetchText, ref, part, PART_CHARS);

const TEXT_FIELDS = ["classical", "original", "vernacular", "body", "footnotes"] as const;
const PART_FIELDS = ["part", "parts"] as const;

/** The same page or article as `read`, whole, with its text replaced by the passages that mention `match`. */
export async function readMatches(fetchText: FetchText, { ref, match }: { ref: string; match: string }) {
  const page: Record<string, unknown> = await readParts(fetchText, ref, 1, Number.POSITIVE_INFINITY);
  const matches = TEXT_FIELDS.flatMap((field) =>
    [page[field] ?? []].flat().flatMap((text) => passagesWith(String(text), match).map((passage) => ({ field, text: passage }))),
  );
  const omitted: readonly string[] = [...TEXT_FIELDS, ...PART_FIELDS];
  return { ...Object.fromEntries(Object.entries(page).filter(([key]) => !omitted.includes(key))), matches };
}

export async function define(fetchText: FetchText, { term, page = 1 }: { term: string; page?: number }) {
  const result = parseDictionarySearch(await fetchText(dictionaryUrl(term, page)));
  const entries = onRequestedPage(result.page, page, result.entries);
  const exact = entries.find((entry) => entry.term === term) ?? null;
  const others = entries.filter((entry) => entry !== exact);
  return {
    ...DICTIONARY,
    term,
    url: dictionaryUrl(term, page),
    total: result.total,
    page,
    has_more: page < result.totalPages,
    entry: exact,
    related: exact
      ? others.map((entry) => ({ term: entry.term, preview: snippetAround(entry.text, "", PREVIEW_CHARS) }))
      : others,
  };
}
