# Running an exam hall on a local network (HTTPS)

**Why:** browsers let a page use the microphone (and Web Crypto, which encrypts the exam page's copy on the laptop) only over `https://`, or on the machine running the server. A student laptop that opens `http://192.168.1.20:8787` can't dictate at all. So when students use their own laptops, Lekhak must be reached over HTTPS, even with no internet.

`docker-compose.hall.yml` runs Lekhak behind **Caddy**, which makes its own small certificate authority for the hall. Nothing goes to the internet; each student laptop trusts the hall's root certificate once.

## 1. On the invigilator's laptop (the server)

1. Find its address on the hall network: Windows `ipconfig` (IPv4 Address), macOS `ipconfig getifaddr en0`. Say it is `192.168.1.20`. Give the laptop a fixed address in the router if you can.
2. Put the Sarvam key in `apps/api/.env` (if there is internet; without it, typing works and, with the voice models, the local engine recognises speech).
3. Start it:

   ```bash
   LEKHAK_HOST=192.168.1.20 docker compose -f docker-compose.hall.yml up --build -d
   ```

   (PowerShell: `$env:LEKHAK_HOST='192.168.1.20'; docker compose -f docker-compose.hall.yml up --build -d`)
4. Copy the hall's root certificate out of Caddy:

   ```bash
   docker compose -f docker-compose.hall.yml cp caddy:/data/caddy/pki/authorities/local/root.crt ./lekhak-hall-root.crt
   ```

   It stays the same as long as the `caddy-data` volume is kept, so this is done once per hall server, not per exam.
5. Allow ports 443 and 80 through the laptop's firewall (Windows asks the first time; choose private networks).

## 2. On each student laptop (once)

Copy `lekhak-hall-root.crt` (USB stick, or the school's file share) and trust it:

- **Windows:** double-click it → *Install Certificate* → *Local Machine* → *Place all certificates in the following store* → *Trusted Root Certification Authorities*. Or in an administrator terminal: `certutil -addstore -f Root lekhak-hall-root.crt`.
- **macOS:** double-click → Keychain Access → *System* keychain → open the certificate → *Trust* → *Always Trust*.
- **Chromebook / Linux:** Settings → Privacy and security → Manage certificates → *Authorities* → Import → trust for websites.

Then open `https://192.168.1.20` (or the kiosk: `LEKHAK_URL=https://192.168.1.20`). The padlock should show no warning, and the microphone prompt appears when the student presses Start.

Remove the certificate after the exams if the laptops are shared: it only vouches for this hall's server.

## 3. Checking

- `https://192.168.1.20/api/health` shows `"ok": true` with no certificate warning.
- On a student laptop, if the exam page says *"The microphone only works when Lekhak is opened over a secure https address…"*, the page was opened over plain http: use the `https://` address.
- Plain `http://192.168.1.20` redirects to `https://`.

## Notes

- Only Caddy is published on the network; the Lekhak container has no open port, so the client address Caddy forwards is trusted for rate limits (`FORWARDED_ALLOW_IPS="*"` inside the compose network only).
- Cookies are `Secure` and responses send HSTS (`SECURE_COOKIES=true`).
- Verified 29 Nov 2026 with Docker Engine in WSL (Caddy 2.10.2): HTTPS answered with a certificate trusted only through the hall root; without the root the connection is refused; `http://` redirects; the Secure CSRF cookie and HSTS header arrive; Lekhak logged the real client address. A student laptop with the root installed was **not** tried (it would have changed this machine's trusted certificates).
