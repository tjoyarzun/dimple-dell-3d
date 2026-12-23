# Feasibility: 3D models of other people's house plans, as a paid service

_December 23, 2026. Based on a full review of the dimple-dell-3d repo: 127 commits from
September 5 to December 20, 2026._

## The short answer

**It's feasible, but as a service run on your own software, not as self-serve software.**
At least not for the first 5 to 10 houses.

The **viewer** (orbit, walkthrough, finishes, furniture, saves, share links) is already close to
reusable. It draws whatever model file it's given.

The **step from plans to model** is the hard part, and today it's mostly skilled labor:
- The extraction tools are about 13,000 lines tuned to one architect's layer names, two floor
  sheets and three rotated building blocks.
- On top of that sit about 1,000 lines of hand-checked corrections ("facts"): stairs read from
  sections, landings, missing doors, sills, and changes the contractor made.

Nobody uploads a PDF and gets this level of accuracy back automatically. That includes us. Today
it takes **days for a first walkable model** of a new house with a clean DWG set, and **a few
weeks part time** before every number checks out against the sheets.

The business works if you can bring that per-house time down to an amount a customer will pay
for. **Measure that before building the customer-facing site.**

## What the current repo gives you

| Part | Size | Reusable for another house? |
|---|---|---|
| 3D viewer: orbit, walk, edit mode, finishes, furniture, saves, undo, share links | ~16,200 lines | **Mostly as is.** About a dozen Dimple Dell specifics to remove (list below). |
| Model format and validation (zod schema, `loadModel`) | ~530 lines | **As is.** It's the contract between the two halves. |
| Tests | ~7,300 lines (app) + tools tests | Generic ones carry over. House-specific ones (area checks, stairs) become per-project. |
| Extraction (DWG → DXF → model) | ~13,300 lines | **Partly.** Frame detection, wall pairing, openings, slabs and DXF reading are general. The 2,520-line builder hardcodes sheets, levels, datums, roof height, layer sets and pads. |
| Facts files (stairs, landings, as-built, sills, missing doors) | ~980 lines | **No.** Every house starts empty. This is where the per-house hours go. |
| Contractor sheets (kitchen soffits, cat room) | ~3,200 lines | Pattern reusable; the content is one-off. See the liability note before selling these. |
| Docs: `REPLICATING.md`, `agent-docs/extraction.md` | ~1,900 lines | **High value.** A brief for repeating the build, with the traps already hit. |

### Dimple Dell specifics to strip from the viewer
- **Bundled model:** `house.model.json` is imported at build time. It needs to load at run time,
  one model per project.
- **Storage names:** browser storage keys (`dimple-dell.scheme.v1`, `dimple-dell.saved.v1`), the
  save-file kind, and the download file name.
- **Default scheme:** "Julia's layout" and the "Our Picks" theme.
- **Hardcoded level ids:** `"L2"` in `App.tsx` and `schema.ts`. Make these "the top floor", or
  come from the model.
- **Location:** the "Sandy, Utah" label, a backdrop painted for the Wasatch Front, and the north
  offset assumed to be 0.
- **Per-house data:** the wall-ID migration table and the camera presets.

## Things you should know before deciding

### 1. Getting the inputs is the deciding factor
| Input | How common | What it means for you |
|---|---|---|
| **IFC or Revit export** | Some architects, rarer on small residential | Best case. Walls, doors, windows and levels arrive already labeled. An IFC importer could replace most of the DXF guesswork. |
| **DWG (AutoCAD)** | Common for architects; custom homes | What this repo handles. Layer names vary by office, and newer AutoCAD versions convert less reliably with free tools. |
| **Chief Architect / SketchUp** | Very common with residential designers and builders | Both export DWG and 3D formats. Worth supporting early because so many home designers use them. |
| **PDF only** | What most homeowners actually have | Possible but slow (this project started there). Price it as premium, or decline it at first. |
| **Site photos** | Everyone has them | **Can't build the model** from a few phone photos. Use them to check as-built changes and to match colors. |
| **iPhone LiDAR scan** (Apple RoomPlan, Polycam) | Pro iPhones | Captures rooms in a house that already exists. That's a different market (remodels), so later. |

Ask early customers for their files before promising anything. Many homeowners can't get the DWG
from their architect without asking, and some architects will say no.

### 2. Legal: copyright, rights and liability (talk to a lawyer)
- **Architectural plans are copyrighted by the architect** in the U.S., under the Architectural
  Works Copyright Protection Act. A homeowner usually has a license to build from them, not
  necessarily to have derivatives made. You'll need terms where the customer confirms they have
  the right to share the plans, plus a takedown process.
