# HPA-1062 — Implementation plan: Big Two and Fight the Landlord art

> Implement this plan in the existing draft PR; one PR for HPA-1062. Do not implement either playable table here. See the [design spec](../specs/2026-12-13-hpa-1062-shedding-game-art-design.md).

**Goal:** deliver six production-ready WebP images using the existing painted casino art direction, unblock HPA-1064 and HPA-1066, and verify the assets using repository and browser checks.

## Task 1 — Confirm references and scope

- [ ] Work from the existing draft branch; fetch current main and recheck the six target paths before producing anything. If another branch has added a target, reconcile rather than overwrite blindly.
- [ ] Read `CLAUDE.md`, `src/components/GameCard.astro`, and the card art selectors in `src/styles/poker.css`. Review `public/images/lobby/cover-poker.webp`, `cover-three-card-showdown.webp`, other adjacent covers, `public/images/poker/cards/face.webp`, `court-jack.webp`, `court-queen.webp`, `court-king.webp`, and `public/images/poker/felt.webp` at native and scaled size.
- [ ] Reopen HPA-1062, HPA-1064 and HPA-1066 in Linear; obtain the current signed URLs for the desktop/phone screenshots and shared `shedding-games-mockup.html`. Use the Fight the Landlord play image as reference for joker and badge placement. Save temporary references outside the worktree. Do not treat an expired image link as a passed visual check.
- [ ] Make a temporary workspace and use the ticket's Codex/Antigravity art workflow (Codex: `codex --model gpt-6-luna -c model_reasoning_effort=xhigh`, if supported by the installed tooling). Record any substitution, do not introduce tooling into the application.

## Task 2 — Generate the two lobby covers

- [ ] Produce matching 2:1 painted cover art with distinct themes: Big Two uses a card fan and a spade motif; Fight the Landlord uses crown/wheat motifs and cards. No text, numbers, UI or watermarks. Use current cover images as references; keep focal subjects away from crop edges.
- [ ] Generate at sufficient resolution, then resize/crop to exactly 768×384. Encode WebP with quality adjusted to preserve brushwork (start around quality 80 and iterate).
- [ ] Inspect at native size and inside a GameCard-like crop at narrow and wide widths, including hover crop. Export temporary candidates named `cover-big-two.webp` and `cover-fight-the-landlord.webp`.

## Task 3 — Generate matching joker faces

- [ ] Use existing face and court art as references. Generate the red jester, then use it as the composition reference for the black/silver jester. Match ivory frame, card border, scale and art treatment. Keep a blank, contrasting top-left corner for the future HTML JOKER index. Do not bake that word or any rank into the files.
- [ ] Resize to 256×384 and encode WebP. Inspect side by side at native and in overlapping hand-card scale, with a temporary HTML index overlaid; verify both remain immediately distinguishable and the overlay does not obscure the central subject.
- [ ] Export temporary `joker-red.webp` and `joker-black.webp`.

## Task 4 — Generate the two role badges

- [ ] Generate a matched set: gold crown and green wheat medallion, same circular footprint, painterly trim and transparent exterior. Remove generated background if necessary; do not encode a fake checkerboard. Preserve anti-aliased alpha around the silhouette.
- [ ] Resize to 128×128 and encode alpha-preserving WebP. Confirm true alpha, transparency at corners, visible opaque pixels and clean edges on dark felt and light surfaces. Inspect at 24 and 32 CSS px.
- [ ] Export temporary `badge-landlord.webp` and `badge-farmer.webp`.

## Task 5 — Preview, optimize, and validate file contracts

