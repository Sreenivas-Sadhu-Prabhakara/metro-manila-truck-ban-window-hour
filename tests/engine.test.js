/* Tests for the truck-ban window engine. Run from the repo root:  node --test
   Grouped by the ways this tool could mislead a dispatcher. Every expected time below
   is worked by hand in the comment beside it. 2027-01-03 is a Sunday, 2027-01-04 a Monday. */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../assets/engine.js");

const rule = (over) => Object.assign({ id: "r" + Math.random(), area: "Makati", overKg: 4500, upToKg: null, days: [1, 2, 3, 4, 5, 6],
  exceptHolidays: true, windows: "06:00-10:00", exemptCargo: "", source: "test", sourceDate: "2026-12-01", verifiedOn: "2026-12-20", note: "" }, over);
const stateWith = (rules, permits, holidays) => Object.assign(E.emptyState(), { rules: rules || [], permits: permits || [], holidays: holidays || [] });
const trip = (over) => Object.assign({ area: "Makati", route: [], kgText: "10,000", plate: "", cargo: "", date: "2027-01-04", time: "08:00",
  driveText: "90", inCityText: "20", unloadText: "", outText: "" }, over);
const hm = (abs) => E.fmtClock(abs);
const at = (date, time) => E.parseDate(date) * 1440 + E.parseClock(time);

/* ---------- 1. unverified or stale hours must not read as fact ---------- */

test("the seeded region-wide row is unverified and stamps every result that leans on it", () => {
  const s = E.seedState();
  assert.equal(s.rules.length, 1);
  assert.equal(s.rules[0].verifiedOn, "");
  assert.match(s.rules[0].source, /portcalls\.com/);
  const p = E.plan(s, trip({ time: "12:00" }));
  assert.equal(p.verdict, "clear");
  assert.equal(p.unverified.length, 1, "a clear slot from an unverified row must carry the unverified stamp");
  s.rules[0].verifiedOn = "2026-12-28";
  assert.equal(E.plan(s, trip({ time: "12:00" })).unverified.length, 0);
});

test("a truck below every row's weight is clear only with the rows that said so, and they still count as consulted", () => {
  const s = E.seedState();
  const p = E.plan(s, trip({ kgText: "4,000" }));
  assert.equal(p.verdict, "clear");
  assert.equal(p.unverified.length, 1, "the 4,500 kg threshold itself is unverified");
  assert.ok(p.notes.some((n) => /no row covers a 4,000 kg truck/.test(n)));
});

test("a row without a source or source date is refused", () => {
  assert.ok(E.validateRule(rule({ source: "" })).some((e) => /source is empty/.test(e)));
  assert.ok(E.validateRule(rule({ sourceDate: "" })).some((e) => /source date/.test(e)));
  assert.deepEqual(E.validateRule(rule()), []);
});

/* ---------- 2. missing data must never read as a clear slot ---------- */

test("a city with no row at all is 'no data', never clear, and offers no next slot", () => {
  const p = E.plan(stateWith([]), trip());
  assert.equal(p.verdict, "nodata");
  assert.deepEqual(p.noData, ["Makati"]);
  assert.equal(p.next, null);
});

test("a route city with no row makes the whole run 'no data'", () => {
  const p = E.plan(stateWith([rule()]), trip({ route: ["Manila"], time: "12:00" }));
  assert.equal(p.verdict, "nodata");
  assert.deepEqual(p.noData, ["Manila"]);
});

test("a city not in the tool is refused, not planned", () => {
  const p = E.plan(stateWith([rule()]), trip({ area: "Davao City" }));
  assert.equal(p.verdict, "error");
  assert.ok(p.errors.some((e) => /not a city in this tool/.test(e)));
});

test("a Metro Manila city with only the region-wide row says so", () => {
  const p = E.plan(E.seedState(), trip({ time: "12:00" }));
  assert.ok(p.notes.some((n) => /Makati has no row of its own/.test(n)));
  assert.ok(p.notes.some((n) => /NOT checked/.test(n)), "the return leg not being checked is said");
  assert.ok(p.notes.some((n) => /holiday list is empty/.test(n)));
});

/* ---------- 3. window arithmetic ---------- */

