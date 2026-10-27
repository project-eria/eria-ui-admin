# A11Y Decisions Log (Pattern Memory)

> **Purpose:** cross-turn memory of choices between **equally conformant alternatives**. Two implementations can both pass `A11Y.md` and axe and still diverge (different `role`, focus pattern, announcement wording) — twenty compliant modals, zero coherence. This file prevents that.

## Rules for the AI

1. **Record only what is not derivable** from `A11Y.md` rules or from the code itself. Landmarks, headings, and alt presence are machine-verifiable — they do **NOT** belong here.
2. **Index by pattern, never by screen.** ✅ *"Destructive confirmation modal → `alertdialog`"* · ❌ *"The dispute modal does X"*.
3. **One line per decision:** pattern → choice → short why.
4. **Read before building:** before generating any interactive component, check this log and reuse the recorded pattern (see *Component Reuse* in the AI Behavior Contract).
5. **Never fork silently:** if a new requirement contradicts a recorded decision, ask the user — do not create a parallel variant.
6. **Stay lean:** tens of lines, not hundreds. This file shares the context budget with Lazy Loading; if it grows past ~40 entries, consolidate.
7. **Versioned, never gitignored:** this is *shared* memory — across turns, agents and developers. A local-only copy per developer forks the patterns and defeats the file's entire purpose.

## Decisions

<!-- Append entries below. Format: - **Pattern** → choice — why. (date) -->

