# Putting Lekhak online (the live link)

The judges need a link that works from 30 Nov to 2 Dec. Lekhak needs **HTTPS** (browsers only allow the microphone on a secure address) and **somewhere to keep its data** (the database, the encryption and signing keys). Two ways, from most to least reliable:

## A. A small server (recommended)

**What you need**
- A Linux server (Ubuntu 22.04 or 24.04) with a public IP address, **2 GB of RAM** or more, and ports **80** and **443** open. With the local voice models on (`LEKHAK_ML=1`) it needs **4–5 GB** and about 8 GB of disk; without them Sarvam does all the speech recognition and everything else works.
- Your Sarvam API key.
- Any provider works: a DigitalOcean or Hetzner droplet, an AWS Lightsail or EC2 instance, a Google Cloud or Azure VM, or Oracle Cloud's free tier. Check their current prices; one of the cheapest 2 GB plans is enough for a demo. Open ports 80 and 443 in the provider's firewall (security group) as well.
- No domain is needed: the setup uses `<server IP>.sslip.io`, which points at your server, and gets a real certificate for it. If you have a domain, point it at the server and set `LEKHAK_DOMAIN`.

**Steps**, on the server, signed in with SSH:

```bash
curl -fsSL https://raw.githubusercontent.com/2000stavan/WisperFlow_FlowState/main/deploy/public/setup.sh -o setup.sh
sudo bash setup.sh main
```

Use the branch that has the code you want to show (`main` once everything is merged, or `remaining-features` before). The script:
1. installs Docker;
2. gets the code into `/opt/lekhak`;
3. asks for the Sarvam key (hidden while you type; saved only in `/opt/lekhak/apps/api/.env`, readable by root only);
4. builds and starts Lekhak behind Caddy, which gets the HTTPS certificate;
5. prints the link, for example `https://203.0.113.7.sslip.io`.

With your own domain: `sudo LEKHAK_DOMAIN=lekhak.example.org bash setup.sh main`. With the voice models: add `LEKHAK_ML=1 ML_MODELS=vad,voiceprint,spoof,whisper,commands` before `bash`.

**To update** after new commits: run the same two lines again.

**If it doesn't answer**: `cd /opt/lekhak && sudo docker compose -f docker-compose.public.yml logs caddy lekhak`. The usual causes are ports 80 or 443 closed at the provider, or a domain that doesn't point at the server yet.

## B. A laptop and a free tunnel (for a demo; not for unattended days)

On the laptop that runs Lekhak (`docker compose up`, or the dev server on port 8787), Cloudflare's quick tunnel gives a temporary https address without an account:

```bash
cloudflared tunnel --url http://localhost:8787
```

It prints an address like `https://something.trycloudflare.com`. The laptop must stay on and awake, and the address changes every time the tunnel restarts, so this suits a live demo, not a link the judges open on 2 Dec. (`cloudflared` is a separate download from Cloudflare.)

## After it's up

| Check | |
| --- | --- |
| `https://<address>/api/health` answers `"ok": true` and `"sarvam": true` | ☐ |
| Sign up a teacher at `/teacher`; Exams → **Create a sample mock exam**; Open exam | ☐ |
| On a phone, open `/join`, join with the code and a roll number, allow the microphone, hold the button and say "help" | ☐ |
| Back up the data volume once (it holds `secret.key`, which unlocks stored answers, and `signing.key`, which makes printed QR codes verifiable): `sudo docker run --rm -v lekhak_lekhak-data:/data -v $PWD:/out alpine tar czf /out/lekhak-data.tgz -C /data .` | ☐ |
| Put the link in the submission and the README | ☐ |

**Credits:** every spoken sentence is a Sarvam call, and words-while-speaking adds a few more. To save credits on the live link, add `LIVE_PREVIEW=false` to `apps/api/.env` and run the setup again.

**After the hackathon:** rotate the Sarvam key (D6), then update it in `apps/api/.env` on the server and restart: `sudo docker compose -f docker-compose.public.yml up -d`.
