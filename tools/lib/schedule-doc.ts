/**
 * The contractor PDF as one self-contained HTML page.
 *
 * Pure: schedule in, HTML string out. Nothing here reads a file or a clock, so
 * the same inputs always give the same page and the generator can be tested
 * without a browser.
 *
 * The page borrows a drawing sheet's conventions — a title block, a material
 * legend, plan keys, a schedule grouped by elevation — because that is the
 * order a trade reads a set in: locate on the key, price off the schedule.
 *
 * Two things here exist because the first print was unusable:
 *
 *   - **A dark casing under every wall on a plan key.** The pale finishes are
 *     near-white on a white sheet, which rendered 41 of the 64 walls invisible
 *     on the one drawing the contractor navigates by.
 *   - **A repulsion pass on the tag markers.** Short walls cluster at corners
 *     and jogs, and overlapping discs hide each other's numbers.
 */
import type { Schedule, ScheduleWall } from "./schedule.ts";

/** Base64 data URIs for the two design-intent renders. */
export interface ScheduleImages {
  front: string;
  back: string;
}

export function renderScheduleHtml(
  d: Schedule,
  imgs: ScheduleImages,
  today: string,
): string {
const IMG_FRONT = imgs.front;
const IMG_BACK = imgs.back;
type Wall = ScheduleWall;
const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const n1 = (v: number): string => v.toFixed(1);

// ---- plan keys ----------------------------------------------------------
const all = [...d.context.map((c) => c.a), ...d.context.map((c) => c.b)];
const xs = all.map((p) => p[0]);
const ys = all.map((p) => p[1]);
const PAD = 14;
const minX = Math.min(...xs) - PAD;
const maxX = Math.max(...xs) + PAD;
const minY = Math.min(...ys) - PAD;
const maxY = Math.max(...ys) + PAD;
const W = maxX - minX;
const H = maxY - minY;
/** Plan feet -> SVG units. Y flips: plan Y is north, SVG y grows downward. */
const px = (x: number): number => x - minX;
const py = (y: number): number => maxY - y;

function planKey(level: string): string {
  const ctx = d.context.filter((c) => c.level === level);
  const walls = d.walls.filter((w) => w.level === level);
  const lines: string[] = [];

  for (const c of ctx) {
    lines.push(
      `<line x1="${px(c.a[0]).toFixed(2)}" y1="${py(c.a[1]).toFixed(2)}" x2="${px(c.b[0]).toFixed(2)}" y2="${py(c.b[1]).toFixed(2)}" class="ctx"/>`,
    );
  }
  /*
   * A dark casing under every exterior wall, then its color on top.
   *
   * Without it the pale finishes disappear: the pale stucco is #f2f0eb on a
   * white sheet, which was 41 of the 64 walls rendered
   * invisible on the one drawing the contractor navigates by.
   */
  for (const w of walls) {
    const x1 = px(w.a[0]).toFixed(2);
    const y1 = py(w.a[1]).toFixed(2);
    const x2 = px(w.b[0]).toFixed(2);
    const y2 = py(w.b[1]).toFixed(2);
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="excase"/>`);
    if (w.finish) {
      lines.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ex" stroke="${w.swatch}"/>`,
      );
    } else {
      lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ex un"/>`);
    }
  }

  /*
   * Markers pushed off the wall along its outward normal, then relaxed apart.
   *
   * Short walls cluster at the corners and jogs, and overlapping discs hide
   * each other's numbers. A few rounds of repulsion separate them; the leader
   * line back to the wall is what keeps the association readable once a marker
   * has moved.
   */
  const R = 3.4;
  const marks = walls.map((w) => ({
    w,
    ax: (w.a[0] + w.b[0]) / 2,
    ay: (w.a[1] + w.b[1]) / 2,
    x: (w.a[0] + w.b[0]) / 2 + w.n[0] * 6.4,
    y: (w.a[1] + w.b[1]) / 2 + w.n[1] * 6.4,
  }));
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < marks.length; i++) {
      for (let j = i + 1; j < marks.length; j++) {
        const p = marks[i]!;
        const q = marks[j]!;
        let dx = q.x - p.x;
        let dy = q.y - p.y;
        let dist = Math.hypot(dx, dy);
        if (dist > R * 2.15) continue;
        if (dist < 1e-6) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const push = (R * 2.15 - dist) / 2;
        dx /= dist;
        dy /= dist;
        p.x -= dx * push;
        p.y -= dy * push;
        q.x += dx * push;
        q.y += dy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (const m of marks) {
    lines.push(
      `<line x1="${px(m.ax).toFixed(2)}" y1="${py(m.ay).toFixed(2)}" x2="${px(m.x).toFixed(2)}" y2="${py(m.y).toFixed(2)}" class="lead"/>`,
    );
  }
  for (const m of marks) {
    const num = m.w.tag.slice(2);
    lines.push(
      `<g class="tag${m.w.finish ? "" : " untag"}"><circle cx="${px(m.x).toFixed(2)}" cy="${py(m.y).toFixed(2)}" r="${R}"/>` +
        `<text x="${px(m.x).toFixed(2)}" y="${(py(m.y) + 1.25).toFixed(2)}">${num}</text></g>`,
    );
  }
  return `<svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="Plan key, ${level}">${lines.join("")}</svg>`;
}

/**
 * One small plan per material per level, with that material picked out and
 * everything else dropped back.
 *
 * The numbered key answers "where is W-37"; this answers "where does the
 * stucco go", which is the question a trade actually opens the drawing with.
 */
function materialMap(finishId: string | null, level: string, swatch: string): string {
  const ctx = d.context.filter((c) => c.level === level);
  const walls = d.walls.filter((w) => w.level === level);
  const L: string[] = [];
  for (const c of ctx) {
    L.push(
      `<line x1="${px(c.a[0]).toFixed(1)}" y1="${py(c.a[1]).toFixed(1)}" x2="${px(c.b[0]).toFixed(1)}" y2="${py(c.b[1]).toFixed(1)}" class="mctx"/>`,
    );
  }
  // Every other exterior wall, so the outline of the building still reads.
  for (const w of walls) {
    if (w.finish === finishId) continue;
    L.push(
      `<line x1="${px(w.a[0]).toFixed(1)}" y1="${py(w.a[1]).toFixed(1)}" x2="${px(w.b[0]).toFixed(1)}" y2="${py(w.b[1]).toFixed(1)}" class="mother"/>`,
    );
  }
  for (const w of walls) {
    if (w.finish !== finishId) continue;
    const x1 = px(w.a[0]).toFixed(1);
    const y1 = py(w.a[1]).toFixed(1);
    const x2 = px(w.b[0]).toFixed(1);
    const y2 = py(w.b[1]).toFixed(1);
    L.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="mcase"/>`);
    L.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="mhit" stroke="${swatch}"/>`);
  }
  return `<svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="Where ${finishId} goes on ${level}">${L.join("")}</svg>`;
}

