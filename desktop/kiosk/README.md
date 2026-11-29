# Lekhak exam kiosk (TASKS 9.3)

A thin Electron shell for exam laptops: it opens only the Lekhak server, full screen, and nothing else. It has no UI of its own; it shows the same web app students use in a browser.

```bash
cd desktop/kiosk
npm install                                   # downloads Electron (about 100 MB); not part of the main npm install
LEKHAK_URL=https://lekhak.school.in npm start # default http://localhost:8787
npm test                                      # the navigation, permission and key rules (no Electron needed)
```

On Windows PowerShell: `$env:LEKHAK_URL='https://lekhak.school.in'; npm start`.

What it does:
- **Kiosk window** (full screen, no menu, no developer tools, no spell checker).
- **Only Lekhak:** links to other sites, new windows and downloads are refused (`policy.cjs`).
- **Microphone only:** the exam page may use the microphone (never the camera), and only on the Lekhak server; every other permission is refused.
- **Keys** that would close, reload, print or inspect the window are swallowed (Alt+F4, Ctrl+W/R/P, F11, F12, Ctrl+Shift+I…). Space and the F13 pedal still work.
- **Invigilator exit:** Ctrl+Alt+Shift+Q. Closing the window any other way is ignored.
- If the server can't be reached it says so and retries every 5 seconds.

It doesn't run the Lekhak server: start the API (or Docker) separately, on the same laptop or on the classroom server.
