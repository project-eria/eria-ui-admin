# Themes

A **theme** gives the ERIA app its look and its page types: page types, widgets and
**aspects** (colors, fonts, light/dark). Each **page** is shown in the theme, aspect and
layout chosen when it was created (PLAN §5.000); **Base**, built into the app, is the
accessible default. Design: [PLAN.md §5.00](PLAN.md). First real theme: Hex
([`eria-ui-app-themes`](../eria-ui-app-themes)).

## Packaging and signature

A theme is **one tar archive signed with the app update key**:

```sh
scripts/pack-theme.sh <theme-folder> <out-folder> [private-key]
```

It writes `<out>/<id>.tar` and `<out>/<id>.tar.sig`. Drop both in the server's themes
folder (`themes:` in `config.yml`, or `{data}/themes` when deployed by the orchestrator).
The server only serves them; **the app checks the signature in Rust before loading
anything** and refuses a theme whose archive or manifest does not pass (the terminal then
shows Base, with the reason). The key defaults to the **test key**, accepted by development
builds only; release builds accept the **update key** only — private key in
`~/.tauri/eria.key` on Cédric's Mac, public key built into the app. How they were made and
where they live: [`src-tauri/keys/README.md`](src-tauri/keys/README.md).

## Contents

| File | Role |
|---|---|
| `theme.json` | manifest (below) |
| `index.js` | ES module defining the page types and widgets |
| `aspects/*.css` | one stylesheet per aspect; free CSS variables |
| `messages/<lang>.json` | the theme's own texts (optional) |
| fonts, icons | anything the theme needs |
| `REPORT.md` | accessibility report (A11Y.md template); without it the theme is shown as *unverified* |

## `theme.json`

```json
{
	"id": "minimal",
	"name": "Minimal",
	"version": "0.1.0",
	"sdk": 2,
	"entry": "index.js",
	"aspects": [{ "id": "clair", "name": "Clair", "css": "aspects/clair.css", "scheme": "light" }],
	"pages": [{ "tag": "minimal-page", "terminals": ["desktop"] }],
	"widgets": [
		{ "tag": "minimal-light", "accepts": [{ "service": "LightBasic" }, { "service": "LightDimmer" }] },
		{ "tag": "minimal-value", "accepts": [{ "property": "*" }] }
	],
	"options": { "theme": {}, "page": { "subtitle": { "type": "string", "default": "" } }, "element": {} }
}
```

| Key | Rule |
|---|---|
| `id` | = archive name; `a-z`, digits, `-`; `base` reserved. **Every tag starts with `<id>-`** |
| `sdk` | `2`; any other value is refused |
| `aspects` | `css` must exist in the archive; the first one is the default |
| `login` | optional: a CSS file of the archive that dresses the app's sign-in page (see Sign-in) |
| `pagePanels` | optional, `true`: the theme draws the page panels: new page, map of the pages, deleting (see Pages) |
| `pages` | page types, with the terminal types each version is made for (`watch`, `phone`, `tablet`, `wall-tablet`, `desktop`, `tv`); the versions of one layout share a `layout` id (default: their `tag`), offered when a page is created; the app picks the closest version of the page's layout, the larger on a tie |
| `widgets` | `accepts`: `{service: <capability>}`, `{property: <JSON type>}`, `{action: <name> or true}`, `{event: <name> or true}`, `{app: "navigation"}`, `{app: "navigation-group"}`, `{choice: true}` (a writable property whose schema offers values: `enum`, `oneOf` with `const` + `title`, or an array of them); `"*"` = any. The first widget that accepts an element renders it, unless the page forces one |
| `options` | declared per level (`theme`, `page`, `element`) with a `default`; a theme reads only its own options (`options.<id>` of pages and elements). An element option with a `label` (`{fr, en}`) is offered in the page editor's settings, as a list when it has `choices` (`[{value, label: {fr, en}}]`) |

## SDK — `/_sdk/eria-widgets.js`

