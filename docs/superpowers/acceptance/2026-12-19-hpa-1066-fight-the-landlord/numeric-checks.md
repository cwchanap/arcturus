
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
- bid state: bidding caption: "Highest bid becomes Landlord and takes the kitty · bid 3 ends bidding"
- ASSERT seed B: bidding caption text: "ok"
- bid state: leftmost hand card id: "joker:red"
- ASSERT seed B: the fanned hand starts with a joker on the left: "ok"
- bid state: disabled hand card opacity: "1"
- ASSERT seed B (M5): disabled hand cards keep full opacity: "ok"
- desktop bid state (17 cards, 1280×800): fold geometry: {"vw":1280,"vh":800,"scrollW":1280,"scrollH":800,"bidBar":{"left":275,"top":620,"right":626,"bottom":668,"w":352},"bidCaption":{"left":640,"top":638,"right":1005,"bottom":656,"w":365},"playBar":{"left":0,"top":0,"right":0,"bottom":0,"w":0},"handTop":{"left":290,"top":495,"right":765,"bottom":612,"w":475},"handBottom":{"left":765,"top":495,"right":1074,"bottom":612,"w":309},"kitty":{"left":550,"top":291,"right":730,"bottom":394,"w":180},"multi":{"left":900,"top":291,"right":1140,"bottom":396,"w":240},"leadBand":{"left":140,"top":402,"right":1140,"bottom":432,"w":1000}}
- ASSERT desktop bid state (17 cards, 1280×800): no horizontal overflow: "ok"
- ASSERT desktop bid state (17 cards, 1280×800): page fits the viewport, no scroll (800 ≤ 800): "ok"
- ASSERT desktop bid state (17 cards, 1280×800): bidding bar fully in view (bottom 668 ≤ 800): "ok"
- ASSERT desktop bid state (17 cards, 1280×800): bidding caption fully in view (bottom 656 ≤ 800): "ok"
- ASSERT desktop bid state (17 cards, 1280×800): the hand is one visual row (row containers share y 495): "ok"
- ASSERT guest mode active: "ok"
- ASSERT seed L: 20 hand cards after the award: "ok"
- award state: multiplier total: "×6"
- ASSERT seed L: the award multiplier reads ×6 (bid 3 × Landlord 2): "ok"
- ASSERT seed L: kitty face-up at the award: "ok"
- award state: disabled hand card opacity: "none-disabled (phase playing: cards enabled)"
- desktop award state (20 cards, 1280×800): fold geometry: {"vw":1280,"vh":800,"scrollW":1280,"scrollH":800,"bidBar":{"left":0,"top":0,"right":0,"bottom":0,"w":0},"bidCaption":{"left":0,"top":0,"right":0,"bottom":0,"w":0},"playBar":{"left":467,"top":702,"right":813,"bottom":750,"w":346},"handTop":{"left":224,"top":548,"right":699,"bottom":665,"w":475},"handBottom":{"left":699,"top":548,"right":1140,"bottom":665,"w":441},"kitty":{"left":550,"top":291,"right":730,"bottom":394,"w":180},"multi":{"left":900,"top":291,"right":1140,"bottom":396,"w":240},"leadBand":{"left":140,"top":402,"right":1140,"bottom":432,"w":1000}}
- ASSERT desktop award state (20 cards, 1280×800): no horizontal overflow: "ok"
- ASSERT desktop award state (20 cards, 1280×800): page fits the viewport, no scroll (800 ≤ 800): "ok"
- ASSERT desktop award state (20 cards, 1280×800): play bar fully in view (bottom 750 ≤ 800): "ok"
- ASSERT desktop award state (20 cards, 1280×800): the hand is one visual row (row containers share y 548): "ok"
- desktop award (M3): badge art/label vs seat text offenders: []
- ASSERT desktop award (M3): badges clear of all seat text: "ok"
- award state: fan start vs seat plate (M1): {"seatRight":209.7,"firstCardLeft":223.7,"step":44.1}
- ASSERT seed L (M1): the fan starts right of the seat plate (gap 14.0px, step 44.1px): "ok"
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
- desktop play state (M3): badge art/label vs seat text offenders: []
- ASSERT desktop play state (M3): badges clear of all seat text: "ok"
- play state: pass/hint/play bar visible: true
- ASSERT seed L: the Pass/Hint/Play bar is visible: "ok"
- F1 bomb response: fold at 1280×800: {"scrollY":0,"vh":800,"playBarBottom":793,"headerTop":0,"headerBottom":81}
- ASSERT F1: the page sits at scrollY 0: "ok"
- ASSERT F1: play bar bottom 793 ≤ viewport 800: "ok"
- ASSERT F1: site header fully visible (0–81): "ok"

