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
- `src/styles/poker.css` uses `face.webp` as a full card background, existing court/suit art and HTML card corners, with a 2:3 aspect ratio. The joker must work in that same footprint without baked-in index text.
- All six requested paths returned 404 at the baseline; none should overwrite an existing asset.
- The Linear descriptions contain desktop/phone Big Two mockups, Fight the Landlord bidding/play mockups and a shared HTML mockup. The asset issue specifically calls out placeholder jokers and role badges in `ddz-play.jpg`. Use those screenshots/HTML as the visual targets at implementation time. Planning verified the ticket descriptions and repository metadata; the embedded mockup images themselves were not visually inspected in this planning pass.

## 3. Asset contract and art direction

| Final file | Pixels | Target size | Visual requirements |
| --- | --- | --- | --- |
| `public/images/lobby/cover-big-two.webp` | 768×384 | ≤50 KB | Distinct Big Two composition: fanned painted cards, prominent spade/Two motif (suit symbol or pips only), emerald felt, restrained brass. Center-safe focal point. |
| `public/images/lobby/cover-fight-the-landlord.webp` | 768×384 | ≤50 KB | Distinct landlord/farmer theme: crown versus wheat and a card fan, warm brass with emerald background. Center-safe, different silhouette from Big Two. |
| `public/images/poker/cards/joker-red.webp` | 256×384 | ≤30 KB | Ivory framed full-face court-style jester; crimson/red and gold accents, clean top-left for HTML JOKER index. |
| `public/images/poker/cards/joker-black.webp` | 256×384 | ≤30 KB | Same jester composition, ivory frame, black/silver accents and clearly different tonal contrast; same clear index area. |
| `public/images/fight-the-landlord/badge-landlord.webp` | 128×128 | ≤15 KB | Gold crown medallion, true transparent exterior and strong silhouette at small display size. |
| `public/images/fight-the-landlord/badge-farmer.webp` | 128×128 | ≤15 KB | Green wheat medallion, same footprint and framing as crown, true transparent exterior. |

The per-file allocations are soft optimization targets, not extra deliverables; the total budget is approximately 200 KB. For measurable acceptance use ≤200,000 bytes combined; redistribute across files as needed rather than sacrifice clarity. The planned allocations sum to 190 KB. All images must decode as WebP at the specified dimensions, be visually consistent with the current art, and contain no baked-in text, letters, digits, watermarks, logos, or UI chrome. Suit symbols and illustrative pips are acceptable. Badges retain real alpha (transparent outer pixels and visible opaque artwork); no checkerboard or background baked in. Avoid photographic imagery, flat generic vector clip art, overly complex decorative noise and mismatched borders. Keep covers distinct even when cropped and badges recognizable at 24–32 CSS px. Maintain a shared joker frame and composition; use color plus differing tonal/value accents so they remain distinguishable without relying on hue alone.

## 4. Production approach

Use the repository's existing art as visual references with a Codex or Antigravity art-capable agent per the ticket. The ticket specifies Codex model `gpt-6-luna` with `xhigh` reasoning; use that setting if available in the implementation environment, otherwise explicitly record the supported equivalent rather than silently substitute. Generate as three coordinated pairs (covers, jokers, badges), using reference conditioning/editing where supported. Produce temporary master images and previews outside the repository or in a temporary directory; use local image conversion tools to crop/resize and encode WebP. Do not add a persistent image-processing dependency or generation script. Preserve existing asset paths, dimensions and rendering.

## 5. Acceptance criteria (agent-verifiable)

- [ ] Exactly six new files in the final diff, all matching the manifest; no source, configuration, preview, temporary planning Markdown, PNG, or generator output changes.
- [ ] Automated image inspection verifies WebP format, exact dimensions, decodability, total bytes ≤200,000 and real alpha in both badges (transparent outer corners and visible art). All six are nonempty.
- [ ] Via browser/Playwright MCP, load all six static asset URLs from the built or local Astro app; assert successful responses and image natural dimensions, and verify the existing lobby and poker routes still render with no new image-load failures. No new game routes are expected in this PR.
- [ ] Via browser/Playwright MCP, capture a temporary comparison sheet against the current lobby covers, painted poker card faces and the Linear mockups, at desktop and mobile viewport widths. Verify the covers remain legible with GameCard's object-cover crop, the jokers have matching frames and leave the HTML index clear, the red/black variants differ at hand size, and the crown/wheat silhouettes are distinct against felt at 24–32 px. Verify no baked text or fake transparency. Use the shared HTML mockup / screenshots as reference, including the `ddz-play.jpg` role badge and joker placement; do not require an unimplemented game table. If reference retrieval fails, document the blocker and do not claim mockup parity.
- [ ] Build passes (`bun run build`); record commands and outputs, file sizes, and MCP screenshot evidence in the PR. No backend/settlement test is needed because there is no backend change.

## 6. Review workflow and non-goals

The Linear ticket requests a preview sheet before committing final art and a draft review workflow. Post the preview sheet to the PR/Linear using non-repository attachments, not committed files. Keep the PR draft during planning and art iteration. The measurable acceptance criteria above are agent-verifiable, not a human sign-off checklist; the ticket's existing preview approval instruction is a separate review workflow and is not removed by this plan. Leave the issue open until the assets are delivered. The UI tickets retain responsibility for actual desktop/phone gameplay visual parity and wallet E2E. No further art ticket or PR is needed.
