# S12 visual preview (synthetic only)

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
