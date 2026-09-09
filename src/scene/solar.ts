/**
 * Where the sun actually is, for a date and a time at this site.
 *
 * The app had two unlabelled sliders — azimuth 0-360 and elevation 5-85 —
 * feeding one directional light. No latitude, no date, no time, no solar
 * maths, and no readout. You could put the sun anywhere, including places it
 * never goes, which makes "is the deck shaded by six in July" a question the
 * tool looked like it answered and did not.
 *
 * This is the NOAA solar-position algorithm, which is accurate to well under a
 * tenth of a degree over any span this house will stand for. It is pure
 * arithmetic on a date, so every claim below is checkable in node against
 * values derived independently — see `solar.test.ts`, where the solstice and
 * equinox noon altitudes are the closed-form ones a person can work out by
 * hand from the latitude and the obliquity.
 *
 * ## ⚠️ The one number that is assumed rather than measured
 *
 * `NORTH_OFFSET_DEG` is the angle from the drawing's north to TRUE north, and
 * it is 0 because that is the best the evidence supports — not because it was
 * confirmed. What was actually checked, in `tools/out/a002.dxf`:
 *
 * - Both `North Arrow 2` INSERTs on A002 carry **no rotation** (no group 50)
 *   and no extrusion flip, and the block's arrow is a line from (0,0) to
 *   (0, 0.25) — straight up the block's +Y. So the DRAWN north is plan +Y,
 *   which is what `geometry/coords.ts` already assumes.
 * - `$NORTHDIRECTION` is `0.0` on every one of the ten sheets — but so are
 *   `$LATITUDE` and `$LONGITUDE`. The geolocation was never set in the Revit
 *   model, so those zeros are defaults and not assertions. This is evidence
 *   that nobody ever configured a separate true north (Revit's Project North
 *   and True North coincide until someone does), and it is NOT evidence that
 *   plan +Y points at the actual pole.
 * - A002 carries **no surveyed bearings** — 176 text entities, not one of the
 *   form `N 89°58' E`, and no degree glyph anywhere in the file. "North Line"
 *   and "Property line" turn out to be Revit line-style names in an xrecord,
 *   not annotations.
 *
 * So the drawings cannot settle project north versus true north, and rather
 * than bury that, the offset is a single named constant with the shadow
 * direction stated in degrees on screen. If the plat or a compass says the
 * building is rotated, change this one number and every shadow follows.
 *
 * ## Why the coordinates are deliberately imprecise
 *
 * One decimal place, which is a box about 11 km across — the whole of Sandy,
 * and no more than the header already says. Latitude at that precision costs
 * under 0.04° of sun altitude, and longitude costs about ten seconds of solar
 * time; both are invisible in a shadow. A four-decimal fix would pinpoint the
 * house to 11 m, which is more identifying than the address this repo
 * deliberately does not carry. `publish.test.ts` holds that line.
 */

/** Sandy, Utah, to one decimal place. See the note above on precision. */
export const SITE_LATITUDE = 40.6;
export const SITE_LONGITUDE = -111.9;

/**
 * Degrees from the drawing's north to true north, positive clockwise.
 *
 * Assumed, not measured. See the warning above before trusting a shadow
 * direction to better than a few degrees.
 */
export const NORTH_OFFSET_DEG = 0;

/**
 * Has the offset above been established against the ground?
 *
 * Separate from the value, because a MEASURED zero and an ASSUMED zero are
 * different claims and only the UI can tell the difference. Flip this the day
 * the plat, a survey or a compass settles it — the compass overlay's caption
 * reads from it, so the screen stops hedging on its own.
 */
export const NORTH_IS_MEASURED = false;

/**
 * The year the solar model runs in.
 *
 * Fixed, not `new Date().getFullYear()`. The DATE decides the sun's position;
 * the year barely does — declination on a given calendar day varies by under
 * half a degree across a leap cycle, well below the assumed north offset. A
 * fixed year keeps every screenshot and every test reproducible, which a
 * clock-dependent default would not.
 */
export const SOLAR_YEAR = 2026;

/** Mountain Standard Time, hours from UTC. Daylight time is handled below. */
const SITE_STANDARD_OFFSET_H = -7;

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

