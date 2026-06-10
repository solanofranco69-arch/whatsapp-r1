# WhatsApp R1 — UI design tokens

The creation targets the Rabbit R1 webview: **240 × 320 px portrait**. Everything
is sized relative to that. Touch targets are **≥ 44px**. The look is dark with a
single warm accent.

## Color

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#000000` | Screen background |
| `--fg` | `#ffffff` | Primary text |
| `--muted` | `#9a9a9a` | Secondary text / timestamps |
| `--accent` | `#FE5F00` | Brand accent, my chat bubbles, focus ring |
| `--accent-ink` | `#000000` | Text on accent |
| `--surface` | `#161616` | Cards, rows, their bubbles |
| `--surface-2` | `#242424` | Pressed / highlighted row |
| `--ok` | `#23c552` | Connected status dot |
| `--warn` | `#FE9F00` | Unlinked status dot |
| `--err` | `#ff3b30` | Error / unreachable status dot |

## Type

- System sans stack. Base `13px`. Sizes via `vw` so they scale with the webview.
- Title `5.5vw` bold, body `4.2vw`, meta `3.4vw`.

## Spacing & sizing

- Use `vw` units for horizontal sizing; the screen is the reference width.
- Buttons / rows: min height `44px`. Bottom action buttons fill equal width.
- QR on the Pairing screen renders ≈ `200×200px` with a white quiet-zone card on
  the black background so a phone camera can lock on.

## Interaction model

- **Scroll wheel** moves a **selection highlight** (it does not just scroll a
  container). The highlighted item auto-scrolls into view.
- **Side button** activates the highlighted item / the screen's primary action.
  The footer hint bar always shows what the side button does on this screen.
- **Long-press** drives push-to-talk (voice note recording and voice dictation).
- Dev fallbacks (desktop browser): **Space** = side button, **↑/↓** = scroll
  wheel, **hold Space** = long-press.
- Side-button presses are debounced 300ms so one press can't skip two screens.

## Status dot (header, every screen)

- 🟢 green: bridge reachable **and** WhatsApp linked.
- 🟠 orange: bridge reachable, WhatsApp **not** linked → tap routes to Pairing.
- 🔴 red: bridge unreachable → tap routes to Settings.
