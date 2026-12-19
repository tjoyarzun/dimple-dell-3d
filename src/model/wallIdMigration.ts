/**
 * Legacy wall ids, mapped to the ids that replaced them. GENERATED ONCE.
 *
 * Wall ids used to be array indices (`W-L1-003`), which carry no geometry, so
 * a saved scheme made before the change cannot be re-resolved by measurement
 * the way a newer one can. This map is the only record of which wall each old
 * id meant, captured by `tools/12-idmap.ts` from the last model that still
 * had them.
 *
 * ⚠️ Do not regenerate this file. Run against a model that already carries the
 * new ids it would map every id to itself and the mapping would be lost. The
 * tool refuses to overwrite it for that reason.
 *
 * Consumed by `fromWire` in src/state/scheme.ts.
 */

/** Old index-based id -> the placed id for the same wall. */
export const LEGACY_WALL_IDS: Readonly<Record<string, string>> = {
  "W-L1-003": "W-L1-514x297-070",
  "W-L1-004": "W-L1-522x280-070",
  "W-L1-005": "W-L1-522x287-070",
  "W-L1-006": "W-L1-518x298-070",
  "W-L1-007": "W-L1-523x296-070",
  "W-L1-008": "W-L1-534x284-070",
  "W-L1-009": "W-L1-531x290-070",
  "W-L1-010": "W-L1-528x298-070",
  "W-L1-011": "W-L1-536x291-070",
  "W-L1-012": "W-L1-539x285-070",
  "W-L1-013": "W-L1-539x299-070",
  "W-L1-014": "W-L1-536x309-070",
  "W-L1-015": "W-L1-540x302-070",
  "W-L1-016": "W-L1-563x310-070",
  "W-L1-017": "W-L1-562x315-070",
  "W-L1-018": "W-L1-569x308-070",
  "W-L1-020": "W-L1-529x278-160",
  "W-L1-021": "W-L1-539x282-160",
  "W-L1-022": "W-L1-539x283-160",
  "W-L1-024": "W-L1-552x291-160",
  "W-L1-025": "W-L1-522x284-160",
  "W-L1-026": "W-L1-533x288-160",
  "W-L1-027": "W-L1-538x293-160",
  "W-L1-029": "W-L1-523x290-160",
  "W-L1-030": "W-L1-528x291-160",
  "W-L1-031": "W-L1-525x294-160",
  "W-L1-032": "W-L1-563x309-160",
  "W-L1-033": "W-L1-565x312-160",
  "W-L1-034": "W-L1-529x305-160",
  "W-L1-035": "W-L1-555x317-160",
  "W-L1-036": "W-L1-542x314-160",
  "W-L1-037": "W-L1-553x274-080-a",
  "W-L1-038": "W-L1-551x288-080",
  "W-L1-039": "W-L1-553x274-080-b",
  "W-L1-040": "W-L1-558x281-080",
  "W-L1-041": "W-L1-563x263-080",
  "W-L1-042": "W-L1-563x264-080",
  "W-L1-043": "W-L1-561x291-080",
  "W-L1-044": "W-L1-559x300-080",
  "W-L1-045": "W-L1-570x265-080",
  "W-L1-046": "W-L1-570x286-080",
  "W-L1-047": "W-L1-574x266-080",
  "W-L1-048": "W-L1-571x295-080",
  "W-L1-049": "W-L1-575x272-080",
  "W-L1-050": "W-L1-574x278-080",
  "W-L1-051": "W-L1-573x285-080",
  "W-L1-052": "W-L1-574x282-080",
  "W-L1-053": "W-L1-582x266-080",
  "W-L1-054": "W-L1-580x278-080",
  "W-L1-055": "W-L1-570x259-170",
  "W-L1-056": "W-L1-579x261-170",
  "W-L1-057": "W-L1-569x263-170-a",
  "W-L1-058": "W-L1-569x263-170-b",
  "W-L1-059": "W-L1-558x264-170",
  "W-L1-060": "W-L1-575x267-170",
  "W-L1-061": "W-L1-562x265-170",
  "W-L1-062": "W-L1-573x267-170",
  "W-L1-063": "W-L1-556x276-170",
  "W-L1-064": "W-L1-562x286-170",
  "W-L1-065": "W-L1-562x287-170-a",
  "W-L1-066": "W-L1-562x287-170-b",
  "W-L1-067": "W-L1-547x286-170",
  "W-L1-068": "W-L1-566x295-170",
  "W-L1-069": "W-L1-575x267-158",
  "W-L1-070": "W-L1-575x276-061",
  "W-L1-071": "W-L1-551x286-091",
  "W-L1-072": "W-L1-572x289-067",
  "W-L1-073": "W-L1-549x316-070",
  "W-L1-074": "W-L1-555x264-134",
  "W-L1-075": "W-L1-563x262-125",
  "W-L1-076": "W-L1-563x265-125",
  "W-L1-077": "W-L1-543x284-070",
  "W-L2-001": "W-L2-517x282-070",
  "W-L2-002": "W-L2-517x289-070",
  "W-L2-003": "W-L2-523x278-070",
  "W-L2-004": "W-L2-522x287-070",
  "W-L2-005": "W-L2-521x291-070",
  "W-L2-006": "W-L2-523x296-070",
  "W-L2-007": "W-L2-532x281-070",
  "W-L2-008": "W-L2-529x296-070",
  "W-L2-009": "W-L2-534x284-070",
  "W-L2-010": "W-L2-536x290-070",
  "W-L2-011": "W-L2-540x285-070",
  "W-L2-012": "W-L2-539x299-070",
  "W-L2-013": "W-L2-536x309-070",
  "W-L2-014": "W-L2-540x301-070",
  "W-L2-015": "W-L2-564x308-070",
  "W-L2-016": "W-L2-562x315-070",
  "W-L2-017": "W-L2-569x308-070",
  "W-L2-018": "W-L2-529x278-160",
  "W-L2-019": "W-L2-518x274-160",
  "W-L2-020": "W-L2-539x283-160",
  "W-L2-021": "W-L2-514x277-160",
  "W-L2-022": "W-L2-529x286-160",
  "W-L2-023": "W-L2-539x290-160",
  "W-L2-024": "W-L2-556x296-160",
  "W-L2-025": "W-L2-565x300-160",
  "W-L2-026": "W-L2-528x290-160",
  "W-L2-027": "W-L2-517x286-160",
  "W-L2-028": "W-L2-564x304-160",
  "W-L2-029": "W-L2-523x290-160",
  "W-L2-030": "W-L2-565x312-160",
  "W-L2-031": "W-L2-529x305-160",
  "W-L2-032": "W-L2-554x317-160",
  "W-L2-033": "W-L2-543x286-080",
  "W-L2-034": "W-L2-550x261-080",
  "W-L2-035": "W-L2-553x273-080",
  "W-L2-036": "W-L2-550x285-080",
  "W-L2-037": "W-L2-554x290-080",
  "W-L2-038": "W-L2-563x263-080",
  "W-L2-039": "W-L2-560x292-080",
  "W-L2-040": "W-L2-559x296-080",
  "W-L2-041": "W-L2-560x296-080",
  "W-L2-042": "W-L2-574x265-080",
  "W-L2-043": "W-L2-571x295-080",
  "W-L2-044": "W-L2-575x278-080",
  "W-L2-047": "W-L2-569x263-170",
  "W-L2-048": "W-L2-547x261-170",
  "W-L2-049": "W-L2-558x264-170",
  "W-L2-050": "W-L2-570x266-170",
  "W-L2-051": "W-L2-564x287-170",
  "W-L2-052": "W-L2-549x286-170",
  "W-L2-053": "W-L2-561x295-170",
  "W-L2-054": "W-L2-550x258-010",
  "W-L2-055": "W-L2-556x258-010",
  "W-L2-056": "W-L2-542x314-160",
  "W-L2-057": "W-L2-525x290-062",
  "W-L2-058": "W-L2-549x316-070",
  "W-L2-059": "W-L2-535x281-085",
  "W-L2-060": "W-L2-559x297-160",
  "W-L2-061": "W-L2-560x294-170",
};

