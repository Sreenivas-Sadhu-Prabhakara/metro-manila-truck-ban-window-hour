/* Page wiring for the truck-ban planner. All rules live in engine.js (window.TruckBan).
   Data is kept in this browser's localStorage only; nothing leaves the page. */
(function () {
  "use strict";
  var E = window.TruckBan, KEY = "omsme-mm-truck-ban-v1";
  var $ = function (id) { return document.getElementById(id); };
  var state, locked = false, editingRule = null, editingPermit = null;

  function el(tag, cls, kids) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach(function (k) {
      if (k == null || k === false) return;
      n.appendChild(typeof k === "string" ? document.createTextNode(k) : k);
    });
    return n;
  }
  function btn(text, cls, onClick) { var b = el("button", "btn " + cls, text); b.type = "button"; b.addEventListener("click", onClick); return b; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function showErrors(box, errs) { clear(box); if (errs.length) box.appendChild(el("ul", null, errs.map(function (e) { return el("li", null, e); }))); }
  function dl(pairs) {
    return el("dl", null, pairs.filter(function (p) { return p[1] !== "" && p[1] != null; }).map(function (p) { return el("div", null, [el("dt", null, p[0]), el("dd", null, String(p[1]))]); }));
  }
  function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* "today" is read at the moment it is needed, never kept from page load. */
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmtKg(n) { return n.toLocaleString("en-US") + " kg"; }

  /* ---------------- storage: refuse damaged data, change memory only after a save ---------------- */

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { storeNote("This browser does not allow saving, so whatever you enter is lost when you close the page."); }
    if (raw === null) return E.seedState();
    var parsed = null, why;
    try { parsed = E.parseState(JSON.parse(raw)); } catch (e) { why = ["the saved text is cut off or not JSON"]; }
    if (parsed && parsed.ok) return parsed.state;
    locked = true;
    brokenNote(raw, why || parsed.errors);
    return E.seedState();
  }
  function storeNote(text, kids) {
    var n = clear($("store-note")); n.hidden = false;
    n.appendChild(el("p", null, text)); (kids || []).forEach(function (k) { n.appendChild(k); });
  }
  function brokenNote(raw, errs) {
    storeNote("The data saved in this browser could not be read, so it was NOT loaded and nothing will be saved over it. Reasons: " + errs.slice(0, 4).join("; ") + ". Download it to keep a copy, then either load a good backup file (Ban schedule tab) or start fresh.", [
      el("div", "btnrow", [
        btn("Download the unreadable data", "ghost", function () { download(raw, "truck-ban-planner-unreadable.txt", "text/plain"); }),
        btn("Discard it and start fresh", "ghost", function () {
          if (!confirm("Discard the unreadable saved data and start with the default table?")) return;
          locked = false; $("store-note").hidden = true; commit(E.seedState());
        })
      ])
    ]);
  }
  function commit(next) {
    if (locked) { alert("Saving is off until you deal with the unreadable saved data shown at the top of the page."); return false; }
    try { localStorage.setItem(KEY, JSON.stringify(next)); }
    catch (e) { storeNote("NOT SAVED: this browser refused to store the change, so it was not made. Save a backup file and free some space."); return false; }
    state = next; renderAll(); return true;
  }
  /* Another tab of this same browser saved: read it, so this tab does not write over it. */
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY || locked) return;
    var s = load(); if (!locked) { state = s; renderAll(); }
  });
  function download(text, name, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------------- tabs ---------------- */

  var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-tab]"));
  function showTab(name) {
    tabs.forEach(function (t) {
      var on = t.dataset.tab === name;
      t.setAttribute("aria-selected", on ? "true" : "false"); t.tabIndex = on ? 0 : -1;
      $("panel-" + t.dataset.tab).hidden = !on;
    });
    renderAll();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { showTab(t.dataset.tab); });
    t.addEventListener("keydown", function (e) {
      var step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      var to = tabs[(i + step + tabs.length) % tabs.length]; to.focus(); showTab(to.dataset.tab);
    });
  });

  /* ---------------- planner ---------------- */

  function fillSelect(sel, opts) {
    var keep = sel.value; clear(sel);
    opts.forEach(function (o) { var op = el("option", null, o[1]); op.value = o[0]; sel.appendChild(op); });
    sel.value = opts.some(function (o) { return o[0] === keep; }) ? keep : "";
  }
  function renderPlanInputs() {
    var areas = E.knownAreas(state);
    fillSelect($("t-area"), [["", "Pick the delivery city"]].concat(areas.map(function (a) { return [a, a + (E.isMetroManila(a) ? "" : " (outside Metro Manila)")]; })));
    fillSelect($("t-cargo"), [["", "General cargo (no exemption)"]].concat(E.cargoOptions(state).map(function (c) { return [c, c + " (exempt in some rows)"]; })));
    var dlist = clear($("area-list"));
    [E.MMDA_AREA].concat(areas).forEach(function (a) { var o = el("option"); o.value = a; dlist.appendChild(o); });
  }
  function tripInput() {
    return {
      area: $("t-area").value, route: E.cargoList($("t-route").value), kgText: $("t-kg").value, plate: $("t-plate").value, cargo: $("t-cargo").value,
      date: $("t-date").value, time: $("t-time").value, driveText: $("t-drive").value, inCityText: $("t-incity").value,
      unloadText: $("t-unload").value, outText: $("t-out").value
    };
  }
  function renderPlan() {
    var areas = E.knownAreas(state), a = $("t-area").value;
    var look = a ? E.lookalikes(a, areas) : [];
    $("t-area-look").textContent = look.length ? "Look-alike spelling in your table: " + look.join(", ") + ". If it is the same city, merge the rows under one name." : "";
    var p = E.plan(state, tripInput()), out = clear($("result")), res = el("div", "res");
    out.appendChild(res);
    if (p.verdict === "error") {
      res.appendChild(el("div", "verdict error", [el("div", "k", "Cannot plan yet"), el("div", "sub", "Fill in or correct:")]));
      res.appendChild(el("ul", null, p.errors.map(function (e) { return el("li", null, e); })));
      return;
    }
    var t = p.trip, day0 = Math.floor(t.arrival / 1440) * 1440;
    if (p.verdict === "nodata") {
      res.appendChild(el("div", "verdict nodata", [el("div", "k", "Not in this tool's data"), el("div", "v", "No answer"),
        el("div", "sub", "Your table has no ban row for " + p.noData.join(", ") + ". This is NOT a clear slot. Add the city's hours on the Ban schedule tab, with their source.")]));
    } else if (p.verdict === "blocked") {
      res.appendChild(el("div", "verdict blocked", [el("div", "k", "Blocked in your table"), el("div", "v", "Arrival " + E.fmtAbs(t.arrival) + " hits a ban"),
        el("div", "sub", p.next === null ? "No clear arrival in the next " + E.SEARCH_DAYS + " days in your table." :
          "Next clear arrival " + E.fmtAbs(p.next) + ", dispatch from the depot at " + E.fmtAbs(p.next - t.drive) + ".")]));
    } else {
      res.appendChild(el("div", "verdict clear", [el("div", "k", "Clear in your table"), el("div", "v", "Arrive " + E.fmtAbs(t.arrival)),
        el("div", "sub", "Dispatch from the depot at " + E.fmtAbs(p.dispatchAt) + ".")]));
    }
    res.appendChild(el("p", "src", "Run checked: " + t.area + (t.route.length ? " via " + t.route.join(", ") : "") + ", " + fmtKg(t.kg) +
      (t.plate ? ", plate " + t.plate : "") + ", cargo: " + (t.cargo || "general") + ", drive " + t.drive + " min (" + t.inCity + " in " + t.area + ")" +
      (t.unload === null ? ", return not checked" : ", unload " + t.unload + " min, " + t.out + " min to leave") + ". Worked out " + todayStr() + "."));
    if (p.verdict !== "nodata") {
      res.appendChild(el("div", "stamp", p.unverified.length
        ? "UNVERIFIED: this result rests on " + p.unverified.length + " row" + (p.unverified.length === 1 ? "" : "s") + " not confirmed with the city. Confirm the hours before you dispatch."
        : "Every row used has a confirmation date. Hours can change without notice: confirm with the city before you rely on it."));
    }

    if (p.desired.conflicts.length && p.verdict !== "nodata") {
      res.appendChild(el("h3", null, "At " + E.fmtClock(t.arrival) + " the truck meets"));
      res.appendChild(el("ul", null, p.desired.conflicts.map(function (c) {
        var b = c.ban, w = E.fmtClock(b.win.start) + "\u2013" + (b.win.end === 1440 ? "24:00" : E.fmtClock(b.win.end));
        var line = [el("span", "t", E.fmtClock(c.leg.from) + "\u2013" + E.fmtClock(c.leg.to)), " " + c.leg.name.toLowerCase() + " in " + b.area +
          ": inside the " + w + " ban of " + E.DAY_NAMES[E.weekday(b.day)] + " " + E.fmtDay(b.day) + " (row: " + b.rule.area + ", " + E.bandText(b.rule) + ")."];
        if (c.permit) line.push(" Lifted by permit " + (c.permit.permitNo || "(no number)") + ", valid " + c.permit.validFrom + " to " + c.permit.validTo + ".");
        else if (c.nearPermit) line.push(" Permit " + (c.nearPermit.permitNo || "(no number)") + " for this plate does NOT cover it: valid " + c.nearPermit.validFrom + " to " + c.nearPermit.validTo + " (to 23:59).");
        else if (t.plate) {
          var other = state.permits.filter(function (pm) { return E.plateKey(pm.plate) === E.plateKey(t.plate); });
          if (other.length) line.push(" This plate's permit" + (other.length > 1 ? "s are" : " is") + " for " + other.map(function (pm) { return pm.area; }).join(", ") +
            ", not for \u201c" + b.rule.area + "\u201d, so it does not lift this row.");
        }
        return el("li", null, line);
      })));
    }

    if (p.verdict !== "nodata") {
      res.appendChild(el("h3", null, "Clear arrival windows on " + E.DAY_NAMES[E.weekday(day0 / 1440)] + " " + E.fmtDay(day0 / 1440)));
      if (!p.windows.length) res.appendChild(el("p", "empty", "None on this date."));
      else res.appendChild(el("ul", null, p.windows.map(function (w) {
        var prev = w.dispatchTo < day0 ? " (the day before)" : w.dispatchFrom < day0 ? " (starting the day before)" : "";
        return el("li", null, ["Arrive ", el("span", "t", E.fmtClock(w.arriveFrom) + "\u2013" + E.fmtClock(w.arriveTo)), w.arriveTo === day0 + 1439 ? " (continues past midnight)" : "",
          " \u00b7 dispatch ", el("span", "t", E.fmtClock(w.dispatchFrom) + "\u2013" + E.fmtClock(w.dispatchTo)), prev]);
      })));
    }

    if (p.consulted.length) {
      res.appendChild(el("h3", null, "Rows this answer rests on"));
      res.appendChild(el("ul", null, p.consulted.map(function (r) {
        return el("li", null, [el("span", "flag " + (r.verifiedOn ? "ok" : "warn"), r.verifiedOn ? "CONFIRMED " + r.verifiedOn : "UNVERIFIED"), " " + r.area + ": " + E.bandText(r) + ", " + E.daysText(r) +
          (r.exceptHolidays ? " except holidays" : " incl. holidays") + ", " + r.windows + ".", el("div", "src", "Source (" + r.sourceDate + "): " + r.source)]);
      })));
    }
    res.appendChild(el("h3", null, "Read before you dispatch"));
    res.appendChild(el("ul", null, p.notes.concat(["Checked against your table only. Road closures, EDSA lane rules and port terminal appointment booking are not in it."]).map(function (n) { return el("li", null, n); })));
  }
  $("t-now").addEventListener("click", function () {
    var d = new Date();
    $("t-date").value = todayStr();
    $("t-time").value = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    renderPlan();
  });
  ["t-area", "t-route", "t-kg", "t-plate", "t-cargo", "t-date", "t-time", "t-drive", "t-incity", "t-unload", "t-out"].forEach(function (id) {
    $(id).addEventListener("input", renderPlan); $(id).addEventListener("change", renderPlan);
  });
  $("print-plan").addEventListener("click", function () { window.print(); });

  /* ---------------- ban schedule ---------------- */

  var dayBoxes = E.DAY_NAMES.map(function (n, i) {
    var cb = el("input"); cb.type = "checkbox"; cb.id = "r-day-" + i; cb.value = String(i);
    $("r-days").appendChild(el("label", "check", [cb, " " + n]));
    return cb;
  });
  function setRuleForm(r) {
    editingRule = r ? r.id : null;
    $("r-area").value = r ? r.area : ""; $("r-windows").value = r ? r.windows : "";
    $("r-over").value = r ? String(r.overKg) : ""; $("r-upto").value = r && r.upToKg !== null ? String(r.upToKg) : "";
    dayBoxes.forEach(function (cb, i) { cb.checked = r ? r.days.indexOf(i) >= 0 : i >= 1; });
    $("r-hol").checked = r ? r.exceptHolidays : true;
    $("r-cargo").value = r ? r.exemptCargo : ""; $("r-source").value = r ? r.source : "";
    $("r-sdate").value = r ? r.sourceDate : ""; $("r-ver").value = r ? r.verifiedOn : ""; $("r-note").value = r ? r.note : "";
    $("rule-form-title").textContent = r ? "Correct the row for " + r.area : "Add a ban row";
    $("r-save").textContent = r ? "Save correction" : "Add row"; $("r-cancel").hidden = !r;
    clear($("r-err"));
  }
  function kgField(text, label, allowBlank, allowZero) {
    var s = String(text).trim();
    if (s === "") return allowBlank ? { ok: true, value: null } : { ok: false, error: label + ": enter a weight (0 for every truck)." };
    if (allowZero && s === "0") return { ok: true, value: 0 };
    var r = E.parseKg(s);
    return r.ok ? r : { ok: false, error: label + ": " + r.error };
  }
  $("r-save").addEventListener("click", function () {
    var errs = [], over = kgField($("r-over").value, "Over", false, true), upto = kgField($("r-upto").value, "Up to", true, false);
    if (!over.ok) errs.push(over.error); if (!upto.ok) errs.push(upto.error);
    var typed = $("r-area").value.trim();
    var r = {
      id: editingRule || newId("r"), area: typed ? E.canonicalArea(state, typed) : "", overKg: over.ok ? over.value : -1, upToKg: upto.ok ? upto.value : null,
      days: dayBoxes.filter(function (c) { return c.checked; }).map(function (c) { return +c.value; }), exceptHolidays: $("r-hol").checked,
      windows: $("r-windows").value.trim(), exemptCargo: $("r-cargo").value.trim(), source: $("r-source").value.trim(),
      sourceDate: $("r-sdate").value, verifiedOn: $("r-ver").value, note: $("r-note").value.trim()
    };
    if (over.ok && upto.ok) errs = errs.concat(E.validateRule(r));
    if (r.verifiedOn && r.verifiedOn > todayStr()) errs.push("The confirmed-on date is in the future.");
    if (errs.length) { showErrors($("r-err"), errs); return; }
    var next = clone(state), i = next.rules.findIndex(function (x) { return x.id === r.id; });
    var orphans = [];
    if (i >= 0) {
      var oldKey = E.normKey(next.rules[i].area);
      if (oldKey !== E.normKey(r.area) && next.rules.filter(function (x, j) { return j !== i && E.normKey(x.area) === oldKey; }).length === 0)
        orphans = next.permits.filter(function (p) { return E.normKey(p.area) === oldKey; });
      next.rules[i] = r;
    } else next.rules.push(r);
    if (orphans.length && !confirm(orphans.length + " permit(s) name " + state.rules[i].area + ", which will have no row left after this change, so they will lift nothing. Save anyway?")) return;
    if (commit(next)) setRuleForm(null);
  });
  $("r-cancel").addEventListener("click", function () { setRuleForm(null); });

  function renderRules() {
    var list = clear($("rule-list")), areas = E.knownAreas(state);
    var rows = state.rules.slice().sort(function (a, b) { return a.area.localeCompare(b.area) || a.overKg - b.overKg; });
    if (!rows.length) list.appendChild(el("p", "empty", "No rows. Every city will read as \u201cnot in this tool's data\u201d until you add its hours."));
    rows.forEach(function (r) {
      list.appendChild(el("div", "item " + (r.verifiedOn ? "ok" : "unv"), [
        el("h3", null, [r.area + " ", el("span", "flag " + (r.verifiedOn ? "ok" : "warn"), r.verifiedOn ? "CONFIRMED " + r.verifiedOn : "UNVERIFIED \u2014 check current rules")]),
        dl([["Trucks", E.bandText(r)], ["Days", E.daysText(r) + (r.exceptHolidays ? ", not on holidays" : ", holidays too")], ["Ban", r.windows],
          ["Exempt cargo", r.exemptCargo], ["Source", r.source], ["Source date", r.sourceDate], ["Note", r.note]]),
        el("div", "btnrow", [btn("Correct", "ghost", function () { setRuleForm(r); $("r-area").focus(); }),
          btn("Delete", "ghost", function () {
            if (!confirm("Delete the " + r.area + " row (" + r.windows + ")?")) return;
            var next = clone(state); next.rules = next.rules.filter(function (x) { return x.id !== r.id; }); commit(next);
          })])
      ]));
    });
    var look = clear($("rule-look")), seen = {};
    state.rules.forEach(function (r) {
      E.lookalikes(r.area, areas).forEach(function (o) {
        var k = [E.normKey(r.area), E.normKey(o)].sort().join("|");
        if (seen[k]) return; seen[k] = 1;
        look.appendChild(el("div", "note", "\u201c" + r.area + "\u201d looks like \u201c" + o + "\u201d. If they are the same city, correct the rows to one spelling, or the planner treats them as two places."));
      });
    });
    var hl = clear($("h-list")), hs = state.holidays.slice().sort(function (a, b) { return a.date.localeCompare(b.date); });
    if (!hs.length) hl.appendChild(el("li", "empty", "No holidays listed: every date is treated as an ordinary day."));
    hs.forEach(function (h) {
      hl.appendChild(el("li", null, [el("span", null, h.date + " (" + E.DAY_NAMES[E.weekday(E.parseDate(h.date))] + ") " + (h.name || "")),
        btn("Remove", "ghost", function () { var next = clone(state); next.holidays = next.holidays.filter(function (x) { return x.date !== h.date; }); commit(next); })]));
    });
  }
  $("h-add").addEventListener("click", function () {
    var d = $("h-date").value, n = $("h-name").value.trim();
    if (E.parseDate(d) === null) return showErrors($("h-err"), ["Pick the date."]);
    if (state.holidays.some(function (h) { return h.date === d; })) return showErrors($("h-err"), [d + " is already in the list."]);
    var next = clone(state); next.holidays.push({ date: d, name: n });
    if (commit(next)) { $("h-date").value = ""; $("h-name").value = ""; clear($("h-err")); }
  });

  $("b-export").addEventListener("click", function () { download(JSON.stringify(state, null, 1), "truck-ban-planner-backup-" + todayStr() + ".json", "application/json"); });
  $("b-import").addEventListener("change", function () {
    var f = this.files[0], input = this; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      input.value = "";
      var parsed;
      try { parsed = E.parseState(JSON.parse(rd.result)); } catch (e) { parsed = { ok: false, errors: ["the file is empty, cut off or not JSON"] }; }
      if (!parsed.ok) return showErrors($("b-err"), ["Not loaded, nothing changed: " + parsed.errors.slice(0, 6).join("; ")]);
      var s = parsed.state;
      if (!confirm("Replace everything in this browser with the file's " + s.rules.length + " ban rows, " + s.permits.length + " permits and " + s.holidays.length + " holidays?")) return;
      if (locked) { locked = false; $("store-note").hidden = true; }
      if (commit(s)) showErrors($("b-err"), []);
    };
    rd.onerror = function () { showErrors($("b-err"), ["The file could not be read. Nothing changed."]); };
    rd.readAsText(f);
  });

  /* ---------------- permits ---------------- */

  function setPermitForm(p) {
    editingPermit = p ? p.id : null;
    $("p-plate").value = p ? p.plate : ""; $("p-no").value = p ? p.permitNo : ""; $("p-area").value = p ? p.area : "";
    $("p-from").value = p ? p.validFrom : ""; $("p-to").value = p ? p.validTo : ""; $("p-note").value = p ? p.note : "";
    $("p-form-title").textContent = p ? "Correct permit for " + p.plate : "Add a permit";
    $("p-save").textContent = p ? "Save correction" : "Add permit"; $("p-cancel").hidden = !p;
    clear($("p-err"));
  }
  $("p-save").addEventListener("click", function () {
    var typed = $("p-area").value.trim();
    var p = { id: editingPermit || newId("p"), plate: $("p-plate").value.trim(), permitNo: $("p-no").value.trim(), area: typed ? E.canonicalArea(state, typed) : "",
      validFrom: $("p-from").value, validTo: $("p-to").value, note: $("p-note").value.trim() };
    var errs = E.validatePermit(p);
    if (errs.length) return showErrors($("p-err"), errs);
    var next = clone(state), i = next.permits.findIndex(function (x) { return x.id === p.id; });
    if (i >= 0) next.permits[i] = p; else next.permits.push(p);
    if (commit(next)) setPermitForm(null);
  });
  $("p-cancel").addEventListener("click", function () { setPermitForm(null); });

  function renderPermits() {
    var list = clear($("p-list")), today = E.parseDate(todayStr());
    var ps = state.permits.slice().sort(function (a, b) { return a.validTo.localeCompare(b.validTo); });
    if (!ps.length) list.appendChild(el("p", "empty", "No permits recorded. Without one, every ban row applies to every truck."));
    ps.forEach(function (p) {
      var st = E.permitStatus(p, today), hasRow = state.rules.some(function (r) { return E.normKey(r.area) === E.normKey(p.area); });
      var cls = st.code === "valid" ? "ok" : st.code === "soon" || st.code === "future" ? "unv" : "bad";
      list.appendChild(el("div", "item " + cls, [
        el("h3", null, [p.plate + " ", el("span", "flag " + (cls === "unv" ? "warn" : cls), st.text)]),
        dl([["Permit no.", p.permitNo || "(none entered)"], ["Area", p.area], ["Valid", p.validFrom + " to " + p.validTo + " (to 23:59)"], ["Note", p.note]]),
        hasRow ? null : el("p", "src", "No ban row in your table has the area \u201c" + p.area + "\u201d, so this permit lifts nothing in the planner. A city permit does not lift the region-wide MMDA row."),
        el("div", "btnrow", [btn("Correct", "ghost", function () { setPermitForm(p); $("p-plate").focus(); }),
          btn("Delete", "ghost", function () {
            if (!confirm("Delete the permit for " + p.plate + "?")) return;
            var next = clone(state); next.permits = next.permits.filter(function (x) { return x.id !== p.id; }); commit(next);
          })])
      ]));
    });
  }

  function renderAll() { renderPlanInputs(); renderPlan(); renderRules(); renderPermits(); }

  state = load();
  setRuleForm(null); setPermitForm(null);
  renderAll();
})();
