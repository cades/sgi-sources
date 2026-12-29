import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ensureSchema, replacePageDocs } from "../src/db.ts";
import type { FetchText } from "../src/http.ts";
import { VOLUMES, WISDOM_PATH, wisdomBookLocation } from "../src/sources/wisdom-book.ts";
import { read, search } from "../src/tools.ts";
import { sqliteDb } from "./sqlite-db.ts";

const locationOf = (page: string) => wisdomBookLocation(`${WISDOM_PATH}/${page}.html`);
const book = (volume: "第一冊" | "第二冊" | "第三冊", page: number) => {
  const [name, edition] = {
    第一冊: ["第一部　幸福的指針", 2021],
    第二冊: ["第二部　人間革命的實踐", 2022],
    第三冊: ["第三部　廣宣流布與世界和平", 2025],
  }[volume];
  return `《創造幸福與和平的智慧》${name}，第 ${page} 頁起（台灣 ${edition} 年一版）`;
};

test("每冊的第一篇和最後一篇", () => {
  assert.equal(locationOf("preface"), book("第一冊", 5));
  assert.equal(locationOf("chapter-1-1"), book("第一冊", 21));
  assert.equal(locationOf("chapter-10-12"), book("第一冊", 305));
  assert.equal(locationOf("chapter-11-1"), book("第二冊", 15));
  assert.equal(locationOf("chapter-20-22"), book("第二冊", 337));
  assert.equal(locationOf("chapter-21-1"), book("第三冊", 17));
  assert.equal(locationOf("chapter-31-32"), book("第三冊", 433));
  assert.equal(locationOf("conclusion-7"), book("第三冊", 452));
});

test("不是書裡的文章就沒有頁數，不會猜", () => {
  for (const page of ["chapter-1-0", "chapter-1-8", "chapter-32-1", "chapter-1", "conclusion", "conclusion-8", "preface-1", "other"]) {
    assert.equal(locationOf(page), null, page);
  }
  assert.equal(wisdomBookLocation(`${WISDOM_PATH}.html`), null);
  assert.equal(wisdomBookLocation("resources/study-materials/buddhist-study/another-book/chapter-1-1.html"), null);
});

test("表抄得完整：31 章都在，每冊的頁數從頭到尾遞增", () => {
  const groups = VOLUMES.flatMap(({ startPages }) => Object.keys(startPages));
  assert.deepEqual(groups, ["preface", ...Array.from({ length: 31 }, (_, i) => `chapter-${i + 1}`), "conclusion"]);
  assert.deepEqual(VOLUMES.map(({ startPages }) => Object.values(startPages).flat().length), [103, 109, 154]);
  for (const { name, startPages } of VOLUMES) {
    const pages = Object.values(startPages).flat();
    pages.forEach((page, i) => assert.ok(i === 0 || page > pages[i - 1], `${name} 第 ${page} 頁`));
  }
});

const ref = `sokaglobal/${WISDOM_PATH}/chapter-3-4.html`;
const url = `https://www.sokaglobal.org/cht/${WISDOM_PATH}/chapter-3-4.html`;
const noWeb: FetchText = async () => assert.fail("不該連網");

test("read：書裡的文章附上實體書的冊數和頁數，其他文章沒有這個欄位", async () => {
  const serve: FetchText = async () => readFileSync(new URL("./fixtures/sokaglobal/wisdom-chapter.html", import.meta.url), "utf8");
  const article = await read(serve, { ref });
  assert.equal("printed_in" in article && article.printed_in, book("第一冊", 76));
  const other = await read(serve, { ref: "sokaglobal/resources/study-materials/sample.html" });
  assert.ok(!("printed_in" in other));
});

test("search：書裡的文章附上頁數，不用重建索引", async () => {
  const db = sqliteDb();
  await ensureSchema(db);
  const doc = { section: null, date: null, source: null, body: "提到幸福的內文" };
  const other = "https://www.sokaglobal.org/cht/resources/study-materials/sample.html";
  await db.batch([
    ...(await replacePageDocs(db, "sokaglobal", url, 1, [{ ...doc, key: ref, url, title: "書裡的一篇" }])),
    ...(await replacePageDocs(db, "sokaglobal", other, 1, [
      { ...doc, key: "sokaglobal/resources/study-materials/sample.html", url: other, title: "別的教材", body: "也提到幸福" },
    ])),
  ]);
  const { results } = await search(noWeb, { query: "幸福", sources: ["sokaglobal"] }, db);
  const printedIn = Object.fromEntries((results as { title: string; printed_in?: string }[]).map((r) => [r.title, r.printed_in]));
  assert.deepEqual(printedIn, { 書裡的一篇: book("第一冊", 76), 別的教材: undefined });
});
