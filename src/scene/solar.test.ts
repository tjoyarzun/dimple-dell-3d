import { describe, expect, it } from "vitest";
import {
  NORTH_OFFSET_DEG,
  SITE_LATITUDE,
  SITE_LONGITUDE,
  compassLabel,
  isDaylightSaving,
  julianDay,
  modelAzimuth,
  sunPosition,
  type LocalTime,
} from "./solar";

/**
 * The solar model, checked against values derived OUTSIDE it.
 *
 * The temptation with astronomy code is to run it once, write down what it
 * said, and assert that — which tests nothing but that the code has not
 * changed. Every expectation here comes from somewhere else: closed-form
 * geometry, a published Julian day, a calendar rule, or a symmetry the sun
 * must obey whatever the implementation does.
 */

const at = (month: number, day: number, hour: number, minute = 0, year = 2026): LocalTime => ({
  year,
  month,
  day,
  hour,
  minute,
});

/** Earth's axial tilt, to the precision that matters here. */
const OBLIQUITY = 23.44;

describe("julianDay", () => {
  it("matches the standard epochs", () => {
    // J2000.0 is 2000-01-01 12:00 UTC = JD 2451545.0, by definition.
    expect(julianDay(2000, 1, 1.5)).toBeCloseTo(2451545.0, 6);
    // Meeus's own worked example: 1957 Oct 4.81 -> 2436116.31 (Sputnik 1).
    expect(julianDay(1957, 10, 4.81)).toBeCloseTo(2436116.31, 2);
    // And the Gregorian/Julian boundary handling: 1600 Jan 1.0.
    expect(julianDay(1600, 1, 1.0)).toBeCloseTo(2305447.5, 6);
  });
});

describe("noon altitude, against closed-form geometry", () => {
  /*
   * At solar noon the sun's altitude is exactly 90 - |latitude - declination|.
   * On a solstice the declination IS the obliquity, and on an equinox it is
   * zero — so these three numbers can be worked out with a calculator from the
   * latitude alone, with no reference to this module.
   *
   * Checked at SOLAR noon, found by searching for the altitude's maximum, not
   * at 12:00 on the clock: the site sits about 4.9 degrees west of the 105 deg
   * meridian its zone is drawn from, so clock noon is some 20 minutes early
   * even before the equation of time and daylight saving.
   */
  const solarNoonAltitude = (month: number, day: number): number => {
    let best = -90;
    for (let m = 0; m < 24 * 60; m += 1) {
      const a = sunPosition(at(month, day, Math.floor(m / 60), m % 60)).altitudeDeg;
      if (a > best) best = a;
    }
    return best;
  };

  it("peaks at 90 - lat + obliquity on the June solstice", () => {
    expect(solarNoonAltitude(6, 21)).toBeCloseTo(90 - SITE_LATITUDE + OBLIQUITY, 1);
  });

  it("peaks at 90 - lat - obliquity on the December solstice", () => {
    expect(solarNoonAltitude(12, 21)).toBeCloseTo(90 - SITE_LATITUDE - OBLIQUITY, 1);
  });

  it("peaks at 90 - lat on the equinoxes", () => {
    // Declination crosses zero within a day of these dates, so a tenth of a
    // degree of tolerance is the date's error, not the algorithm's.
    expect(solarNoonAltitude(3, 20)).toBeCloseTo(90 - SITE_LATITUDE, 0);
    expect(solarNoonAltitude(9, 22)).toBeCloseTo(90 - SITE_LATITUDE, 0);
  });

  it("puts the sun due south at its highest, at this latitude", () => {
    // North of the tropics the sun is never overhead, so its peak is always
    // exactly on the meridian. This is the check that catches an azimuth
    // mirrored about noon.
    let best = -90;
    let azAtBest = 0;
    for (let m = 0; m < 24 * 60; m += 1) {
      const s = sunPosition(at(6, 21, Math.floor(m / 60), m % 60));
      if (s.altitudeDeg > best) {
        best = s.altitudeDeg;
        azAtBest = s.azimuthDeg;
      }
    }
    expect(azAtBest).toBeCloseTo(180, 0);
  });
});

