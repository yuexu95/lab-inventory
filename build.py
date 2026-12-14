#!/usr/bin/env python3
"""
Build the static lab-inventory site.

Each section of the inventory is a module in inventory/ that knows its Google
Sheet (SHEET_ID) and how to turn rows into a data.json plus any rendered
assets (build(tabs, out_dir)). This script fetches the rows, runs every
section, lays site/ over the top and writes the summary the landing page reads.

Data source per section, in order of preference:
  1. Local workbook  - pass --<slug>-xlsx path/to/file.xlsx
  2. Google Sheets   - set GOOGLE_SERVICE_ACCOUNT_JSON in the environment

Output goes to dist/ :
  dist/index.html, style.css   the Resources page and shared styles, from site/
  dist/inventory/              the Lab Inventory overview
  dist/summary.json            section counts and the build time; "group" says
                               whether a section is inventory or a tool
  dist/<slug>/                 one folder per section: its page and data.json
  dist/dataviz/                the Prism template picker, a single static page
  dist/lnp/app/                the LNP Streamlit app, from lnp/, plus files.json;
                               site/lnp/index.html runs it in the browser (stlite)
"""

import argparse
import datetime
import json
import os
import re
import shutil
import sys
from pathlib import Path

from inventory import cells, chemicals, kits
from inventory.sources import read_google, read_xlsx

ROOT = Path(__file__).parent
SITE = ROOT / "site"
DIST = ROOT / "dist"
LNP = ROOT / "lnp"

# The Google Drive folder holding every inventory sheet. Pages without a sheet
# of their own yet (Antibody, DNA plasmids) and the landing page link here.
DRIVE_FOLDER = "https://drive.google.com/drive/folders/1l-D2Ot-VnwWEupCyqkCMrLd9pykWdI2U"

# Order here is the order on the Lab Inventory page. Adding a section means adding a
# module with SLUG, TITLE, UNIT, BLURB, SHEET_ID and build(), a matching
# site/<slug>/ page; it is listed on Lab Inventory, and the top nav (Resources,
# Lab Inventory, LNP formulation, Data visualization) stays as it is.
SECTIONS = [chemicals, cells, kits]


def sheet_url(section):
    return f"https://docs.google.com/spreadsheets/d/{section.SHEET_ID}/edit"


def link_sheets(dist):
    """Fill the {{sheet:<slug>}} placeholders in the pages with sheet links.

    Each section's link comes from its module's SHEET_ID, so a new sheet only
    needs changing there; {{sheet:folder}} is the shared Drive folder.
    """
    urls = {section.SLUG: sheet_url(section) for section in SECTIONS}
    urls["folder"] = DRIVE_FOLDER

    def fill(match):
        key = match.group(1)
        if key not in urls:
            sys.exit(f"Unknown sheet placeholder {{{{sheet:{key}}}}}; use one of {sorted(urls)}")
        return urls[key]

    for page in dist.rglob("*.html"):
        text = page.read_text(encoding="utf-8")
        filled = re.sub(r"\{\{sheet:([\w-]+)\}\}", fill, text)
        if filled != text:
            page.write_text(filled, encoding="utf-8")


def count_prism_templates(page):
    """Count the Prism templates the picker page knows (its `const T = {...}`)."""
    match = re.search(r"^const T = \{(.*?)\};", page.read_text(encoding="utf-8"), re.M)
    if not match:
        sys.exit(f"Could not find the template list (const T = {{...}}) in {page}")
    return len(re.findall(r'"\d{3}"\s*:', match.group(1)))


def build_lnp(out_dir):
    """Copy the LNP Streamlit app into the site and list its files.

    The app needs no sheet: it is served as-is and run in the visitor's browser
    by stlite (Streamlit on Pyodide), so there is no server to keep awake.
    files.json tells the page which files to load into the in-browser
    filesystem, relative to homepage.py.
    """
    shutil.copytree(LNP, out_dir, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    files = sorted(
        p.relative_to(out_dir).as_posix() for p in out_dir.rglob("*") if p.is_file()
    )
    (out_dir / "files.json").write_text(
        json.dumps({"entrypoint": "homepage.py", "files": files}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    pages = sum(1 for f in files if f.startswith("pages/") and f.endswith(".py"))
    print(f"[lnp]\n  {len(files)} files, {pages} pages")
    return pages


def main():
    ap = argparse.ArgumentParser()
    for section in SECTIONS:
        ap.add_argument(
            f"--{section.SLUG}-xlsx",
            metavar="PATH",
            help=f"build '{section.TITLE}' from a local workbook instead of Google Sheets",
        )
    args = ap.parse_args()
    creds = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON")
    sys.stdout.reconfigure(line_buffering=True)  # keep warnings in order in CI logs

    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(SITE, DIST)
    link_sheets(DIST)

    summary = []
    for section in SECTIONS:
        local = getattr(args, f"{section.SLUG}_xlsx")
        print(f"[{section.SLUG}]")
        if local:
            print(f"  reading workbook {local}")
            tabs = read_xlsx(local)
        elif creds:
            print(f"  reading Google Sheet {section.SHEET_ID}")
            tabs = read_google(section.SHEET_ID, creds)
        else:
            sys.exit(
                f"No data source for '{section.SLUG}': pass --{section.SLUG}-xlsx PATH "
                "or set GOOGLE_SERVICE_ACCOUNT_JSON."
            )
        info = section.build(tabs, DIST / section.SLUG)
        summary.append(
            {
                "slug": section.SLUG,
                "group": "inventory",
                "title": section.TITLE,
                "unit": section.UNIT,
                "blurb": section.BLURB,
                "sheet": sheet_url(section),
                **info,
            }
        )

    summary.append(
        {
            "slug": "lnp",
            "group": "tool",
            "title": "LNP formulation",
            "unit": " tools",
            "blurb": "N/P ratio and volume calculators, FDA-approved formulations, "
            "and a DOE designer for high-throughput LNP screens.",
            "count": build_lnp(DIST / "lnp" / "app"),
        }
    )

    summary.append(
        {
            "slug": "dataviz",
            "group": "tool",
            "title": "Data visualization",
            "unit": " Prism templates",
            "blurb": "Paste data from Excel to get the right GraphPad Prism template: "
            "the table type, the graph, and where to find it in the lab's catalog.",
            "count": count_prism_templates(DIST / "dataviz" / "index.html"),
        }
    )

    built = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    (DIST / "summary.json").write_text(
        json.dumps({"built": built, "folder": DRIVE_FOLDER, "sections": summary}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    print(f"built -> {DIST}")


if __name__ == "__main__":
    main()
