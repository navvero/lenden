#!/usr/bin/env python3
"""
Apply the optional CLOUDFLARE_WORKER_NAME and CLOUDFLARE_HYPERDRIVE_ID variables to
wrangler.jsonc before the Cloudflare build (the build copies it into build/server/wrangler.json).
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

path = Path("wrangler.jsonc")
text = path.read_text(encoding="utf-8")
# Drop // comments (whole-line or after a value) so the file parses as JSON; URLs in strings have none.
config = json.loads(re.sub(r"(^|\s)//.*$", "", text, flags=re.M))

name = os.environ.get("WORKER_NAME", "").strip()
if name:
    config["name"] = name
hyperdrive = os.environ.get("HYPERDRIVE_ID", "").strip()
if hyperdrive:
    config["hyperdrive"] = [{"binding": "HYPERDRIVE", "id": hyperdrive}]

path.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
print(f"Worker {config['name']}" + (", Hyperdrive on" if hyperdrive else ", no Hyperdrive"))