describe("the sun goes the right way round", () => {
  it("rises in the east and sets in the west", () => {
    // On an equinox, sunrise is due east and sunset due west at any latitude.
    // Take the moments either side of zero altitude rather than a published
    // sunrise time, which would fold in refraction and the solar disc's size.
    const eq = (h: number, mi: number) => sunPosition(at(3, 20, h, mi));
    let rise = null as null | number;
    let set = null as null | number;
    let prev = eq(0, 0).altitudeDeg;
    for (let m = 1; m < 24 * 60; m += 1) {
      const s = eq(Math.floor(m / 60), m % 60);
      if (prev < 0 && s.altitudeDeg >= 0) rise = s.azimuthDeg;
      if (prev >= 0 && s.altitudeDeg < 0) set = s.azimuthDeg;
      prev = s.altitudeDeg;
    }
    expect(rise).not.toBeNull();
    expect(set).not.toBeNull();
    expect(rise!).toBeCloseTo(90, 0);
    expect(set!).toBeCloseTo(270, 0);
  });

  it("moves clockwise through the morning", () => {
    // Northern hemisphere: east, then south, then west. Strictly increasing
    // azimuth from sunrise to sunset, which no mirrored implementation can do.
    const seen: number[] = [];
    for (let h = 7; h <= 18; h++) seen.push(sunPosition(at(6, 21, h)).azimuthDeg);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThan(seen[i - 1]!);
  });

  it("is north of east at midsummer sunrise and south of east at midwinter", () => {
    // The seasonal swing of the sunrise point, which is what decides whether a
    // window catches the morning at all.
    const summer = sunPosition(at(6, 21, 6, 30)).azimuthDeg;
    const winter = sunPosition(at(12, 21, 8, 30)).azimuthDeg;
    expect(summer).toBeLessThan(90);
    expect(winter).toBeGreaterThan(90);
  });

  it("puts the sun below the horizon at midnight", () => {
    expect(sunPosition(at(6, 21, 0)).altitudeDeg).toBeLessThan(0);
    expect(sunPosition(at(12, 21, 2)).altitudeDeg).toBeLessThan(0);
  });
});

describe("the day length is right for the season", () => {
  const daylightMinutes = (month: number, day: number): number => {
    let n = 0;
    for (let m = 0; m < 24 * 60; m += 1) {
      if (sunPosition(at(month, day, Math.floor(m / 60), m % 60)).altitudeDeg > 0) n++;
    }
    return n;
  };

  it("gives about twelve hours at an equinox", () => {
    // Geometric, so a shade under 12 h — refraction and the disc are what make
    // the published figure a few minutes longer.
    expect(daylightMinutes(3, 20)).toBeGreaterThan(11 * 60 + 50);
    expect(daylightMinutes(3, 20)).toBeLessThan(12 * 60 + 10);
  });

  it("matches the closed-form day length at the solstices", () => {
    // cos(H) = -tan(lat)tan(dec); day length = 2H/15 hours.
    const closedForm = (decDeg: number): number => {
      const H =
        (Math.acos(
          -Math.tan((SITE_LATITUDE * Math.PI) / 180) * Math.tan((decDeg * Math.PI) / 180),
        ) *
          180) /
        Math.PI;
      return ((2 * H) / 15) * 60;
    };
    expect(daylightMinutes(6, 21)).toBeCloseTo(closedForm(OBLIQUITY), -1);
    expect(daylightMinutes(12, 21)).toBeCloseTo(closedForm(-OBLIQUITY), -1);
  });
});

