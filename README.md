# DSH Split View (DSH分屏插件)

[中文](README.zh.md) | English | [Newbie guide (中文)](GUIDE.zh.md) | [Version history](VERSION_LOG.md)

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg) ![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5-4176e6) ![tests](https://img.shields.io/badge/tests-302%20passed-brightgreen)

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
- **Focus mode enlarges the current pane**: every pane has a four-corner enlarge button at the far left of its header; clicking it or double-clicking the active pane's title bar animates the pane to the center of the browser viewport with a 30px gap on all four sides (bottom edge 30px above the visible bottom), keeping the active pane's dynamic/static halo, status colors and white frame while a placeholder preserves the original layout; the composer moves in the same frame/easing and switches to an enhanced float shadow that reverts on exit; host model/permission/slash popovers remain usable in focus. Exit via Esc, the 30px outer blank band, blank area around the composer, double-clicking the focused pane, or the shrink button; the pane animates back to the original size/position.
- **Clear V / + / pencil roles**: V lists session titles only (filters archived, subagent and blank sessions) with search and Time / Name / Workspace sorting; `+` lists workspace names only and creates/reuses a blank session in the current pane; the pencil button opens a rename popover for the current session.
- **History navigation and close pane**: at the far right of the header are the Previous/Next session history arrows (12 steps per pane, skipping and notifying when a target is open in another pane) and an `×` close-pane button to their right. Closing a single-pane column removes the column and redistributes width to the remaining columns proportionally to their current widths; closing a row in a multi-row column redistributes that column's remaining row heights proportionally. At least one pane is always kept (the close button is disabled for a single pane); closed sessions stay in the left session list. The three-button group keeps a 5px extra gap from the top-right floating Split button (`.dss-hist-nav` right margin 10px).
- **Empty panes are self-explanatory**: an empty pane shows “No session (click V to choose or + to create a new session)”, where V and + are inline clickable buttons.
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

Left to right: enlarge/shrink focus button, V session picker, + workspace picker, status capsule, session title; the **pencil rename button sits right after the session title**, moving with the title length and stopping at most just before the history arrows; long titles or narrowed panes keep the title visible and truncate it with an ellipsis (never hidden); the pencil sits right after the title text. At the far right are the Previous/Next session history arrows and the `×` close-pane button (a three-button group that keeps clear of the top-right floating Split button). Shared 17×17 3D style; when focused, the enlarge button switches to inward shrink corners and the label "Shrink pane".

### Session picker (V)

![Annotated session picker](docs/images/session-picker-en.png)

V lists real session titles only: archived / subagent / `blank` sessions are filtered; search, Time/Name/Workspace sort; current pane `✓`, other panes show "In another pane", Clear this pane at the bottom.

### Workspace picker (+)

![Annotated workspace picker](docs/images/workspace-picker-en.png)

+ lists workspace names only; clicking creates or reuses a blank session in the current pane; no session rows. Blank sessions never appear in V, avoiding workspace names posing as sessions.

### Rename (pencil)

![Annotated rename popover](docs/images/rename-en.png)

Shown beside + when the pane has a session; the popover prefills and selects the current title; Enter/Save commits, Esc/Cancel closes; host `session.rename` persists.

### Empty-pane hint

![Annotated empty-pane hint](docs/images/empty-pane-en.png)

Hint "No session (click V to choose or + to create a new session)"; V and + are inline clickable buttons opening the session picker and workspace list.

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

Only the active pane shows the host-native composer; card and task/goal/queue docks share the surface (white in light / black in dark) and whole-card floating shadow; dynamic headroom grows upward and shrinks panes above. Composer seat uses `overflow-y: visible`; the stats/activity row below the input sits above the card shadow (`z-index: 1`) with input-text color, in normal and focus modes.

### Focus mode: centered enlargement with 30px gaps

![Annotated focus mode](docs/images/focus-mode-en.png)

- Enter via the header enlarge button or by double-clicking the active title bar; target rect relative to the **browser viewport**: 30px left/top/right, bottom edge 30px above the visible bottom; pane is `position: fixed; z-index: 2000` with a placeholder preserving the original slot;
- Pane bounds and composer both use `280ms cubic-bezier(0.2, 0.8, 0.2, 1)`; composer uses the final focus band in `to/steady`, keeps the root band in `from`, and switches back in the same frame at `closing`, so both start/arrive together;
- Preserves active halo/status colors/white frame; focused input card switches to `--dss-focus-float-rim/shadow` (enhanced float shadow) with a 280ms `box-shadow` transition, reverting on exit;
- Host portals (`menu/listbox/dialog/alertdialog/tooltip`) are raised to `z-index: 3000` in focus; model, permission/access, slash commands/@ mentions, stats dialogs and tooltips open and click normally; Esc uses capture phase and closes an open popup first without exiting focus.

### Focus mode: exit methods & shrink button

![Annotated focus exit](docs/images/focus-exit-en.png)

- Exit via Esc (popup first, then Esc again), 30px outer blank band, blank area around the composer, double-clicking the focused pane (avoiding input card/editable/buttons/popovers/docks), or the shrink button;
- The button switches to inward shrink corners with "Shrink pane"; pane animates back to the original rect in 280ms;
- Focus is temporary UI state (not persisted); sidebar, other panes, dividers and split toolbar/menu stay behind the 30px band/backdrop (exit focus first).
- **Focus-mode memory reclamation**: once focus settles, non-focused pane content is unmounted and only the focused cell's session reference is kept (other sessions' `sessions.retain` references are released; DSH tears down a session's local scope/history when its last reference is released, lowering per-tab session-history memory). Exiting focus re-retains and restores other panes (brief reload/history restore; scroll position may reset). Note: non-focused multi-pane split still retains/renders all open sessions simultaneously (required by the feature).
- **Background-tab release**: after the page stays hidden (tab switch/minimized) for **60 seconds**, non-active panes whose session is not running/pending have their content unmounted and their session reference released (the active pane and running/pending sessions are kept so background alerts are not lost); returning to the page (or switching back within 60s) restores all references and rendering. Safari throttles background timers, so the release may occur later than 60s.
- **Eco mode**: a split-menu toggle (default on) that gates focus/background release; turn it off to keep all session references and pane content (zero reload on return). Every menu item has a hover/focus tooltip, and the "?" button opens a short guide covering all menu features.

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

The npm package is published as **`dsh-session-split@0.5.3`**. On any DSH host:

```sh
dsh plugin --profile web add dsh-session-split@0.5.3
```

(Replace `web` with the actual profile name; pin the explicit version for releases published within the last 24 hours.)

### Install from the DSH plugin market

First install the market app `dshmarket` in DSH (Plugins → Add plugin → enter `dshmarket` → install and enable; some desktop clients ship it built in). Open the **Plugin Market** tab, search for **DSH Split View** or `dsh-session-split`, and click **Install**.

Alternatively use the Open Plugin Market: enable **Custom plugin index** under Plugins → Experimental plugins, add `https://dshopen.org/index.json` under **Discover → Index sources**, and search for **DSH Split View**.

This plugin has been submitted to awesome-dsh-plugin ([PR #24927](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/24927)) and the Open Plugin Market ([issue #1219](https://github.com/polang233/dsh-plugin-index/issues/1219)); once reviewed and merged it will be searchable there.

### Install directly (prebuilt tarball / GitHub source)

```sh
dsh plugin --profile web add https://github.com/lfslang/dsh-session-split/releases/download/v0.5.3/dsh-session-split-0.5.3.tgz
```

Or pin the release commit from GitHub:

```sh
dsh plugin --profile web add github:lfslang/dsh-session-split#eb04db01f05f93a961a6cd22c72afe82caec51a7
```

## Usage

1. **Enable**: when split view is off, the host’s native session header utilities include a “Split” button; click to enable. Desktop first run shows one centered vertical divider (2 columns, second empty); narrow screens (≤1023px) default off.
2. **Split**: drag the right edge control left to add a vertical divider (max 5 = 6 columns); existing columns compress together over 280ms while the new column opens on the right; drag the top edge control of each column down to add a horizontal divider (max 5 per column = 6 rows), compressing existing rows proportionally over 280ms while a new empty row opens at the bottom (symmetric with adding a column). Total max 6 columns × 6 rows = 36 panes. Verticals and horizontals can be dragged to adjust proportions; dropping at an edge or next to an adjacent line deletes and merges, **always keeping the pane whose area increased (both axes)**.
3. **Activate and pick sessions**: click anywhere in a pane (including its header) to activate it. The V-shaped 3D dropdown button left of the title opens the session picker (titles only; search, sort, clear this pane); the adjacent `+` opens the workspace list to create/reuse a session; when the pane has a session, the pencil button (after the title text) opens the rename popover; V/+ in the empty-pane hint are also clickable buttons.
4. **Menu**: once enabled, a floating “Split” button sits top-right. Menu: Close split, Reset layout, Header style select, Active-pane alert (Static slider + Dynamic checkmark), Input height slider; closes on outside click or Escape.
5. **Focus mode**: click the enlarge button at a pane's top-left, or **double-click the active pane's title bar**; the current pane (activated first) animates to the center of the browser viewport with 30px gaps, keeping the active halo/frame. Press Esc, click the 30px outer blank band, click the blank area around the input card, **double-click the focused pane**, or click the shrink button to animate back to the original position/size.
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

- Clicking anywhere in a pane (including its header) only activates it; it never pops a list. Empty pane hint: “No session (click V to choose or + to create a new session)”, where V and + are clickable buttons (V opens the session picker, + opens the workspace list).
- Header buttons on the left sit before the title: enlarge/shrink focus button (17×17px 3D) → V-shaped 3D dropdown → same-size `+` 3D button (new session); the pencil rename button (shown only when the pane has a session) sits right after the session title text, moves with the title length, and stops at most just before the history buttons; long titles or narrowed panes keep the title visible with an ellipsis (never hidden); the pencil sits right after the title text. All four use the same 3D button style and automatically invert inside colored status headers.
- V picker lists **session titles only**: it excludes `archived`, `origin === 'subagent'`, and `blank === true` blank sessions. Search matches title or id; sort supports Time (`updatedAt` newest→oldest), Name (localeCompare, numeric-aware), and Workspace (workspace order, ungrouped last); current pane is `✓` and sessions in other panes show “In another pane”; bottom “Clear this pane”; closes on outside click, Escape, clicking V again, or clicking the title bar.
- `+` picker lists **workspace names only** (`title || path || id`, with an empty hint when no workspaces). Clicking a workspace calls host `uiWorkspace.connectWorkspace(workspaceId)` to create or reuse a blank session, then binds it to the current pane. Failure keeps the layout and records a notice.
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

### Focus mode (pane enlargement)

- **Entry**: every pane header starts with `.dss-focus-btn` (before V / +) with a four-corner expand SVG and `focusPane` / `exitFocus` labels; empty panes also show it; clicking first calls `activateCell(col,row)` and then enters focus mode.
- **Target rect**: `focusPaneRect(window.innerWidth, window.innerHeight, 30)` → `{ left: 30, top: 30, width: innerWidth - 60, height: innerHeight - 60 }`, i.e. 30px on top/left/right and 30px from the visible bottom; tiny viewports clamp width/height to 0.
- **Animation**: entering renders the pane fixed at its original rect (`phase: 'from'`), then the next frame switches to the target rect (`phase: 'to'`) with a 280ms `left/top/width/height` transition, settling at `phase: 'steady'`. Exiting targets the original/placeholder rect (`phase: 'closing'`) and clears focus state after 280ms. `prefers-reduced-motion` disables the transition.
- **Stable layout**: the focused pane is `position: fixed; z-index: 2000`; a `.dss-pane-placeholder` of the original heightPct holds the column slot so panes/columns/dividers behind do not change. Resize updates the target rect; exit targets the placeholder's current rect.
- **Halo & active state**: the focused pane keeps `.dss-pane[data-active="true"]` and `.dss-active-halo`; `strongFocus` / `haloLevel` / status colors / white frame rules are unchanged; the root outputs `data-focus-pane="true"`.
- **Composer transitions independently**: during focus `measure` uses the final target band via `focusBandRef` (`focusPane.to`: left/top=30, size=viewport-60, bottom=30) instead of the animating pane rect; on exit (`phase: closing`) it switches back to the root rect in the same frame as the pane starts returning. The seat transitions left/width/bottom for 280ms with cubic-bezier(0.2, 0.8, 0.2, 1) while `data-focus-pane="true"`; during `from` it keeps the root band while the pane waits for its rAF start, so both animations start in the same frame, share easing/duration and arrive together. `.dss-pane[data-focused="true"]` reserves `padding-bottom: calc(composer-h + headroom + extra)`; the dock stats row stays `z-index: 1` above the shadow with input-text color.
- **Exit & interaction boundaries**:
  - **double-clicking the focused pane** (avoiding the input card, editable fields, buttons, popovers and docks) exits, same effect as clicking the blank area around the input card; double-clicking inside the input card only selects text and does not exit;
  - clicking the shrink button exits;
  - `Esc` exits; if a menu/picker/rename popover is open, the existing popup Esc listener closes it first and focus is not exited until the next Esc;
  - clicking the transparent 30px outer `.dss-focus-backdrop` exits (other panes/sidebar/dividers/split menu are intercepted by it);
  - clicking blank composer seat area outside `[data-composer-card]` and outside buttons/inputs/links/contenteditable/docks exits; clicks inside the input card do not;
  - clicking the focus button again exits;
  - during exit (`phase: 'closing'`) new enter/exit clicks are ignored; fixed state and placeholder are removed after 300ms and the original slot is restored.
- **Float shadow**: `data-focus-float="true"` is output only for `phase === 'to' || 'steady'`; `[data-composer-card]` transitions `box-shadow` over 280ms with the same easing while `data-focus-pane="true"`, and reverts on `closing` when the attribute is removed; normal-mode shadow rules are unaffected. Light/dark themes have separate `--dss-focus-float-rim/shadow`.
- **Host overlays**: while `body.dss-focus-active` exists, `[role="menu"|"listbox"|"dialog"|"alertdialog"|"tooltip"]` are forced to `z-index: 3000 !important`; `isHostOverlayOpen()` runs in the focus Esc capture listener and skips exiting when a visible host popup exists; plugin `.dss-menu/.dss-picker/.dss-rename` are excluded from the host-overlay check. The composer seat uses `overflow-y: visible` so host inline popups (slash commands) are not clipped.
- **Audit result**: verified in real focus mode that model selector, permission/access mode menu and slash-command list all have `z-index: 3000` and hit-testing lands inside the popup; Esc closes only the popup while focus stays, the next Esc exits; after exit `data-focus-float`, the body class and the shadow return to normal. Intentionally unavailable: sidebar, other panes, dividers, split menu (focus boundary; exit first).
- **Temporary state**: focus is not written to core state or localStorage; refresh / close or reset split view restores the layout; single-pane mode also allows focusing to viewport minus 30px.

### Shared composer and takeover

- Only the active pane uses the host-native composer (model selector, stats, context meter etc.); input follows the active pane; inactive panes hide the composer while sessions keep running; inactive pending panes pulse red, and activating them shows the question/approval/plan-review panel.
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
- Rename uses host public `session.rename`; blank-session detection relies on host list `blank`; workspace creation uses `uiWorkspace.connectWorkspace`.

## Limitations

- Split mode hides the host native session header (Chat/Trajectory switch, host session menu, right-panel entry etc.), while the plugin provides its own V / + / rename buttons; closing split restores the host header;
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
