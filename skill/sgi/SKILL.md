---
name: sgi
description: 只從創價學會官方網站查資料並回答：日蓮大聖人御書、法華經並開結、佛教哲學大辭典、創價學會全球網、池田大作官方網站、台灣創價學會。使用者問御書、法華經、佛法名詞、池田先生的指導或箴言、創價學會的教學，或要查證一段話的出處時使用。Use for questions about Nichiren's writings (Gosho), the Lotus Sutra, Buddhist terms, Daisaku Ikeda's guidance or SGI study material, answering only from official Soka Gakkai sources in Traditional Chinese.
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/sgi.mjs" *)
---

# 創價學會官方資料

**動手查之前，先讀這份 SKILL.md 旁邊的 `rules.md`，回答時全程遵守。** 要查證引文、準備御書研讀、解釋名詞、找池田先生的指導時，照 `workflows.md` 的步驟做。

## 怎麼查

用 Node.js 22 以上執行這份 SKILL.md 旁邊的 `sgi.mjs`：

```bash
node "${CLAUDE_SKILL_DIR}/sgi.mjs" search 開目抄 --sources gosho
node "${CLAUDE_SKILL_DIR}/sgi.mjs" read gosho/1/229
node "${CLAUDE_SKILL_DIR}/sgi.mjs" define 一念三千
```

`${CLAUDE_SKILL_DIR}` 沒有自動換成路徑的話，換成這份 SKILL.md 所在的資料夾。

| 指令 | 做什麼 |
|---|---|
| `search <關鍵字…> [--sources gosho,lotus_sutra,twsgi,sokaglobal,daisakuikeda] [--page N]` | 查關鍵字，只回標題、出處、摘要和 refs |
| `search <關鍵字…> [--sources …] --all` | 自己翻完所有頁，只回標題、位置和 refs（沒有摘要）；同一篇御書合併成一筆 |
| `read <ref 或網址> [--part N]` | 讀原文，每次都從官網現抓 |
| `read <ref 或網址…> --match <詞>` | 只回提到那個詞的段落，不回全文；一次最多 40 個 ref，用空格隔開 |
| `define <詞> [--page N]` | 查佛教哲學大辭典 |
| `status` | 看本機索引建到哪裡 |

結果是 JSON，就是 rules.md 和 workflows.md 說的 search、read、define。出錯時訊息在 stderr、結束碼 1。

## 一個詞在很多地方出現時

要整理「某個詞在所有來源出現的地方」這種會查到幾十篇的題目，用這兩個指令，不要自己寫迴圈，也不要把 JSON 接到 `jq`、`grep` 去篩：

```bash
node "${CLAUDE_SKILL_DIR}/sgi.mjs" search 一念三千 --all
node "${CLAUDE_SKILL_DIR}/sgi.mjs" read gosho/1/424 gosho/3/378 sokaglobal/… --match 一念三千
```

1. `search … --all` 拿到完整清單。每個來源的 `pages` 是翻了幾頁；`has_more` 還是 true 表示清單不完整：翻到上限（50 頁）還沒完，或翻到一半有一頁失敗（這時同一個來源會有 `error`）。要跟使用者說清單不完整。
2. 從清單挑要看的 refs，交給 `read … --match`。每筆結果的 `matches` 是提到那個詞的段落，`field` 說明是哪一種文字：`classical` 文言、`vernacular` 白話或語體、`original` 法華經原文、`body` 文章內文、`footnotes` 腳註。讀不到的那筆會有 `error`，其他筆照回。
3. 很長的段落只留那個詞前後各 150 字，前後有刪節會加「…」。有「…」的不是完整段落，要引用完整原文就用 `read <ref>` 讀那一頁。
4. `--match` 只找一模一樣的字，`matches` 是空的不代表那一頁沒談到這件事。

這個程式只連 4 個官方網站。如果因為沙盒不能連網而失敗（例如 `fetch failed`、`ENOTFOUND`），告訴使用者要允許連網；Codex 是在 `~/.codex/config.toml` 加 `[sandbox_workspace_write]` 和 `network_access = true`。

## 創價學會全球網、池田大作官方網站

這兩個網站沒有站內搜尋，要先建本機索引，search 才查得到。沒建的話，search 結果的 sources 會寫「沒有建這個網站的索引」。這時：

1. 告訴使用者可以打 `/sgi:setup` 建索引，第一次約 35 分鐘。使用者直接請你建的話，照旁邊 `setup/SKILL.md` 的步驟做。
2. 沒有索引時，可以用網路搜尋找網址，但只能查這兩個網域（`site:www.sokaglobal.org`、`site:www.daisakuikeda.org`），找到網址後用 `read <網址>` 讀原文。網路搜尋的摘要不能拿來回答，一定要 read 讀過才能引用。
3. 使用者自己貼這兩個網站的網址，就直接 `read`。

## 不要用其他來源

這些規則要靠你自己遵守，程式擋不住。除了上面第 2 點找網址，不要用網路搜尋或抓網頁去讀其他網站；其他宗派、個人部落格、百科的解釋都不要拿來回答。
