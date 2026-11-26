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
	"sdk": 3,
	"entry": "index.js",
	"aspects": [{ "id": "clair", "name": "Clair", "css": "aspects/clair.css", "scheme": "light" }],
	"pages": [{ "tag": "minimal-page", "terminals": ["desktop"] }],
	"widgets": [
		{ "tag": "minimal-light", "accepts": [{ "service": "LightBasic" }, { "service": "LightDimmer" }], "options": ["color"] },
		{ "tag": "minimal-value", "accepts": [{ "property": "*" }] }
	],
	"options": {
		"theme": {},
		"page": { "subtitle": { "type": "string", "default": "" } },
		"element": { "color": { "default": "", "label": { "fr": "Couleur", "en": "Color" }, "choices": [{ "value": "", "label": { "fr": "Selon l'appareil", "en": "From the device" } }, { "value": "warm", "label": { "fr": "Chaude", "en": "Warm" }, "swatch": "var(--minimal-warm)" }] } }
	}
}
```

| Key | Rule |
|---|---|
| `id` | = archive name; `a-z`, digits, `-`; `base` reserved. **Every tag starts with `<id>-`** |
| `sdk` | `3`; any other value is refused |
| `aspects` | `css` must exist in the archive; the first one is the default |
| `login` | optional: a CSS file of the archive that dresses the app's sign-in page (see Sign-in) |
| `panels` | optional: a CSS file of the archive that dresses the app's panels over the theme's pages (see Panels) |
| `preview` | optional: tag of the element that previews a widget in its frame (see Preview) |
| `icons` | optional: tag of the theme's icon element (see Settings) |
| `pages` | page types, with the terminal types each version is made for (`watch`, `phone`, `tablet`, `wall-tablet`, `desktop`, `tv`); the versions of one layout share a `layout` id (default: their `tag`), offered when a page is created; the app picks the closest version of the page's layout, the larger on a tie; `options`: the element options offered on this page type only (see Settings); `format`: the format of its slots (see Widgets), unless `eria-add` says otherwise; `rules: true`: the page type places by the page's rules itself (CONTEXT-PAGES-DESIGN §2.3) — it gets every element with its `rules` and the page's `rule`, else the app gives only the rule's elements |
| `widgets` | `accepts`: `{service: <capability>}`, `{property: <JSON type>}` (with `writable: true` or `false`: only writable or read-only properties), `{action: <name> or true}`, `{event: <name> or true}`, `{app: "navigation"}`, `{app: "navigation-group"}`, `{choice: true}` (a writable property whose schema offers values: `enum`, `oneOf` with `const` + `title`, or an array of them); `"*"` = any. The widget picked in the « Ajouter » window is kept on the element; otherwise the first one that accepts it renders it; `options`: the element options it offers (see Settings); `name`, `description` (`{fr, en}`): shown in the « Ajouter » window; `formats`: the slot formats it draws (`hex`, `rect`…; absent: every format) — see Widgets |

### Widgets

Three axes (PLAN §2.2): the **format** comes from the slot being filled (each slot has one format,
named freely by the theme: Hex uses `hex`); **device widgets** accept a type of device (`{service: …}`),
several per type if the theme likes; **data widgets** accept a type of value or action (`property`,
`choice`, `action`, `event`), several per type too. The « Ajouter » window offers a typed device's
widgets first, and « Détailler les fonctions » instead: one element per checked function, each with a
data widget. A device no device widget accepts is only offered by its functions. Widgets whose
`formats` don't include the slot's format are shown greyed, never picked.
| `options` | declared per level (`theme`, `page`, `element`) with a `default`; a theme reads only its own options (`options.<id>` of pages and elements). An element option with a `label` (`{fr, en}`) is offered in the settings of the elements whose widget or page type lists it (see Settings) |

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
| `elements` | `[{id, type, name, label, deviceName, hidden, status (ok · offline · missing), options, spec?, reason?}]` — `label`: its own name ('' none), `deviceName`: its name without it; in edit mode the hidden elements come too (`hidden: true`) — `spec` is the widget picked for it; without one, `reason` says why (`missing`, `unsupported`, `denied`: the person has no right at all on it, given in edit mode only): show the element as such. A widget gets `can` ({read, write, invoke}): read only → read-only look; commands without the read of its state → keep the commands, don't show a state |
| `options`, `themeOptions` | this page's and the terminal's options, defaults applied |
| `terminal` | the terminal type; for a page of another terminal profile shown on a computer (a parent making it), that profile's format: the page is then drawn in a frame of that size, so it must fill its host (the app sets its `block-size`), not the window |
| `session` | `{signedIn, name, level}` |
| `pages` | `[{id, title}]` of the pages of the same terminal profile, for the navigation |
| `rule` | the rule of the page's content shown (`default`, `incident` or a page rule's id; CONTEXT-PAGES-DESIGN §3); in edit mode the rule previewed, `all` for every element — a page type with `rules: true` shows the elements `inRule` (fixed ones under every rule but `incident`) and keeps an element's place in every rule |
| `incident` | under the `incident` rule, the alert behind it: `{notice, title, body?, at}` (its cause, for the centre and a banner); else `null` |
| `notices` | notifications for the person on the terminal, newest first (`Notice` in the SDK: `{id, source (admin · house · system), severity (info · warning · alert), title, body?, at, read, audience (all · profile), thing?, resolved?}` — `resolved`: date its cause went away, kept in the history); the app already filtered them (guests only get `audience: "all"`) |
| `editing` | `true` when the page editor shows it (the admin's « Aperçu »): the page type may let the admin place the elements, and must not drive any device |

It dispatches (bubbling, composed) `eria-navigate {page}` to open a page,
`eria-signin` to open the sign-in screen, `eria-notices-read {ids}` when the person marks
notifications as read, by an explicit gesture only, never by opening or closing a panel (the app marks them read and gives `notices` back), `eria-signout` to sign out (the app asks for
confirmation first) and, in edit mode, `eria-place {element, cell}`: the app saves `cell`
in the element's options of the theme (`options.<id>.cell`) and gives the page back. What `cell` means is the page type's own (Hex: a cell of the nest for `hex-nest`, an anchor `[x, y]` in % of the room's image for `hex-room`). `eria-add {cell, format?, options?}` (edit mode) asks for new elements: the app opens its « Ajouter » window, offers the widgets of that slot `format` (default: the page type's `format`), gives the first new element that `cell` and every one these theme `options` (Hex: `{zone: "bar"}`). `eria-settings {element}` (edit mode) opens the app's settings panel of that element (see Settings); when it is removed there, the page type gets the page back without it and puts the focus back where it was.

A link to another page is an element `{type: "app", name: "navigation", label, options:
{<id>: {page}}}`, offered in the editor's palette when a widget of the theme accepts
`{app: "navigation"}`. A **group of links** (e.g. « Pièces » → « Cuisine », « Chambre 1 ») is an
element `{type: "app", name: "navigation-group", label, options: {<id>: {pages: [<page id>…]}}}`,
offered once in the palette when a widget accepts `{app: "navigation-group"}`; its settings list the
other pages to check and order. Its widget gets `links: [{page, title}]` in that order (pages deleted
since are left out) and opens a page with `eria-navigate`. A **choice** widget gets `choices: [{value, label, icon?}]` (from the schema, after the element's edits in
the editor: order, labels, hidden values, icons, kept in `options.<id>.choices`) and `multiple` (an array
property: several values at once); it writes the property at once (the value, or the array). The sign-in screen, the administration and the
native confirmations always belong to the app: a theme is never loaded there.
Over a theme page, a signed-in person always gets the app's own **App menu** button (pages,
administration, sign-out): a theme can never lock anyone out of the app.

### A widget receives

The props of the matching Base widget (`thing`, `schemas`, `label`, `online`, `viewonly`,
`variant`, `confirm`…), plus `can` (`{read, write, invoke}` for the person) and `options`
(its element options). Commands go through `this.act()` / the `thing` handle only: a theme
has no network access (the app's CSP allows `connect-src ipc:` only).

Besides `values` (the real state of each watched property), an `EriaWidget` keeps:

- `setpoints`: the set point of each watched property while the real state has not reached it —
  the value an app asked for, kept and pushed by eria-ui-server to every terminal, cleared once
  reached or after the device's delay (ERIA Admin › Droits, 30 s by default). Absent: none,
  including for commands from automations or wall switches. Draw « 30 → 70 % » from
  `values` and `setpoints` (Hex DESIGN.md, control hexagon).
- `sending`: a command of this widget is on its way (`run()`/`act()` awaiting the Thing's
  answer) — the « Envoyée » state; the answer ends it, a failure also fires `eria-error`.

A `thing` handle without `observeSetpoint` (an older app, a theme's mock) just leaves
`setpoints` empty.

### Errors

A failed command makes its widget dispatch `eria-error {label, message, type}` (bubbling,
composed; `type: "refused"` when the Thing refused this profile). The app shows it as a toast
at the top centre, kept until closed. A theme that draws its own messages catches the event in
its page type's shadow root and calls `stopPropagation()`; it must then announce them itself
(`role="alert"`) and keep them above its own modal dialogs (Hex: `hex-toasts`).

### Pages

Editing a page of a loaded theme happens in the theme: the page type is in edit mode and the
app lays its own edit bar over it (title, « Éditeur détaillé », delete, cancel, save). Everything
else belongs to the app, for every theme: the « Ajouter » window, the settings of an element, a
new page, the map of the pages (its App menu), deleting a page and the links to it.

### Settings

The app's settings panel of an element shows, under its own fields (name, hidden, the values of
a choice, the pages of a group), the element options the theme offers for it: those listed by the
`options` of its widget and of the page type, in the order of `options.element`, each with its
`label`:

| Declared | Shown as |
|---|---|
| `choices: [{value, label}]` | a list |
| `choices` with a `swatch` (a CSS color, e.g. a variable of the aspect) | radio buttons, each with its swatch **and** its name |
| `kind: "icon"` | the theme's icons, with a search (needs `icons`) |
| neither | a text field |

`icons` names the theme's icon element: the app creates it with a `name` attribute, and its class
lists every name in a static `names` array. With `icons`, the values of a choice get an icon too.

### Preview

`preview` names an element the app creates, inert, to show a widget as the page type draws it:
in the settings panel (it follows every change before saving) and in the « Ajouter » window. It
gets `element` (the `ThemeElement` with its pending options), `terminal` and `layout` (the page's).
Without `preview`, the app shows the widget alone.

### Panels

`panels` names a CSS file the app loads while a page of the theme is shown: it dresses the app's
panels and dialogs (settings, « Ajouter », map of the pages, confirmations), by setting the app's
CSS variables (`--background`, `--foreground`, `--card`, `--popover`, `--primary`,
`--primary-foreground`, `--muted-foreground`, `--accent`, `--border`, `--input`, `--ring`,
`--radius`, `font-family`). It must keep every contrast of the app's checks (text ≥ 4.5:1,
controls and focus ≥ 3:1).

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