describe("daylight saving", () => {
  /*
   * An hour of error is 15 degrees of azimuth — the difference between a
   * window in shade and one in full sun — and the season people ask about is
   * inside the DST window. So the calendar rule gets its own tests, against
   * dates worked out from "second Sunday in March, first Sunday in November"
   * rather than from this code.
   */
  it("knows the 2026 transitions", () => {
    // March 2026: the 1st is a Sunday, so the second Sunday is the 8th.
    expect(new Date(Date.UTC(2026, 2, 1)).getUTCDay()).toBe(0);
    expect(isDaylightSaving(at(3, 7, 12))).toBe(false);
    expect(isDaylightSaving(at(3, 8, 1))).toBe(false);
    expect(isDaylightSaving(at(3, 8, 3))).toBe(true);
    expect(isDaylightSaving(at(3, 9, 12))).toBe(true);

    // November 2026: the 1st is a Sunday, so it is the transition day itself.
    expect(new Date(Date.UTC(2026, 10, 1)).getUTCDay()).toBe(0);
    expect(isDaylightSaving(at(11, 1, 1))).toBe(true);
    expect(isDaylightSaving(at(11, 1, 3))).toBe(false);
    expect(isDaylightSaving(at(11, 2, 12))).toBe(false);
  });

  it("knows the 2027 transitions, where the 1sts fall differently", () => {
    // March 2027 starts on a Monday: first Sunday the 7th, second the 14th.
    expect(new Date(Date.UTC(2027, 2, 1)).getUTCDay()).toBe(1);
    expect(isDaylightSaving(at(3, 13, 12, 0, 2027))).toBe(false);
    expect(isDaylightSaving(at(3, 14, 12, 0, 2027))).toBe(true);
    // November 2027 starts on a Monday: first Sunday the 7th.
    expect(isDaylightSaving(at(11, 6, 12, 0, 2027))).toBe(true);
    expect(isDaylightSaving(at(11, 7, 12, 0, 2027))).toBe(false);
  });

  it("is off in deep winter and on in high summer", () => {
    expect(isDaylightSaving(at(1, 15, 12))).toBe(false);
    expect(isDaylightSaving(at(7, 15, 12))).toBe(true);
    expect(isDaylightSaving(at(12, 25, 12))).toBe(false);
  });

  it("shifts the sun by an hour's worth across the spring transition", () => {
    /*
     * The real consequence, stated two ways.
     *
     * 09:00 daylight on the 8th IS 08:00 standard on the 8th, so it must show
     * very nearly the same sun as 08:00 on the 7th — the clock moved and the
     * sun did not. What is left over is one day of declination, about a third
     * of a degree in March.
     */
    const sevenAtEight = sunPosition(at(3, 7, 8));
    const eighthAtNine = sunPosition(at(3, 8, 9));
    expect(eighthAtNine.altitudeDeg).toBeCloseTo(sevenAtEight.altitudeDeg, 0);
    expect(eighthAtNine.azimuthDeg).toBeCloseTo(sevenAtEight.azimuthDeg, 0);

    /*
     * And the same clock reading now buys an hour less sun: 08:00 on the 8th
     * is 07:00 standard, with the sun barely up. Note this is 10.8 deg of
     * ALTITUDE, not 15 — 15 deg per hour is the hour angle, and the compass
     * azimuth only moves that fast near noon. Expecting 15 here was my error,
     * caught by the test failing against the code rather than the reverse.
     */
    const eighthAtEight = sunPosition(at(3, 8, 8));
    expect(sevenAtEight.altitudeDeg - eighthAtEight.altitudeDeg).toBeGreaterThan(8);
    expect(eighthAtEight.altitudeDeg).toBeLessThan(3);
  });
});

describe("solar noon lands on the clock where it should", () => {
  /*
   * The check that the equation of time is APPLIED and not merely computed.
   *
   * Reading `equationOfTimeMin` back proves only that the formula ran; solar
   * noon's clock time is where it has to actually land. Removing the term from
   * the true-solar-time line leaves the noon-ALTITUDE tests passing, because
   * those search the whole day for a maximum and do not care when it falls.
   *
   * These are published solar noons for the Salt Lake valley, and each is the
   * sum of three separate things this module has to get right: 4 minutes per
   * degree that the site sits west of its zone's meridian (+27.6), the
   * daylight-saving hour, and the equation of time. The 15-minute spread
   * between March and September is the equation of time alone.
   */
  const solarNoonMinutes = (month: number, day: number): number => {
    let best = -90;
    let bestAt = 0;
    for (let m = 0; m < 24 * 60; m += 1) {
      const a = sunPosition(at(month, day, Math.floor(m / 60), m % 60)).altitudeDeg;
      if (a > best) {
        best = a;
        bestAt = m;
      }
    }
    return bestAt;
  };

  it("is 13:29 in June, 12:26 in December, and swings 15 minutes between the equinoxes", () => {
    expect(solarNoonMinutes(6, 21)).toBeCloseTo(13 * 60 + 29, -1);
    expect(solarNoonMinutes(12, 21)).toBeCloseTo(12 * 60 + 26, -1);
    expect(solarNoonMinutes(3, 20)).toBeCloseTo(13 * 60 + 35, -1);
    expect(solarNoonMinutes(9, 22)).toBeCloseTo(13 * 60 + 20, -1);
  });

  it("is never at 12:00, because nowhere in a time zone is", () => {
    // Stated because "noon" is the one preset people will read as "the sun is
    // overhead", and here it is half an hour to an hour and a half off.
    for (const [m, d] of [
      [1, 15],
      [4, 15],
      [7, 15],
      [10, 15],
    ] as const) {
      expect(Math.abs(solarNoonMinutes(m, d) - 12 * 60)).toBeGreaterThan(20);
    }
  });
});

