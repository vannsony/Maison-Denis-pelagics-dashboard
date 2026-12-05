#!/usr/bin/env python3
"""Rebuild site/index.html and site/app/* from the dashboard page files.

The page is authored as a fragment (index.html + css + js) — the same files the claude.ai
dashboard uses. This wraps the fragment in a full document with the standalone runtime
(assets/theme.css, assets/d3.min.js, assets/dash-shim.js) and points its css/js at app/.

Usage: python3 scripts/build_site.py <dir-with-page-files>
"""
import pathlib, re, shutil, sys

root = pathlib.Path(__file__).resolve().parents[1]
src = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / "page")
site, app = root / "site", root / "site" / "app"
app.mkdir(parents=True, exist_ok=True)

frag = (src / "index.html").read_text(encoding="utf-8")
used = set(re.findall(r'(?:href|src)="([\w.-]+\.(?:css|js))"', frag))
for name in sorted(used):
    shutil.copyfile(src / name, app / name)
frag = re.sub(r'(href|src)="([\w.-]+\.(?:css|js))"', r'\1="app/\2"', frag)
frag = re.sub(r'<meta name="dash-[^"]+"[^>]*>\n?', "", frag)

# read-only note for viewers on the business-settings tab
frag = frag.replace('data-view="interest"', 'data-view="interest"', 1)
frag = re.sub(r'(<section[^>]*data-view="interest"[^>]*>)',
              r'\1\n    <p class="ro-note">You are signed in as a viewer: business settings are read-only. Ask the admin to change species interest or active zones.</p>', frag, count=1)

head = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Small Pelagics Market Intelligence</title>
<link rel="stylesheet" href="assets/theme.css">
<script src="assets/d3.min.js"></script>
<script src="assets/dash-shim.js"></script>
</head>
<body class="is-loading">
<header class="app-header">
  <span class="brand">Small Pelagics Market Intelligence</span>
  <span class="sp"></span>
  <span class="meta" data-updated></span>
  <span class="role" data-role-label>…</span>
  <a class="out" href="api/logout">Sign out</a>
</header>
<main id="dash-root">
"""
(site / "index.html").write_text(head + frag + "\n</main>\n</body>\n</html>\n", encoding="utf-8")
print(f"index.html rebuilt; {len(used)} app files copied: {', '.join(sorted(used))}")
