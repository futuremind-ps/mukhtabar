# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies
maintainers (open a minimal issue asking for a private channel — do not post
exploit details, credentials, or real personal data publicly).

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens and personal data must never travel over plain HTTP.
- Back up the SQLite database file (`DB_PATH`) regularly and treat backups as sensitive personal data.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Mukhtabar stores patient names, phones, birth dates and lab results — sensitive health data. The patient portal requires report code + phone, is rate-limited, returns generic errors, and exposes validated results only. Critical-value alerts must be acknowledged before validation. Notifications are log-only. This software is record-keeping, not a diagnostic device.
