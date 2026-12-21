
## 1. Desktop parity (1280×800, DPR 1, reducedMotion reduce)

- ASSERT guest mode active: "ok"
- bid state: disabled map (pass/1/2/3): {"bid-pass":false,"bid-1":true,"bid-2":false,"bid-3":false}
- ASSERT seed B: bid 1 disabled: "ok"
- ASSERT seed B: bid 2 enabled: "ok"
- ASSERT seed B: bid 3 enabled: "ok"
- bid state: multiplier total: "×1"
- ASSERT seed B: multiplier total reads ×1: "ok"
- bid state: multiplier chips: ["🔔 1"]
- ASSERT seed B: the bid chip 🔔 1: "ok"
- bid state: seat bubbles: {"seat1":"🔔 1","seat2":"Pass"}
- ASSERT seed B: Shark bubble 🔔 1: "ok"
- ASSERT seed B: Maniac bubble Pass: "ok"
- bid state: kitty slot states: ["facedown","facedown","facedown"]
- ASSERT seed B: the three kitty slots are face-down: "ok"
- bid state: caption: "bid × bombs · the Landlord pays or collects double"
- ASSERT seed B: bidding caption: "ok"
- bid state: leftmost hand card id: "joker:red"
- ASSERT seed B: the fanned hand starts with a joker on the left: "ok"
- ASSERT guest mode active: "ok"
- ASSERT seed L: 20 hand cards after the award: "ok"
- play state: multiplier total: "×12"
- ASSERT seed L: multiplier total reads ×12: "ok"
- play state: multiplier chips: ["🔔 3","💣 ×2","👑 ×2"]
- ASSERT seed L: bid + bomb + crown chips: "ok"
- play state: lead combo tag: "Bomb"
- ASSERT seed L: the lead combo tag reads Bomb: "ok"
- play state: lead author: "Maniac"
- play state: readout: "Rocket beats Bomb."
- ASSERT seed L: readout says the rocket beats the bomb: "ok"
- play state: picked buttons: [{"id":"joker:red","pressed":"true"},{"id":"joker:black","pressed":"true"}]
- ASSERT seed L: both jokers selected: "ok"
- ASSERT seed L: both joker buttons carry aria-pressed="true": "ok"
- play state: kitty slot states: ["card","card","card"]
- ASSERT seed L: the three kitty slots are face-up: "ok"
- play state: badge img srcs: ["http://localhost:2000/images/fight-the-landlord/badge-landlord.webp","http://localhost:2000/images/fight-the-landlord/badge-farmer.webp","http://localhost:2000/images/fight-the-landlord/badge-farmer.webp"]
- ASSERT seed L: three badge images resolve: "ok"
- ASSERT seed L: my seat carries the Landlord badge: "ok"
- ASSERT seed L: both rivals carry the Farmer badge: "ok"
- play state: pass/hint/play bar visible: true
- ASSERT seed L: the Pass/Hint/Play bar is visible: "ok"

## 1b. Big Two before/after pairs (byte copies of the step-3 shots)

- big-two desktop-hand-717.png: {"beforeSha256":"473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029","afterSha256":"473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029","byteIdentical":true}
- big-two desktop-stake.png: {"beforeSha256":"70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714","afterSha256":"70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714","byteIdentical":true}
- big-two phone-hand-717.png: {"beforeSha256":"f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d","afterSha256":"f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d","byteIdentical":true}
- big-two phone-stake.png: {"beforeSha256":"5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b","afterSha256":"5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b","byteIdentical":true}

## 2. Phone 390×844 (seed L, guest)

- ASSERT guest mode active: "ok"
- phone bidding: scrollWidth: 390
- phone bidding: innerWidth: 390
- ASSERT phone bidding: documentElement.scrollWidth <= innerWidth: "ok"
- phone bidding: page height (scrollHeight): 1130
- phone bidding: bidding bar document-top 951 (viewport 844): "starts below the fold"
- phone bidding: hand top row box: {"w":342,"h":78,"docTop":763}
- phone bidding: hand bottom row box: {"w":342,"h":78,"docTop":865}
- phone bidding: bidding bar width: 342
- phone bidding: play bar width: 0
- ASSERT phone: 20 hand cards at the award: "ok"
- phone award: both hand rows visible: {"top":true,"bottom":true}
- ASSERT phone award: both hand rows are visible: "ok"
- phone award: scrollWidth: 390
- phone award: innerWidth: 390
- ASSERT phone award: documentElement.scrollWidth <= innerWidth: "ok"
- phone award: page height (scrollHeight): 1105
- phone award: play bar document-top 977 (viewport 844): "starts below the fold"
- phone award: hand top row box: {"w":342,"h":78,"docTop":789}
- phone award: hand bottom row box: {"w":342,"h":78,"docTop":891}
- phone award: bidding bar width: 0
- phone award: play bar width: 342
- phone long lead: lead card count: 6
- ASSERT phone: the 6+ card lead is shown: "ok"
- phone long lead: scrollWidth: 390
- phone long lead: innerWidth: 390
- ASSERT phone long lead: documentElement.scrollWidth <= innerWidth: "ok"
- phone long lead: page height (scrollHeight): 978
- phone long lead: play bar document-top 849 (viewport 844): "starts below the fold"
- phone long lead: hand top row box: {"w":342,"h":78,"docTop":763}
- phone long lead: hand bottom row box: {"w":0,"h":0,"docTop":134}
- phone long lead: bidding bar width: 0
- phone long lead: play bar width: 342
- ASSERT phone bomb response: Hint selected both jokers: "ok"
- phone bomb response: readout: "Rocket beats Bomb."
- phone bomb response: multiplier total: "×12"
- ASSERT phone bomb response: ×12: "ok"
- phone bomb response: scrollWidth: 390
- phone bomb response: innerWidth: 390
- ASSERT phone bomb response: documentElement.scrollWidth <= innerWidth: "ok"
- phone bomb response: page height (scrollHeight): 978
- phone bomb response: play bar document-top 849 (viewport 844): "starts below the fold"
- phone bomb response: hand top row box: {"w":342,"h":78,"docTop":763}
- phone bomb response: hand bottom row box: {"w":0,"h":0,"docTop":134}
- phone bomb response: bidding bar width: 0
- phone bomb response: play bar width: 342

