# Accessibility Exceptions — eria-ui-app

Accepted deviations from the project's accessibility profile (Standard, PLAN.md §4). Each entry
says what deviates, why, what still holds, and when it is reviewed.

## E1 — 36 px controls on computers (lot 21, 2026-10-16)

- **Deviation:** the project profile asks for 44 × 44 px targets everywhere. On computers
  (terminal type `desktop`, `tv`, or unknown) buttons, fields and menus are **36 px** high
  (`--control-h`, `src/app.css`); compact ones are 32 px (`size="sm"`, `icon-sm`) and 28 px (`xs` sizes, small sidebar items).
- **Still met:** WCAG 2.2 AA SC 2.5.8 (Target Size, Minimum — 24 × 24 px) — the smallest
  control is 28 px. Touch terminals (`watch`, `phone`, `tablet`, `wall-tablet`) keep 44 px
  for every control (`html[data-touch]`); widgets (Lit) keep 44 px everywhere.
- **Why:** decision of Cédric with the validated design « Refonte de Base » (PLAN.md lot 21,
  design decision 2): administration screens on a computer are used with a mouse, and 44 px
  rows halve what a table shows.
- **Risk:** a person using a computer with a touch screen or with motor impairments, on a
  terminal typed `desktop`. Mitigation: the admin can set the terminal's type to `tablet` in
  *Terminaux*, which switches it to 44 px.
- **Owner / review:** Cédric — at the next accessibility review of the Base theme.
