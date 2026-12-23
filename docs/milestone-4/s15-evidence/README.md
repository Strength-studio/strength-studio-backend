# S15 synthetic browser evidence

30 November 2026; source `cb0dbb2`. Actual Flutter preview release, local CanvasKit,
Chrome headless, device-independent visual review only. No live API/credentials or
real device. Every screenshot retains the synthetic-data banner. Runtime exceptions
and console errors: zero in the completed final capture.

- `membership-live-en-390.png`: began in English, opened Membership detail, switched
  the still-mounted route to Arabic. Server-shaped synthetic values remain intact;
  account-provided names are not translated.
- `roster-live-en-390.png`: same English→Arabic live-route transition for the assigned
  Coach roster, including unsubmitted/returned/verified participants.
- `change-ar-320.png`: 320px Arabic cancellation dialog with validation and visible
  actions. Keyboard/large-text behavior also has a widget regression; native-device
  keyboard/Back and screen-reader acceptance remain pending.

Final compile/capture logs are private under
`/home/kraken/strength-studio-m4-s15-20261130/logs/`.