## 1b. Big Two before/after pairs (byte copies of the step-3 shots)

- big-two desktop-hand-717.png: {"beforeSha256":"473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029","afterSha256":"473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029","byteIdentical":true}
- big-two desktop-stake.png: {"beforeSha256":"70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714","afterSha256":"70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714","byteIdentical":true}
- big-two phone-hand-717.png: {"beforeSha256":"f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d","afterSha256":"f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d","byteIdentical":true}
- big-two phone-stake.png: {"beforeSha256":"5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b","afterSha256":"5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b","byteIdentical":true}

## 1d. F2 fan-width table (award state, 20 cards, desktop layout)

- ASSERT guest mode active: "ok"
- F2 fan at 701: {"vw":701,"vh":800,"scrollW":701,"scrollY":0,"contentRight":650,"handRight":650,"seatRight":117.96875,"firstLeft":131.90625,"lastRight":650.0625,"cardCount":20,"playBarBottom":773,"headerTop":0,"headerBottom":81}
- ASSERT F2 701: 20 hand cards at the award: "ok"
- ASSERT F2 701: documentElement.scrollWidth ≤ innerWidth: "ok"
- ASSERT F2 701: fan right edge 650.1 ≤ content width 650.0: "ok"
- ASSERT F2 701: first card clears the seat plate (131.9 ≥ 118.0): "ok"
- ASSERT guest mode active: "ok"
- F2 fan at 768: {"vw":768,"vh":800,"scrollW":768,"scrollY":0,"contentRight":717,"handRight":717,"seatRight":118.625,"firstLeft":132.609375,"lastRight":717.03125,"cardCount":20,"playBarBottom":805,"headerTop":0,"headerBottom":107}
- ASSERT F2 768: 20 hand cards at the award: "ok"
- ASSERT F2 768: documentElement.scrollWidth ≤ innerWidth: "ok"
- ASSERT F2 768: fan right edge 717.0 ≤ content width 717.0: "ok"
- ASSERT F2 768: first card clears the seat plate (132.6 ≥ 118.6): "ok"
- ASSERT guest mode active: "ok"
- F2 fan at 900: {"vw":900,"vh":800,"scrollW":900,"scrollY":0,"contentRight":849,"handRight":849,"seatRight":119.609375,"firstLeft":133.609375,"lastRight":849,"cardCount":20,"playBarBottom":791,"headerTop":0,"headerBottom":81}
- ASSERT F2 900: 20 hand cards at the award: "ok"
- ASSERT F2 900: documentElement.scrollWidth ≤ innerWidth: "ok"
- ASSERT F2 900: fan right edge 849.0 ≤ content width 849.0: "ok"
- ASSERT F2 900: first card clears the seat plate (133.6 ≥ 119.6): "ok"
- ASSERT guest mode active: "ok"
- F2 fan at 1024: {"vw":1024,"vh":800,"scrollW":1024,"scrollY":0,"contentRight":973,"handRight":973,"seatRight":120.296875,"firstLeft":134.25,"lastRight":973.046875,"cardCount":20,"playBarBottom":794,"headerTop":0,"headerBottom":81}
- ASSERT F2 1024: 20 hand cards at the award: "ok"
- ASSERT F2 1024: documentElement.scrollWidth ≤ innerWidth: "ok"
- ASSERT F2 1024: fan right edge 973.0 ≤ content width 973.0: "ok"
- ASSERT F2 1024: first card clears the seat plate (134.3 ≥ 120.3): "ok"
- ASSERT F2 1024 fold: play bar bottom 794 ≤ 800: "ok"
- ASSERT F2 1024 fold: site header fully visible: "ok"
- ASSERT guest mode active: "ok"
- F2 fan at 1280: {"vw":1280,"vh":800,"scrollW":1280,"scrollY":0,"contentRight":1140,"handRight":1140,"seatRight":209.65625,"firstLeft":223.65625,"lastRight":1140.015625,"cardCount":20,"playBarBottom":750,"headerTop":0,"headerBottom":81}
- ASSERT F2 1280: 20 hand cards at the award: "ok"
- ASSERT F2 1280: documentElement.scrollWidth ≤ innerWidth: "ok"
- ASSERT F2 1280: fan right edge 1140.0 ≤ content width 1140.0: "ok"
- ASSERT F2 1280: first card clears the seat plate (223.7 ≥ 209.7): "ok"

## 2. Phone 390×844 (seed L, guest)

