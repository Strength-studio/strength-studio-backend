# M4 visual preview (synthetic only)

`preview.dart` is a separate design-review entry point, never imported by production
`lib/main.dart`. It uses MockClient and memory-only credentials. It cannot reach a
real API or secure storage; non-GET fake commands are rejected. Its API-shaped
sample records are explicitly labeled synthetic and are not backend acceptance.

```sh
flutter build web --release --target=tool/preview.dart --no-web-resources-cdn --output=/tmp/studio-m4-preview
python3 -m http.server 38541 --bind 127.0.0.1 --directory /tmp/studio-m4-preview
```

Open loopback `http://127.0.0.1:38541/?scene=login&lang=en`. Scenes: `login`, `client`,
`coach`, `components`; language `en` or `ar`. Test phone widths around 320/390 and
wide views at 1100. The app's production build command still targets `lib/main.dart`
and requires a separately approved HTTPS API; no fixture switch is added to it.

Final journey/reliability captures are in the M4 report's `s13-evidence`,
`s14-evidence` and `s15-evidence` folders. The latter verifies live route translation
and small Arabic form validation. Server-provided names stay unchanged when UI
language changes. Preview fixtures are deliberately bounded and do not cover every
acceptance state. Use the [S16 handoff](../../../docs/milestone-4/qa/s16-qa-handoff.md)
for real API/device testing; unsigned CI compilation is separate from acceptance.
On a resource-constrained host, compile main and preview serially; optional
`--no-wasm-dry-run` skips only the preview's speculative Wasm compatibility check.