// ---- material takeoff ---------------------------------------------------
const takeoff = new Map<
  string,
  { label: string; swatch: string; family: string; n: number; sf: number }
>();
for (const w of d.walls) {
  if (!w.finish) continue;
  const e = takeoff.get(w.finish) ?? {
    label: w.finishLabel!,
    swatch: w.swatch!,
    family: w.family!,
    n: 0,
    sf: 0,
  };
  e.n++;
  e.sf += w.netSf;
  takeoff.set(w.finish, e);
}
const mats = [...takeoff.entries()].sort((a, b) => b[1].sf - a[1].sf);
const unspecified = d.walls.filter((w) => !w.finish);
const totalNet = d.walls.reduce((s, w) => s + w.netSf, 0);
const totalOpen = d.walls.reduce((s, w) => s + w.openSf, 0);

const ELEV: Record<string, string> = {
  N: "North elevation",
  NE: "North-east",
  E: "East elevation",
  SE: "South-east",
  S: "South elevation",
  SW: "South-west",
  W: "West elevation",
  NW: "North-west",
};
const order = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const groups = order
  .map((f) => ({ facing: f, walls: d.walls.filter((w) => w.facing === f) }))
  .filter((g) => g.walls.length > 0);

const rowsFor = (walls: Wall[]): string =>
  walls
    .map((w) => {
      const sw = w.swatch
        ? `<span class="sw" style="background:${w.swatch}"></span>`
        : `<span class="sw none"></span>`;
      const mat = w.finish
        ? `${sw}<span>${esc(w.finishLabel!)}</span>`
        : `${sw}<span class="flag">Not specified</span>`;
      const ht =
        w.minH === w.maxH ? n1(w.minH) : `${n1(w.minH)}&ndash;${n1(w.maxH)}`;
      return `<tr${w.finish ? "" : ' class="unrow"'}>
<td class="tag-c">${w.tag}</td>
<td>${w.level}</td>
<td class="num">${n1(w.lengthFt)}</td>
<td class="num">${ht}</td>
<td class="num">${n1(w.grossSf)}</td>
<td class="num">${w.openSf > 0 ? n1(w.openSf) : "&mdash;"}</td>
<td class="num strong">${n1(w.netSf)}</td>
<td class="mat">${mat}</td>
</tr>`;
    })
    .join("\n");


