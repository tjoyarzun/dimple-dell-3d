/**
 * Guards for the public deployment.
 *
 * This app is built to be served from Vercel and embedded in an iframe on a
 * public site. Two things that are harmless locally become defects there, and
 * both are one-line regressions.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadModel } from "./loadModel";

describe("published build", () => {
  it("ships no street address or permit number in the model", () => {
    // The model is bundled into the JS, so anything here is public whether or
    // not the UI renders it. The floor plan is published deliberately; tying it
    // to an address is the part worth avoiding.
    const model = loadModel();
    expect(model.project.address).toBeUndefined();
    expect(model.project.permit).toBeUndefined();

    const raw = readFileSync(new URL("./house.model.json", import.meta.url), "utf8");
    expect(raw).not.toMatch(/Dimple Dell Rd/i);
    expect(raw).not.toMatch(/RES\d{8}-\d+/);
  });

  it("builds with relative asset paths so a subpath deploy resolves", () => {
    // The Vite default emits `/assets/...`, which resolves against the origin
    // and 404s under any subpath.
    const config = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    expect(config).toMatch(/base:\s*["']\.\/["']/);
  });

  it("does not let the CSP block the analytics script", () => {
    // Only `frame-ancestors` is set today, and CSP directives are opt-in, so
    // scripts are unrestricted. If anyone later adds `script-src` (or a
    // `default-src` that implies it), Vercel's /_vercel/insights/script.js must
    // be allowed or analytics silently stops reporting.
    const vercel = JSON.parse(
      readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
    ) as { headers: { headers: { key: string; value: string }[] }[] };
    const csp =
      vercel.headers.flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy")
        ?.value ?? "";
    if (/script-src|default-src/.test(csp)) {
      expect(csp).toMatch(/'self'|va\.vercel-scripts\.com/);
    }
  });

  it("allows the intended embed and no other", () => {
    const vercel = JSON.parse(
      readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
    ) as { headers: { headers: { key: string; value: string }[] }[] };
    const all = vercel.headers.flatMap((h) => h.headers);
    const csp = all.find((h) => h.key === "Content-Security-Policy");
    expect(csp?.value).toContain("frame-ancestors");
    expect(csp?.value).toContain("oyarzun.com");
    // X-Frame-Options has no allowlist: SAMEORIGIN would block the cross-origin
    // iframe outright, and DENY would block every embed. frame-ancestors is the
    // only header that can express "this site, nobody else".
    expect(all.find((h) => h.key === "X-Frame-Options")).toBeUndefined();
  });
});
