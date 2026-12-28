# Crust web design

Use this guide for the landing page, documentation and shared brand assets. It does not set terminal or CLI output styles. For content, localization and build checks, follow [the docs README](apps/docs/README.md).

**Make the first visit playful and the hundredth visit efficient.** Let the coast and the baker identify Crust. Let readers recognize commands, scan a reference and copy working examples without interacting with the artwork.

## Shared identity

- Pair the [Corner Bite icon](apps/docs/public/crust.svg) with the [custom Crust lettering](apps/docs/public/crust-wordmark.svg). Reuse [Brand](apps/docs/src/lib/layout.shared.tsx) in site navigation and the footer. The lettering is artwork, not a font. Keep “Crust” as the accessible name, and use ordinary text in prose and metadata.
- Center the 22 × 22 icon and 66 × 16 lettering vertically with a 5 px gap. Scale the 93 × 22 mark in whole multiples for exports. Use the icon alone for favicons, app icons and other square surfaces.
- If either source changes, refresh the transparent [light](assets/crust-logo.png) and [dark](assets/crust-logo-dark.png) README images and the social cards below. Use the foreground color for the letters on the site and README.
- Use **Ink & Apricot** in light, dark and system modes. [Shared CSS](apps/docs/src/styles/app.css) owns the values. Use `--color-fd-background` and `--color-fd-foreground` for reading, `--color-fd-card` and `--color-fd-border` to group content, `--color-fd-primary` for actions and `--color-fd-accent` for selection. Pair color with text, shape or an explicit state.
- Keep Fumadocs navigation, search, locale and theme controls recognizable. Use the shared layout options rather than building parallel controls. Keep text links distinguishable in prose; landing navigation does not need underlines.

## Social previews

- **X and GitHub:** Use [Split, 1280 × 640](apps/docs/public/social-split.png). Put the wordmark and headline on the left, the terminal and toast on the right. Upload the same file under GitHub **Settings → Social preview**. A push does not change that setting.
- **Open Graph:** Use [Compact, 1200 × 630](apps/docs/public/social.png). Keep the wordmark, headline, prompt and toast in the central 630 × 630 square. Check both a 300 px wide preview and a 96 px center crop.
- **Manual square uploads:** Use the [1200 × 1200 artwork](apps/docs/public/social-square.png) without the slogan. Don't rely on clients to select a second Open Graph image.
- When the artwork changes, give it a fresh URL in [the page metadata](apps/docs/src/lib/seo.ts) to avoid stale image caches. Keep the image descriptions and dimensions accurate.

## Typography

| Role             | Face and weight         | Use                                                                                                              |
| ---------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `--font-heading` | Space Grotesk 700       | Hero, section and article headings. Its squared details echo the artwork without forcing equal character widths. |
| `--font-sans`    | Manrope 400–600         | Prose, navigation and supporting copy. Use heavier weights for emphasis and buttons.                             |
| `--font-mono`    | IBM Plex Mono 400 / 600 | Source, shell commands, output, filenames, flags and measured values. Keep explanations proportional.            |
| `--font-pixel`   | Geist Pixel Square 400  | The 404 number only. Keep the explanation and recovery link in the regular type system.                          |

Keep code monospace even in headings. Let the hero wrap naturally; the English break is “Build CLIs” / “agents can use.” Do not hard-code line breaks for translations or shrink body text to make a layout fit.

Self-host WOFF2 files with their licenses in [public/fonts](apps/docs/public/fonts/). Preserve system fallbacks for scripts the Latin files don't cover. Preload only shared, above-the-fold faces in [the root route](apps/docs/src/routes/__root.tsx). A regular page should not download the 404 font.

## Landing page

[Landing styles](apps/docs/src/components/landing/home.css) belong under `.crust-home`. Keep scene code and animation out of the docs reading path.

- **Hero:** Show the actual sky, headline and install command before the scene loads. Keep the stepped edge, warm lighthouse and soft beam. No blocking loader or screenshot substitute. Preserve the canvas fallback.
- **Try it out:** Use [one workbench](apps/docs/src/components/landing/Workbench.tsx), one order and one baker. Each extension changes the same example. Match source, command, output, accessories and measured bundle sizes to the selection. Keep the command tree visible. Put source beside output on desktop and make it expandable on phones.
- **Distribution:** Distinguish runtime packages, bundled executables and native compilation. Mark unavailable formats explicitly. Keep the copyable create commands and package-manager choice in sync with Quick start.
- **Motion:** The walk to the workbench follows scrolling in both directions. The drop into Distribution runs under gravity. The command box catches the toast on contact, never by snapping it sideways. The return flip leads back to the workbench. Keep the optional star invitation with the idle baker, not the hero or footer. Respect explicit dismissal.

## Documentation

Use static art where readers arrive from the landing page. The [page actions row](apps/docs/src/routes/{-$lang}/docs/$.tsx) holds the Overview coast, Quick start baker and Build and distribution ship. Use the [shared toast](apps/docs/src/components/toast.tsx) for the baker and burnt 404 expression. Leave dense guides, API pages, sidebars and code blocks free of decorative sprites.

Art gets only the space left by the controls. Shrink or hide it before it can move the first command or cover a translated label. Keep decoration out of the accessibility tree, tab order, copied Markdown and search content. Keep reading panes scrollable with visible focus and subtle scrollbars.

## Before shipping a visual change

- Check the affected screens in light and dark at phone and desktop widths, including 320 CSS pixels. Try a long translation and a non-Latin one. Check the **Copied Markdown** state, not just the shorter initial label.
- Exercise keyboard and touch input. With reduced motion or missing WebGL, readers must still reach commands, links and the full example. Do not make hover the only way to learn what a control does.
- For type or layout changes, compare the hero, workbench, Quick start and a long reference. Check reflow, internal scrolling, font requests and the production build. Use the [docs validation steps](apps/docs/README.md#validation).