- ASSERT guest mode active: "ok"
- phone bidding: scrollWidth: 390
- phone bidding: innerWidth: 390
- ASSERT phone bidding: documentElement.scrollWidth <= innerWidth: "ok"
- phone bidding: page height (scrollHeight): 1037
- phone bidding: bidding bar document-top 876 (viewport 844): "starts below the fold"
- phone bidding: hand top row box: {"w":342,"h":78,"docTop":688}
- phone bidding: hand bottom row box: {"w":342,"h":78,"docTop":790}
- phone bidding: bidding bar width: 342
- phone bidding: play bar width: 0
- ASSERT phone: 20 hand cards at the award: "ok"
- phone award: both hand rows visible: {"top":true,"bottom":true}
- ASSERT phone award: both hand rows are visible: "ok"
- phone 390 award (M2): kitty/multiplier boxes: {"vw":390,"scrollW":390,"kitty":{"left":24,"top":346,"right":150,"bottom":422,"w":126},"multi":{"left":158,"top":332,"right":366,"bottom":437,"w":208}}
- ASSERT phone 390 award (M2): kitty and multiplier boxes rendered: "ok"
- ASSERT phone 390 award (M2): kitty and multiplier share one row (vertical overlap 76.0px): "ok"
- ASSERT phone 390 award (M2): no horizontal overflow: "ok"
- phone 390 award (M3): badge art/label vs seat text offenders: []
- ASSERT phone 390 award (M3): badges clear of all seat text: "ok"
- phone 390 award: rival badge slots (F5): [{"seat":1,"badgeLeft":86,"portraitRight":80,"artSize":"28x28","labelFontSize":"8px","sideBySide":true},{"seat":2,"badgeLeft":324,"portraitRight":318,"artSize":"28x28","labelFontSize":"8px","sideBySide":true}]
- ASSERT F5 seat 1: badge sits beside the portrait (badge left 86 ≥ portrait right 80): "ok"
- ASSERT F5 seat 1: rival badge label keeps 8px: "ok"
- ASSERT F5 seat 2: badge sits beside the portrait (badge left 324 ≥ portrait right 318): "ok"
- ASSERT F5 seat 2: rival badge label keeps 8px: "ok"
- phone award: scrollWidth: 390
- phone award: innerWidth: 390
- ASSERT phone award: documentElement.scrollWidth <= innerWidth: "ok"
- phone award: page height (scrollHeight): 1012
- phone award: play bar document-top 902 (viewport 844): "starts below the fold"
- phone award: hand top row box: {"w":342,"h":78,"docTop":714}
- phone award: hand bottom row box: {"w":342,"h":78,"docTop":816}
- phone award: bidding bar width: 0
- phone award: play bar width: 342
- phone 390 award (m7): seat frame bottom vs lifted card top: {"seatBottom":683.8,"cardTop":691.8,"cardId":"joker:red","lifted":true}
- ASSERT phone 390 award (m7): a top-row card (joker:red) is lifted: "ok"
- ASSERT phone 390 award (m7): lifted card clears the seat frame by 8.0px: "ok"
- phone 390 award, bottom-row card pressed (F4): lifted bottom-row card + corner sweep: {"offender":null}
- ASSERT phone 390 award, bottom-row card pressed (F4): every top-row corner index hit-tests to its own card: "ok"
- phone long lead: lead card count: 6
- ASSERT phone: the 6+ card lead is shown: "ok"
- phone long lead: scrollWidth: 390
- phone long lead: innerWidth: 390
- ASSERT phone long lead: documentElement.scrollWidth <= innerWidth: "ok"
- phone long lead: page height (scrollHeight): 885
- phone long lead: play bar document-top 774 (viewport 844): "starts in view"
- phone long lead: hand top row box: {"w":342,"h":78,"docTop":688}
- phone long lead: hand bottom row box: {"w":0,"h":0,"docTop":41}
- phone long lead: bidding bar width: 0
- phone long lead: play bar width: 342
- ASSERT phone bomb response: Hint selected both jokers: "ok"
- phone bomb response: readout: "Rocket beats Bomb."
- phone bomb response: multiplier total: "×12"
- ASSERT phone bomb response: ×12: "ok"
- phone bomb response: scrollWidth: 390
- phone bomb response: innerWidth: 390
- ASSERT phone bomb response: documentElement.scrollWidth <= innerWidth: "ok"
- phone bomb response: page height (scrollHeight): 885
- phone bomb response: play bar document-top 774 (viewport 844): "starts in view"
- phone bomb response: hand top row box: {"w":342,"h":78,"docTop":688}
- phone bomb response: hand bottom row box: {"w":0,"h":0,"docTop":41}
- phone bomb response: bidding bar width: 0
- phone bomb response: play bar width: 342
- ASSERT guest mode active: "ok"
- phone 360 bidding (M2): kitty/multiplier boxes: {"vw":360,"scrollW":360,"kitty":{"left":24,"top":366,"right":150,"bottom":442,"w":126},"multi":{"left":158,"top":351,"right":336,"bottom":456,"w":178}}
- ASSERT phone 360 bidding (M2): kitty and multiplier boxes rendered: "ok"
- ASSERT phone 360 bidding (M2): kitty and multiplier share one row (vertical overlap 76.0px): "ok"
- ASSERT phone 360 bidding (M2): no horizontal overflow: "ok"
- phone 360 award (M2): kitty/multiplier boxes: {"vw":360,"scrollW":360,"kitty":{"left":24,"top":366,"right":150,"bottom":442,"w":126},"multi":{"left":158,"top":351,"right":336,"bottom":456,"w":178}}
- ASSERT phone 360 award (M2): kitty and multiplier boxes rendered: "ok"
- ASSERT phone 360 award (M2): kitty and multiplier share one row (vertical overlap 76.0px): "ok"
- ASSERT phone 360 award (M2): no horizontal overflow: "ok"
- phone 360 award (M3): badge art/label vs seat text offenders: []
- ASSERT phone 360 award (M3): badges clear of all seat text: "ok"
- phone 360 award (m7): seat frame bottom vs lifted card top: {"seatBottom":703.5,"cardTop":711.5,"cardId":"joker:red","lifted":true}
- ASSERT phone 360 award (m7): a top-row card (joker:red) is lifted: "ok"
- ASSERT phone 360 award (m7): lifted card clears the seat frame by 8.0px: "ok"