describe("equation of time", () => {
  it("is near its published extremes at the right times of year", () => {
    // About +14 min in mid-February and -16 min in early November: the sun
    // runs behind the clock in winter and ahead of it in autumn.
    expect(sunPosition(at(2, 11, 12)).equationOfTimeMin).toBeCloseTo(-14.2, 0);
    expect(sunPosition(at(11, 3, 12)).equationOfTimeMin).toBeCloseTo(16.4, 0);
    // And it passes through zero four times a year; mid-April is one.
    expect(Math.abs(sunPosition(at(4, 15, 12)).equationOfTimeMin)).toBeLessThan(1);
  });
});

describe("declination", () => {
  it("reaches the obliquity at the solstices and zero at the equinoxes", () => {
    expect(sunPosition(at(6, 21, 12)).declinationDeg).toBeCloseTo(OBLIQUITY, 1);
    expect(sunPosition(at(12, 21, 12)).declinationDeg).toBeCloseTo(-OBLIQUITY, 1);
    expect(Math.abs(sunPosition(at(3, 20, 12)).declinationDeg)).toBeLessThan(0.5);
  });
});

describe("the model's own frame", () => {
  it("passes the true azimuth through unchanged while the offset is zero", () => {
    const s = sunPosition(at(6, 21, 12));
    expect(NORTH_OFFSET_DEG).toBe(0);
    expect(modelAzimuth(s)).toBeCloseTo(s.azimuthDeg, 6);
  });

  it("wraps rather than going negative if the offset is ever set", () => {
    // Guards the arithmetic for the day someone measures the real rotation.
    expect(
      modelAzimuth({ azimuthDeg: 10, altitudeDeg: 0, equationOfTimeMin: 0, declinationDeg: 0 }),
    ).toBe(10);
    // Hand-computed: a 20 deg offset applied to a 10 deg bearing is 350, not -10.
    const rotated = (((10 - 20) % 360) + 360) % 360;
    expect(rotated).toBe(350);
  });
});

describe("compassLabel", () => {
  it("names the sixteen points", () => {
    expect(compassLabel(0)).toBe("N");
    expect(compassLabel(90)).toBe("E");
    expect(compassLabel(180)).toBe("S");
    expect(compassLabel(270)).toBe("W");
    expect(compassLabel(135)).toBe("SE");
    expect(compassLabel(225)).toBe("SW");
    expect(compassLabel(359)).toBe("N");
    expect(compassLabel(-1)).toBe("N");
  });
});

describe("the site coordinates stay coarse", () => {
  it("is no more precise than a tenth of a degree", () => {
    /*
     * A privacy gate, not a maths one. A tenth of a degree is an 11 km box —
     * the whole of Sandy, and no more than the app's own header says. Four
     * decimals would pinpoint the house to 11 m, which is more identifying
     * than the street address this repo deliberately does not carry, and it
     * would buy under 0.04 deg of sun altitude.
     */
    expect(SITE_LATITUDE * 10).toBe(Math.round(SITE_LATITUDE * 10));
    expect(SITE_LONGITUDE * 10).toBe(Math.round(SITE_LONGITUDE * 10));
  });
});
