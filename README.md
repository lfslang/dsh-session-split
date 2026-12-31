# DSH Split View (DSH分屏插件)

[中文](README.zh.md) | English | [Newbie guide (中文)](GUIDE.zh.md) | [Version history](VERSION_LOG.md)

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg) ![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5-4176e6) ![tests](https://img.shields.io/badge/tests-317%20passed-brightgreen)

**Attention management and task monitoring for multi-session DeepSeek Harness work**: view several sessions side by side with one shared composer, and use two gray-base palettes (gray/white or gray/black), whole-pane floating, white frames and an adjustable halo to keep both the **active focus** and **background task status** in peripheral vision.

![Light-theme overall interface](docs/images/overview-en.png)

## What problem it solves

When several tasks run in DSH at once, two separate concerns get mixed together:

- **Attention**: which session am I reading and typing into? Switching between tabs, windows or the session list makes it easy to send to the wrong session, forget what you were doing, and lose context with every switch.
- **Monitoring**: which sessions are running? Which are waiting for confirmation, approval or an answer? Which finished while you were away? Status lives inside each session, so you have to open them one by one and easily miss a pending prompt or finished result.

Tabs and windows only solve “open multiple sessions”; they do not solve “watch several task states at once while keeping the active input focus clear”. **DSH Split View separates the two signals**:

- **Palette + whole-pane floating + white frame + adjustable halo = attention focus**: the active pane and shared composer share the same surface (pure white in light theme, pure black in dark), while inactive panes and the page recede to gray; the whole pane is raised with a theme-aware floating shadow; a white frame marks the active pane; an optional halo glows along the edge.
- **Full-title solid color, capsule and synchronized pulse = task monitoring**: running, waiting and unread-done states are visible without opening a session; the halo itself also turns yellow / red / green with the status.

## Benefits

- **Side by side, fewer switches**: up to 5 vertical dividers and 5 horizontal dividers per column, i.e. up to 6 columns × 6 rows = 36 panes; read docs/code in one pane while another session executes a task.
- **One shared composer, no mis-sends**: only the active pane shows the host-native composer; input follows the active pane, and there is always exactly one input area.
- **Whole-pane floating as the base focus effect**: with multiple panes the active pane is raised to `z-index: 3`, the whole pane becomes a 10px-rounded card (Card style 8px), with a two-layer edge/highlight and a three-layer elevation shadow. Light theme uses page/inactive panes `#f0f0f3` (inactive panes at `opacity: 0.78` for gentle de-emphasis while staying readable) and pure white `#ffffff` for the active pane/header; dark theme uses `#3a3a40` for page/inactive panes and pure black `#000000` for the active pane/header. The active pane and composer always share the same surface, reinforcing “this is the live session and the input belongs to it”.
- **White frame, no blue frame lines**: the active pane uses a white frame (1px inner outline on non-Card styles; a 3px rounded white frame on Card that starts above the title and wraps the whole pane including the title). The blue frame line is gone, together with any frame rotation/flow/color-changing animation.
- **Adjustable Active-pane alert**: in the split menu, under the “Active-pane alert” title is a single row with a **Static** slider (0–100, default 50, min→max halo) and a **Dynamic** checkmark box on the right (checked by default). When Dynamic is checked, the static slider is disabled/ignored and the halo pulses outward with `2.2s ease-in-out`; when unchecked, the static halo follows the slider (50 = mid-state `0 0 18px 6px rgba(...,0.8)`, 0 = no halo, 100 = `0 0 36px 12px`). Default halo is black in light theme and white in dark theme; status changes it to running yellow / waiting red / done green.
- **Status monitoring in peripheral vision**: the whole title bar becomes solid color + brightness pulse — running yellow, waiting red (highest priority), unread-done green; inverted capsules show `! Waiting` / `● Running` / `✓ Done`. Title-bar and capsule blinking share the same `2.2s ease-in-out` cadence as the halo expansion.
- **Native single-session page (focus / single pane)**: clicking the enlarge button at the far left of a pane header or double-clicking the active pane's title bar temporarily switches to the **host native single-session page** (native header with Chat/Trajectory, session menu, right-panel entry and native composer); it also enters automatically when only one pane remains and it has a session (closing/merging to one pane, restoring a single pane on startup, or selecting a session into a single empty pane). A floating **Back to split** button returns to the split layout: fixed running-yellow breathing glow, draggable (4px threshold, drag does not trigger return), persisted and viewport-clamped position; returning uses progressive hydration to avoid lag.
- **Empty pane / blank session = host native new-session hero**: an empty pane renders the native no-session hero (workspace chooser, agent mode chips, centered composer) with the title "New Session"; blank sessions show the same hero and flip back to a normal conversation with the shared bottom band after the first message. The hero composer card has visible surface, outline and shadow in both light/dark themes, brightening on focus.
- **Clear V / + / pencil roles**: V lists session titles only (filters archived, subagent and blank sessions) with search and Time / Name / Workspace sorting; `+` directly creates/reuses a blank session in the current pane (no workspace list popup); the pencil button opens a rename popover; double-clicking a pane title no longer selects text.
- **History navigation and close pane**: at the far right of the header are the Previous/Next session history arrows (12 steps per pane, skipping and notifying when a target is open in another pane) and an `×` close-pane button to their right. Closing a single-pane column removes the column and redistributes width to the remaining columns proportionally to their current widths; closing a row in a multi-row column redistributes that column's remaining row heights proportionally. At least one pane is always kept (the close button is disabled for a single pane); closed sessions stay in the left session list. The three-button group keeps a 5px extra gap from the top-right floating Split button (`.dss-hist-nav` right margin 10px).
- **Empty panes are self-explanatory**: an empty pane shows the host native new-session hero (see above) and keeps the V button to pick an existing session.
- **No duplicate session opens**: clicking a sidebar session opens it in the active pane, or activates its existing pane if already open. While split view is enabled the multi-tab plugin is temporarily disabled and restored on close/unload.
- **Tunable and remembered**: 5 title styles (Left bar / Underline / Card / Pill / Minimal), global composer height (96–420px), alert settings (`haloLevel` static strength + `strongFocus` Dynamic), and picker sort preference all persist.
- **Takeover panels keep full height**: question/approval/plan-review panels keep native full height and dock according to position, without squeezing the grid.

## Annotated UI

> Screenshot rules: one clean overall interface first, then one local annotated image per feature / group of operations (never several features in one image); feature crops enlarge UI elements, annotation text matches the page body size (~16px), and amber sticky notes connect to their elements with dashed leader lines that **never cross**.

### Overall interface (light)

![Overall interface: light theme](docs/images/overview-en.png)

### Overall interface (dark theme)

![Overall interface: dark theme](docs/images/theme-dark-en.png)

### Active-pane focus: whole-pane float, white frame, halo

![Annotated active-pane focus](docs/images/active-focus-en.png)

The active pane and composer share the same surface (pure white in light / pure black in dark), float as a whole, carry a white frame and a dynamic/static halo; inactive panes recede to `#f0f0f3` (opacity 0.78) or dark `#3a3a40`. White frame: 3px rounded Card frame wrapping the title, or 1px inner outline for other styles.

### Header buttons: Enlarge / V / + / pencil

![Annotated header buttons](docs/images/header-buttons-en.png)

Left to right: enlarge button (opens the host native single-session page), V session picker, `+` new-session button, status capsule, session title; the **pencil rename button sits right after the session title**, moving with the title length and stopping at most just before the history arrows; long titles or narrowed panes keep the title visible and truncate it with an ellipsis (never hidden); the pencil sits right after the title text. At the far right are the Previous/Next session history arrows and the `×` close-pane button (a three-button group that keeps clear of the top-right floating Split button). Shared 17×17 3D style; empty panes hide the enlarge and `+` buttons.

### Session picker (V)

![Annotated session picker](docs/images/session-picker-en.png)

V lists real session titles only: archived / subagent / `blank` sessions are filtered; search, Time/Name/Workspace sort; current pane `✓`, other panes show "In another pane", Clear this pane at the bottom.

### New session (+)

![Annotated workspace picker](docs/images/workspace-picker-en.png)

`+` directly calls host `uiWorkspace.startSession()` to create or reuse a blank session in the current/nearest workspace and switch to it (no workspace-list popup). Blank sessions show the native hero and never appear in V, avoiding workspace names posing as sessions.

### Rename (pencil)

![Annotated rename popover](docs/images/rename-en.png)

Shown beside + when the pane has a session; the popover prefills and selects the current title; Enter/Save commits, Esc/Cancel closes; host `session.rename` persists.

### Empty pane and blank session: native new-session hero

![Annotated new-session composer](docs/images/hero-new-zh.png)

An empty pane no longer shows a custom hint; it renders the host native no-session hero: workspace chooser, agent mode chips (Standard/PTC/Minimal/Creator), host centered composer; the title reads "New Session", and only the V button remains (no enlarge/`+`). Choosing a workspace makes the host create/reuse a blank session in that pane; blank sessions show the same hero and switch to a normal conversation plus the shared bottom band after the first message. The hero composer card has a visible surface, outline and shadow (dark `#1a1a1f` / light white) and a stronger outline on focus (light screenshot above).

### Task status: running / waiting / done

![Annotated task status](docs/images/status-en.png)

- Opaque solid status colors: running `#ffd400` (dark text), waiting `#e60012` (white text), done `#22c55e` (dark text);
- Priority: **Waiting > Running > Done-unread**;
- Header/capsule blink share `2.2s ease-in-out` with the active halo; `prefers-reduced-motion` disables both;
- No whole-pane status ring; status capsules invert inside colored headers.

### Split menu

![Annotated split menu](docs/images/split-menu-en.png)

The floating Split button opens: Close split / Reset layout / Title style / Input height (96–420px); closes on outside click or Esc. Active-pane alert controls are covered in the next section.

5 title styles:

| Style | Visual characteristics |
|---|---|
| Left bar (default) | Active header gets a light business-color tint + 3px left stripe and bold title; active pane has a 1px white inner outline |
| Underline tab | Active title is bold with a 2px business-color underline; inactive titles dimmer; active pane has a 1px white inner outline |
| Card header | 2px border + 8px radius; permanent 1px business-color hairline; active pane gets a **3px rounded white frame starting above the title and wrapping the whole pane** + float shadow; single-pane Card hides the white frame but keeps the 1px blue title hairline |
| Pill title | Title in a rounded pill; active pill uses the business color; status colors the whole header; active pane has a 1px white inner outline |
| Minimal | Neutral header + 12px title; distinguished by status glyph and active bold; active pane has a 1px white inner outline |

### Active-pane alert (Static / Dynamic)

![Annotated active-pane alert](docs/images/focus-alert-en.png)

- Below the "Active-pane alert" title: Static slider 0–100 (default 50) + Dynamic checkmark (checked by default);
- Dynamic: `dss-halo-expand 2.2s ease-in-out infinite`, static slider disabled/ignored;
- Static: strength from `haloLevel` (50 = `0 0 18px 6px rgba(...,0.8)`, 0 none, 100 = `0 0 36px 12px`);
- Default halo black in light / white in dark; status changes it to running yellow / waiting red / done green;
- Single-pane hides the halo; `prefers-reduced-motion` disables dynamic halo animation.

### Shared composer & stats row

![Annotated shared composer](docs/images/composer-en.png)

Only the active pane shows the host-native composer; card and task/goal/queue docks share the surface (white in light / black in dark) and whole-card floating shadow; dynamic headroom grows upward and shrinks panes above. Composer seat uses `overflow-y: visible`; the stats/activity row below the input sits above the card shadow (`z-index: 1`) with input-text color. When the active pane is the new-session hero, the composer returns to the host centered layout and the bottom shared band is hidden for that pane; the hero card is made visible with dedicated surface/outline/shadow (above).

### Native single-session page and the Back-to-split button

![Native single-session page](docs/images/native-focus-zh.png)

- **Entry**: the header enlarge button (activates the pane first) or double-clicking the active pane title bar temporarily unmounts the split slots and hands over to the host native single-session page (native header with Chat/Trajectory, session menu, right-panel entry, native composer).
- **Automatic single pane**: when only one pane remains and it has a session, the native page opens automatically (closing/merging to one pane, restoring a single pane on startup, selecting a session into a single empty pane). Explicitly enabling split view from off with a single pane stays in the split UI first; after returning once, staying at one pane does not re-enter until the layout has more than one pane again.
- **Back to split button**: a `shell.overlay` floating button (default top-right 56px/16px) with the fixed running-yellow `#ffd400` breathing glow (2.2s ease-in-out, independent of session status; disabled under `prefers-reduced-motion`). **Draggable**: 4px threshold; the click right after a drag is suppressed; position stored in `dsh-session-split.native-return-pos`, clamped to the viewport/button size and re-clamped on window resize. Clicking returns to the split UI and original layout without changing `enabled`.
- **Return performance**: progressive hydration — the grid/headers render on the first frame with loading placeholders, the active pane content is mounted on the next frame, and the other panes follow on idle (`requestIdleCallback`, else two rAFs/timeout 120ms); measured root appearance 407ms→37ms with two long sessions.
- In native single-session mode the split root component is not mounted (no plugin headers/menu/dividers); the old focus overlay (viewport-centered enlargement, shrink button, Esc/backdrop exit) is superseded.

![Back to split button](docs/images/return-button-zh.png)

- **Background-tab release**: after the page stays hidden (tab switch/minimized) for **60 seconds**, non-active panes whose session is not running/pending have their content unmounted and their session reference released (the active pane and running/pending sessions are kept so background alerts are not lost); returning to the page (or switching back within 60s) restores all references and rendering. Safari throttles background timers, so the release may occur later than 60s. Not active in native single-session mode.
- **Eco mode**: a split-menu toggle (default on) that gates background release and the hero→normal transition animation (Eco off = 220ms fade-up, Eco on = instant); turn it off to keep all session references and pane content (zero reload on return). Every menu item has a hover/focus tooltip, and the "?" button opens a short guide covering all menu features.

### Adding a column: compress existing columns

![Annotated add-column compression](docs/images/split-add-en.png)

Dragging the right-edge handle to fraction `f` scales all existing columns proportionally by `f` into `[0,f]` and appends a new empty column at `[f,1]` (inheriting the rightmost column's splits); 280ms ease-out animation from `[old dividers...,1]` to `[old×f,f]` compresses both existing columns while the new column opens on the right; every compressed/new column must stay ≥120px; existing sessions and active column index are preserved. 2 columns `0.4/0.6` at `f=0.6` → `0.24/0.36/0.40`.

### Vertical merge: space redistribution

![Annotated vertical merge redistribution](docs/images/split-merge-en.png)

- Outer column gone (leftmost line fully left / rightmost line fully right): remaining k columns split evenly (`[1/k, 2/k, …, (k-1)/k]`, e.g. two remaining columns → `0.5`);
- Middle column gone (dividers coincide; left rightward / right leftward): middle space is split evenly between left/right; surviving divider animates to the midpoint `(v1+v2)/2` (example `0.2/0.7 → 0.45 → 45%/55%`);
- Plain moves with no column removed keep the dropped position without animation; 2→1 columns has no surviving divider, merge only.

## Install

### Install from npm (published, recommended)

The npm package is published as **`dsh-session-split@0.5.4`**. On any DSH host:

```sh
dsh plugin --profile web add dsh-session-split@0.5.4
```

(Replace `web` with the actual profile name; pin the explicit version for releases published within the last 24 hours.)

### Install from the DSH plugin market

First install the market app `dshmarket` in DSH (Plugins → Add plugin → enter `dshmarket` → install and enable; some desktop clients ship it built in). Open the **Plugin Market** tab, search for **DSH Split View** or `dsh-session-split`, and click **Install**.

Alternatively use the Open Plugin Market: enable **Custom plugin index** under Plugins → Experimental plugins, add `https://dshopen.org/index.json` under **Discover → Index sources**, and search for **DSH Split View**.

This plugin has been submitted to awesome-dsh-plugin ([PR #24927](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/24927)) and the Open Plugin Market ([issue #1219](https://github.com/polang233/dsh-plugin-index/issues/1219)); once reviewed and merged it will be searchable there.

### Install directly (prebuilt tarball / GitHub source)

```sh
dsh plugin --profile web add https://github.com/lfslang/dsh-session-split/releases/download/v0.5.4/dsh-session-split-0.5.4.tgz
```

Or pin the release commit from GitHub:

```sh
dsh plugin --profile web add github:lfslang/dsh-session-split#v0.5.4
```

## Usage

1. **Enable**: when split view is off, the host’s native session header utilities include a “Split” button; click to enable. Desktop first run shows one centered vertical divider (2 columns, second empty); narrow screens (≤1023px) default off.
2. **Split**: drag the right edge control left to add a vertical divider (max 5 = 6 columns); existing columns compress together over 280ms while the new column opens on the right; drag the top edge control of each column down to add a horizontal divider (max 5 per column = 6 rows), compressing existing rows proportionally over 280ms while a new empty row opens at the bottom (symmetric with adding a column). Total max 6 columns × 6 rows = 36 panes. Verticals and horizontals can be dragged to adjust proportions; dropping at an edge or next to an adjacent line deletes and merges, **always keeping the pane whose area increased (both axes)**.
3. **Activate and pick sessions**: click anywhere in a pane (including its header) to activate it. The V-shaped 3D dropdown button left of the title opens the session picker (titles only; search, sort, clear this pane); the adjacent `+` directly creates/reuses a blank session; when the pane has a session, the pencil button (after the title text) opens the rename popover; an empty pane shows the native new-session hero (choose a workspace or use V).
4. **Menu**: once enabled, a floating “Split” button sits top-right. Menu: Close split, Reset layout, Header style select, Active-pane alert (Static slider + Dynamic checkmark), Input height slider; closes on outside click or Escape.
5. **Native single session**: click the enlarge button at a pane's top-left or **double-click the active pane's title bar** to switch to the host native single-session page; it also opens automatically when only one pane has a session. Click the draggable **Back to split** button at the top-right to return (it does not immediately re-enter while still a single pane).
6. **Takeover**: when the pane has a question/approval/plan review, activating it shows the host takeover panel at full height; if the active pane is in the lower half, the panel docks top/bottom so it stays fully visible.

## Detailed behavior

### Enable, close and preferences

- When split view is off, a “Split” button appears in the host native header utilities; when enabled, a floating “Split” button appears top-right of the content area (the rightmost top pane reserves header padding to make room).
- Menu: Close split (back to native single column; native header Split button re-enables), Reset layout (clear all dividers back to one pane, keeping the active pane session), Header style, Active-pane alert (Static/Dynamic), Input height; closes on outside click or Escape.
- Desktop first run: one centered vertical divider (2 columns, second empty); narrow ≤1023px defaults off but can be enabled; narrow header left padding is 38px (30px extra over desktop) so titles/buttons avoid the top-left session-tree button.
- Layout, header style, input height and alert settings (`strongFocus` Dynamic checkbox, `haloLevel` 0–100 static strength) are stored in localStorage key `dsh-session-split.v1` (one global set, not per session); picker sort preference is stored in `dsh-session-split.picker-sort`.

### Split & merge (drag handles, no “+” buttons)

- Drag the right edge handle left to add a vertical divider (max 5 = 6 columns); drag each column’s top edge handle down to add a horizontal divider (max 5 per column = 6 rows); max 6 × 6 = 36 panes.
- **Adding a horizontal divider compresses existing rows (280ms animation, symmetric with adding a column)**: dropping a column's top edge handle at fraction `f` scales all existing row heights in that column proportionally into `[0, f]` and appends a new empty row at `[f, 1]` (existing sessions stay in place); the animation moves from `[...old dividers, 1]` to `[...old dividers × f, f]`, with the new row opening from the bottom; every compressed/new row must remain ≥80px or the drop is rejected.
- **Adding a column compresses existing columns (280ms animation)**: dropping the right-edge handle at fraction `f` scales all existing columns proportionally into `[0, f]` and appends a new empty column on the right `[f, 1]` (inheriting the current rightmost column's split shape); e.g. 2 columns `0.4 / 0.6` at `f=0.6` become `0.24 / 0.36 / 0.40`. The animation moves from `[...old dividers, 1]` to `[...old dividers × f, f]`, so both existing columns compress together while the new column opens from the right edge; every compressed/new column must remain ≥120px or the drop is rejected. Existing sessions and the active column index are preserved.
- Both vertical and horizontal lines can be dragged to adjust proportions; each column has independent horizontal dividers (up to 5) so adjacent columns can have different row counts/heights. When a vertical merge removes a column, the remaining columns redistribute space with a 280ms animation (outer column gone → remaining columns split evenly; middle column gone → divider merged to the midpoint of the old adjacent dividers); plain moves with no column removed stay where dropped without animation.
- Merge rules (24px threshold, both axes, **keep the pane whose area increased**):
  - Vertical dragged left (left shrinks, right grows) → delete and keep **right column**; dragged right → keep **left column**;
  - Horizontal dragged up (top shrinks, bottom grows) → delete and keep **bottom row**; dragged down → keep **top row**;
  - When the kept column/row is empty, sessions are filled from the other column/row at the same position; minimum column width 120px and row height 80px, smaller ratios are rejected.
- **Add vs. remove symmetry**: adding a column is the reverse-direction "synchronous compression" (old columns scale by `f`, new column opens on the right); removing a column redistributes space (outer column gone → all remaining columns split evenly; middle column gone → the vanished line merges into its neighbor at the midpoint). Both use the 280ms ease-out animation.
- **Post-merge space redistribution (N columns, 280ms animation)**: when an outer column disappears at the far edge (leftmost line dragged all the way left / rightmost line dragged all the way right), the remaining k columns split space evenly (target dividers `[1/k, 2/k, …, (k-1)/k]`, e.g. 3→2 columns → `0.5`). When a line coincides with an adjacent divider and the column between them disappears, the dragged line merges into its neighbor at the midpoint of the two old divider positions (`(v1 + v2) / 2`); other dividers stay still (e.g. 4 columns `0.2/0.5/0.8`, middle line hits right neighbor → `0.2/0.65`). If the line is only moved without a column disappearing, it keeps following the pointer and rests at the dropped ratio with no redistribution animation. For 2 columns → 1 column there is no surviving divider, so only the merge runs.
- Reset layout: removes all vertical/horizontal dividers back to a single pane, keeping the active pane’s session.

### Panes, sessions and rename

- Clicking anywhere in a pane (including its header) only activates it; it never pops a list. An empty pane shows the host native no-session hero (workspace chooser/mode/centered composer) with the title "New Session" and keeps V; the enlarge and `+` buttons are hidden while empty.
- Header buttons on the left sit before the title: enlarge button (17×17px 3D, opens the host native single-session page) → V-shaped 3D dropdown → same-size `+` 3D button (create/reuse blank session); the pencil rename button (shown only when the pane has a session) sits right after the session title text, moves with the title length, and stops at most just before the history buttons; long titles or narrowed panes keep the title visible with an ellipsis (never hidden); the pencil sits right after the title text. Double-clicking the title bar does not select text.
- V picker lists **session titles only**: it excludes `archived`, `origin === 'subagent'`, and `blank === true` blank sessions. Search matches title or id; sort supports Time (`updatedAt` newest→oldest), Name (localeCompare, numeric-aware), and Workspace (workspace order, ungrouped last); current pane is `✓` and sessions in other panes show “In another pane”; bottom “Clear this pane”; closes on outside click, Escape, clicking V again, or clicking the title bar.
- `+` calls host `uiWorkspace.startSession()` directly to create or reuse a blank session in the current/nearest workspace and bind it to the active pane (no workspace list popup); failure keeps the layout and records a notice. If the workspace already has a blank session, the host reuses it.
- Blank sessions (`blank: true`) never appear in V: the host falls back `displayTitle` to cwd/workspace name for them, which previously made them look like workspace rows opening blank panes. They become ordinary sessions only after a message is sent.
- Rename button: clicking opens a “Rename session” input prefilled with the current title, auto-focused and selected; Enter/Save calls host `sessions.using(...).binding.session.rename(title)`, Esc/Cancel closes; trimmed-empty title is ignored; failure records a notice.
- Clicking a sidebar session opens it in the active pane; if it is already in a pane, that pane activates instead of duplicating. While split view is enabled, the host’s native session header is hidden (Chat/Trajectory switch, host session menu, right-panel entry etc.) and restored when split view closes.
- Multi-tab exclusion: if `window.__dshSessionTabs` exists when split view is enabled, its previous state is remembered and it is disabled with `enable(false)`; restored when split view closes or the plugin unloads.

### Active-pane alert (Static / Dynamic)

- In the split menu, below the “Active-pane alert” title is one row: left “Static” slider (0–100, step 5, default 50), right “Dynamic” checkmark box (checked by default).
- **Dynamic checked (`strongFocus: true`)**: runs the theme-aware expanding halo with `dss-halo-expand 2.2s ease-in-out infinite`; the Static slider is disabled and its value has no effect.
- **Dynamic unchecked (`strongFocus: false`)**: the halo is static and follows `haloLevel`:
  - blur = `36px × level/100`, spread = `12px × level/100`, alpha = `min(1, 1.6 × level/100)`;
  - level 0 = no halo; level 50 = mid-state `0 0 18px 6px rgba(...,0.8)`; level 100 = max `0 0 36px 12px rgba(...,1)`.
- Default colors: black in light theme (`0,0,0`), white in dark theme (`255,255,255`). Title status changes the halo color in both themes:
  - Running `#ffd400` (rgb `255,212,0`);
  - Waiting / waiting for answer `#e60012` (rgb `230,0,18`);
  - Done `#22c55e` (rgb `34,197,94`).
- The halo layer `.dss-active-halo` sits in the active pane at `z-index: 6` with `pointer-events: none`; light/dark themes default to black/white with status-color overrides; single-pane hides the halo; `prefers-reduced-motion` disables the dynamic halo animation (static strength remains).
- Composer seat background is transparent in both themes (gray page shows through), so the bottom halo is not hidden by the composer band. Input card and task/goal/queue docks stay white (light) or black (dark).

### Header 3D and status

- Header 3D: top gloss gradient + inner top 2px highlight + bevel side edges + 6px bottom projection layer, without changing the 34px layout height; pseudo-elements do not intercept clicks.
- Status: the whole header becomes a solid color + brightness pulse (`#ffd400` running, `#e60012` waiting, `#22c55e` unread done), inverted capsule `! Waiting` / `● Running` / `✓ Done`, priority **Waiting > Running > Done-unread**; no whole-pane status ring; colors apply to all 5 title styles while preserving type scale/weight/decorations; capsules carry `aria-label`/`title`.
- Header and capsule brightness blinking is unified to `2.2s ease-in-out infinite` (pending no longer speeds up at 1.05s), the same cadence as the active halo `2.2s ease-in-out`; `prefers-reduced-motion` disables blinking and dynamic halo.
- 5 title styles (immediate + persisted): Left bar / Underline / Card / Pill / Minimal (details in the table above).

### Native single-session mode (focus / single pane) and Back to split

- **Entry**: the header enlarge button (shown only when the pane has a session; clicking calls `activateCell(col,row)` then `enterNative('focus', sid)`) or double-clicking an active pane title bar (pointerdown activates first).
- **Automatic single pane**: whenever only one pane remains, it has a session and the user has not dismissed it, the controller enters native single-session mode (startup restore of a single pane, selecting a session into a single empty pane, closing/merging to one pane). `enable()` from off with one pane stays in the split UI (`singleNativeDismissed`); after returning once it does not re-enter while still one pane, re-arming once the layout has more than one pane.
- **Implementation**: transient controller `native` store (`active/reason/sid`, not persisted); entering calls `uiWorkspace.openSession(sid)` if the host main is different; exiting keeps the split layout and `enabled`. Client `syncMounts()` subscribes to both the main store and native store and mounts main/pane slots only while `enabled && !native.active`.
- **Back to split button**: `NativeReturnButton` registered in `shell.overlay`, shown only while `native.active`; fixed yellow breathing glow independent of session status; draggable (4px threshold, pointer capture, click suppressed for 400ms after a drag); position stored in `dsh-session-split.native-return-pos`, clamped to the viewport/button size and re-clamped on resize; default top-right 56px/16px.
- **Return performance**: progressive hydration (`hydrated/hydratedAll`): first frame renders grid/headers with loading placeholders, next frame mounts the active pane content, other panes mount on `requestIdleCallback` (else two rAFs/timeout 120ms); rAF/idle handles are cleaned up on unmount. Root appearance 407ms→37ms.
- **Temporary state**: `native` is not persisted; after refresh the saved layout applies the single-pane rule. Native mode does not mount the split root and does not run background release.
- **Single-pane layout**: after returning while still one pane, the split UI shows that single pane with its header; drag the edge handle to add a pane or use V to switch sessions.

### Shared composer and takeover

- Only the active pane uses the host-native composer (model selector, stats, context meter etc.); input follows the active pane; inactive panes hide the composer while sessions keep running; inactive pending panes pulse red, and activating them shows the question/approval/plan-review panel.
- **New-session hero**: when the active pane is in host `phase: 'hero'` (empty pane hero or blank session), the composer returns to the host centered layout, the bottom shared band is hidden and `.dss-space` drops its bottom reservation; the card is elevated with `--dss-hero-card-rim/shadow` theme variables (dark surface `#1a1a1f` / light white plus outline/shadow) and a stronger `:focus-within` outline. After the first message it switches back to the normal conversation; Eco off animates the transition with 220ms fade-up, Eco on is instant.
- Global height `--dss-composer-h` + 10px top headroom: the grid reserves it at the bottom so switching panes never jumps; the menu’s Input height slider (96–420px, step 8px) sets one height for all panes/cards and persists.
- **Dynamic headroom**: when extra rows above the composer (task/goal/queue etc.) or an image inside the composer make the composer taller than its baseline, the composer’s bottom edge stays fixed while it grows upward (`--dss-composer-extra`) and the panes above shrink by the same amount; everything restores when those items disappear.
- Input card resting state uses the **same whole-card 3D floating** as the active pane via `--dss-float-rim` / `--dss-float-shadow` (theme-aware all-around elevation + top highlight/edge in both themes); the old 10-layer upward top-edge shadow is removed. Task/goal/queue docks share the card surface (white in light, black in dark), with the gray page shown around them through the transparent seat; seat height includes 10px `padding-top` and the grid reserves 10px; takeover resets `padding-top` to 0 and does not apply this rule.
- **Input scroll guard**: when the active session is scrolled up in history, typing in the composer (including IME composition) does not force the conversation back to the bottom — if a non-user-intended scroll occurs after input events, the previous `scrollTop` is restored; wheel/touch/click in the conversation or navigation keys cancel the guard, and normal follow near the bottom is preserved.
- The statistics/activity row below the composer (`StatsPills` / `ContextMeter` in `conversation.composer.dock`) is raised above the card's floating shadow (`position: relative; z-index: 1`); in both light and dark themes its text color matches the composer input text (`--dsw-alias-label-primary`) so the shadow no longer dims it.
- Takeover (question/approval/plan review) keeps native full height: if the active pane is in the lower half, the panel docks at the top (covering upwards), otherwise at the bottom; the grid still reserves the global composer height so layout does not jump.
- Performance: status sync refresh; ResizeObserver observes the active pane body and composerStack (rebound on takeover/switch) and only re-measures on content-height changes; each pane’s session subtree is isolated with `React.memo`; MutationObserver only watches the active pane and coalesces into rAF probes; slow pane switching may come from host session history loading.

### Theme palettes and readability

| Element | Light theme | Dark theme |
|---|---|---|
| Page root / inactive pane / inactive header | gray `#f0f0f3` | gray `#3a3a40` |
| Inactive pane strength | `opacity: 0.78` (gentle dim, still readable) | opaque (gray base + black focus contrast) |
| Active pane / active header | pure white `#ffffff` | pure black `#000000` |
| Composer card / task·goal·queue docks | pure white `#ffffff` | pure black `#000000` |
| New-session (hero) composer card | pure white + dark outline/shadow | `#1a1a1f` + light outline/shadow |
| Area around composer | gray from the root background | gray from the root background |
| Active frame line | white (1px / Card 3px rounded including title) | white (1px / Card 3px rounded including title) |
| Default halo (no status) | black | white |
| Status halo | running yellow / waiting red / done green | same |
| Elevation shadow | `0 22px 48px rgba(15,23,42,.34)` + two layers | `0 24px 56px rgba(0,0,0,.9)` + two layers + soft light halo |
| Active pane radius | 10px (Card 8px) | 10px (Card 8px) |

## Compatibility

- Verified on **DSH 0.2.2-rc.5**; `package.json` `engines.dsh` is `>=0.2.2-rc.5 <0.3.0`.
- Relies on host client slots, factories and DOM structure (`conversation.content`, `[data-composer-seat]`, `main` key `conversation`); host upgrades may require regression testing and a compatibility range update.
- Client UI only: it does not modify model requests, session logs or approval policy.
- Rename uses host public `session.rename`; blank-session detection relies on host list `blank`; `+` uses `uiWorkspace.startSession()` and session switching uses `uiWorkspace.openSession(id)`; native single-session mode relies on the `shell.overlay` slot; the empty-pane hero relies on the `SessionProvider` `empty` branch and the `hero` argument of `conversation.content`.

## Limitations

- Multi-pane split hides the host native session header (Chat/Trajectory switch, host session menu, right-panel entry etc.), while the plugin provides its own V / + / rename buttons; focus/single-pane switches to the host native single-session page where the plugin split UI (headers/menu/dividers) is not mounted; closing split restores the native host UI;
- The old focus-overlay code (enlarge animation, shrink button, Esc/backdrop exit) remains in the source but is unreachable since v0.5.4 (native single-session replaces it), to be cleaned up later;
- Narrow screens (≤1023px) default off and have no narrow-screen touch-specific optimization;
- Max 36 panes (6 columns × 6 rows); minimum column width 120px and row height 80px; smaller ratios are rejected; very narrow columns (<220px / <160px) hide title text / history navigation and close button group to avoid header overflow; at least 1 pane is always kept (close button disabled for a single pane);
- No multi-window layout sync; each pane keeps a session event stream, so memory/connection overhead is higher than a single session;
- Mutually exclusive with the multi-tab plugin (disabled while split is on, restored on close/unload);
- Status blinking and dynamic halo need CSS animations; `prefers-reduced-motion` automatically disables them.

## Feedback & Star

GitHub repository: <https://github.com/lfslang/dsh-session-split>

If this plugin reduces session switching or helps you catch pending tasks, please:

- Click **Star** ⭐ in the repository (stars help discovery in the plugin market index);
- Report issues / request features in Issues and share use cases in Discussions;
- Forward it to anyone running multiple tasks in DSH.

## License

[MIT](LICENSE) © 2026 dsh-session-split contributors
