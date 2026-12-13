# HPA-1062 — Shared shedding-game art design

- Linear: [HPA-1062](https://linear.app/cwchanap/issue/HPA-1062/art-big-two-and-fight-the-landlord-lobby-covers-jokers-and-role-badges)
- Baseline: `main` at `95545ae130351d19744f79261d6221cfad412bfe` after HPA-1063 / #116 and HPA-1065 / #117.
- Follow-up consumers: [HPA-1064](https://linear.app/cwchanap/issue/HPA-1064/big-two-playable-table-with-chip-stakes) and [HPA-1066](https://linear.app/cwchanap/issue/HPA-1066/fight-the-landlord-playable-table-with-bidding-and-chip-stakes).
- Status: design only; no generated assets yet.

## 1. Goal and scope

Create the six missing painted WebP assets for Big Two (鋤大D) and Fight the Landlord (鬥地主), matching Arcturus's existing emerald-and-brass, ivory-card, painted casino aesthetic. The engine tickets are Done. HPA-1062 is the remaining prerequisite for both UI tickets. The assets are intentionally static, not a new runtime module.

Only six new WebP files belong in the final implementation diff. No new game pages, registration, CSS, wallet logic, rules changes, SFX, new dependencies, build tooling, asset pipeline, or edits to existing images. The table wiring, shared card CSS/hand picker, localized index text and role labels belong to the subsequent UI tickets. This draft temporarily carries the design and plan Markdown files for review; preserve their content via commit-pinned links in the PR body and remove the two planning files from the branch before marking it ready, so the final diff is assets only. Continue on this same PR.

## 2. Repository evidence

- #64 converted the poker art to WebP. The current `public/images/poker/cards/face.webp` is 256×384 (3,314 bytes) and `court-jack.webp` is 256×384 (20,206 bytes). Reference the corresponding queen/king, card back and felt as well.
- #101 added painted art across the casino. Current `public/images/lobby/cover-poker.webp` is 768×384 (44,080 bytes), and `cover-three-card-showdown.webp` is 768×384 (31,394 bytes). Use both and nearby card-game covers as the style set.
- `src/components/GameCard.astro` already renders decorative 768×384 covers in a fixed-height header with object-cover, lazy loading, hover scale, and an emblem fallback. Keep important cover motifs near the center to survive responsive cropping. `src/pages/index.astro` holds the game entries; do not register the future games here.
- `src/styles/poker.css:713` uses `face.webp` as the full card background; the court portrait is a separate frameless layer (`:1428–1460`) with `inset: 7%`, `background: var(--court-art) 50% 18% / cover no-repeat`, and a radial edge mask. The HTML index sits above it at `:1462–1470`. Match the court portraits, not the card frame. HPA-1066 will map the engine's `LandlordJoker` (`'red' | 'black'`) to `joker-${card.joker}.webp`, extend the shared court-art selector to jokers, and render the same positioned pseudo-element even for suitless cards (the current `content` and `position` come from the suit selector). No joker-specific frame or invented suit. HPA-1066 owns the localized, color-distinct HTML index; HPA-1062 changes no renderer.
- All six requested paths returned 404 at the baseline; none should overwrite an existing asset.
- The Linear mockup (`ddz-play.jpg` and the shared HTML) depicts placement of placeholder jokers/badges, not the final painted art style. Use it as placement/scale context if accessible; use the current shipped art and real rendering rules as the visual reference for this asset-only PR. Full mockup parity belongs to HPA-1064/HPA-1066. The embedded mockup images were not visually inspected during planning; an expired signed URL does not block the asset-only comparison sheet.

## 3. Asset contract and art direction

| Final file | Pixels | Target size | Visual requirements |
| --- | --- | --- | --- |
| `public/images/lobby/cover-big-two.webp` | 768×384 | ≤50 KB | Distinct Big Two composition: fanned painted cards, prominent spade/Two motif (suit symbol or pips only), emerald felt, restrained brass. Center-safe focal point. |
| `public/images/lobby/cover-fight-the-landlord.webp` | 768×384 | ≤50 KB | Distinct landlord/farmer theme: crown versus wheat and a card fan, warm brass with emerald background. Center-safe, different silhouette from Big Two. |
| `public/images/poker/cards/joker-red.webp` | 256×384 | ≤30 KB | Frameless court-style jester portrait on an ivory ground, soft vignette, head in upper third; crimson/red and gold accents. No border or important edge detail; composite over `face.webp` through the existing court layer. |
| `public/images/poker/cards/joker-black.webp` | 256×384 | ≤30 KB | Same frameless composition, ivory ground and vignette, black/silver accents with distinct tonal contrast; no border or important edge detail. Same court layer. |
| `public/images/fight-the-landlord/badge-landlord.webp` | 128×128 | ≤15 KB | Gold crown medallion, true transparent exterior and strong silhouette at small display size. |
| `public/images/fight-the-landlord/badge-farmer.webp` | 128×128 | ≤15 KB | Green wheat medallion, same footprint and framing as crown, true transparent exterior. |

The per-file allocations are soft optimization targets, not extra deliverables; the total budget is approximately 200 KB. For measurable acceptance use ≤200,000 bytes combined; redistribute across files as needed rather than sacrifice clarity. The planned allocations sum to 190 KB. All images must decode as WebP at the specified dimensions, be visually consistent with the current art, and contain no baked-in text, letters, digits, watermarks, logos, or UI chrome. Suit symbols and illustrative pips are acceptable. Badges retain real alpha (transparent outer pixels and visible opaque artwork); no checkerboard or background baked in. Avoid photographic imagery, flat generic vector clip art, overly complex decorative noise and mismatched borders. Keep covers distinct even when cropped and badges recognizable at 24–32 CSS px. Match the joker portrait compositions and let the existing `face.webp` supply the shared frame. Keep the portraits distinct side by side; identification of heavily overlapped cards belongs to the live HTML index in HPA-1066.

## 4. Production approach

Use one Codex art workflow for all six assets, following the successful #101 approach: generate PNG masters in a scratch directory with the existing art as references, then encode with `cwebp`. Use one prompt per coordinated pair; generate the red jester first and reference it for the black variant. Prompt for native transparency on both badge masters; regenerate opaque or haloed outputs instead of hand-masking. Use the suit medallions as badge references. Generate in the intended aspect ratio, then use `cwebp -resize W H -q 80` (adjust quality for the budget; preserve alpha). Keep scratch files outside the repository.

Use the non-interactive command from the review:

```sh
codex exec --model gpt-6-luna -c model_reasoning_effort=xhigh --sandbox workspace-write --skip-git-repo-check -C "$scratch" - < "$scratch/prompt.md"
```

The implementing environment must have an image-capable Codex workflow, `cwebp`, and Python with Pillow. The reviewer reports these are available locally (Pillow in user site-packages); preflight before generating. If the pinned model or image capability is unavailable, report the blocker rather than silently change model mid-set. Do not add persistent tools/dependencies or commit PNG masters.

## 5. Acceptance criteria (one agent-verifiable track)

- [ ] The final diff contains exactly six added WebP files at the specified paths, with no code, config, planning documents, or generated previews. Verify using `git diff --name-status origin/main...HEAD`.
- [ ] Temporary Pillow validation confirms all six decode, have the exact dimensions and combined size ≤200,000 bytes; badge alpha has transparent outer corners and visible opaque artwork. Print per-file and total byte counts.
- [ ] One temporary HTML sheet is rendered and inspected via browser/Playwright MCP using the final WebPs. Assert all asset images load and decode (natural dimensions), capture one screenshot with both representative cover widths (300 and 420 px × 176 px, object-cover), jokers composited over the actual card background with the existing court inset/mask/index beside J/Q/K and two pip cards, and the badges at 24/32/128 px on felt and ivory. Compare with shipped art and the Linear mockup's placement where available, not its placeholder artwork. Verify no baked text, cropped focal subjects, double frames, illegible portraits, opaque badge backgrounds or halos, and distinguishable crown/wheat silhouettes. Record the screenshot and agent visual verdict with file checks in the PR. This is the end-to-end asset rendering check; no duplicate per-route HTTP checks, app regression journey, extra viewport captures or dedicated build run for six additive static files. Normal PR CI remains unchanged.

## 6. Review workflow and non-goals

Post the same comparison sheet to the PR/Linear before committing final art, using an attachment/link rather than committing a screenshot. Preserve the ticket's preview review/approval workflow outside the acceptance checklist. Do not create a separate visual acceptance process; the agent's sheet inspection above is the visual check. Leave the PR draft until normal review is complete. The UI tickets retain responsibility for actual desktop/phone gameplay visual parity, HTML joker index color in overlapped hands, registration and wallet E2E. No further art ticket or PR is needed.