## 3. Locales (zh-Hant, zh-Hans, ja) — desktop, seed L

- raw-key scan key counts: {"landlord":108,"games":16,"total":124}
- zh-Hant: html lang / data-locale: {"lang":"zh-Hant","dataLocale":"zh-Hant"}
- zh-Hant: lobby card title: "鬥地主"
- ASSERT lobby card title equals 鬥地主: "ok"
- zh-Hant: lobby cover decode + paint (F4): {"naturalWidth":768,"opaqueRatio":1,"distinctShades":444}
- ASSERT zh-Hant: the painted crown-and-wheat cover is visible (opaque 1, 444 distinct shades): "ok"
- zh-Hant: raw message keys on bidding page: []
- ASSERT no raw message keys on the zh-Hant bidding page: "ok"
- zh-Hant: bidding caption: "出價最高者成為地主並取走底牌 · 出價 3 立即結束叫分"
- ASSERT zh-Hant: the bidding caption is present and localized: "ok"
- zh-Hant: seat turn white-space: "nowrap"
- ASSERT zh-Hant (m6): the turn label never wraps: "ok"
- zh-Hant: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- zh-Hant: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the zh-Hant bidding page: "ok"
- zh-Hant: raw message keys on result page: []
- ASSERT no raw message keys on the zh-Hant result page: "ok"
- zh-Hant: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- zh-Hant: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the zh-Hant result page: "ok"
- zh-Hant result (M3): badge art/label vs seat text offenders: []
- ASSERT zh-Hant result (M3): badges clear of all seat text: "ok"
- ASSERT zh-Hant: no horizontal overflow at the result: "ok"
- zh-Hans: html lang / data-locale: {"lang":"zh-Hans","dataLocale":"zh-Hans"}
- zh-Hans: lobby card title: "斗地主"
- ASSERT lobby card title equals 斗地主: "ok"
- zh-Hans: lobby cover decode + paint (F4): {"naturalWidth":768,"opaqueRatio":1,"distinctShades":444}
- ASSERT zh-Hans: the painted crown-and-wheat cover is visible (opaque 1, 444 distinct shades): "ok"
- zh-Hans: raw message keys on bidding page: []
- ASSERT no raw message keys on the zh-Hans bidding page: "ok"
- zh-Hans: bidding caption: "出价最高者成为地主并取走底牌 · 出价 3 立即结束叫分"
- ASSERT zh-Hans: the bidding caption is present and localized: "ok"
- zh-Hans: seat turn white-space: "nowrap"
- ASSERT zh-Hans (m6): the turn label never wraps: "ok"
- zh-Hans: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- zh-Hans: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the zh-Hans bidding page: "ok"
- zh-Hans: raw message keys on result page: []
- ASSERT no raw message keys on the zh-Hans result page: "ok"
- zh-Hans: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"农民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"农民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- zh-Hans: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the zh-Hans result page: "ok"
- zh-Hans result (M3): badge art/label vs seat text offenders: []
- ASSERT zh-Hans result (M3): badges clear of all seat text: "ok"
- ASSERT zh-Hans: no horizontal overflow at the result: "ok"
- ja: html lang / data-locale: {"lang":"ja","dataLocale":"ja"}
- ja: lobby card title: "闘地主"
- ASSERT lobby card title equals 闘地主: "ok"
- ja: lobby cover decode + paint (F4): {"naturalWidth":768,"opaqueRatio":1,"distinctShades":444}
- ASSERT ja: the painted crown-and-wheat cover is visible (opaque 1, 444 distinct shades): "ok"
- ja: raw message keys on bidding page: []
- ASSERT no raw message keys on the ja bidding page: "ok"
- ja: bidding caption: "最高入札者が地主になりキティを取ります · 3 の入札で即終了"
- ASSERT ja: the bidding caption is present and localized: "ok"
- ja: seat turn white-space: "nowrap"
- ASSERT ja (m6): the turn label never wraps: "ok"
- ja: clipped-label formula offenders on bidding page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"2","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"K","scroll":"11x16","client":"11x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"Q","scroll":"12x16","client":"12x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"J","scroll":"5x16","client":"5x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"9","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"7","scroll":"7x16","client":"7x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♣","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"4","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false}]
- ja: genuinely clipped labels on bidding page: []
- ASSERT no genuinely clipped labels on the ja bidding page: "ok"
- ja: raw message keys on result page: []
- ASSERT no raw message keys on the ja result page: "ok"
- ja: clipped-label formula offenders on result page: [{"el":"span","text":"‹","scroll":"9x26","client":"9x20","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"農民","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"6","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♥","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"8","scroll":"8x16","client":"8x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♦","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"10","scroll":"16x16","client":"16x14","overflow":"visible/visible","clipped":false},{"el":"span.card-suit-small","text":"♠","scroll":"10x12","client":"10x10","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.card-rank","text":"JOKER","scroll":"16x48","client":"14x48","overflow":"visible/visible","clipped":false},{"el":"span.ll-badge-label","text":"地主","scroll":"17x10","client":"17x8","overflow":"visible/visible","clipped":false}]
- ja: genuinely clipped labels on result page: []
- ASSERT no genuinely clipped labels on the ja result page: "ok"
- ja result (M3): badge art/label vs seat text offenders: []
- ASSERT ja result (M3): badges clear of all seat text: "ok"
- ASSERT ja: no horizontal overflow at the result: "ok"

