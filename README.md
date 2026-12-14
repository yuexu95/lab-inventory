# Resources — static site

The lab's Resources site: **Lab Inventory**, **LNP formulation** and **Data
visualization**, side by side in the top nav. Lab Inventory renders the lab's
inventory sheets into searchable pages (building blocks, cell lines and the
freezer map, kits, antibody, DNA plasmids), listed on `/inventory/`. The
Resources page opens on a search across building blocks, cell lines and kit
materials (it reads each section's `data.json` on first use); a result opens
its section with the search filled in (`/chemicals/?q=…`, `/cells/?q=…`). Anything
heavy (RDKit drawing structures) happens at build time, so what gets published
is plain HTML, CSS, JS, JSON and SVG — no server, no cold starts, nothing to
keep running.

```
build.py                      fetch each section's sheet → build → write dist/
inventory/sources.py          Google Sheets / .xlsx readers, header matching
inventory/chemicals.py        Building blocks: structures, functional groups
inventory/cells.py            Cell lines: the ATCC list, minus pricing
inventory/kits.py             Kits: materials, formulation, protocol per kit
lnp/                          LNP formulation tools (Streamlit app, run in the browser)
site/dataviz/                 Prism template picker (one self-contained page)
site/                         the Resources page and the shared stylesheet
site/inventory/               the Lab Inventory overview
site/<slug>/                  one page per section
.github/workflows/build.yml   rebuild on push, nightly, or on demand
dist/                         build output (gitignored)
```

## Sections

| Section | Google Sheet | Page |
| --- | --- | --- |
| *Lab Inventory overview* | all of the below | `/inventory/` |
| Building blocks | *Chemical Inventory* — id in `inventory/chemicals.py` | `/chemicals/` |
| Cell lines | *Cell lines* — id in `inventory/cells.py` | `/cells/` |
| Kits | *Kit* — id in `inventory/kits.py` | `/kits/` |
| LNP formulation | none — the app in `lnp/` | `/lnp/` |
| Data visualization | none — `site/dataviz/index.html` | `/dataviz/` |

Every section title (and its card on the Lab Inventory page) has an **Edit in Google
Sheets** link, so whoever spots a mistake can fix it at the source. The links
are filled in at build time from each module's `SHEET_ID`: a page writes
`href="{{sheet:<slug>}}"`, and `{{sheet:folder}}` is the shared
[Drive folder](https://drive.google.com/drive/folders/1l-D2Ot-VnwWEupCyqkCMrLd9pykWdI2U)
(`DRIVE_FOLDER` in `build.py`), used until a section has a sheet of its own.

Columns are found by their header, so column order in a sheet does not matter,
and a title row above the header is fine. Every tab is read; a tab with no
recognisable header is skipped with a note in the build log.

**Building blocks** recognises `CAS`, `Quantity`, `Vendor`, `Position`, `Name`,
`SMILES`, `Cat#`, `Fridge?` (blank/`No` = room temp, or a temperature such as
`4` or `-20`) and `Box` (`BOX A` … `BOX D`, labelled by `BOX_LABELS`). CAS
numbers a spreadsheet has zero-padded like dates (`0624-08-08`) are restored
(`624-08-8`) at build time; formatting the CAS column as plain text in the
sheet avoids the problem at the source. The old one-tab-per-box workbook
(tab names in `SHEET_LABELS`) still builds.

**Cell lines** recognises `Program`, `Cell Line`, `ATCC Cat. No.`,
`Organism / Background`, `Tissue / Disease`, `Key Feature or Marker`,
`Recommended Base Medium`, `Role in Project` and `Qty`. A second `Locations`
column in the form `Box A: A3, H8 | Box B: A4` is parsed into freezer
coordinates and powers the [freezer map](site/cells/freezer-map/index.html).
Rows without a cell line name (subtotals, spacers) are skipped. The ATCC link
is built from the catalogue number. Price columns are ignored on purpose.

**Kits** keeps each in-house kit as a run of tabs in the Kit sheet: a
materials tab, then its formulation and protocol tabs. Each materials tab
starts a new kit, named from its title row (`In-House Luciferase Assay Kit —
Reagents & Materials List` → *In-House Luciferase Assay Kit*). To choose the
name, or to keep a kit's tabs apart, prefix the tab titles:
`Luc assay Kit · Materials List` (`|` or ` - ` also work). The Kits page
opens on one button per kit; a button leads to that kit's details. A tab's
role is read from its contents, not its name:

- **materials** — a header with a name column (`Material Name`) and a
  `Catalog No.` or `CAS No.` column; single-letter rows (`A`, `B` …) become
  groups. `Package Size`, `Package Unit` and `Qty Purchased` are shown
  together as the stock. Add a `Vendor` or `Stock` column and it shows up.
- **formulation** — `Component` table headers that include `Final Conc.`,
  under `①` `②` `③` section titles; label/value rows become a parameter grid.
- **protocol** — a `Step` | `Procedure / Instructions` header; numbered rows
  are steps.

Tabs that match none (equipment lists, cost sheets) are skipped, and price,
subtotal and PO-line columns are never carried over. Error values such as
`#VALUE!` are dropped with a note in the build log — usually a CAS number
the sheet turned into a date, fixed by formatting that column as plain text.
Chinese headers (`材料名称`, `货号`, `组分`, `步骤` …) are recognised too.

**LNP formulation** is the Streamlit app that used to live in the HuggfaceLNP
repository (Hugging Face Space). It has no sheet: `build.py` copies `lnp/` to
`dist/lnp/app/` with a `files.json` listing, and `site/lnp/index.html` runs it
in the visitor's browser with [stlite](https://github.com/whitphx/stlite)
(Streamlit on Pyodide), so it needs no server either. The first visit
downloads Python into the browser (20–40 s); later visits use the cache.
Edit or add pages in `lnp/pages/` as usual; only use packages Pyodide can
load. Everything in `requirements` in `site/lnp/index.html` is downloaded
before any page shows, so keep that list to what every page needs: a package
only one page uses is installed by that page (see the top of the
High-Throughput Formulation page, which loads plotly and openpyxl with
`await micropip.install(...)`). That top-level `await` works in stlite only,
so `streamlit run lnp/homepage.py` runs every page except that one.

**Quick N/P & volume calculator** (`site/lnp-calc/`) is the mRNA/pDNA
formulation calculator rewritten as a plain static page — the same formulas
as the Streamlit `2_🧬_LNP_Formulation_Calculator.py`, ported to
`calc.js`, with no Python download, so it opens instantly. It covers the
common case (presets, N/P or mass ratio, volumes, bulk scaling, history and
CSV export); the full toolkit stays on the stlite page. It is a static page,
so `build.py` just copies it; if you change the calculator's formulas, change
them in both places. It is linked from the home LNP tile and from the top of
the LNP formulation page.

**Data visualization** is the Prism template picker that used to live in the
datavisualization repository. Paste a block from Excel (with its header row)
and it recommends graphs from the lab's GraphPad Prism templates, with the
Prism table type and the catalog page. It is one static page with no build
step; pasted data stays in the viewer's browser. The count on the Resources page is the
number of entries in the page's `const T = {…}` template list, so adding a
template there (and its English name to `TE`) updates the count.

## Build locally

```bash
pip install -r requirements.txt
python build.py --chemicals-xlsx Chemicals.xlsx --cells-xlsx "Cell lines.xlsx" --kits-xlsx Kit.xlsx
python -m http.server -d dist 8000   # then open http://localhost:8000
```

The `--<section>-xlsx` flags are the offline path (File → Download → .xlsx from
Google Sheets). Without a flag, that section is read from Google Sheets, which
needs `GOOGLE_SERVICE_ACCOUNT_JSON` in the environment.

## Connect Google Sheets

1. In Google Cloud console, create a project and enable the **Google Sheets API**.
2. Create a **service account**, then create a JSON key for it and download it.
3. Share **each** inventory spreadsheet with the service account's email
   address (`…@….iam.gserviceaccount.com`); Viewer access is enough.

## Deploy

Create a Cloudflare Pages project named `lab-inventory` (or change the name in
`build.yml`), push to GitHub, then add these repository secrets under
**Settings → Secrets and variables → Actions**:

| Secret | Where it comes from |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | the whole service-account JSON key file, pasted in |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → custom token with *Cloudflare Pages: Edit* |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard, Workers & Pages sidebar |

The workflow publishes `dist/` on every push to `main`, once a night, and
whenever you press **Run workflow** in the Actions tab.

To deploy somewhere else instead, drop the last workflow step — `dist/` is an
ordinary static folder that any host will serve.

## Adding a section

1. Add `inventory/<slug>.py` with `SLUG`, `TITLE`, `UNIT`, `BLURB`, `SHEET_ID`
   and `build(tabs, out_dir)`, which writes `out_dir/data.json` and returns
   `{"count": n}`. `inventory/cells.py` is the smallest example.
2. Add `site/<slug>/index.html` and `app.js`; copying `site/cells/` is the
   quickest start. The page fetches its own `data.json`.
3. Append the module to `SECTIONS` in `build.py`; it then shows up on
   `/inventory/` and in the Lab Inventory card on the Resources page. Its
   page's `<nav class="topnav">` is the same four links as every other page,
   with `class="here"` on Lab Inventory.
4. Share the new sheet with the service account.

## Structure caveats (building blocks)

Rows whose SMILES were blank or wrong in the source spreadsheet are corrected
in `CORRECTIONS` in `inventory/chemicals.py`, keyed by CAS, and each one shows
a visible warning in the site's detail view:

| Position | Compound | Issue |
| --- | --- | --- |
| B-05 | undecan-1-ol | SMILES blank, filled from CAS |
| B-10 | 2-aminoethanol hydrochloride | SMILES blank, filled from CAS |
| C-22 | 2-ethylhexyl prop-2-enoate | held triethanolamine's SMILES, copied from C-20 |

A correction only applies while the sheet still has the problem. Once a row is
right at the source, delete its entry from `CORRECTIONS`.

## Functional group tags

`GROUPS` in `inventory/chemicals.py` holds SMARTS patterns matched against
every structure at build time; the site turns them into filter chips that
combine with AND, so `isocyanide` + `tertiary amine` narrows to compounds
carrying both. Add a row to that list to track another group — useful when
planning a new Ugi-4CR round.

Tags are pattern matches, not curation. Check the structure before relying on one.