test("worked example: Monday 08:00 into Makati under the 06-10 / 17-22 hours", () => {
  /* drive 90, 20 of them in Makati, unload 60, 15 to leave.
     Arriving leg [A-20, A] must miss 06:00-10:00 -> A-20 >= 10:01 -> A >= 10:21.
     Leaving leg [A+60, A+75] must miss 17:00-22:00 -> A+75 <= 16:59 -> A <= 15:44.
     Night: A-20 >= 22:01 -> A >= 22:21 (Tuesday 06:00 is far off).
     Early: Sunday had no ban; A+75 <= 05:59 -> A <= 04:44. */
  const p = E.plan(E.seedState(), trip({ unloadText: "60", outText: "15" }));
  assert.equal(p.verdict, "blocked");
  assert.equal(p.desired.conflicts[0].ban.win.start, 360);
  assert.equal(hm(p.next), "10:21");
  assert.equal(hm(p.next - 90), "08:51", "dispatch = arrival - 90 min");
  assert.deepEqual(p.windows.map((w) => hm(w.arriveFrom) + "-" + hm(w.arriveTo)), ["00:00-04:44", "10:21-15:44", "22:21-23:59"]);
  assert.deepEqual(p.windows.map((w) => hm(w.dispatchFrom)), ["22:30", "08:51", "20:51"]);
});

test("ban edges are inclusive: on the road at exactly 06:00 or 10:00 is inside 06:00-10:00", () => {
  const s = stateWith([rule()]);
  const v = (time) => E.plan(s, trip({ time, inCityText: "0", driveText: "0" })).verdict;
  assert.equal(v("05:59"), "clear");
  assert.equal(v("06:00"), "blocked");
  assert.equal(v("10:00"), "blocked");
  assert.equal(v("10:01"), "clear");
});

test("Sundays and listed holidays follow the row's own day settings", () => {
  const s = stateWith([rule()]);
  assert.equal(E.plan(s, trip({ date: "2027-01-03" })).verdict, "clear", "Sunday not in Mon-Sat");
  assert.equal(E.plan(s, trip()).verdict, "blocked");
  s.holidays.push({ date: "2027-01-04", name: "test holiday" });
  const h = E.plan(s, trip());
  assert.equal(h.verdict, "clear");
  assert.ok(h.notes.some((n) => /Treated as a holiday/.test(n)));
  s.rules[0].exceptHolidays = false;
  assert.equal(E.plan(s, trip()).verdict, "blocked", "a row that bans on holidays too");
});

test("a window past midnight belongs to the day it starts on", () => {
  const s = stateWith([rule({ windows: "22:00-05:00", days: [6] })]); // Saturday nights only
  const v = (date, time) => E.plan(s, trip({ date, time, inCityText: "0", driveText: "0" })).verdict;
  assert.equal(v("2027-01-03", "02:00"), "blocked", "Sunday 02:00 is inside Saturday night's ban");
  assert.equal(v("2027-01-03", "05:01"), "clear");
  assert.equal(v("2027-01-03", "23:00"), "clear", "Sunday night is not banned");
  assert.equal(v("2027-01-02", "22:00"), "blocked");
});

test("the return trip after unloading is checked", () => {
  /* arrive 16:00, unload 45, 30 to leave: leaving leg 16:45-17:15 hits 17:00. */
  const s = stateWith([rule({ windows: "06:00-10:00, 17:00-22:00" })]);
  const p = E.plan(s, trip({ time: "16:00", unloadText: "45", outText: "30" }));
  assert.equal(p.verdict, "blocked");
  assert.equal(p.desired.conflicts[0].leg.name, "Leaving after unloading");
});

test("route cities are checked over the drive before the delivery city", () => {
  /* drive 120, 20 in Makati; arrive 11:00 -> through Manila 09:00-10:40, inside Manila's 06-10.
     Clear once A-120 >= 10:01 -> A >= 12:01. */
  const s = stateWith([rule({ windows: "00:00-00:30" }), rule({ area: "Manila" })]);
  const p = E.plan(s, trip({ route: ["City of Manila"], time: "11:00", driveText: "120" }));
  assert.equal(p.verdict, "blocked");
  assert.equal(p.desired.conflicts[0].ban.area, "Manila");
  assert.equal(hm(p.next), "12:01");
});

test("windows parse strictly", () => {
  assert.deepEqual(E.parseWindows("22:00-05:00").value, [{ start: 1320, end: 1740 }]);
  assert.deepEqual(E.parseWindows("00:00-24:00").value, [{ start: 0, end: 1440 }]);
  assert.equal(E.parseWindows("06:00-06:00").ok, false);
  assert.equal(E.parseWindows("6am-10am").ok, false);
  assert.equal(E.parseWindows("06:00-10:00, 25:00-26:00").ok, false);
  assert.equal(E.parseWindows("").ok, false);
});

test("no clear slot within seven days is reported as none, not as a time", () => {
  const p = E.plan(stateWith([rule({ windows: "00:00-24:00", days: [0, 1, 2, 3, 4, 5, 6], exceptHolidays: false })]), trip());
  assert.equal(p.verdict, "blocked");
  assert.equal(p.next, null);
  assert.deepEqual(p.windows, []);
});

/* ---------- 4. weight classes and typed numbers ---------- */

