/**
 * The two steps that need a real browser: the design-intent renders, and the
 * print to PDF.
 *
 * Both live here because they share one CDP client. Node 22 ships a global
 * `WebSocket`, so this needs no dependency — an earlier version pulled in `ws`
 * and that was the only reason the toolchain could not be committed.
 *
 *   node tools/22-schedule-render.mjs views <scheme.json>   -> tools/out/*.jpg
 *   node tools/22-schedule-render.mjs pdf <in.html> <out.pdf>
 *
 * Expects Chrome already listening on CDP_PORT; `tools/schedule.sh` starts it.
 */
import { readFileSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9333";
const APP = process.env.APP_PORT ?? "5199";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The two elevations. Front is south (driveway, garage); back is north (decks). */
const VIEWS = [
  ["front-south", [15, 19, 60], [-4, 11, -5]],
  ["back-north", [-20, 19, -66], [-4, 11, -1]],
];

async function connect(match) {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find((t) => t.type === "page" && (!match || t.url.includes(match)));
  if (!page) throw new Error(`no CDP page target${match ? ` matching ${match}` : ""}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("CDP socket failed")), { once: true });
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id;
      pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (r.result?.exceptionDetails) {
      throw new Error(JSON.stringify(r.result.exceptionDetails.exception ?? {}));
    }
    return r.result?.result?.value;
  };
  return { send, evaluate, close: () => ws.close() };
}

/** base64url of the wire form — the same shape the autosave holds. */
function autosavePayload(schemeFile) {
  const raw = JSON.parse(readFileSync(schemeFile, "utf8"));
  const wire = JSON.stringify(raw.scheme ?? raw);
  return Buffer.from(wire, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function views(schemeFile) {
  const { send, evaluate, close } = await connect(`:${APP}`);
  await send("Page.enable");
  /*
   * Loaded through the AUTOSAVE, not a share link.
   *
   * `encode` refuses a payload over the URL ceiling and this scheme carries 52
   * furniture pieces, so a share link comes back null. The autosave has no such
   * ceiling and goes through the same `decode` path the app uses on startup.
   */
  await evaluate(
    `localStorage.setItem('dimple-dell.scheme.v1', ${JSON.stringify(autosavePayload(schemeFile))})`,
  );
  await send("Page.reload");
  await wait(6000);
  const painted = await evaluate(`(() => {
    const raw = localStorage.getItem('dimple-dell.scheme.v1');
    const o = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/')));
    return Object.entries(o.fi).map(([k, v]) => k + ':' + v.length).join(' ');
  })()`);
  console.log(`   loaded: ${painted}`);

  /*
   * Hide every overlay, then sweep for anything positioned over the canvas.
   *
   * The style rule alone left the debug FPS badge in frame, so the sweep is
   * belt and braces rather than redundant.
   */
  const hid = await evaluate(`(() => {
    const s = document.createElement('style');
    s.textContent = 'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}' +
                    'canvas{visibility:visible!important}';
    document.head.appendChild(s);
    let n = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (el.tagName === 'CANVAS' || el.contains(document.querySelector('canvas'))) continue;
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'absolute') { el.style.setProperty('display','none','important'); n++; }
    }
    return n;
  })()`);
  console.log(`   hid ${hid} overlay element(s)`);

  for (const [name, from, at] of VIEWS) {
    await evaluate(`window.__dd.look(${JSON.stringify(from)}, ${JSON.stringify(at)})`);
    await wait(1600);
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(`tools/out/${name}.jpg`, Buffer.from(shot.result.data, "base64"));
    console.log(`   wrote tools/out/${name}.jpg`);
  }
  close();
}

async function pdf(inHtml, outPdf) {
  const { send, close } = await connect();
  await send("Page.enable");
  await send("Page.navigate", { url: `file://${inHtml}` });
  await wait(4000); // let the webfont land, or the page prints in a fallback
  const scheme = JSON.parse(readFileSync("tools/out/schedule.json", "utf8")).scheme;
  const r = await send("Page.printToPDF", {
    printBackground: true, // the swatches ARE the content
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: "<div></div>",
    footerTemplate:
      '<div style="width:100%;font-size:7.5pt;color:#8a8f94;padding:0 12mm;' +
      'font-family:sans-serif;display:flex;justify-content:space-between">' +
      `<span>Dimple Dell Residence &mdash; Exterior Finish Schedule &mdash; ${scheme}</span>` +
      '<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
  });
  writeFileSync(outPdf, Buffer.from(r.result.data, "base64"));
  console.log(`wrote ${outPdf}`);
  close();
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "views") await views(rest[0]);
else if (mode === "pdf") await pdf(rest[0], rest[1]);
else {
  console.error("usage: node tools/22-schedule-render.mjs views <scheme.json> | pdf <in.html> <out.pdf>");
  process.exit(2);
}
