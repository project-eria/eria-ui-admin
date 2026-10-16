# Theme signing keys

Themes are signed archives (PLAN §5.00); the app checks them with these public keys
before loading anything.

- `test.key` / `test.key.pub` — **test key, no password, committed on purpose**. Accepted
  by development builds only; never use it to sign a real theme.
- `themes.key.pub` — public half of the **app update key**, generated once by Cédric
  (`pnpm tauri signer generate -w ~/.tauri/eria.key`). Its private half stays outside the
  repository. Release builds accept this key only.