## 3. Locales (zh-Hant, zh-Hans, ja) — desktop, seed L

- raw-key scan key counts: {"landlord":108,"games":16,"total":124}
- zh-Hant: html lang / data-locale: {"lang":"zh-Hant","dataLocale":"zh-Hant"}
- zh-Hant: lobby card title: "鬥地主"
- ASSERT lobby card title equals 鬥地主: "ok"
- zh-Hant: raw message keys on bidding page: []
- ASSERT no raw message keys on the zh-Hant bidding page: "ok"
- zh-Hant: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- zh-Hant: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the zh-Hant bidding page: "ok"
- zh-Hant: raw message keys on result page: []
- ASSERT no raw message keys on the zh-Hant result page: "ok"
- zh-Hant: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- zh-Hant: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the zh-Hant result page: "ok"
- zh-Hans: html lang / data-locale: {"lang":"zh-Hans","dataLocale":"zh-Hans"}
- zh-Hans: lobby card title: "斗地主"
- ASSERT lobby card title equals 斗地主: "ok"
- zh-Hans: raw message keys on bidding page: []
- ASSERT no raw message keys on the zh-Hans bidding page: "ok"
- zh-Hans: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- zh-Hans: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the zh-Hans bidding page: "ok"
- zh-Hans: raw message keys on result page: []
- ASSERT no raw message keys on the zh-Hans result page: "ok"
- zh-Hans: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"农民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"农民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- zh-Hans: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the zh-Hans result page: "ok"
- ja: html lang / data-locale: {"lang":"ja","dataLocale":"ja"}
- ja: lobby card title: "闘地主"
- ASSERT lobby card title equals 闘地主: "ok"
- ja: raw message keys on bidding page: []
- ASSERT no raw message keys on the ja bidding page: "ok"
- ja: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- ja: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the ja bidding page: "ok"
- ja: raw message keys on result page: []
- ASSERT no raw message keys on the ja result page: "ok"
- ja: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- ja: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the ja result page: "ok"

## 4. D1 before/after (signed in, seed F, base 5, settle NOT routed)


## D1 BEFORE (after any setup top-up; the authoritative pre-hand state)

- wallet balance ensured at (setup top-up only if < 1000): 11330
- balance row: [{"id":"ZRNdmBfawBkYgvkejReJN48n2uXDItWv","email":"e2e-test@arcturus.local","chipBalance":11330}]
- fight-the-landlord game_stats rows (netProfit-ranked): [{"userId":"ZRNdmBfawBkYgvkejReJN48n2uXDItWv","gameType":"fight-the-landlord","totalWins":17,"totalLosses":0,"handsPlayed":17,"biggestWin":10,"netProfit":170,"netProfitRank":1}]
- ASSERT signed-in mode active: "ok"
- header balance at table (pre-hand): 11330
- ASSERT seed F opening turn: bid 1 enabled: "ok"
- ASSERT seed F opening turn: bid 2 enabled: "ok"
- ASSERT seed F opening turn: bid 3 enabled: "ok"
- result winner banner: "The Farmers win the hand! You win!"
- result delta text: "+10 chips"
- result balance text: "11,340 chips"
- header balance after settle: "11,340 chips"
- ASSERT seed F: the result shows +10 chips: "ok"
- ASSERT seed F: the header adopted the D1 balance (+10): "ok"
- settle POST requests (request event): [{"url":"http://localhost:2000/api/wallet/settle","method":"POST"}]
- settle responses (response event; may stay empty): [{"url":"http://localhost:2000/api/wallet/settle","status":200}]
- ASSERT exactly one /api/wallet/settle request (unrouted): "ok"

## D1 AFTER

- balance row: [{"id":"ZRNdmBfawBkYgvkejReJN48n2uXDItWv","email":"e2e-test@arcturus.local","chipBalance":11340}]
- fight-the-landlord game_stats rows (netProfit-ranked): [{"userId":"ZRNdmBfawBkYgvkejReJN48n2uXDItWv","gameType":"fight-the-landlord","totalWins":18,"totalLosses":0,"handsPlayed":18,"biggestWin":10,"netProfit":180,"netProfitRank":1}]
- ASSERT D1 balance +10: "ok"
- ASSERT a fight-the-landlord game_stats row exists after the hand: "ok"
- ASSERT Fight the Landlord rounds +1: "ok"
- ASSERT netProfit leaderboard value +10: "ok"
- deltas: {"balance":10,"rounds":1,"netProfit":10,"netProfitRank":"1 → 1"}
