/**
 * `tools/out/schedule.json` + the two renders -> the printable HTML page.
 *
 * Split from the PDF step so the page can be opened in a browser and read
 * without waiting on a print, and so the pure generator stays testable.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { renderScheduleHtml } from "./lib/schedule-doc.ts";
import type { Schedule } from "./lib/schedule.ts";

const OUT = "tools/out";
const d: Schedule = JSON.parse(readFileSync(`${OUT}/schedule.json`, "utf8"));

/** A missing render is survivable: the schedule is still the document. */
function dataUri(path: string): string {
  if (!existsSync(path)) {
    console.warn(`   ! ${path} missing — the design-intent view will be blank`);
    return "";
  }
  return `data:image/jpeg;base64,${readFileSync(path).toString("base64")}`;
}

const html = renderScheduleHtml(
  d,
  { front: dataUri(`${OUT}/front-south.jpg`), back: dataUri(`${OUT}/back-north.jpg`) },
  new Date().toISOString().slice(0, 10),
);
writeFileSync(`${OUT}/exterior-schedule.html`, html);
console.log(`wrote ${OUT}/exterior-schedule.html  (${(html.length / 1024).toFixed(1)} KB)`);