Import everything from this absolute path (served by the app with the theme's files);
never ship your own Lit.

```js
import { LitElement, html, css, EriaLight, widget, messages as m } from '/_sdk/eria-widgets.js';
```

Exports: everything from `lit`; `EriaWidget` (follows properties, sends commands, confirms,
reports errors) and the Base widgets to extend (`EriaLight`, `EriaShutter`, `EriaGarage`,
`EriaTrigger`, `EriaSensor`, `EriaContexts`, `EriaSwitch`, `EriaNumber`, `EriaValue`,
`EriaButton`); `widget(element)`, which builds the widget the app picked for an element;
`formatValue`, `formatParts`, `propertyName`, `compass`; `messages`, `getLocale`;
`motion()`; the `Notice` type; `sdkVersion` (`2`).

### A page type receives

| Property | Content |
|---|---|
| `page` | `{id, title, …}` |
| `elements` | `[{id, type, name, label, deviceName, hidden, status (ok · offline · missing), options, spec?, reason?}]` — `label`: its own name ('' none), `deviceName`: its name without it; in edit mode the hidden elements come too (`hidden: true`) — `spec` is the widget picked for it; without one, `reason` says why (`missing`, `unsupported`): show the element as such |
| `options`, `themeOptions` | this page's and the terminal's options, defaults applied |
| `terminal` | the terminal type |
| `session` | `{signedIn, name, level}` |
| `pages` | `[{id, title}]` of every page, for the navigation |
| `notices` | notifications for the person on the terminal, newest first (`Notice` in the SDK: `{id, source (admin · house · system), severity (info · warning · alert), title, body?, at, read, audience (all · profile), thing?, resolved?}` — `resolved`: date its cause went away, kept in the history); the app already filtered them (guests only get `audience: "all"`) |
| `editing` | `true` when the page editor shows it (the admin's « Aperçu »): the page type may let the admin place the elements, and must not drive any device |
| `addable` | edit mode only: what can be added (`Addable` in the SDK: `{devices: [{id, name, family, kind, online, onPage, state, active, functions: [{id, name, original?, hint, element}]}], families: [{id, name, count}], hidden}`), for a page type that draws its own « Ajouter » panel; `state` (in words) and `active` (on, open) follow the device live; `element` is a `ThemeElement` to preview with `widget()`, inert |

It dispatches (bubbling, composed) `eria-navigate {page}` to open a page,
`eria-signin` to open the sign-in screen, `eria-notices-read {ids}` when the person marks
notifications as read, by an explicit gesture only, never by opening or closing a panel (the app marks them read and gives `notices` back), `eria-signout` to sign out (the app asks for
confirmation first) and, in edit mode, `eria-place {element, cell}`: the app saves `cell`
in the element's options of the theme (`options.<id>.cell`) and gives the page back. What `cell` means is the page type's own (Hex: a cell of the nest for `hex-nest`, an anchor `[x, y]` in % of the room's image for `hex-room`). `eria-add {cell}` (edit mode) asks for a new element: the app opens its « Ajouter » window and gives the new element that `cell`. A page type that drew its own panel from `addable` sends `eria-add {cell, device, function}` (the ids chosen) instead: the app adds that element in that cell at once and announces it. A page type that draws its own settings panel sends, in edit mode, `eria-element-set {element, label?, hidden?, options?}` (applied to the page at once, `options` merged into the theme's options of the element; `label: ''` = back to `deviceName`) and `eria-element-remove {element}` (the app announces it). `eria-settings {element}` (edit mode) opens the app's settings panel of that element (remove, hide, the theme's options); when it is removed, the page type gets the page back without it and puts the focus back where it was.

A link to another page is an element `{type: "app", name: "navigation", label, options:
{<id>: {page}}}`, offered in the editor's palette when a widget of the theme accepts
`{app: "navigation"}`. A **group of links** (e.g. « Pièces » → « Cuisine », « Chambre 1 ») is an
element `{type: "app", name: "navigation-group", label, options: {<id>: {pages: [<page id>…]}}}`,
offered once in the palette when a widget accepts `{app: "navigation-group"}`; its settings list the
other pages to check and order. Its widget gets `links: [{page, title}]` in that order (pages deleted
since are left out) and opens a page with `eria-navigate`. A **choice** widget gets `choices: [{value, label, icon?}]` (from the schema, after the element's edits in
the editor: order, labels, hidden values, kept in `options.<id>.choices`) and `multiple` (an array
property: several values at once); it writes the property at once (the value, or the array). For a theme's own settings panel it also gets `choiceRows: [{value, label, name, hidden, icon}]`: every value, hidden ones included, in the element's order (`label` the schema's, `name`/`hidden`/`icon` the edits); the panel writes the edits back as `options.<id>.choices: [{value, label?, hidden?, icon?}]` with `eria-element-set`. The sign-in screen, the administration and the
native confirmations always belong to the app: a theme is never loaded there.
Over a theme page, a signed-in person always gets the app's own **App menu** button (pages,
administration, sign-out): a theme can never lock anyone out of the app.

### A widget receives

The props of the matching Base widget (`thing`, `schemas`, `label`, `online`, `viewonly`,
`variant`, `confirm`…), plus `can` (`{read, write, invoke}` for the person) and `options`
(its element options). Commands go through `this.act()` / the `thing` handle only: a theme
has no network access (the app's CSP allows `connect-src ipc:` only).

### Errors

A failed command makes its widget dispatch `eria-error {label, message, type}` (bubbling,
composed; `type: "refused"` when the Thing refused this profile). The app shows it as a toast
at the top centre, kept until closed. A theme that draws its own messages catches the event in
its page type's shadow root and calls `stopPropagation()`; it must then announce them itself
(`role="alert"`) and keep them above its own modal dialogs (Hex: `hex-toasts`).

### Pages

Editing a page of a loaded theme happens in the theme: the page type is in edit mode and the
app lays its own edit bar over it (title, « Éditeur détaillé », delete, cancel, save).

A theme with `pagePanels` draws the rest itself. For the people who may manage pages, its page
type receives `plan`: every page as `{id, title, theme, layout, start, links}` (`links`: the
pages its `navigation` elements and groups of links open, read from `options.<theme>.page` and
`options.<theme>.pages`). The app sends it `eria-open {panel, page?}` (not bubbling) from its App
menu (« Nouvelle page » → `new-page`, « Plan des pages » → `plan`) and from the edit bar's delete
(`delete`, the page). The theme answers with, bubbling and composed:

| Event | Detail | The app |
|---|---|---|
| `eria-page-create` | `{title, layout}` | creates the page in this theme (the current page's aspect) and opens it in edit mode |
| `eria-page-edit` | `{page}` | opens that page in edit mode |
| `eria-page-delete` | `{page}` | deletes it, **after the theme asked for confirmation**, and the links other pages had to it |

### Sign-in

The sign-in page is always the app's: no theme code runs where a PIN is typed. A theme may
only **dress** it with CSS: `login` in `theme.json`, used when the terminal's start page has
this theme (with that page's aspect). Without it, the Base page shows.

The app then writes plain markup, in two steps, the whole window:

```html
<div class="eria-login" data-step="profile | pin | bio" data-aspect="<aspect id>" style="--count:<profiles>">
  <!-- profile -->
  <span class="eria-login-logo"></span> <h1 class="eria-login-title">
  <ul class="eria-login-profiles"><li style="--i:<n>"><button class="eria-login-profile" id="profile-<id>">
    <span class="eria-login-initials"> <span class="eria-login-name">
  <p class="eria-login-error">
  <!-- pin (straight here with one profile) -->
  <form class="eria-login-pin">
    <span class="eria-login-chosen" style="--i:<n>"> <h1 class="eria-login-title"> <label class="eria-login-label">
    <span class="eria-login-code"><input class="eria-login-input"> <span class="eria-login-dots"><span class="eria-login-dot" data-on>…
    <p class="eria-login-help"> <p class="eria-login-error">
    <div class="eria-login-keypad"><button class="eria-login-key" style="--k:<0-11>" [data-key="erase|submit"]>
    <button class="eria-login-back">
  <!-- bio (a phone: Face ID) -->
  <button class="eria-login-bio"> <p class="eria-login-help"> <p class="eria-login-error">
```

`--k` 0–9 are the digits, in an order the app shuffles at each display and after a wrong
code; 10 is « Effacer », 11 « Valider ». The input's value is never in an attribute. CSS loads
images and fonts from the theme only (CSP).

## Accessibility

Base is the accessible theme: a terminal that must be accessible shows Base. Another theme
is covered by the accessibility claim only through its own `REPORT.md`; without one it is
*unverified*. Every theme must still meet WCAG's non-interference requirements: nothing
flashing more than 3 times a second, no keyboard trap, sound off by default,
`prefers-reduced-motion` respected.

### Display options of the terminal

Anyone on a terminal can open « Affichage » (app menu of a theme page, or the sidebar) and
choose animations, light or dark, text size and high contrast; kept in that terminal's
browser. The app puts them on `<html>`; a theme follows them:

| Option | On `<html>` | What the theme does |
|---|---|---|
| Animations « Toutes / Sans mouvement continu / Aucune » | `data-motion="full\|calm\|none"`, `--eria-motion-ambient: running\|paused`, `--eria-motion-time: 1\|0` | loops and ambient motion: `animation-play-state: var(--eria-motion-ambient, running)` (this is the pause of SC 2.2.2); durations and delays × `var(--eria-motion-time, 1)`; Web Animations: skip when `motion() === 'none'` |
| Contraste élevé | `data-contrast`, and Base's `data-theme="contraste"` | text ≥ 7:1, no halo (e.g. `:root[data-contrast] …` in the aspect's CSS) |
| Clair / sombre | Base's `.dark` class | a theme with a light and a dark aspect follows it; one with a single aspect keeps it |
| Taille du texte | root font size 100 / 118.75 / 137.5 % | sizes in `rem` follow |

Example: [`themes-examples/minimal/`](themes-examples/minimal/) — a technical test of this
contract, not a design.