/**
 * Walls that moved level or were joined, which measurement (2 ft, same level)
 * cannot follow. Hand-written, unlike the map above.
 *
 * 2026-10-11: the retaining walls along the east site stairs and the D101A
 * landing stood on L2 as 3 ft stubs above nothing. They now stand on L1 and
 * rake with the stair beside them, at the same place in plan, and S2's two
 * cheek walls are one wall each instead of two pieces with a gap between.
 *
 * 2026-12-19: the main stair's west wall in the basement (with D101B) came out
 * for the Rev C stair; only its south-west corner stub stands, 3.3 ft from the
 * old midpoint, and it keeps whatever the whole wall was painted.
 */
export const MOVED_WALL_IDS: Readonly<Record<string, string>> = {
  "W-L2-517x282-070": "W-L1-517x282-070",
  "W-L2-518x274-160": "W-L1-518x274-160",
  "W-L2-514x277-160": "W-L1-514x277-160",
  "W-L2-517x286-160": "W-L1-517x286-160",
  "W-L2-517x289-070": "W-L1-516x292-070",
  "W-L1-514x297-070": "W-L1-516x292-070",
  "W-L2-521x291-070": "W-L1-519x294-070",
  "W-L1-518x298-070": "W-L1-519x294-070",
  "W-L1-534x284-070": "W-L1-535x281-070",
};
