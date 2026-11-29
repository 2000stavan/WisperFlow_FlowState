"""Administrator commands. Run on the server (or `docker compose exec lekhak python -m lekhak_api.admin ...`).

    python -m lekhak_api.admin reset-link teacher@school.in [--base-url https://lekhak.example.in]

Prints a one-time link (valid 30 minutes) that lets the teacher choose a new password (TASKS 8.4). Send it to
the teacher yourself (in person, by phone or by your school's email). The token is in the link's #fragment,
so it never reaches server logs or other sites; only its SHA-256 is stored.
"""

import argparse
import asyncio

from .config import Settings, get_settings
from .db import create_engine, session_factory, upgrade_database
from .services.store import Store

RESET_MINUTES = 30


async def make_reset_link(settings: Settings, email: str, base_url: str) -> str:
    await asyncio.to_thread(upgrade_database, settings.resolved_database_url)
    engine = create_engine(settings.resolved_database_url)
    try:
        async with session_factory(engine)() as db:
            store = Store(db)
            teacher = await store.teacher_by_email(email.strip().lower())
            if not teacher:
                raise SystemExit(f"No teacher account uses {email}.")
            await store.delete_tokens_for(teacher.id, ("reset",))  # only the newest link works
            token = await store.create_token("reset", teacher.id, RESET_MINUTES / 60)
    finally:
        await engine.dispose()
    return f"{base_url.rstrip('/')}/teacher/reset#{token}"


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m lekhak_api.admin", description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    reset = sub.add_parser("reset-link", help="a one-time password reset link for a teacher (30 minutes)")
    reset.add_argument("email")
    reset.add_argument("--base-url", default="http://localhost:8787", help="where teachers open Lekhak")
    args = parser.parse_args()
    if args.command == "reset-link":
        link = asyncio.run(make_reset_link(get_settings(), args.email, args.base_url))
        print(f"Password reset link for {args.email} (works once, for {RESET_MINUTES} minutes):\n{link}")


if __name__ == "__main__":
    main()