- **It's a visualization, not a construction document.** Say so in the terms and in the app.
  Contractor sheets like the cat room set carry real liability if someone builds from a wrong
  number. Keep them out of the product, or label them "for discussion, not for construction".
- **Paint and siding brand names and colors:** referencing them is normal, but check each
  manufacturer's terms before shipping their palettes as a named library.
- **Converter licenses:** LibreDWG is GPLv3. Running it as a separate process on your own
  server is generally fine, but confirm. The ODA File Converter is free to download, but check
  its terms for commercial server use. IFC readers such as IfcOpenShell (LGPL) and web-ifc are
  open source.

### 3. Privacy is more serious than it is for Dimple Dell
- **The model can't be public any more.** Today it ships to every visitor of the site. A floor
  plan tied to an address is sensitive (it maps entry points). Each customer's viewer has to sit
  behind a login or a signed, expiring link.
- **Storage:** keep plans in private, encrypted storage, offer deletion on request, and keep
  addresses out of model files. That last rule is already in place in this repo.
- **AI services:** if plan pages go through an AI vision model, the AI provider's data terms
  apply. Use API terms with no training on your data, and tell customers in the privacy policy.

### 4. Accuracy is the product
The rules that made this model trustworthy are the advantage over cheaper "3D floor plan"
services. Keep them all:
- the model file as the only source of truth;
- `null` instead of a guessed number;
- area checks against the stated square footage (±3%);
- byte-identical rebuilds;
- every corrected number cited to a sheet;
- stable wall IDs, so a customer's saved finishes survive model revisions.

Customers will revise. Builders change things, and the save-compatibility work in this repo is
what lets you ship a revised model without wiping someone's choices.

### 5. The market (validate this; these are starting points, not research)
- **Who pays:**
  - Custom-home buyers: high emotion, low volume, one purchase each.
  - Architects and designers: they have the files, they're repeat customers, and they'd show it
    to their clients.
  - Custom and semi-custom builders: they could use it as a selections tool for buyers.
  - Professionals are the easier channel. Homeowners are the story you're living.
- **Products to look at before you price** (check what each offers today):
  - Hover: exterior 3D from phone photos, aimed at siding and paint.
  - Matterport: scans of existing spaces.
  - Chief Architect and Cedreo: builder and designer tools that output 3D.
  - Paint-maker color visualizers.
  - Planner 5D and Floorplanner: do-it-yourself layout tools.
- **Your gap between them:** an accurate model of the house *before it's built*, from the real
  plans, with per-wall exterior finishes, a walkthrough at eye height, and furniture at real
  sizes.

### 6. Unit economics: the number to find
Per house, cost ≈ (operator hours × your hourly value) + AI and compute (likely tens of dollars)
+ hosting (small). If a DWG house takes about 10 hours once the tools are general, a price
somewhere around $750 to $1,500 may work against a custom home budget. **That's a guess.**
Replace it with your measured hours from houses 2 and 3, and with what interviewees say they'd
pay.

## Technology needed

| Need | Recommendation | Why |
|---|---|---|
| Repo shape | One pnpm monorepo: `packages/model` (schema), `packages/viewer`, `packages/pipeline`, `apps/web`, `apps/workbench` | The schema is shared by all of them. Keeps the "tools never import the app" boundary explicit. |
| Viewer | The current stack: React 18, three, R3F, drei, zod, Vite, Tailwind | Already built and tested. Change how it loads, not what it draws. |
| Customer site + accounts | Next.js on Vercel | You already deploy there. It covers the marketing pages, checkout, dashboard, and gated viewer links. |
| Database | **Neon** (Postgres through the Vercel Marketplace), as its **own project or database**, separate from your other app | You already use it. Accounts, projects, orders, model versions, saved schemes and the facts log fit easily. A separate database keeps customer floor plans away from an unrelated app's credentials and backups, and is easy to delete or hand off. |
| Sign-in | **Your invite-only emailed-code login, sent with Resend** | Already built and suited to rare logins. Invite-only matches done-for-you: Stripe checkout or your approval creates the account, and Resend sends the first code. Before customers' plans sit behind it, check that codes are hashed, short-lived and single use; that attempts are limited per code and requests per email and IP; and that session cookies are HttpOnly, Secure and SameSite. Send from this product's own domain, and check Resend's free-tier send limits. |
| Private file storage | **Vercel Blob, private mode** | DWG, PDF, DXF and model files, behind signed access. Stays on Vercel with the rest. |
| Payments | Stripe Checkout + webhooks | Standard; handles tax and receipts. |
| Conversion and extraction jobs | A container worker with LibreDWG or the ODA converter, Node and Poppler. Try Vercel's container functions or Sandbox first; fall back to a Google Cloud Run job or Fly.io | DWG conversion needs native programs, and jobs take minutes. Running it on Vercel would keep everything with one host, but that's untested. This is the one piece that might need another host. |
| IFC import (phase 4) | web-ifc (JavaScript) or IfcOpenShell (Python) | The most reliable path for Revit and ArchiCAD offices. |
| AI help | Claude API with vision: read door and window schedules from PDF pages, map unfamiliar layer names, draft facts with sheet crops attached | Speeds up the slow parts. **A person approves every AI-read number**, the same rule as today. |
| Checking | Vitest, headless Chrome screenshots in CI, a per-project area and rebuild check | You already have all of this, so add it to CI. |