/** A wall-clock moment at the site, as a person would read it off a clock. */
export interface LocalTime {
  year: number;
  /** 1-12, as written, not JavaScript's 0-11. */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/**
 * Is US daylight saving in force at this local moment?
 *
 * Second Sunday in March to the first Sunday in November, the rule since 2007.
 * Worth getting right rather than ignoring: an hour of error is 15° of sun
 * azimuth, which is the difference between a window in shade and one in full
 * sun — and July, when someone asks about the deck, is inside it.
 *
 * The transition hours themselves are handled the way the clock does: DST
 * starts at 02:00 standard (so 02:00-02:59 on that date does not exist and is
 * treated as standard) and ends at 02:00 daylight.
 */
export function isDaylightSaving(t: LocalTime): boolean {
  if (t.month < 3 || t.month > 11) return false;
  if (t.month > 3 && t.month < 11) return true;

  // Day-of-week for the 1st of the month, via Zeller-style JS Date in UTC.
  const firstDow = new Date(Date.UTC(t.year, t.month - 1, 1)).getUTCDay();
  if (t.month === 3) {
    // Second Sunday: the first Sunday is 1 + ((7 - firstDow) % 7).
    const secondSunday = 1 + ((7 - firstDow) % 7) + 7;
    if (t.day > secondSunday) return true;
    if (t.day < secondSunday) return false;
    return t.hour >= 2;
  }
  const firstSunday = 1 + ((7 - firstDow) % 7);
  if (t.day < firstSunday) return true;
  if (t.day > firstSunday) return false;
  return t.hour < 2;
}

/** The site's offset from UTC at this local moment, in hours. */
export function siteUtcOffsetHours(t: LocalTime): number {
  return SITE_STANDARD_OFFSET_H + (isDaylightSaving(t) ? 1 : 0);
}

/**
 * Julian day, including the fraction, from a UTC calendar moment.
 *
 * Meeus chapter 7. Written out rather than taken from `Date.getTime()` so the
 * whole chain from a date to a shadow is arithmetic that can be checked.
 */
export function julianDay(year: number, month: number, dayWithFraction: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return (
    Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + dayWithFraction + b - 1524.5
  );
}

export interface SunPosition {
  /**
   * Compass bearing of the sun in degrees, clockwise from TRUE north:
   * 0 north, 90 east, 180 south, 270 west.
   */
  azimuthDeg: number;
  /**
   * Height above the horizon in degrees. Negative when the sun is down.
   *
   * GEOMETRIC, with no correction for atmospheric refraction. Refraction only
   * matters within a few degrees of the horizon, where a shadow is a hundred
   * feet long and means nothing anyway — and leaving it out is what lets the
   * solstice-noon test be an exact closed-form value rather than an
   * approximation compared against itself.
   */
  altitudeDeg: number;
  /** Minutes the sun runs ahead of the clock, for the readout. */
  equationOfTimeMin: number;
  /** The sun's declination, which is what makes a season. */
  declinationDeg: number;
}

/**
 * The sun's position at a local wall-clock moment at this site.
 *
 * `latDeg`/`lonDeg` default to the site. They are parameters so the tests can
 * check latitudes whose answers are published.
 */
export function sunPosition(
  t: LocalTime,
  latDeg: number = SITE_LATITUDE,
  lonDeg: number = SITE_LONGITUDE,
): SunPosition {
  const offset = siteUtcOffsetHours(t);
  // Local clock -> UTC. The fraction may fall outside [0,1); julianDay takes a
  // fractional day directly, so no calendar rollover handling is needed.
  const utcHours = t.hour + t.minute / 60 - offset;
  const jd = julianDay(t.year, t.month, t.day + utcHours / 24);
  const century = (jd - 2451545) / 36525;

  const meanLong = (280.46646 + century * (36000.76983 + century * 0.0003032)) % 360;
  const meanAnom = 357.52911 + century * (35999.05029 - 0.0001537 * century);
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);

  const centre =
    Math.sin(rad(meanAnom)) * (1.914602 - century * (0.004817 + 0.000014 * century)) +
    Math.sin(rad(2 * meanAnom)) * (0.019993 - 0.000101 * century) +
    Math.sin(rad(3 * meanAnom)) * 0.000289;

