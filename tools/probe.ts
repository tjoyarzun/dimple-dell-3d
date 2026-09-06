import { readDxf, toFeet } from './lib/dxf.ts';
for (const f of ['a002','a050']) {
  const e = readDxf(`tools/out/${f}.dxf`);
  const txt = e.filter(x => (x.type==='TEXT'||x.type==='MTEXT') && x.text);
  const hits = txt.filter(x => /\b4[0-9]{3}\b|F\.?F\.?E|FIN(ISH)?\.? ?(FLOOR|GRADE)|T\.?O\.?(W|S|C)|ELEV|SLOPE|GRADE|CONTOUR/i.test(x.text!));
  console.log(`\n=== ${f}: ${hits.length} candidate grade texts ===`);
  const seen = new Set<string>();
  for (const t of hits) {
    if (seen.has(t.text!)) continue; seen.add(t.text!);
    const p = t.at ?? t.a;
    console.log(`   ${p?`(${toFeet(p[0]).toFixed(0)},${toFeet(p[1]).toFixed(0)})`.padEnd(14):''.padEnd(14)} ${JSON.stringify(t.text).slice(0,88)}`);
  }
}