## What to build, in order

### Phase 0: Prove the hours, no new product code (2 to 4 weeks)
1. Interview 5 to 10 people: custom-home buyers, 2 to 3 architects, 1 to 2 builders. Ask what
   they'd pay and what files they can actually hand over.
2. Get plan sets for 2 more houses. Friends' builds or an architect willing to share are ideal.
3. Build house #2 with a copy of this repo and log every hour, split into setup, walls and
   openings, heights, stairs, site and roof, and checking.

**Go or no-go:** do the hours times your price leave a margin, and will people pay that price?

### Phase 1: Generalize, internal only (3 to 5 weeks part time)
1. New monorepo. Move the schema and viewer into packages and strip the Dimple Dell specifics
   listed above.
2. Load the model at run time, per project. Give browser saves a per-project namespace and keep
   share links working.
3. Make the extraction tools driven by a per-project config instead of constants: sheet-to-level
   map, layer names, datums, stated areas, roof heights, and a per-project facts folder.
4. **Acceptance test:** the generalized tools rebuild Dimple Dell **byte-identically**. That's
   your regression check for everything after.

### Phase 2: Houses #2 and #3 on the new tools (2 to 4 weeks)
1. Each new house shows what was still Dimple Dell-shaped. Fix that in the shared code, not with
   special cases.
2. Write down the hours per house again. This is the trend that decides the pricing.

### Phase 3: Operator workbench (4 to 8 weeks)
The tool for whoever builds the models, at first you:
1. Upload a plan set → convert → draft model → issue list (unmatched openings, area check
   failures, missing sills, stairs with no fact, wall-ID changes).
2. A side-by-side view: the source sheet (DXF or PDF crop) overlaid on the model, so you can
   click a wall to see where it came from.
3. A facts editor with a required sheet citation and crop, which writes the same facts files as
   today.
4. A publish step that runs every check, then makes a version the customer can open.

### Phase 4: Customer site (2 to 4 weeks)
1. A landing page with Dimple Dell as the demo, using a sanitized copy without the address.
2. An intake form: upload files, house details, approximate location for the sun (city, not
   address), and a checkbox confirming their rights to the plans.
3. Stripe checkout, a status page, and delivery of a private viewer link.
4. Saves in the account as well as the browser, a revision request flow, and a delete-my-data
   option.

### Phase 5: Make each house cheaper
- IFC import.
- AI-drafted schedules and layer maps.
- Support for Chief Architect exports.
- PDF-only as a premium tier.
- Site photos for checking as-built changes.
- LiDAR scans for existing homes.

Do these in order of the hours they cut, based on the Phase 2 log.

## Biggest risks
1. **Per-house labor doesn't shrink enough.** That makes it a consulting business, not a
   product. Phase 0 and 2 exist to find this out cheaply.
2. **Input variety:** every architect's layers and conventions differ, and most homeowners only
   have PDFs.
3. **Legal:** plan copyright, and someone building from a wrong number.
4. **Customer expectations:** people may expect photoreal renders. The deliberate whitebox look
   needs to be sold as "accurate", not "pretty".
5. **Support load:** revisions, phones with weak graphics, and saves on a model that keeps
   changing.

## Decisions that change this plan
- **Who's the first customer:** homeowners, or architects and builders?
- **Delivery:** done for you (recommended to start), or self-serve?
- **Accepted inputs at launch:** DWG only, DWG plus IFC, or PDF too?
- **Contractor-style sheets:** part of the product, or left out?