const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dimple Dell Residence — Exterior Finish Schedule</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Source+Sans+3:wght@400;600&display=swap">
<style>
  :root{
    --paper:#fbfbfa; --card:#ffffff; --ink:#16181b; --ink-2:#3c4248;
    --muted:#666d74; --rule:#dcdfe3; --rule-2:#eceef0;
    --accent:#2f4858; --flag:#9a4f2a; --flag-bg:#f6ece6;
    --shadow:0 1px 2px rgba(22,24,27,.05);
    --plan-ctx:#c6cbd0;
    --mono:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
    --sans:"Source Sans 3",system-ui,-apple-system,sans-serif;
    --display:"Archivo","Source Sans 3",system-ui,sans-serif;
  }
  :root:not([data-theme="light"]){ @media (prefers-color-scheme: dark){
    --paper:#15171a; --card:#1b1e22; --ink:#e8eaec; --ink-2:#bcc2c8;
    --muted:#8d959c; --rule:#2c3137; --rule-2:#23272c;
    --accent:#8fb3c7; --flag:#d98a5e; --flag-bg:#2a1f18;
    --shadow:0 1px 2px rgba(0,0,0,.4);
    --plan-ctx:#3b4249;
  }}
  :root[data-theme="dark"]{
    --paper:#15171a; --card:#1b1e22; --ink:#e8eaec; --ink-2:#bcc2c8;
    --muted:#8d959c; --rule:#2c3137; --rule-2:#23272c;
    --accent:#8fb3c7; --flag:#d98a5e; --flag-bg:#2a1f18;
    --shadow:0 1px 2px rgba(0,0,0,.4);
    --plan-ctx:#3b4249;
  }

  *{box-sizing:border-box}
  body{background:var(--paper);color:var(--ink);font-family:var(--sans);
    font-size:15px;line-height:1.55;-webkit-font-smoothing:antialiased}
  .sheet{max-width:1080px;margin:0 auto;padding:40px 28px 72px}
  h1,h2,h3{font-family:var(--display);text-wrap:balance;margin:0}
  .eyebrow{font-family:var(--mono);font-size:11px;letter-spacing:.14em;
    text-transform:uppercase;color:var(--muted)}

  /* Title block — the convention this document borrows from a drawing sheet. */
  .titleblock{border:1px solid var(--rule);background:var(--card);
    box-shadow:var(--shadow);margin-bottom:34px}
  .tb-head{padding:20px 22px 16px;border-bottom:1px solid var(--rule)}
  .tb-head h1{font-size:27px;font-weight:700;letter-spacing:-.015em;line-height:1.15}
  .tb-head p{margin:6px 0 0;color:var(--muted);font-size:14px;max-width:62ch}
  .tb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
  .tb-cell{padding:12px 22px;border-right:1px solid var(--rule-2);
    border-top:1px solid var(--rule-2)}
  .tb-cell:last-child{border-right:none}
  .tb-cell dt{font-family:var(--mono);font-size:10px;letter-spacing:.12em;
    text-transform:uppercase;color:var(--muted);margin:0}
  .tb-cell dd{margin:3px 0 0;font-family:var(--mono);font-size:13px;
    font-weight:500;color:var(--ink)}

  section{margin-bottom:38px}
  .sec-head{display:flex;align-items:baseline;gap:14px;margin-bottom:14px;
    padding-bottom:8px;border-bottom:2px solid var(--ink)}
  .sec-head h2{font-size:16px;font-weight:600;letter-spacing:.01em}
  .sec-head .meta{margin-left:auto;font-family:var(--mono);font-size:12px;color:var(--muted)}
  .lede{color:var(--ink-2);max-width:66ch;margin:0 0 16px}

  /* Materials — the swatch is the point, so it gets the space. */
  .mats{display:grid;grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:12px}
  .mat-card{border:1px solid var(--rule);background:var(--card);display:flex;
    align-items:stretch;overflow:hidden}
  .mat-chip{width:58px;flex:none;border-right:1px solid var(--rule)}
  .mat-body{padding:11px 13px;min-width:0}
  .mat-body .fam{font-family:var(--mono);font-size:10px;letter-spacing:.11em;
    text-transform:uppercase;color:var(--muted)}
  .mat-body .name{font-weight:600;font-size:14.5px;margin-top:1px;
    overflow-wrap:anywhere}
  .mat-body .fig{font-family:var(--mono);font-size:12px;color:var(--ink-2);
    margin-top:5px;font-variant-numeric:tabular-nums}
  .mat-body .hex{font-family:var(--mono);font-size:11px;color:var(--muted);
    text-transform:uppercase}

  .note{margin-top:12px;border-left:3px solid var(--accent);background:var(--card);
    border-top:1px solid var(--rule);border-right:1px solid var(--rule);
    border-bottom:1px solid var(--rule);padding:11px 14px;font-size:13px;
    color:var(--ink-2);max-width:74ch}
  .note strong{color:var(--ink)}

  /* Material maps */
  .maps{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:11px}
  .map{border:1px solid var(--rule);background:var(--card);padding:9px 9px 7px}
  .map svg{width:100%;height:auto;display:block}
  .map .mctx{stroke:var(--rule-2);stroke-width:.5}
  .map .mother{stroke:var(--rule);stroke-width:1.5;stroke-linecap:round}
  .map .mcase{stroke:var(--ink);stroke-width:3.6;stroke-linecap:round}
  .map .mhit{stroke-width:2.3;stroke-linecap:round}
  .map .mlab{display:flex;align-items:center;gap:6px;margin-top:6px}
  .map .chip{width:11px;height:11px;flex:none;border:1px solid rgba(128,128,128,.45)}
  .map .none-chip{background:repeating-linear-gradient(45deg,transparent,transparent 2px,
    var(--flag) 2px,var(--flag) 3px);border-color:var(--flag)}
  .map .mname{font-size:11.5px;font-weight:600;line-height:1.2;overflow-wrap:anywhere}
  .map .mfig{font-family:var(--mono);font-size:9.5px;color:var(--muted);
    letter-spacing:.06em;text-transform:uppercase;margin-top:3px}

  /* Design intent views */
  .views{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .view{border:1px solid var(--rule);background:var(--card);overflow:hidden}
  .view img{width:100%;height:auto;display:block;border-bottom:1px solid var(--rule)}
  .view .cap{padding:10px 13px}
  .view .cap h3{font-size:13px;font-weight:600;margin-bottom:2px}
  .view .cap .which{font-family:var(--mono);font-size:10px;letter-spacing:.11em;
    text-transform:uppercase;color:var(--muted)}
  .view .cap p{margin:6px 0 0;font-size:12.5px;color:var(--ink-2);line-height:1.45}

  /* Plan keys */
  .keys{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px}
  .key{border:1px solid var(--rule);background:var(--card);padding:14px}
  .key h3{font-size:13px;font-weight:600;margin-bottom:2px}
  .key .sub{font-family:var(--mono);font-size:11px;color:var(--muted);margin-bottom:8px}
  .key svg{width:100%;height:auto;display:block;overflow:visible}
  .key .ctx{stroke:var(--plan-ctx);stroke-width:.55}
  .key .excase{stroke:var(--ink);stroke-width:3.5;stroke-linecap:round}
  .key .ex{stroke-width:2.1;stroke-linecap:round}
  .key .ex.un{stroke:var(--flag);stroke-width:2.1;stroke-dasharray:2.4 1.8}
  .key .lead{stroke:var(--muted);stroke-width:.35}
  .key .tag circle{fill:var(--card);stroke:var(--ink);stroke-width:.4}
  .key .tag text{font-family:var(--mono);font-size:3.3px;font-weight:600;
    fill:var(--ink);text-anchor:middle}
  .key .untag circle{fill:var(--flag-bg);stroke:var(--flag)}
  .key .untag text{fill:var(--flag)}
  .compass{display:flex;align-items:center;gap:7px;font-family:var(--mono);
    font-size:11px;color:var(--muted);margin-top:10px}
  .compass svg{width:17px;height:17px;flex:none}

  /* Schedule */
  .tablewrap{overflow-x:auto;border:1px solid var(--rule);background:var(--card)}
  table{border-collapse:collapse;width:100%;font-size:13.5px;min-width:660px}
  caption{text-align:left;font-family:var(--display);font-weight:600;font-size:14px;
    padding:11px 14px 9px;border-bottom:1px solid var(--rule);
    background:var(--card);position:sticky;left:0}
  caption .c-meta{font-family:var(--mono);font-weight:400;font-size:11.5px;
    color:var(--muted);margin-left:9px}
  th{font-family:var(--mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;
    color:var(--muted);font-weight:500;text-align:left;padding:8px 10px;
    border-bottom:1px solid var(--rule);white-space:nowrap}
  td{padding:7px 10px;border-bottom:1px solid var(--rule-2);vertical-align:middle}
  tbody tr:last-child td{border-bottom:none}
  .num,th.num{text-align:right;font-family:var(--mono);
    font-variant-numeric:tabular-nums;white-space:nowrap}
  .strong{font-weight:600;color:var(--ink)}
  .tag-c{font-family:var(--mono);font-weight:600;font-size:13px;white-space:nowrap}
  .mat{white-space:nowrap}
  .mat span:last-child{vertical-align:middle}
  .sw{display:inline-block;width:13px;height:13px;margin-right:8px;
    border:1px solid rgba(128,128,128,.45);vertical-align:middle}
  .sw.none{background:repeating-linear-gradient(45deg,transparent,transparent 2px,
    var(--flag) 2px,var(--flag) 3px);border-color:var(--flag)}
  .flag{color:var(--flag);font-weight:600}
  .unrow{background:var(--flag-bg)}

  .callout{border:1px solid var(--flag);background:var(--flag-bg);padding:16px 18px}
  .callout h3{font-size:14px;font-weight:600;color:var(--flag);margin-bottom:6px}
  .callout p{margin:0 0 8px;max-width:66ch;color:var(--ink-2)}
  .callout .taglist{font-family:var(--mono);font-size:12.5px;color:var(--ink)}

  .totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));
    gap:1px;background:var(--rule);border:1px solid var(--rule)}
  .tot{background:var(--card);padding:14px 16px}
  .tot dt{font-family:var(--mono);font-size:10px;letter-spacing:.11em;
    text-transform:uppercase;color:var(--muted);margin:0}
  .tot dd{margin:4px 0 0;font-family:var(--mono);font-size:21px;font-weight:600;
    font-variant-numeric:tabular-nums;letter-spacing:-.01em}
  .tot dd .u{font-size:12px;font-weight:400;color:var(--muted);margin-left:3px}

  footer{border-top:1px solid var(--rule);padding-top:16px;color:var(--muted);
    font-size:12.5px;max-width:72ch}
  footer p{margin:0 0 7px}
  code{font-family:var(--mono);font-size:.92em;color:var(--ink-2)}

  @page{ size:letter; margin:13mm 12mm 15mm; }
  @media print{
    /* Swatches ARE the content here, so backgrounds must survive the print. */
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{background:#fff;font-size:10.5px}
    .sheet{max-width:none;padding:0}
    h1{font-size:22px}
    .titleblock,.callout,.totals,.mat-card,.key{break-inside:avoid}
    .tablewrap{overflow:visible;break-inside:auto}
    table{min-width:0;font-size:10px}
    thead{display:table-header-group}
    tr{break-inside:avoid}
    caption{break-after:avoid}
    .sec-head{break-after:avoid}
    section{margin-bottom:20px}
    /* The keys are what the contractor navigates by; give them the width. */
    .keys{grid-template-columns:1fr;gap:14px}
    .views{break-inside:avoid;break-after:page}\n    .key{break-inside:avoid;break-after:page}
    .key:last-child{break-after:auto}
    #schedule{break-before:page}
    footer{break-inside:avoid}
  }
  @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>

</head>
<body>
<div class="sheet">

  <div class="titleblock">
    <div class="tb-head">
      <div class="eyebrow">Exterior finish schedule</div>
      <h1>Dimple Dell Residence</h1>
      <p>Exterior wall materials and areas, by elevation. Areas are measured from the
         architect&rsquo;s dimensioned model, net of window and door openings.</p>
    </div>
    <dl class="tb-grid">
      <div class="tb-cell"><dt>Scheme</dt><dd>${esc(d.scheme)}</dd></div>
      <div class="tb-cell"><dt>Issued</dt><dd>${today}</dd></div>
      <div class="tb-cell"><dt>Exterior walls</dt><dd>${d.walls.length}</dd></div>
      <div class="tb-cell"><dt>Net wall area</dt><dd>${n1(totalNet)} sf</dd></div>
      <div class="tb-cell"><dt>Roof</dt><dd>${esc(d.roofLabel ?? "Light zinc (default)")}</dd></div>
    </dl>
  </div>

  <section>
    <div class="sec-head"><h2>Materials</h2>
      <span class="meta">${mats.length} finishes${unspecified.length ? ` &middot; ${unspecified.length} walls unspecified` : ""}</span></div>
    <p class="lede">Colors shown are the specified appearance, not a paint-system match &mdash;
       confirm against physical samples before ordering.</p>
    <div class="mats">
      ${mats
        .map(
          ([, m]) => `<div class="mat-card">
        <div class="mat-chip" style="background:${m.swatch}"></div>
        <div class="mat-body">
          <div class="fam">${esc(m.family)}</div>
          <div class="name">${esc(m.label)}</div>
          <div class="fig">${n1(m.sf)} sf &middot; ${m.n} wall${m.n === 1 ? "" : "s"}</div>
          <div class="hex">${m.swatch}</div>
        </div></div>`,
        )
        .join("\n      ")}
      ${
        d.roofSwatch
          ? `<div class="mat-card">
        <div class="mat-chip" style="background:${d.roofSwatch}"></div>
        <div class="mat-body">
          <div class="fam">Roofing</div>
          <div class="name">${esc(d.roofLabel!)}</div>
          <div class="fig">Roof planes</div>
          <div class="hex">${d.roofSwatch}</div>
        </div></div>`
          : ""
      }
    </div>
    <div class="note">
      <strong>Two of these share a color on purpose.</strong> Real oiled teak is used only at
      the front &mdash; the entry door surround and the garage mass. Everywhere else the same
      look is delivered in composite, specified to match the teak in color and grain. They are
      priced and ordered separately; see the maps on the next pages for exactly which walls are
      which.
    </div>
  </section>

  <section>
    <div class="sec-head"><h2>Design intent</h2>
      <span class="meta">Rendered from the model &middot; not a photograph</span></div>
    <p class="lede">These show how the materials are meant to sit together. If a product has to be
       substituted, match the <strong>value</strong> (how light or dark) and the
       <strong>direction of the board</strong> first &mdash; those carry the composition. Exact
       color is the easier thing to correct later.</p>
    <div class="views">
      <div class="view">
        <img src="${IMG_FRONT}" alt="Front of the house, seen from the south">
        <div class="cap">
          <div class="which">Front &middot; south</div>
          <h3>Driveway and garage side</h3>
          <p>Patinated steel plate on the stair tower at right, charcoal fiber cement lap siding
             to its left, pale limestone and off-white stucco across the center, oiled teak boards on the garage at the far left. Site retaining walls in cast-in-place concrete.</p>
        </div>
      </div>
      <div class="view">
        <img src="${IMG_BACK}" alt="Back of the house, seen from the north">
        <div class="cap">
          <div class="which">Back &middot; north</div>
          <h3>Deck side</h3>
          <p>The warm vertical boards on the center volume are <strong>composite wood
             cladding</strong> (W-02 and W-08) &mdash; flatter and more uniform board to board
             than the real teak on the front, Here it is specified to match the teak
             exactly, so the change of substrate should not read from the yard. Charcoal fiber
             cement at left, off-white stucco either side.</p>
        </div>
      </div>
    </div>
  </section>

  <section id="maps">
    <div class="sec-head"><h2>Where each material goes</h2>
      <span class="meta">By material and floor</span></div>
    <p class="lede">One plan per material per floor. The highlighted walls are that material;
       the rest of the building is shown faintly for orientation. Areas are net of openings.</p>
    <div class="maps">
      ${mats
        .flatMap(([id, m]) =>
          ["L1", "L2"].map((lvl) => {
            const on = d.walls.filter((w) => w.finish === id && w.level === lvl);
            if (on.length === 0) return "";
            const sfOn = on.reduce((t, w) => t + w.netSf, 0);
            return `<div class="map">
        ${materialMap(id, lvl, m.swatch)}
        <div class="mlab"><span class="chip" style="background:${m.swatch}"></span>
          <span class="mname">${esc(m.label)}</span></div>
        <div class="mfig">${lvl === "L1" ? "First floor" : "Second floor"} &middot; ${on.length} wall${on.length === 1 ? "" : "s"} &middot; ${n1(sfOn)} sf</div>
      </div>`;
          }),
        )
        .filter(Boolean)
        .join("\n      ")}
      ${["L1", "L2"]
        .map((lvl) => {
          const on = d.walls.filter((w) => !w.finish && w.level === lvl);
          if (on.length === 0) return "";
          const sfOn = on.reduce((t, w) => t + w.netSf, 0);
          return `<div class="map">
        ${materialMap(null, lvl, "var(--flag)")}
        <div class="mlab"><span class="chip none-chip"></span>
          <span class="mname flag">Not specified</span></div>
        <div class="mfig">${lvl === "L1" ? "First floor" : "Second floor"} &middot; ${on.length} wall${on.length === 1 ? "" : "s"} &middot; ${n1(sfOn)} sf</div>
      </div>`;
        })
        .filter(Boolean)
        .join("\n      ")}
    </div>
  </section>

  <section>
    <div class="sec-head"><h2>Plan keys</h2><span class="meta">Wall tags, by level</span></div>
    <p class="lede">Each numbered marker is a wall tag from the schedule below &mdash; marker
       <strong>12</strong> is <strong>W-12</strong>. Thin gray lines are interior walls, shown
       for orientation only. Dashed walls in ${'<span style="color:var(--flag)">orange</span>'}
       have no material specified.</p>
    <div class="keys">
      <div class="key">
        <h3>First floor</h3>
        <div class="sub">L1 &middot; ${d.walls.filter((w) => w.level === "L1").length} exterior walls</div>
        ${planKey("L1")}
        <div class="compass">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 L13 12 L10 10 L7 12 Z" fill="currentColor"/></svg>
          North
        </div>
      </div>
      <div class="key">
        <h3>Second floor</h3>
        <div class="sub">L2 &middot; ${d.walls.filter((w) => w.level === "L2").length} exterior walls</div>
        ${planKey("L2")}
        <div class="compass">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 L13 12 L10 10 L7 12 Z" fill="currentColor"/></svg>
          North
        </div>
      </div>
    </div>
  </section>

  <section id="schedule">
    <div class="sec-head"><h2>Wall schedule</h2>
      <span class="meta">${d.walls.length} walls &middot; ${groups.length} elevations</span></div>
    ${groups
      .map(
        (g) => `<div class="tablewrap" style="margin-bottom:14px">
      <table>
        <caption>${ELEV[g.facing]}
          <span class="c-meta">${g.walls.length} wall${g.walls.length === 1 ? "" : "s"}
          &middot; ${n1(g.walls.reduce((s, w) => s + w.netSf, 0))} sf net
          &middot; ${g.walls[0]!.tag}&ndash;${g.walls[g.walls.length - 1]!.tag}</span>
        </caption>
        <thead><tr>
          <th>Tag</th><th>Floor</th><th class="num">Length</th><th class="num">Height</th>
          <th class="num">Gross</th><th class="num">Openings</th><th class="num">Net</th>
          <th>Material</th>
        </tr></thead>
        <tbody>
${rowsFor(g.walls)}
        </tbody>
      </table>
    </div>`,
      )
      .join("\n    ")}
    <p class="lede" style="margin-top:12px;font-size:13px">
      Length and height in feet; areas in square feet. A height range means the wall head is
      raked &mdash; it follows the roof or a stair &mdash; and its area is measured under that
      line, not as a rectangle.</p>
  </section>

  ${
    unspecified.length
      ? `<section>
    <div class="sec-head"><h2>Walls needing a decision</h2>
      <span class="meta">${unspecified.length} walls &middot; ${n1(unspecified.reduce((s, w) => s + w.netSf, 0))} sf</span></div>
    <div class="callout">
      <h3>No material specified</h3>
      <p>These ${unspecified.length} walls face the weather but carry no finish in this scheme.
         They are short returns and jogs &mdash; ${n1(unspecified.reduce((s, w) => s + w.netSf, 0))} sf,
         about ${Math.round((unspecified.reduce((s, w) => s + w.netSf, 0) / totalNet) * 100)}% of the
         envelope &mdash; and all sit on the first level. Several are the outer walls of the ADU,
         which the drawings label as interior partitions even though they are on the outside of
         the building.</p>
      <p>They are listed in the schedule above with an orange row. Please price them against a
         named material rather than assuming.</p>
      <div class="taglist">${unspecified.map((w) => w.tag).join(" &nbsp;&middot;&nbsp; ")}</div>
    </div>
  </section>`
      : ""
  }

  <section>
    <div class="sec-head"><h2>Takeoff</h2><span class="meta">Net of openings</span></div>
    <dl class="totals">
      <div class="tot"><dt>Gross wall area</dt><dd>${n1(totalNet + totalOpen)}<span class="u">sf</span></dd></div>
      <div class="tot"><dt>Openings deducted</dt><dd>${n1(totalOpen)}<span class="u">sf</span></dd></div>
      <div class="tot"><dt>Net to finish</dt><dd>${n1(totalNet)}<span class="u">sf</span></dd></div>
      <div class="tot"><dt>Unspecified</dt><dd>${n1(unspecified.reduce((s, w) => s + w.netSf, 0))}<span class="u">sf</span></dd></div>
    </dl>
  </section>

  <footer>
    <p><strong>How these numbers were produced.</strong> Every wall, length and opening is taken
       from the architect&rsquo;s dimensioned drawing set as extracted into the 3D model, not
       re-measured by hand. A wall counts as exterior when it has a face on the weather, which is
       tested geometrically rather than read from the drawing&rsquo;s wall-type labels &mdash; that
       is how the ADU walls above were caught.</p>
    <p><strong>Openings.</strong> Deductions are the punched size of each window and door. Two
       openings in the model (type <code>W-18x34</code>) match no row in the A501 schedule and are
       not deducted anywhere.</p>
    <p><strong>Not covered here.</strong> Soffits, fascia, guardrails, glazing and site retaining
       walls outside the building line. Roof covering is named in the title block but not
       quantified.</p>
    <p>Scheme <code>${esc(d.scheme)}</code>, exported from the Dimple Dell viewer
       (<code>${esc(d.sourceFile)}</code>). Re-issue this schedule if the scheme changes.</p>
  </footer>
</div>
`;

  return html + "\n</body>\n</html>\n";
}
