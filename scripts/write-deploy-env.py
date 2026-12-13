#!/usr/bin/env python3
"""
Write the production .env from GitHub Actions secrets and variables.

The keys come from .env.example, so a new setting only needs a line there and an entry in the
workflow's "Generate .env" step. Every value is single-quoted so the entrypoint can source the
file with sh; a value containing a single quote is rejected instead of being written wrongly.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

KEY_RE = re.compile(r"^([A-Z][A-Z0-9_]*)=")

REQUIRED_KEYS = ["DATABASE_URL", "SESSION_SECRET", "SITE_URL", "CRON_SECRET"]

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
    root = Path.cwd()
    example = root / ".env.example"
    if not example.is_file():
        print(f"Missing {example}", file=sys.stderr)
        return 1

    keys = keys_from_example(example)
    if not keys:
        print(f"No keys found in {example}", file=sys.stderr)
        return 1

    values: dict[str, str] = {}
    for key in keys:
        raw = unwrap_quotes(os.environ.get(key) or "")
        if not raw and key in DEFAULTS:
            raw = DEFAULTS[key]
        values[key] = raw.replace("\r\n", "\n")

    missing = [key for key in REQUIRED_KEYS if not values.get(key)]
    if missing:
        print(f"Missing required settings: {', '.join(missing)}", file=sys.stderr)
        return 1

    for key in ("PORT", "CRON_INTERVAL_SECONDS"):
        if not values[key].isdigit():
            print(f"{key} must be a number (got: {values[key]})", file=sys.stderr)
            return 1

    out = root / ".env"
    with out.open("w", encoding="utf-8") as handle:
        for key in keys:
            handle.write(f"{key}={single_quote(key, values[key])}\n")

    print(f"Wrote {out} ({len(keys)} keys, PORT={values['PORT']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