## Fix wave 3 (label column, folded/badge/label assertion tightening) — verbatim outputs

Scratch RED (pre-fix CSS, never committed) — committed test `seed 5161 at 768 and 900: the ja
lead label never intersects the lead cards`, ja locale, 5-card triple+pair lead:

```
Error: expect(received).toEqual(expected) // deep equality
- Expected  - 1
+ Received  + 3
- Array []
+ Array [
+   "lead card 0 (left 243.2) intersects the label line (right 288.2)",
+ ]
1 failed
```

GREEN after the one-row grid label column (populated lead only):

```
✓ 5 [chromium] › e2e/fight-the-landlord.spec.ts:1074:2 › Fight the Landlord guest › seed 5161 at 768 and 900: the ja lead label never intersects the lead cards (7.7s)
8 passed (53.4s)   (repeat run: 8 passed (52.0s))
```

F1 fold re-proof after the CSS change (capture script, bomb response, scrollY 0):

```
- F1 bomb response: fold at 1280×800: {"scrollY":0,"vh":800,"playBarBottom":793,"headerTop":0,"headerBottom":81}
```

The moved committed fold assertion now measures AT the selected-rocket checkpoint (after Hint,
before Play) with raw rect values and passed in both full-spec runs (play bar bottom ≤ 800,
header 0–81, scrollY 0).

Big Two before ↔ after4 pixel diff (balance re-based 10,290 → 10,000 via the walkback helper
first; fresh-load read confirmed 10,000):

```
desktop-hand-717: differing pixels: 0 of 1024000 (0.0000%)  bounding box: n/a (images identical)
desktop-stake:    differing pixels: 0 of 1024000 (0.0000%)  bounding box: n/a (images identical)
phone-hand-717:   differing pixels: 0 of 329160 (0.0000%)   bounding box: n/a (images identical)
phone-stake:      differing pixels: 0 of 329160 (0.0000%)   bounding box: n/a (images identical)
```
