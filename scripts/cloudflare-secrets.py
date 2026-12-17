#!/usr/bin/env python3
"""
Print the Cloudflare Worker's settings as JSON for `wrangler deploy --secrets-file`.

The keys come from .env.example, like the Docker .env (scripts/write-deploy-env.py), minus the
ones only the container uses. Empty values are written too, so a setting removed in GitHub is
cleared on the Worker as well. With Hyperdrive (HYPERDRIVE_ID) the Worker reaches the database
through its binding, so DATABASE_URL is written empty: the password stays out of the Worker.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

KEY_RE = re.compile(r"^([A-Z][A-Z0-9_]*)=")

# Container-only settings (port, startup migrations/seed, cron loop) and the first admin's
# login, which only the seed step reads.
SKIP = {"PORT", "RUN_DB_MIGRATIONS", "RUN_DB_SEED", "CRON_INTERVAL_SECONDS", "SEED_ADMIN_NAME", "SEED_ADMIN_PHONE", "SEED_ADMIN_EMAIL", "SEED_ADMIN_PASSWORD"}


def main() -> int:
    keys = [m.group(1) for line in Path(".env.example").read_text(encoding="utf-8").splitlines() if (m := KEY_RE.match(line))]
    values = {}
    for key in keys:
        if key in SKIP:
            continue
        value = os.environ.get(key, "").strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key] = value
    required = ["SESSION_SECRET", "SITE_URL", "CRON_SECRET"]
    if os.environ.get("HYPERDRIVE_ID", "").strip():
        values["DATABASE_URL"] = ""
    else:
        required.append("DATABASE_URL")
    for key in required:
        if not values.get(key):
            print(f"{key} is required", file=sys.stderr)
            return 1
    json.dump(values, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