- **On/off control (light, context, generic boolean)** → `button role="switch"` + `aria-checked`, visible state text `aria-hidden` — the name never changes, the state is read once (APG switch). (2026-10-05)
- **Same command repeated per item (Open, Details, Move up…)** → visible verb first + visually hidden item name in the accessible name — unique names, label-in-name kept for voice control (SC 2.5.3). (2026-10-05)
- **Command acting on a physical device that can hurt (garage door)** → native `<dialog>` with `showModal()`, `role` dialog, initial focus on Cancel, Esc cancels; per-card `confirm` setting, on by default for `GarageDoor`. (2026-10-05)
- **Details overlay inside a Lit widget** → native modal `<dialog>` named by its heading (`aria-labelledby`); focus return left to the browser. (2026-10-06, scoped to widgets 2026-10-16)
- **Reordering cards or items** → Move up / Move down buttons, `aria-disabled` (not `disabled`) at the ends so focus stays, polite announcement "moved to position n of m"; no drag-and-drop (SC 2.5.7). (2026-10-06)
- **Edit mode of a page** → widgets `inert` while editing; on entry focus the edit-bar heading + polite announcement; on exit focus back on "Edit the page". Draft saved in one go. (2026-10-06)
- **Read-only profile (guest)** → controls `disabled` without dimming: states stay fully legible; the backend refuses the commands anyway. (2026-10-06)
- **Command failure** → persistent message in an always-present `role="alert"` container, with a named Dismiss button; never auto-dismissed. (2026-10-05)
- **Value changes pushed by the house (sensors, lamps switched elsewhere)** → not announced (no live region per widget) — avoids constant noise; the user reads values on demand. (2026-10-05)
- **SPA route change** → SvelteKit default: focus reset to the top of the document + its route announcer + unique `<title>` per screen. (2026-10-06)
- **Slider for a remote device (dimmer, shutter opening)** → native `input type=range`, command sent on `change` (release), `aria-valuetext` with the unit. (2026-10-05)
- **Card grid** → no `grid-auto-flow: dense` (visual order = reading order); rows grow with content; names never truncated (SC 1.4.10, 1.4.12). (2026-10-06)
- **Loading indicator** → Spinner decorative (`aria-hidden`), always next to a text saying what happens; still under reduced motion. (2026-10-18)
- **Reduced motion** → animations and transitions cut to 0.01 ms globally (dialogs and sheets appear without sliding or zooming). (2026-10-18)
- **Motion** → only the "lit" glow (box-shadow) transitions, under `prefers-reduced-motion: no-preference`; background and text color switch together so contrast never breaks mid-transition. (2026-10-05)
- **Profile + PIN sign-in** → profiles as a radio group of tiles (bits-ui RadioGroup in `fieldset`/`legend`); PIN in a masked InputOTP over one real `<input type=password>` (never read aloud; `inputmode=numeric`, `autocomplete=current-password` or `new-password`, paste allowed), a 12-key keypad on touch terminals with a polite digit count; sent only by « Valider »; error/lockout in `role="alert"` linked by `aria-describedby`, focus back to the PIN. Fallback if AT tests fail: `input type=password`. (2026-10-16)
- **Navigation** → shadcn Sidebar in two labelled groups (house pages, administration), collapsible to icons with the name kept as accessible name; narrow window: the sidebar becomes a drawer and a bottom bar shows 4 pages + « Plus » (opens the drawer). Current page: `aria-current="page"` + a bar in the text color (4 px at the start of a sidebar item, 3 px on top of a bottom-bar item) + bold, underlined in forced colors — never the background alone. (2026-10-16)
- **Widget pack choice** → native radio group; a pack without accessibility report is labelled "(unverified)" in its name, with help text pointing back to Standard; a pack that fails to load falls back to Standard with a status message. (2026-10-06)
- **Aspects** → shadcn variables per palette × scheme (`<html data-theme>` + `.dark`), `--eria-*` kept as aliases for widgets; control borders use `--input` (≥ 3:1), `--border` only for separators and cards; every pair measured in REPORT.md; Contraste for low vision (text ≥ 7:1, 4 px focus, no halo); the aspect belongs to each page, fixed at its creation. (2026-10-16)
- **Editing an item from a list (terminal, element settings, log)** → shadcn Sheet (bits-ui dialog: focus trapped, Esc closes, focus back to the opener); element settings apply live to the draft, so closing never loses work. (2026-10-16)
- **Creating or editing a record (profile, page wizard, device by address, deploy panel)** → shadcn Dialog with its title; a wizard step moves the focus to its legend and marks the current step `aria-current="step"`. (2026-10-16)
- **Destructive or irreversible confirmation (forget, delete, revoke, deploy)** → shadcn AlertDialog (`role="alertdialog"`), the action named in the confirm button, Cancel first; replaces `window.confirm` (kept only for leaving an unsaved page). (2026-10-16)
- **Row actions in a table** → « ⋯ » DropdownMenu button named « Actions pour {name} »; the row's name is also a link-styled button opening the same detail. (2026-10-16)
- **Choosing a value from a short list (type, level, variant, size, firmware)** → NativeSelect (native `<select>`) rather than the custom Select — native semantics and mobile pickers. (2026-10-16)
- **Choosing among cards (server, theme, aspect, layout)** → RadioGroup items inside a Label card; the whole card is the target; description tied by `aria-describedby`. (2026-10-16)
- **Filters over a list / on-off toggles** → single-choice ToggleGroup with a group label, plus a labelled search field (InputGroup); results counted in the table caption. Selected / pressed state shown inverted (primary background, never a faint fill), underlined in forced colors. (2026-10-16)
- **Adding a function to a page** → large fixed-height Dialog in two panes: device listbox grouped by family (search + family filters), then the chosen device's functions as a radio group with an inert widget preview; only the « Ajouter « {name} » » button adds (Enter in the list moves to the functions); one element at a time; offers only what the page's theme can draw; focus goes to the new element's Settings button. (2026-10-19, replaces the 2026-10-16 Command palette)
- **Folded content (manual server address, write a property)** → Collapsible / disclosure button with `aria-expanded` (and `aria-controls` when the content is elsewhere). (2026-10-16)
- **Control size** → 36 px on computers, 44 px on touch terminal types (`html[data-touch]`); recorded as EXCEPTIONS.md E1. (2026-10-16)
- **Display options of a terminal (animations, light / dark, text size, high contrast)** → « Affichage » in the app, for anyone (guest included, no PIN), in the theme pages' app menu and in the sidebar footer; a Sheet with single-choice ToggleGroups under a legend and a Switch for contrast; applies at once, kept in the terminal's browser, « Réglages d'origine » resets; « Sans mouvement continu » is the pause of SC 2.2.2 for every theme (THEMES.md). (2026-10-20)
- **Pages of a group of links (page editor)** → in the element's settings, a list of the other pages, each a checkbox with its visible title; the checked ones come first, in their order, with « Monter / Descendre {page} » buttons (`aria-disabled` at the ends, focus stays on the button, a polite status gives the new position); no drag and drop (SC 2.5.7). (2026-10-25)
- **Notifications** → a button (bell + count in its name: « Notifications, 2 non lues ») opening a side panel listing them, newest unread first; each item: source, severity in words (« Alerte », « Attention ») besides color and icon, title, body, `<time>`; only an explicit gesture marks them read (opening or closing the panel never does): « Marquer comme lu » on each unread one (name ends with its title), focus then on the next one's button, or on the panel heading when none is left; « Tout marquer comme lu » too. Not announced as they arrive, except a new warning or alert: once, in a polite status (theme pages). Base: Sheet in the header; themes draw their own (THEMES.md `notices`). (2026-10-25) Updated 2026-10-26.
- **Choice among given values (Base `eria-choice`, editor)** → a `group` named by the element, one toggle button per value (`aria-pressed`, visible « Choisi »), single or multiple, sent at once (as the contexts). Editor: per value a checkbox « Afficher {valeur} », a label field « Libellé de {valeur} » and Monter / Descendre buttons; no drag and drop. (2026-10-26)
