/**
 * Where each web article of 《創造幸福與和平的智慧》 starts in the printed Taiwan edition (財團法人創價文教基金會).
 *
 * Only page numbers, taken from the printed contents pages; no titles or text of the book belong here. Articles are
 * looked up by the chapter and article number in their URL, never by title: the web and the book number them the same
 * way, while the wording of some titles differs.
 */
const BOOK = "《創造幸福與和平的智慧》";

export const WISDOM_PATH = "resources/study-materials/buddhist-study/the-wisdom-for-creating-happiness-and-peace";

type Volume = {
  /** As printed on the cover. */
  name: string;
  /** Another edition may have other page numbers. */
  edition: string;
  isbn: string;
  /** Start pages by the part of the URL before the article number; the first number is article 1. */
  startPages: Record<string, readonly number[]>;
};

/** Each volume starts its own page numbering. */
export const VOLUMES: readonly Volume[] = [
  {
    name: "第一部　幸福的指針",
    edition: "2021 年一版",
    isbn: "978-957-9566-71-1",
    startPages: {
      preface: [5],
      "chapter-1": [21, 25, 28, 30, 33, 36, 41],
      "chapter-2": [45, 47, 49, 50, 52, 54, 57, 61],
      "chapter-3": [65, 68, 72, 76, 80, 86, 93, 95, 99, 101, 103, 106, 109, 111, 113, 117, 119, 120, 123, 124],
      "chapter-4": [127, 129, 131, 132, 134, 138, 141, 143, 146, 147],
      "chapter-5": [151, 155, 157, 158, 161, 164, 166, 168, 170, 175],
      "chapter-6": [179, 182, 184, 186, 188, 190, 194, 195, 197, 198],
      "chapter-7": [201, 203, 204, 207, 209, 211, 213, 215],
      "chapter-8": [217, 219, 222, 224, 226, 229, 234, 237, 241],
      "chapter-9": [247, 253, 256, 258, 260, 263, 265, 270],
      "chapter-10": [275, 279, 281, 283, 285, 291, 294, 296, 298, 300, 303, 305],
    },
  },
  {
    name: "第二部　人間革命的實踐",
    edition: "2022 年一版",
    isbn: "978-957-9566-98-8",
    startPages: {
      "chapter-11": [15, 16, 18, 22, 26, 27, 31, 35],
      "chapter-12": [39, 41, 44, 48, 52, 55, 57, 60, 61],
      "chapter-13": [65, 67, 71, 73, 78, 80],
      "chapter-14": [93, 97, 99, 102, 103, 106, 108, 109, 113],
      "chapter-15": [115, 117, 119, 122, 123, 125, 126, 129, 131, 133, 135, 138, 140, 142, 145, 147, 149],
      "chapter-16": [157, 160, 164, 168, 170, 172, 175, 177, 181, 183, 185],
      "chapter-17": [189, 192, 193, 196, 198, 202, 205],
      "chapter-18": [207, 212, 214, 217, 222, 223, 232, 235, 240, 242],
      "chapter-19": [245, 248, 252, 256, 259, 260, 263, 265, 269, 272],
      "chapter-20": [
        279, 282, 284, 286, 289, 291, 295, 298, 302, 303, 308, 310, 314, 316, 319, 323, 325, 327, 330, 333,
        335, 337,
      ],
    },
  },
  {
    name: "第三部　廣宣流布與世界和平",
    edition: "2025 年一版",
    isbn: "978-626-98492-7-7",
    startPages: {
      "chapter-21": [17, 20, 23, 24, 28, 32, 36, 38],
      "chapter-22": [41, 48, 52, 56, 59, 61, 64],
      "chapter-23": [69, 71, 73, 75, 77, 80, 81, 83, 85, 88, 89, 92, 94, 98],
      "chapter-24": [101, 103, 108, 112, 114, 118, 121, 124, 127, 129],
      "chapter-25": [131, 134, 138, 142, 144, 145, 147, 148, 149, 151],
      "chapter-26": [157, 160, 163, 165, 167, 169, 170, 172, 174, 176, 178, 180],
      "chapter-27": [183, 186, 188, 191, 194, 200, 203, 207],
      "chapter-28": [
        209, 212, 214, 215, 220, 222, 227, 230, 233, 235, 239, 242, 246, 248, 251, 256, 258, 261, 264, 269,
        273, 276, 279, 280, 283, 285, 288,
      ],
      "chapter-29": [291, 294, 298, 302, 304, 306, 308, 312],
      "chapter-30": [315, 320, 323, 325, 327, 332, 334, 335, 337, 339, 341],
      "chapter-31": [
        345, 348, 350, 353, 356, 358, 360, 362, 364, 366, 368, 371, 374, 375, 379, 381, 384, 388, 390, 393,
        396, 401, 406, 408, 411, 413, 416, 419, 427, 429, 430, 433,
      ],
      conclusion: [437, 440, 442, 444, 445, 447, 452],
    },
  },
];

const ARTICLE = /^(preface|chapter-\d+|conclusion)(?:-(\d+))?\.html$/;

/** E.g. 「《創造幸福與和平的智慧》第一部　幸福的指針，第 21 頁起（台灣 2021 年一版）」, or null when the path is not an article of the book. */
export function wisdomBookLocation(refPath: string): string | null {
  if (!refPath.startsWith(`${WISDOM_PATH}/`)) return null;
  const [, group, article] = refPath.slice(WISDOM_PATH.length + 1).match(ARTICLE) ?? [];
  if (!group || (group === "preface") !== (article === undefined)) return null;
  for (const { name, edition, startPages } of VOLUMES) {
    const page = startPages[group]?.[Number(article ?? 1) - 1];
    if (page) return `${BOOK}${name}，第 ${page} 頁起（台灣 ${edition}）`;
  }
  return null;
}