test("'over 4,500 kg' means 4,500 kg exactly is not covered and 4,501 is", () => {
  const s = stateWith([rule()]);
  assert.equal(E.plan(s, trip({ kgText: "4500" })).verdict, "clear");
  assert.equal(E.plan(s, trip({ kgText: "4501" })).verdict, "blocked");
  const band = stateWith([rule({ overKg: 0, upToKg: 4500, windows: "07:00-09:00" })]);
  assert.equal(E.plan(band, trip({ kgText: "4500" })).verdict, "blocked", "up to is inclusive");
  assert.equal(E.plan(band, trip({ kgText: "4501" })).verdict, "clear");
});

test("a comma is only a thousands separator (trap 25)", () => {
  assert.equal(E.parseKg("4,500").value, 4500);
  assert.equal(E.parseKg("125,000").value, 125000);
  assert.equal(E.parseKg("1,25,000").value, 125000);
  assert.equal(E.parseKg("12500").value, 12500);
  for (const bad of ["1,5", "80,50", "1,00,00", "4,5000", "4.500", "4500.5", "4500kg", "", "0", "-10"]) {
    const r = E.parseKg(bad);
    assert.equal(r.ok, false, bad + " must be refused");
  }
  assert.match(E.parseKg("80,50").error, /80,50/, "the message repeats what was typed");
});

test("trip inputs that cannot be true are refused", () => {
  const s = E.seedState();
  assert.equal(E.plan(s, trip({ inCityText: "100", driveText: "90" })).verdict, "error");
  assert.equal(E.plan(s, trip({ unloadText: "30" })).verdict, "error", "unload without exit minutes");
  assert.equal(E.plan(s, trip({ time: "" })).verdict, "error");
  assert.equal(E.plan(s, trip({ date: "2027-02-30" })).verdict, "error");
  assert.equal(E.plan(s, trip({ driveText: "1.5" })).verdict, "error");
});

/* ---------- 5. exemption permits ---------- */

const permit = (over) => Object.assign({ id: "p1", plate: "ABC 1234", area: "Makati", permitNo: "X-1", validFrom: "2027-01-01", validTo: "2027-01-04", note: "" }, over);

test("a valid permit for the same plate and area lifts the ban; the plate may be typed differently", () => {
  const s = stateWith([rule()], [permit()]);
  const p = E.plan(s, trip({ plate: "abc-1234" }));
  assert.equal(p.verdict, "clear");
  assert.equal(p.desired.conflicts[0].permit.permitNo, "X-1");
});

test("an expired permit, another area's permit, another plate's permit do not", () => {
  const exp = E.plan(stateWith([rule()], [permit({ validTo: "2027-01-03" })]), trip({ plate: "ABC1234" }));
  assert.equal(exp.verdict, "blocked");
  assert.equal(exp.desired.conflicts[0].nearPermit.validTo, "2027-01-03", "the expired permit is named");
  assert.equal(E.plan(stateWith([rule()], [permit({ area: "Manila" })]), trip({ plate: "ABC1234" })).verdict, "blocked");
  assert.equal(E.plan(stateWith([rule()], [permit({ plate: "ABC 1235" })]), trip({ plate: "ABC1234" })).verdict, "blocked");
  assert.equal(E.plan(stateWith([rule()], [permit()]), trip()).verdict, "blocked", "no plate typed, no permit");
});

test("a permit that runs out during the trip does not cover it", () => {
  /* overnight ban every day; arrive Mon 23:50, unload 30, 20 to leave -> leaving 00:20-00:40 Tuesday, permit ends Monday. */
  const s = stateWith([rule({ windows: "22:00-05:00", days: [0, 1, 2, 3, 4, 5, 6] })], [permit()]);
  const p = E.plan(s, trip({ plate: "ABC1234", time: "23:50", unloadText: "30", outText: "20" }));
  assert.equal(p.verdict, "blocked");
  const open = p.desired.conflicts.filter((c) => !c.permit);
  assert.equal(open.length, 1);
  assert.equal(open[0].leg.name, "Leaving after unloading");
});

test("permit status is taken against the day given, with an expiry warning", () => {
  const p = permit({ validFrom: "2027-01-01", validTo: "2027-01-31" });
  const d = (s) => E.parseDate(s);
  assert.equal(E.permitStatus(p, d("2026-12-31")).code, "future");
  assert.equal(E.permitStatus(p, d("2027-01-10")).code, "valid");
  assert.equal(E.permitStatus(p, d("2027-01-17")).code, "soon");
  assert.match(E.permitStatus(p, d("2027-01-31")).text, /TODAY/);
  assert.equal(E.permitStatus(p, d("2027-02-01")).code, "expired");
});

