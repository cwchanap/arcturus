# HPA-1062 — Implementation plan: Big Two and Fight the Landlord art

> Implement in the existing draft PR; one PR for HPA-1062. Do not implement either playable table here. See the [design spec](../specs/2026-12-13-hpa-1062-shedding-game-art-design.md).

**Goal:** deliver six matching painted WebPs, unblock HPA-1064/HPA-1066, and verify the final assets with one metadata check and one MCP comparison sheet.

## Task 1 — Prepare scratch references and tools

- [ ] Fetch current main and recheck the six target paths. Do not overwrite an existing asset. Read `CLAUDE.md`, `src/components/GameCard.astro`, and `src/styles/poker.css` court-art rules.
- [ ] Prepare references in a scratch directory outside the worktree: `cover-poker.webp` and `cover-three-card-showdown.webp` for the covers; `court-jack.webp`, `court-queen.webp`, `court-king.webp` for joker portraits; `suit-*.webp` for badges. Include `face.webp` and `felt.webp` for compositing the preview. Use the Linear placeholder mockup as placement context if available; matching its placeholder art is not the goal.
- [ ] Preflight `codex exec`, model/image generation support, `cwebp`, and `python3 -c 'from PIL import Image'` (do not use `python3 -I`; Pillow may be installed in user site-packages). Use this single non-interactive workflow for each pair:

  ```sh
  codex exec --model gpt-6-luna -c model_reasoning_effort=xhigh --sandbox workspace-write --skip-git-repo-check -C "$scratch" - < "$scratch/prompt.md"
  ```

  Set `scratch` to an absolute scratch directory containing the reference images and prompt. Ask Codex to use the supplied references and save PNG masters there. If the pinned model or image generation is unavailable, report the blocker rather than silently mix models. Do not install or commit application dependencies.

## Task 2 — Generate and encode three coordinated pairs

- [ ] **Covers:** prompt for two 2:1 PNG masters, Big Two with a fan of painted cards/spade motif and Fight the Landlord with crown/wheat/card motifs. Match existing emerald/brass cover art, no baked text or UI, keep central focal points safe for object-cover cropping.
- [ ] **Jokers:** generate a frameless red jester portrait using the existing court art as the reference, then reference that master for the black/silver variant. Both need ivory ground, a soft vignette, head in the upper third, no border, no significant edge details and no text. The existing `face.webp` supplies the frame; the future joker index is HTML. Generate 2:3 masters.
- [ ] **Badges:** prompt for a matched gold crown / green wheat medallion pair with genuinely transparent background in the PNG masters (reference painted suit medallions). Regenerate opaque/haloed results; do not manually mask them or bake in a checkerboard. Square masters with clean alpha edges.
- [ ] Encode from correctly proportioned masters using the #101 WebP workflow, starting at quality 80:

  ```sh
  cwebp -resize 768 384 -q 80 cover-big-two.png -o cover-big-two.webp
  cwebp -resize 256 384 -q 80 joker-red.png -o joker-red.webp
  cwebp -resize 128 128 -q 80 badge-landlord.png -o badge-landlord.webp
  ```

  Repeat for each counterpart. Keep alpha for badges (no `-noalpha`). If necessary, regenerate/crop masters to the target aspect before resizing instead of stretching the subjects. Adjust quality as needed to meet the combined budget.

## Task 3 — Validate final outputs and capture one preview

- [ ] Stage the final candidates in the scratch tree with the following exact paths (not yet committed):

  | Path | Dimensions |
  | --- | --- |
  | `public/images/lobby/cover-big-two.webp` | 768×384 |
  | `public/images/lobby/cover-fight-the-landlord.webp` | 768×384 |
  | `public/images/poker/cards/joker-red.webp` | 256×384 |
  | `public/images/poker/cards/joker-black.webp` | 256×384 |
  | `public/images/fight-the-landlord/badge-landlord.webp` | 128×128 |
  | `public/images/fight-the-landlord/badge-farmer.webp` | 128×128 |

- [ ] Run a temporary Pillow check with regular `python3` from the scratch tree root. Do not commit the script:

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

- [ ] If necessary, optimize encoding to meet the budget and rerun the file check. Preserve dimensions and badge alpha.
- [ ] Render one scratch HTML sheet using the final WebPs and existing reference art. Reproduce the real `GameCard` object-cover boxes at 300×176 and 420×176 px; include both covers at both widths. Show both jokers on the actual `face.webp` background beside J/Q/K and two pip cards, applying the existing 7% inset, `50% 18% / cover`, radial mask and live corner-index/ivory-halo layering (explicit positioned pseudo-element for suitless jokers; no fake suit). Show both badges at 24, 32 and 128 px on felt and ivory.
- [ ] Open the sheet via browser/Playwright MCP on a temporary local HTTP server rooted at the scratch tree; verify every final asset loads and decodes at the expected natural dimensions (use explicit preloaded `Image` objects for CSS backgrounds). Take one screenshot of the sheet. Inspect the artwork against shipped reference art, and Linear mockup placement where available. Check focal crop, court-layer frame consistency, portrait distinction, index readability, crown/wheat legibility, no baked text, and absence of alpha halos. Fix any failure and regenerate the affected output/sheet. Post the screenshot and a concise agent visual verdict to the draft PR before committing the art. This one check is the E2E/visual acceptance; no separate app journey or build run required. Normal CI remains in place. Missing placeholder mockup access is noted, not a blocker to art-style verification.
- [ ] Follow the ticket's preview review workflow before committing final art; use the same screenshot, not another checklist or committed preview file.

## Task 4 — Finalize the same PR

- [ ] Copy the six validated files into the repository at the exact paths above. Preserve the current planning documents through commit-pinned links in the PR body, then remove those two temporary Markdown files in the same branch.
- [ ] Commit only the six WebPs and the removal of the temporary planning documents. Verify `git diff --name-status origin/main...HEAD` is exactly six `A` lines for the manifest; re-run Pillow on the repository copies (or verify their bytes match the validated scratch outputs). Post the file-check output, screenshot and final diff evidence in the PR.
- [ ] Leave HPA-1064 and HPA-1066 implementation out of this PR. HPA-1066 will extend the shared court-art rendering for suitless jokers; no generated card frame or separate card renderer is needed. Keep the draft and normal review workflow; do not mark implementation complete until agent-verifiable acceptance passes.

## Acceptance

Use the single checklist in the design spec: six additions only, Pillow results for format/dimensions/budget/alpha, and the MCP-rendered comparison sheet with the agent's visual check. The draft plan itself does not complete the ticket.