  const trueLong = meanLong + centre;
  const omega = 125.04 - 1934.136 * century;
  const apparentLong = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));

  const meanObliquity =
    23 + (26 + (21.448 - century * (46.815 + century * (0.00059 - century * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos(rad(omega));

  const declination = deg(Math.asin(Math.sin(rad(obliquity)) * Math.sin(rad(apparentLong))));

  // Equation of time, in minutes.
  const y = Math.tan(rad(obliquity / 2)) ** 2;
  const equationOfTime =
    4 *
    deg(
      y * Math.sin(rad(2 * meanLong)) -
        2 * eccentricity * Math.sin(rad(meanAnom)) +
        4 * eccentricity * y * Math.sin(rad(meanAnom)) * Math.cos(rad(2 * meanLong)) -
        0.5 * y * y * Math.sin(rad(4 * meanLong)) -
        1.25 * eccentricity * eccentricity * Math.sin(rad(2 * meanAnom)),
    );

  // True solar time, in minutes since local solar midnight. 4 minutes per
  // degree of longitude is the Earth's rotation, and it is what turns a clock
  // reading into the sun's own time.
  const clockMinutes = t.hour * 60 + t.minute;
  const trueSolarMin =
    (((clockMinutes + equationOfTime + 4 * lonDeg - 60 * offset) % 1440) + 1440) % 1440;
  const hourAngle = trueSolarMin / 4 - 180;

  const lat = rad(latDeg);
  const dec = rad(declination);
  const ha = rad(hourAngle);

  const cosZenith = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const altitude = 90 - deg(Math.acos(Math.max(-1, Math.min(1, cosZenith))));

  /*
   * Azimuth via atan2, measured from SOUTH and increasing westward, then
   * turned into a compass bearing.
   *
   * The atan2 form rather than the acos one on purpose: acos loses the sign
   * and needs a separate morning/afternoon branch, which is where hand-rolled
   * solar code usually goes wrong — the sun ends up mirrored about noon and
   * every afternoon shadow points the wrong way.
   */
  const fromSouth = deg(
    Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)),
  );
  const azimuthDeg = (((fromSouth + 180) % 360) + 360) % 360;

  return {
    azimuthDeg,
    altitudeDeg: altitude,
    equationOfTimeMin: equationOfTime,
    declinationDeg: declination,
  };
}

/**
 * The sun's bearing in the model's own frame, degrees clockwise from plan
 * north — which is what the light needs, and the only place the north offset
 * is applied.
 */
export function modelAzimuth(sun: SunPosition): number {
  return (((sun.azimuthDeg - NORTH_OFFSET_DEG) % 360) + 360) % 360;
}

/** Dates a family actually asks about. */
export interface SolarPreset {
  id: string;
  label: string;
  note: string;
  month: number;
  day: number;
}

/*
 * Solstice and equinox dates vary by a day either way across years; these are
 * the 2026 dates and the error that costs is under a tenth of a degree of
 * declination, far below the north offset above. Named for what they answer,
 * not for the astronomy.
 */
export const SOLAR_PRESETS: readonly SolarPreset[] = [
  { id: "summer", label: "Midsummer", note: "21 June — the highest sun", month: 6, day: 21 },
  { id: "equinox", label: "Equinox", note: "20 March — the average day", month: 3, day: 20 },
  { id: "autumn", label: "Autumn", note: "22 September", month: 9, day: 22 },
  { id: "winter", label: "Midwinter", note: "21 December — the lowest sun", month: 12, day: 21 },
];

/** Times of day worth a button, in local clock hours. */
export const SOLAR_HOURS: readonly { id: string; label: string; hour: number }[] = [
  { id: "morning", label: "8am", hour: 8 },
  { id: "midday", label: "Noon", hour: 12 },
  { id: "afternoon", label: "4pm", hour: 16 },
  { id: "evening", label: "6pm", hour: 18 },
];

/** "SE" and the like, for a readout nobody has to convert in their head. */
export function compassLabel(azimuthDeg: number): string {
  const points = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  const i = Math.round((((azimuthDeg % 360) + 360) % 360) / 22.5) % 16;
  return points[i]!;
}
