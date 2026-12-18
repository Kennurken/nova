"""Operator commands.

    uv run python -m app.cli create-platform-admin <login>
    uv run python -m app.cli seed-demo [--reset-credentials] [--i-know-this-is-not-prod]
    uv run python -m app.cli export-demo-fixture > demo.json
    uv run python -m app.cli demo-burst [--i-know-this-is-not-prod]
    uv run python -m app.cli demo-slump [--i-know-this-is-not-prod]

`create-platform-admin` prints a temporary password once; the admin must change it and
enrol TOTP at first sign-in. `seed-demo` loads the fictional demo university (see
`app/demo/`) and prints the demo credentials once. Both use DATABASE_URL (the app role).
`export-demo-fixture` prints the same university as JSON for the web demo mode, without
a database (`app/demo/fixture.py`). `demo-burst` makes one teacher of the demo university
raise 12 low grades in one sitting, for the DF11 highlight (`app/demo/burst.py`).
`demo-slump` lowers recent grades of three students of one group, for the DF9 curator
signal (`app/demo/slump.py`).
"""

import argparse
import asyncio
import re
import sys

from sqlalchemy.exc import IntegrityError

from app.auth.models import PlatformAdmin
from app.auth.realm import PLATFORM, audit, transaction
from app.auth.service import normalize_login
from app.db.session import get_engine
from app.security import passwords

LOGIN = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")


async def create_platform_admin(login: str) -> str:
    login = normalize_login(login)
    if not LOGIN.match(login):
        raise SystemExit("login may use a-z, 0-9, dot, dash, underscore (3-64 chars)")
    temporary = passwords.generate_temporary_password()
    try:
        async with transaction(None) as db:
            admin = PlatformAdmin(
                login=login,
                password_hash=passwords.hash_password(temporary),
                must_change_password=True,
            )
            db.add(admin)
            await db.flush()
            audit(db, PLATFORM, "account_created", subject_id=admin.id, actor_kind="cli")
    except IntegrityError as exc:
        raise SystemExit("this login already exists") from exc
    finally:
        await get_engine().dispose()
    return temporary


async def _seed_demo(*, reset_credentials: bool, force: bool) -> str:
    from app.demo.seed import report, seed_demo  # pulls the import engine: load on demand

    try:
        return report(await seed_demo(reset_credentials=reset_credentials, force=force))
    finally:
        await get_engine().dispose()


async def _demo_burst(*, force: bool) -> str:
    from app.demo.burst import demo_burst, report

    try:
        return report(await demo_burst(force=force))
    finally:
        await get_engine().dispose()


async def _demo_slump(*, force: bool) -> str:
    from app.demo.slump import demo_slump, report

    try:
        return report(await demo_slump(force=force))
    finally:
        await get_engine().dispose()


def _demo_fixture() -> str:
    import json

    from app.demo.fixture import build

    return json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-platform-admin")
    create.add_argument("login")
    seed = commands.add_parser("seed-demo")
    seed.add_argument("--reset-credentials", action="store_true")
    seed.add_argument("--i-know-this-is-not-prod", dest="force", action="store_true")
    commands.add_parser("export-demo-fixture")
    burst = commands.add_parser("demo-burst")
    burst.add_argument("--i-know-this-is-not-prod", dest="force", action="store_true")
    slump = commands.add_parser("demo-slump")
    slump.add_argument("--i-know-this-is-not-prod", dest="force", action="store_true")
    args = parser.parse_args(argv)
    if args.command == "create-platform-admin":
        temporary = asyncio.run(create_platform_admin(args.login))
        sys.stdout.write(f"temporary password (shown once): {temporary}\n")
    elif args.command == "seed-demo":
        sys.stdout.write(
            asyncio.run(_seed_demo(reset_credentials=args.reset_credentials, force=args.force))
        )
    elif args.command == "export-demo-fixture":
        # UTF-8 whatever the console code page is: `> demo.json` on Windows too.
        sys.stdout.buffer.write(_demo_fixture().encode())
    elif args.command == "demo-burst":
        sys.stdout.write(asyncio.run(_demo_burst(force=args.force)))
    elif args.command == "demo-slump":
        sys.stdout.write(asyncio.run(_demo_slump(force=args.force)))


if __name__ == "__main__":
    main()
