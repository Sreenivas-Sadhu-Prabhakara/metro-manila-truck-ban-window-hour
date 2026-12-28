/* Truck-ban window engine: pure functions, no DOM, no storage, no network, no clock.
   Loaded in the browser as window.TruckBan and as a CommonJS module by tests/.

   WHAT THE DATA IS
   The ban hours are the operator's own table. The only region-wide figures found
   (6:00-10:00 and 17:00-22:00, except Sundays and holidays, trucks over 4,500 kg)
   come from a 2014 article and were not confirmed in force in December 2026, so
   the one seeded row is marked unverified. City hours were not found in any current
   official source and are not seeded at all.

   TIME MODEL
   Manila has no daylight saving, so a time is a plain count of minutes:
   day number (days since 1970-01-01) * 1440 + minute of day. Nothing reads the
   device's timezone. Ban windows are closed at both ends: a truck on the road at
   exactly 10:00 is inside a 06:00-10:00 ban. A window that crosses midnight
   belongs to the day it starts on (its weekday and holiday test use that day). */
(function (root) {
  "use strict";

  var MMDA_AREA = "All Metro Manila (MMDA)";
  /* The 16 cities and 1 municipality of Metro Manila (the National Capital Region). */
  var METRO_MANILA = ["Caloocan", "Las Piñas", "Makati", "Malabon", "Mandaluyong", "Manila", "Marikina",
    "Muntinlupa", "Navotas", "Parañaque", "Pasay", "Pasig", "Pateros", "Quezon City", "San Juan", "Taguig", "Valenzuela"];
  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var SEARCH_DAYS = 7;
  var EXPIRY_WARN_DAYS = 14;

  /* Case, spaces, punctuation and accents removed; "City of X" and "X City" both become "x".
     "QC" is the one abbreviation read as a city (Quezon City): a QC row must not miss a Quezon City run. */
  function normKey(s) {
    var k = String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (k === "qc") return "quezon";
    var t = k.replace(/^cityof/, "").replace(/city$/, "");
    return t || k;
  }
  var MMDA_KEY = normKey(MMDA_AREA);
  var MM_KEYS = METRO_MANILA.map(normKey);
  function isMetroManila(area) { return MM_KEYS.indexOf(normKey(area)) >= 0; }

  /* Whole kilograms. A comma is accepted only as a well-formed thousands separator
     (international 12,500 or Indian 1,25,000); anything else is refused, never stripped. */
  function parseKg(text) {
    var s = String(text == null ? "" : text).trim();
    if (s === "") return { ok: false, error: "Enter the weight in kilograms." };
    var intl = /^\d{1,3}(,\d{3})+$/, indian = /^\d{1,2}(,\d{2})*,\d{3}$/;
    if (s.indexOf(",") >= 0 && !intl.test(s) && !indian.test(s))
      return { ok: false, error: "\u201c" + s + "\u201d is not a weight this tool can read: a comma must separate thousands (4,500 or 12,500)." };
    if (/[.]/.test(s)) return { ok: false, error: "\u201c" + s + "\u201d: enter whole kilograms, without a decimal point." };
    var digits = s.replace(/,/g, "");
    if (!/^\d+$/.test(digits)) return { ok: false, error: "\u201c" + s + "\u201d is not a number of kilograms." };
    var v = parseInt(digits, 10);
    if (v <= 0) return { ok: false, error: "The weight must be more than 0 kg." };
    if (v > 200000) return { ok: false, error: v + " kg is beyond any road truck; check the figure." };
    return { ok: true, value: v };
  }

  /* Whole minutes, 0 or more. Blank gives null when allowed. */
  function parseMinutes(text, label, allowBlank) {
    var s = String(text == null ? "" : text).trim();
    if (s === "") return allowBlank ? { ok: true, value: null } : { ok: false, error: label + ": enter a number of minutes." };
    if (!/^\d+$/.test(s)) return { ok: false, error: label + ": \u201c" + s + "\u201d is not a whole number of minutes." };
    var v = parseInt(s, 10);
    if (v > 1440) return { ok: false, error: label + ": more than 24 hours; check the figure." };
    return { ok: true, value: v };
  }

  /* "06:00" or "6:00" (24-hour clock) to minutes; "24:00" only where allowEnd. */
  function parseClock(text, allowEnd) {
    var s = String(text == null ? "" : text).trim();
    var m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (allowEnd && h === 24 && mi === 0) return 1440;
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  function fmtClock(min) {
    var m = ((min % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }

  /* "06:00-10:00, 17:00-22:00" to [{start, end}] in minutes; end > 1440 means it runs past midnight. */
  function parseWindows(text) {
    var s = String(text == null ? "" : text).trim();
    if (s === "") return { ok: false, error: "Enter at least one ban window, such as 06:00-10:00." };
    var out = [], parts = s.split(/[,;]/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      var m = /^(\S+)\s*[-\u2013\u2014]\s*(\S+)$/.exec(p);
      var a = m ? parseClock(m[1], false) : null, b = m ? parseClock(m[2], true) : null;
      if (a === null || b === null) return { ok: false, error: "\u201c" + p + "\u201d is not a window: write it as 06:00-10:00 on a 24-hour clock." };
      if (a === b) return { ok: false, error: "\u201c" + p + "\u201d starts and ends at the same time. For an all-day ban write 00:00-24:00." };
      out.push({ start: a, end: b > a ? b : b + 1440 });
    }
    return { ok: true, value: out };
  }

  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? "" : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d);
    var back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return Math.round(t / 86400000);
  }
  function fmtDay(day) { return new Date(day * 86400000).toISOString().slice(0, 10); }
  function weekday(day) { return ((day % 7) + 7 + 4) % 7; } /* 1970-01-01 was a Thursday */
  function fmtAbs(abs) {
    var day = Math.floor(abs / 1440);
    return DAY_NAMES[weekday(day)] + " " + fmtDay(day) + " " + fmtClock(abs - day * 1440);
  }

  /* ---------------- validation of stored rows ---------------- */

  function validateRule(r) {
    var e = [];
    if (!r || typeof r !== "object") return ["not a row"];
    if (typeof r.area !== "string" || !r.area.trim()) e.push("area is empty or not text");
    if (!Number.isInteger(r.overKg) || r.overKg < 0) e.push("\u201cover kg\u201d must be a whole number, 0 or more");
    if (r.upToKg !== null && (!Number.isInteger(r.upToKg) || r.upToKg <= r.overKg)) e.push("\u201cup to kg\u201d must be blank or more than \u201cover kg\u201d");
    if (!Array.isArray(r.days) || !r.days.length || r.days.some(function (d) { return !Number.isInteger(d) || d < 0 || d > 6; })) e.push("pick at least one day");
    if (typeof r.exceptHolidays !== "boolean") e.push("holiday setting missing");
    var w = parseWindows(r.windows); if (!w.ok) e.push(w.error);
    if (!String(r.source || "").trim()) e.push("source is empty: say where the hours came from");
    if (parseDate(r.sourceDate) === null) e.push("source date is missing or not a date");
    if (r.verifiedOn && parseDate(r.verifiedOn) === null) e.push("confirmed-on date is not a date");
    return e;
  }
  function validatePermit(p) {
    var e = [];
    if (!p || typeof p !== "object") return ["not a permit"];
    if (typeof p.plate !== "string" || !plateKey(p.plate)) e.push("plate is empty or not text");
    if (typeof p.area !== "string" || !p.area.trim()) e.push("area is empty or not text");
    var f = parseDate(p.validFrom), t = parseDate(p.validTo);
    if (f === null) e.push("valid-from is not a date");
    if (t === null) e.push("valid-to is not a date");
    if (f !== null && t !== null && t < f) e.push("valid-to is before valid-from");
    return e;
  }

  /* Accept a whole saved state or refuse it with every reason; never half-load. */
  function parseState(obj) {
    var errors = [];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, errors: ["the file is not a saved planner"] };
    if (obj.app !== "mm-truck-ban" || obj.version !== 1) return { ok: false, errors: ["the file is not a saved planner from this tool (version 1)"] };
    ["rules", "permits", "holidays"].forEach(function (k) { if (!Array.isArray(obj[k])) errors.push(k + " list is missing"); });
    if (errors.length) return { ok: false, errors: errors };
    obj.rules.forEach(function (r, i) { validateRule(r).forEach(function (x) { errors.push("ban row " + (i + 1) + ": " + x); }); });
    obj.permits.forEach(function (p, i) { validatePermit(p).forEach(function (x) { errors.push("permit " + (i + 1) + ": " + x); }); });
    obj.holidays.forEach(function (h, i) { if (!h || parseDate(h.date) === null) errors.push("holiday " + (i + 1) + ": not a date"); });
    if (errors.length) return { ok: false, errors: errors };
    return { ok: true, state: obj };
  }

  function emptyState() { return { app: "mm-truck-ban", version: 1, rules: [], permits: [], holidays: [] }; }
  /* The one row with a named source. Unverified on purpose: confirm it before trusting it. */
  function seedState() {
    var s = emptyState();
    s.rules.push({
      id: "seed-mmda-1", area: MMDA_AREA, overKg: 4500, upToKg: null, days: [1, 2, 3, 4, 5, 6], exceptHolidays: true,
      windows: "06:00-10:00, 17:00-22:00", exemptCargo: "",
      source: "PortCalls Asia, \u201cTruckers\u2019 routes to port area identified\u201d (2014), https://portcalls.com/truckers-routes-to-port-area-identified/ \u2014 older MMDA uniform truck ban; current force not confirmed",
      sourceDate: "2014-09-16", verifiedOn: "", /* the article's published date (its article:published_time) */
      note: "Region-wide hours from an old article. Metro Manila councils were still studying uniform hours in December 2026; each city's own ordinance applies."
    });
    return s;
  }

  /* ---------------- areas, look-alikes ---------------- */

  function lev(a, b) {
    var p = [], i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      var prev = p[0]; p[0] = i;
      for (j = 1; j <= b.length; j++) {
        var tmp = p[j];
        p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return p[b.length];
  }
  /* Every area the planner knows: Metro Manila's 17 plus any area typed into a row, one spelling per key. */
  function knownAreas(state) {
    var seen = {}, out = [];
    METRO_MANILA.concat(state.rules.map(function (r) { return r.area; })).forEach(function (a) {
      var k = normKey(a);
      if (k === MMDA_KEY || !k || seen[k]) return;
      seen[k] = 1; out.push(String(a).trim());
    });
    return out;
  }
  /* Other spellings close to this one (one or two letters apart, or one inside the other). */
  function lookalikes(area, areas) {
    var k = normKey(area);
    return areas.filter(function (a) {
      var o = normKey(a);
      if (o === k || o.length < 4 || k.length < 4) return false;
      return lev(o, k) <= 2 || o.indexOf(k) >= 0 || k.indexOf(o) >= 0;
    });
  }
  function canonicalArea(state, typed) {
    var k = normKey(typed);
    if (k === MMDA_KEY) return MMDA_AREA;
    var hit = knownAreas(state).filter(function (a) { return normKey(a) === k; })[0];
    return hit || String(typed).trim();
  }
  function plateKey(p) { return String(p == null ? "" : p).toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function cargoList(text) {
    return String(text == null ? "" : text).split(/[,;]/).map(function (c) { return c.trim(); }).filter(Boolean);
  }
  function cargoOptions(state) {
    var seen = {}, out = [];
    state.rules.forEach(function (r) { cargoList(r.exemptCargo).forEach(function (c) { var k = normKey(c); if (!seen[k]) { seen[k] = 1; out.push(c); } }); });
    return out;
  }

  /* Which rows bind this truck in this area, and why the others do not. */
  function rowsFor(state, area, kg, cargo) {
    var k = normKey(area), inMM = MM_KEYS.indexOf(k) >= 0, ck = normKey(cargo || "");
    var res = { area: area, own: 0, regional: 0, used: [], skippedWeight: [], skippedCargo: [] };
    state.rules.forEach(function (r) {
      var rk = normKey(r.area);
      if (rk === k) res.own++; else if (rk === MMDA_KEY && inMM) res.regional++; else return;
      if (!(kg > r.overKg && (r.upToKg === null || kg <= r.upToKg))) { res.skippedWeight.push(r); return; }
      if (ck && cargoList(r.exemptCargo).some(function (c) { return normKey(c) === ck; })) { res.skippedCargo.push(r); return; }
      res.used.push(r);
    });
    res.noData = res.own + res.regional === 0;
    return res;
  }

  /* Absolute ban intervals of one row over [fromDay, toDay], plus the day before for windows past midnight. */
  function banIntervals(rule, fromDay, toDay, holidaySet) {
    var w = parseWindows(rule.windows).value || [], out = [];
    for (var d = fromDay - 1; d <= toDay; d++) {
      if (rule.days.indexOf(weekday(d)) < 0) continue;
      if (rule.exceptHolidays && holidaySet[d]) continue;
      for (var i = 0; i < w.length; i++) out.push({ from: d * 1440 + w[i].start, to: d * 1440 + w[i].end, day: d, win: w[i] });
    }
    return out;
  }

  /* A permit lifts a row only for the same plate, the same area as the row, and a validity
     that covers the whole leg (valid-to counts to 23:59 of that date). */
  function permitFor(state, plate, ruleArea, from, to) {
    var pk = plateKey(plate), ak = normKey(ruleArea), near = null;
    if (!pk) return { cover: null, near: null };
    for (var i = 0; i < state.permits.length; i++) {
      var p = state.permits[i];
      if (plateKey(p.plate) !== pk || normKey(p.area) !== ak) continue;
      var f = parseDate(p.validFrom) * 1440, t = (parseDate(p.validTo) + 1) * 1440 - 1;
      if (f <= from && to <= t) return { cover: p, near: null };
      near = p;
    }
    return { cover: null, near: near };
  }

  function permitStatus(p, todayDay) {
    var f = parseDate(p.validFrom), t = parseDate(p.validTo);
    if (f === null || t === null) return { code: "bad", text: "dates unreadable" };
    if (todayDay < f) return { code: "future", text: "not valid until " + fmtDay(f) };
    if (todayDay > t) return { code: "expired", text: "EXPIRED " + (todayDay - t) + " day" + (todayDay - t === 1 ? "" : "s") + " ago (" + fmtDay(t) + ")" };
    var left = t - todayDay;
    if (left <= EXPIRY_WARN_DAYS) return { code: "soon", text: left === 0 ? "expires TODAY" : "expires in " + left + " day" + (left === 1 ? "" : "s") + " (" + fmtDay(t) + ")" };
    return { code: "valid", text: "valid to " + fmtDay(t) };
  }

  /* ---------------- the planner ---------------- */

  /* trip: {area, route (array of area names), kgText, plate, cargo, date, time,
            driveText, inCityText, unloadText, outText} */
  function readTrip(state, trip) {
    var errors = [], t = {};
    var areas = knownAreas(state);
    function known(a) { var k = normKey(a); return areas.filter(function (x) { return normKey(x) === k; })[0]; }
    t.area = known(trip.area || "");
    if (!String(trip.area || "").trim()) errors.push("Pick the delivery city.");
    else if (!t.area) errors.push("\u201c" + trip.area + "\u201d is not a city in this tool. Add a ban row for it first.");
    t.route = [];
    (trip.route || []).forEach(function (r) {
      var a = known(r);
      if (!a) errors.push("Route city \u201c" + r + "\u201d is not a city in this tool.");
      else if (normKey(a) !== normKey(t.area || "") && t.route.indexOf(a) < 0) t.route.push(a);
    });
    var kg = parseKg(trip.kgText); if (kg.ok) t.kg = kg.value; else errors.push(kg.error);
    var day = parseDate(trip.date), clock = parseClock(trip.time, false);
    if (day === null) errors.push("Enter the arrival date.");
    if (clock === null) errors.push("Enter the arrival time.");
    if (day !== null && clock !== null) t.arrival = day * 1440 + clock;
    var drive = parseMinutes(trip.driveText, "Drive time from the depot", false);
    var inCity = parseMinutes(trip.inCityText, "Minutes on the delivery city's roads", false);
    var unload = parseMinutes(trip.unloadText, "Unloading time", true);
    var out = parseMinutes(trip.outText, "Minutes to leave the city", true);
    [drive, inCity, unload, out].forEach(function (x) { if (!x.ok) errors.push(x.error); });
    t.drive = drive.value; t.inCity = inCity.value; t.unload = unload.value; t.out = out.value;
    if (drive.ok && inCity.ok && t.inCity > t.drive) errors.push("Minutes on the delivery city's roads cannot be more than the whole drive.");
    if (unload.ok && out.ok && (t.unload === null) !== (t.out === null)) errors.push("Enter both unloading time and minutes to leave the city, or leave both blank.");
    t.plate = String(trip.plate || "").trim();
    t.cargo = String(trip.cargo || "").trim();
    return { errors: errors, trip: t };
  }

  /* Road time of a run that arrives at minute A. */
  function legs(t, A) {
    var L = [];
    if (t.route.length) L.push({ name: "On the way (route cities)", areas: t.route, from: A - t.drive, to: A - t.inCity });
    L.push({ name: "Arriving", areas: [t.area], from: A - t.inCity, to: A });
    if (t.unload !== null) L.push({ name: "Leaving after unloading", areas: [t.area], from: A + t.unload, to: A + t.unload + t.out });
    return L;
  }

  function plan(state, trip) {
    var rd = readTrip(state, trip);
    if (rd.errors.length) return { verdict: "error", errors: rd.errors };
    var t = rd.trip, holidaySet = {};
    state.holidays.forEach(function (h) { holidaySet[parseDate(h.date)] = h.name || "holiday"; });
    var areaRows = {}, noData = [], consulted = [];
    [t.area].concat(t.route).forEach(function (a) {
      var r = rowsFor(state, a, t.kg, t.cargo);
      areaRows[a] = r;
      if (r.noData) noData.push(a);
      r.used.concat(r.skippedCargo, r.skippedWeight).forEach(function (x) { if (consulted.indexOf(x) < 0) consulted.push(x); });
    });
    var firstDay = Math.floor((t.arrival - t.drive) / 1440) - 1;
    var lastDay = Math.floor(t.arrival / 1440) + SEARCH_DAYS + 2;
    var bans = [];
    Object.keys(areaRows).forEach(function (a) {
      areaRows[a].used.forEach(function (r) {
        banIntervals(r, firstDay, lastDay, holidaySet).forEach(function (iv) { bans.push({ area: a, rule: r, from: iv.from, to: iv.to, win: iv.win, day: iv.day }); });
      });
    });

    function check(A) {
      var conflicts = [];
      legs(t, A).forEach(function (leg) {
        bans.forEach(function (b) {
          if (leg.areas.indexOf(b.area) < 0 || !(leg.from <= b.to && leg.to >= b.from)) return;
          var pm = permitFor(state, t.plate, b.rule.area, leg.from, leg.to);
          conflicts.push({ leg: leg, ban: b, permit: pm.cover, nearPermit: pm.near });
        });
      });
      return { clear: conflicts.every(function (c) { return c.permit; }), conflicts: conflicts };
    }

    var desired = check(t.arrival);
    var day0 = Math.floor(t.arrival / 1440) * 1440, windows = [], cur = null;
    for (var m = day0; m < day0 + 1440; m++) {
      if (check(m).clear) { if (cur) cur.to = m; else cur = { from: m, to: m }; }
      else if (cur) { windows.push(cur); cur = null; }
    }
    if (cur) windows.push(cur);
    windows = windows.map(function (w) { return { arriveFrom: w.from, arriveTo: w.to, dispatchFrom: w.from - t.drive, dispatchTo: w.to - t.drive }; });
    var next = null;
    if (desired.clear) next = t.arrival;
    else for (var n = t.arrival + 1; n <= t.arrival + SEARCH_DAYS * 1440; n++) { if (check(n).clear) { next = n; break; } }

    var unverified = consulted.filter(function (r) { return !r.verifiedOn; });
    var dayList = [];
    for (var d = Math.floor((t.arrival - t.drive) / 1440); d <= Math.floor((t.arrival + (t.unload || 0) + (t.out || 0)) / 1440); d++) dayList.push(d);
    var holidaysHit = dayList.filter(function (d) { return holidaySet[d]; }).map(function (d) { return fmtDay(d) + " (" + holidaySet[d] + ")"; });

    var notes = [];
    if (t.unload === null) notes.push("The trip out of the city after unloading was NOT checked: enter unloading time and minutes to leave.");
    if (t.route.length && t.unload !== null) notes.push("The drive back through " + t.route.join(", ") + " after leaving " + t.area + " was NOT checked: only the way in passes the route cities. Plan the return run on its own.");
    if (!t.route.length) notes.push("Only the delivery city was checked. Roads in other cities on the way can be under their own ban: list them under \u201croute cities\u201d.");
    if (!state.holidays.length) notes.push("Your holiday list is empty, so every date is treated as an ordinary day.");
    else if (!holidaysHit.length) notes.push("No date of this run is in your holiday list, so it is treated as an ordinary day.");
    else notes.push("Treated as a holiday (from your list): " + holidaysHit.join(", ") + ".");
    Object.keys(areaRows).forEach(function (a) {
      var r = areaRows[a];
      if (!r.noData && r.own === 0) notes.push(a + " has no row of its own: only the region-wide row is applied. The city may have its own ordinance hours.");
      if (r.skippedCargo.length) notes.push(a + ": " + r.skippedCargo.length + " row(s) not applied because \u201c" + t.cargo + "\u201d is listed as exempt cargo in that row. Carry proof of the cargo; whether the exemption is still in force is your table's claim.");
      if (!r.noData && !r.used.length && !r.skippedCargo.length) notes.push(a + ": no row covers a " + t.kg.toLocaleString("en-US") + " kg truck (rows cover " + r.skippedWeight.map(bandText).join("; ") + ").");
    });
    if (!t.plate) notes.push("No plate entered, so no exemption permit was considered.");

    var verdict = noData.length ? "nodata" : desired.clear ? "clear" : "blocked";
    return { verdict: verdict, trip: t, noData: noData, desired: desired, windows: windows, next: noData.length ? null : next,
      dispatchAt: t.arrival - t.drive, unverified: unverified, consulted: consulted, notes: notes, areaRows: areaRows };
  }

  function bandText(r) { return "over " + r.overKg.toLocaleString("en-US") + " kg" + (r.upToKg === null ? "" : " up to " + r.upToKg.toLocaleString("en-US") + " kg"); }
  function daysText(r) {
    var d = r.days.slice().sort();
    if (d.join() === "1,2,3,4,5,6") return "Mon\u2013Sat";
    if (d.join() === "0,1,2,3,4,5,6") return "every day";
    if (d.join() === "1,2,3,4,5") return "Mon\u2013Fri";
    return d.map(function (x) { return DAY_NAMES[x]; }).join(", ");
  }

  var api = {
    MMDA_AREA: MMDA_AREA, METRO_MANILA: METRO_MANILA, DAY_NAMES: DAY_NAMES, SEARCH_DAYS: SEARCH_DAYS, EXPIRY_WARN_DAYS: EXPIRY_WARN_DAYS,
    normKey: normKey, isMetroManila: isMetroManila, parseKg: parseKg, parseMinutes: parseMinutes, parseClock: parseClock, fmtClock: fmtClock,
    parseWindows: parseWindows, parseDate: parseDate, fmtDay: fmtDay, fmtAbs: fmtAbs, weekday: weekday,
    validateRule: validateRule, validatePermit: validatePermit, parseState: parseState, emptyState: emptyState, seedState: seedState,
    knownAreas: knownAreas, lookalikes: lookalikes, canonicalArea: canonicalArea, plateKey: plateKey, cargoList: cargoList, cargoOptions: cargoOptions,
    rowsFor: rowsFor, banIntervals: banIntervals, permitFor: permitFor, permitStatus: permitStatus, readTrip: readTrip, legs: legs, plan: plan,
    bandText: bandText, daysText: daysText
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  root.TruckBan = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
