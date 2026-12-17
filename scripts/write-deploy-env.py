#!/usr/bin/env python3
"""
Write the production settings file from GitHub Actions secrets and variables.

  scripts/write-deploy-env.py           .env for the Docker server (production.yml)
  scripts/write-deploy-env.py --vercel  .env.production for the Vercel function (vercel.yml)

The keys come from .env.example, so a new setting only needs a line there and an entry in each
workflow. Every value is single-quoted, so neither the entrypoint's sh nor Node's env-file reader
expands `$`, backticks or `#` in it; a value containing a single quote is rejected instead of
being written wrongly. The first admin's SEED_ADMIN_* values are written only while RUN_DB_SEED is
"true" (Docker); Vercel never gets them, because the workflow seeds from the runner.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

KEY_RE = re.compile(r"^([A-Z][A-Z0-9_]*)=")

REQUIRED_KEYS = ["DATABASE_URL", "SESSION_SECRET", "SITE_URL", "CRON_SECRET"]

# Read only by the Docker container (entrypoint.sh), never by the app itself.
CONTAINER_KEYS = {"PORT", "RUN_DB_MIGRATIONS", "RUN_DB_SEED", "CRON_INTERVAL_SECONDS"}
SEED_PREFIX = "SEED_ADMIN_"

DEFAULTS = {
    "PORT": "3000",
    "RUN_DB_MIGRATIONS": "true",
    "RUN_DB_SEED": "false",
    "CRON_INTERVAL_SECONDS": "300",
}


def keys_from_example(path: Path) -> list[str]:
    keys: list[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        match = KEY_RE.match(line)
        if match:
            keys.append(match.group(1))
    return keys


def unwrap_quotes(value: str) -> str:
    """Strip one layer of quotes if the secret was saved already quoted."""
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1]
    return value


def single_quote(key: str, value: str) -> str:
    if "'" in value:
        print(f"{key}: the value contains a single quote ('), which the .env cannot hold safely; change it.", file=sys.stderr)
        sys.exit(1)
    return f"'{value}'"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--vercel", action="store_true", help="write .env.production for the Vercel function")
    vercel = parser.parse_args().vercel
    root = Path.cwd()
    example = root / ".env.example"
    if not example.is_file():
        print(f"Missing {example}", file=sys.stderr)
        return 1

    keys = keys_from_example(example)
    if vercel:
        keys = [key for key in keys if key not in CONTAINER_KEYS and not key.startswith(SEED_PREFIX)]
    if not keys:
        print(f"No keys found in {example}", file=sys.stderr)
        return 1

    values: dict[str, str] = {}
    for key in keys:
        raw = unwrap_quotes(os.environ.get(key) or "")
        if not raw and key in DEFAULTS:
            raw = DEFAULTS[key]
        values[key] = raw.replace("\r\n", "\n")

    if not vercel and values.get("RUN_DB_SEED") != "true":
        for key in keys:
            if key.startswith(SEED_PREFIX):
                values[key] = ""

    missing = [key for key in REQUIRED_KEYS if not values.get(key)]
    if missing:
        print(f"Missing required settings: {', '.join(missing)}", file=sys.stderr)
        return 1

    if not values["SITE_URL"].startswith(("https://", "http://")):
        print("SITE_URL must be the full address, e.g. https://pay.example.com", file=sys.stderr)
        return 1

    for key in ("PORT", "CRON_INTERVAL_SECONDS"):
        if key in values and not values[key].isdigit():
            print(f"{key} must be a number (got: {values[key]})", file=sys.stderr)
            return 1

    out = root / (".env.production" if vercel else ".env")
    with out.open("w", encoding="utf-8") as handle:
        for key in keys:
            handle.write(f"{key}={single_quote(key, values[key])}\n")
    # Readable to others on purpose (whatever the runner's umask): the Docker deploy bind-mounts
    # this file into the container, which runs as its own `node` user and couldn't open a 0600
    # file owned by the server's deploy user.
    out.chmod(0o644)

    print(f"Wrote {out.name} ({len(keys)} keys)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
