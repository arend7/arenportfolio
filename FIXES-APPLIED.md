# Intro: now the same engine as the friend's portfolio

The old intro (cover patches + cursors) was replaced by the engine from Arjun Rose's portfolio:
- The real page elements are hidden, then named cursors reveal them one by one: boxes are dragged out with a crosshair, text is typed with a caret, the hero photo is drawn as a box.
- Control bar at the bottom: clock, speed menu (-2x -1x 0.5x 1x 1.5x 2x 3x, negative = rewind), Music, End. Esc closes the menu first, then ends the intro.
- First 7 s build the first screen, then the page auto-scrolls and the swarm builds just ahead of it (`OPENING`, `SCROLL_SPEED`, `TAIL` near the top of `assets/js/intro.js`).
- The finished page is the real page, untouched (the script cleans up every class and style it added).

Changed files
- `index.html`: the Intro button is now `<button id="intro" class="intro-launch" data-music="...">`.
- `assets/js/intro.js`, `assets/css/intro.css`: replaced.
- `assets/audio/my-addiction.mp3`: copied from the friend's project. Make sure you may use this track on your site; without the file the intro still runs, silently.

Adapted for this site
- Cursor names, colours (blue accent) and control-bar colours match your portfolio (CSS variables at the top of `intro.css`).
- AOS scroll animations are neutralised while it runs; the typed.js role line is wiped in instead of typed; the off-screen mobile sidebar, back-to-top button and Tidio chat are ignored.
- Cursor name tags flip to the cursor's left near the right screen edge.
- The earlier mobile text fix (left-aligned paragraphs under 768 px) is kept.

Tested in headless Chromium (1440x800 and 390x844): full run at 3x speed to the natural end, no JavaScript errors, no leftover overlay elements, classes or inline styles afterwards.
Local testing note: use VS Code Live Server or `npx serve` so the song can seek after a rewind (GitHub Pages is fine).