test("a cargo listed as exempt in a row skips that row, and the skip is said", () => {
  const s = stateWith([rule({ exemptCargo: "Fuel, basic goods", verifiedOn: "" })]);
  const p = E.plan(s, trip({ cargo: "fuel" }));
  assert.equal(p.verdict, "clear");
  assert.ok(p.notes.some((n) => /exempt cargo/.test(n)));
  assert.equal(p.unverified.length, 1);
  assert.equal(E.plan(s, trip({ cargo: "" })).verdict, "blocked");
  assert.deepEqual(E.cargoOptions(s), ["Fuel", "basic goods"]);
});

/* ---------- 6. one place typed two ways; damaged saved data ---------- */

test("spellings of one city match; look-alikes are found", () => {
  assert.equal(E.normKey("Quezon City"), E.normKey("quezon-city"));
  assert.equal(E.normKey("Quezon City"), E.normKey("QUEZON"));
  assert.equal(E.normKey("City of Manila"), E.normKey("Manila"));
  assert.equal(E.normKey("Parañaque"), E.normKey("Paranaque City"));
  assert.notEqual(E.normKey("Manila"), E.normKey(E.MMDA_AREA));
  assert.deepEqual(E.lookalikes("Makati Cty", ["Makati", "Manila"]), ["Makati"]);
  const s = stateWith([rule({ area: "makati city" })]);
  assert.equal(E.canonicalArea(s, "MAKATI"), "Makati");
  assert.equal(E.knownAreas(s).filter((a) => E.normKey(a) === "makati").length, 1);
});

test("damaged or foreign saved data is refused whole, with reasons", () => {
  assert.equal(E.parseState(null).ok, false);
  assert.equal(E.parseState({ rules: [] }).ok, false);
  const bad = E.seedState(); bad.rules[0].windows = "6 to 10";
  const r = E.parseState(bad);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /ban row 1/);
  const badPermit = stateWith([], [permit({ validTo: "2026-12-01" })]);
  assert.equal(E.parseState(badPermit).ok, false);
  assert.equal(E.parseState(JSON.parse(JSON.stringify(E.seedState()))).ok, true);
});

test("absolute times carry the weekday", () => {
  assert.equal(E.fmtAbs(at("2027-01-04", "08:51")), "Mon 2027-01-04 08:51");
  assert.equal(E.weekday(E.parseDate("2027-01-03")), 0);
});

/* ---------- review, 29 Dec 2026 ---------- */

test("the seeded row's source date is the article's publication date, not a placeholder", () => {
  /* portcalls.com page meta article:published_time = 2014-09-16 */
  assert.equal(E.seedState().rules[0].sourceDate, "2014-09-16");
});

test("a run through route cities says the drive back through them was not checked", () => {
  /* Makati via Quezon City, arrive 15:00, unload 60 + 15 out: out of Makati 16:00-16:15, clear in the table,
     but the return through Quezon City (likely after 17:00) is never tested, so the result must say so. */
  const s = stateWith([rule({ windows: "06:00-10:00, 17:00-22:00" }), rule({ area: "Quezon City", windows: "06:00-10:00, 17:00-22:00" })]);
  const p = E.plan(s, trip({ route: ["Quezon City"], time: "15:00", unloadText: "60", outText: "15" }));
  assert.equal(p.verdict, "clear");
  assert.ok(p.notes.some((n) => /drive back through Quezon City after leaving Makati was NOT checked/.test(n)));
  const noRoute = E.plan(s, trip({ time: "15:00", unloadText: "60", outText: "15" }));
  assert.ok(!noRoute.notes.some((n) => /drive back through/.test(n)));
});

test("a row typed 'QC' applies to a Quezon City run, and the MMDA row applies to 'QC'", () => {
  /* QC row 05:00-21:00 every day; arrive Quezon City Mon 11:00 with 20 min in the city: blocked by the QC row. */
  const s = stateWith([rule({ area: "QC", windows: "05:00-21:00", days: [0, 1, 2, 3, 4, 5, 6] })]);
  const p = E.plan(s, trip({ area: "Quezon City", time: "11:00" }));
  assert.equal(p.verdict, "blocked");
  assert.equal(E.isMetroManila("Q.C."), true);
  assert.equal(E.knownAreas(s).filter((a) => E.normKey(a) === "quezon").length, 1);
  assert.equal(E.canonicalArea(s, "qc"), "Quezon City");
});

test("a saved row or permit whose area or plate is not text is refused, not loaded", () => {
  const a = E.seedState(); a.rules[0].area = 5;
  assert.equal(E.parseState(a).ok, false);
  const b = stateWith([rule()], [permit({ plate: 123 })]);
  assert.equal(E.parseState(b).ok, false);
  const c = stateWith([rule()], [permit({ area: 7 })]);
  assert.equal(E.parseState(c).ok, false);
});