- [ ] Use a temporary HTML comparison sheet (outside the committed tree) showing the six candidates, existing art, and current Linear mockups. Use browser/Playwright MCP at desktop (e.g. 1440×900) and mobile (e.g. 390×844), with representative object-cover crops, 2:3 hand cards/HTML index, and small badges on felt. Capture screenshots, inspect parity with reference mockups and existing art, and iterate. Document any mockup access failure; do not claim visual acceptance without evidence.
- [ ] Post the preview sheet as a PR/Linear attachment or link, not a checked-in screenshot. Follow the ticket's preview-before-art-commit review workflow, keeping the PR draft; this is separate from the agent-verifiable acceptance checklist.
- [ ] Copy only the selected outputs to these exact locations:

  | Path | Dimensions |
  | --- | --- |
  | `public/images/lobby/cover-big-two.webp` | 768×384 |
  | `public/images/lobby/cover-fight-the-landlord.webp` | 768×384 |
  | `public/images/poker/cards/joker-red.webp` | 256×384 |
  | `public/images/poker/cards/joker-black.webp` | 256×384 |
  | `public/images/fight-the-landlord/badge-landlord.webp` | 128×128 |
  | `public/images/fight-the-landlord/badge-farmer.webp` | 128×128 |

- [ ] Verify using an existing local tool such as ImageMagick or Pillow (temporary execution only). Example with Python/Pillow installed locally, run from repo root; do not commit this validation script:

  ```python
  from pathlib import Path
  from PIL import Image

  assets = {
      "public/images/lobby/cover-big-two.webp": (768, 384),
      "public/images/lobby/cover-fight-the-landlord.webp": (768, 384),
      "public/images/poker/cards/joker-red.webp": (256, 384),
      "public/images/poker/cards/joker-black.webp": (256, 384),
      "public/images/fight-the-landlord/badge-landlord.webp": (128, 128),
      "public/images/fight-the-landlord/badge-farmer.webp": (128, 128),
  }
  total = 0
  for name, size in assets.items():
      p = Path(name)
      n = p.stat().st_size
      assert n > 0, name
      with Image.open(p) as img:
          assert img.format == "WEBP" and img.size == size, name
          img.load()
          if "/badge-" in name:
              assert "A" in img.getbands(), name
              a = img.getchannel("A")
              w, h = size
              assert all(a.getpixel(xy) == 0 for xy in [
                  (0, 0), (0, h-1), (w-1, 0), (w-1, h-1)
              ]), name
              assert a.getextrema() == (0, 255), name
      print(name, size, n)
      total += n
  assert total <= 200_000, total
  print("Total bytes:", total)
  ```

- [ ] If the total exceeds the budget, first reduce cover encoding quality and metadata, then joker quality; preserve dimensions and badge alpha. Re-run automated and visual checks after re-encoding.

## Task 6 — Browser MCP smoke and final delivery

- [ ] Run `bun install --frozen-lockfile` if dependencies are absent, `bun run build`, and serve the local app using `bun run dev` (port 2000) or the project's supported preview command. Use local test setup per CLAUDE.md if needed; do not touch production.
- [ ] Use browser/Playwright MCP to visit each direct `/images/...` asset URL. Confirm HTTP success, decoded image dimensions, no broken images. Revisit existing `/#games` and `/games/poker` and check existing art still loads. Capture relevant screenshots. For the comparison sheet, use the ticket mockups with temporary image substitutions only; the future games are not registered or playable in this PR. Browser MCP is the acceptance mechanism, not a manual human click-through. Desktop/mobile are viewport checks in the same web platform, not separate native acceptance.
- [ ] Post verification evidence to the draft PR: total and per-file byte counts, exact dimensions/alpha results, build result, MCP screenshots and visual observations tied to the mockup. If any check is blocked or fails, report it and keep the PR draft.
- [ ] Preserve the planning docs via commit-pinned PR links (or embed their content in the PR discussion). Remove the two temporary planning files from this branch before marking ready; `git diff --name-status origin/main...HEAD` must list only six additions matching the manifest. If main advances, update the branch as needed without introducing unrelated changes.
- [ ] Commit the six approved-for-delivery assets in this same PR; no code, temporary images, generated sources or dependency changes. Leave HPA-1064 and HPA-1066 untouched; after this asset PR merges, HPA-1064 is next actionable, followed by HPA-1066 once its shared UI dependency is complete.

## Acceptance

Use the agent-verifiable checklist in the design spec. Evidence consists of the six-file diff, automated metadata/alpha/budget output, successful build, and browser MCP visual and static-asset checks. The implementation task is not complete merely because this design-only draft is opened.
