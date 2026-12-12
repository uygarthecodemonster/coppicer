/*
 * Direction A: Tactical map. Renders the three views from window.DEMO (synthetic data).
 * The frame is the same on every view: resources on top, the alert stack on the right,
 * the selection panel and the command card along the bottom. Only the stage changes with zoom.
 */
(function () {
  var D = window.DEMO, S = D.STATES, icon = window.icon;
  var view = document.body.getAttribute("data-view");
  var params = new URLSearchParams(location.search);
  var theme = params.get("theme");
  if (theme !== "light" && theme !== "dark") theme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", theme);

  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function href(v, t) { return v + ".html?theme=" + (t || theme); }
  function money(n) { return "$" + Number(n).toFixed(2); }
  function tone(state) {
    if (state === "failed" || state === "stuck") return "red";
    if (S[state] && S[state].needsYou) return "warm";
    if (state === "working") return "on";
    if (state === "done") return "done";
    if (state === "queued" || state === "blocked") return "wait";
    return "idle";
  }

  /* ---------- small parts ---------- */
  var SHAPES = {
    Lead: '<polygon points="14,1.5 25,7.75 25,20.25 14,26.5 3,20.25 3,7.75"/>',
    Specialist: '<rect x="3" y="3" width="22" height="22"/>',
    Worker: '<circle cx="14" cy="14" r="11.5"/>'
  };
  function tok(role, state, size, extra) {
    var s = size || 28;
    return '<span class="tok tone-' + tone(state) + (extra ? " " + extra : "") + '" style="--s:' + s + 'px" title="' + esc(role + ", " + S[state].label) + '">' +
      '<svg class="shape" viewBox="0 0 28 28">' + SHAPES[role] + "</svg>" + icon(S[state].icon, Math.round(s * 0.5)) + "</span>";
  }
  function pip(state) {
    var b;
    if (state === "approval") b = '<path d="M5.5 .5 10.5 5.5 5.5 10.5 .5 5.5Z" style="fill:var(--warm-fill);stroke:var(--warm-edge)"/>';
    else if (state === "review") b = '<path d="M5.5 1 10 5.5 5.5 10 1 5.5Z" style="fill:none;stroke:var(--warm);stroke-width:1.5"/>';
    else if (state === "capped") b = '<rect x=".75" y=".75" width="9.5" height="9.5" style="fill:none;stroke:var(--warm);stroke-width:1.5"/><path d="M4 3.5v4M7 3.5v4" style="stroke:var(--warm);stroke-width:1.5"/>';
    else if (state === "failed" || state === "stuck") b = '<rect x=".5" y=".5" width="10" height="10" style="fill:var(--red-fill);stroke:var(--red-fill)"/><path d="M3 3l5 5M8 3l-5 5" style="stroke:var(--red-ink);stroke-width:1.5"/>';
    else if (state === "working") b = '<rect x=".5" y=".5" width="10" height="10" style="fill:var(--text);stroke:var(--text)"/>';
    else if (state === "blocked") b = '<rect x=".75" y=".75" width="9.5" height="9.5" style="fill:none;stroke:var(--text-2);stroke-width:1.5"/><rect x="4" y="4" width="3" height="3" style="fill:var(--text-2)"/>';
    else if (state === "queued") b = '<rect x=".75" y=".75" width="9.5" height="9.5" style="fill:none;stroke:var(--text-2);stroke-width:1.5;stroke-dasharray:2 1.6"/>';
    else b = '<rect x=".75" y=".75" width="9.5" height="9.5" style="fill:none;stroke:var(--text-3)"/><path d="M3 5.7l1.8 1.8L8 4" style="fill:none;stroke:var(--text-3);stroke-width:1.2"/>';
    return '<svg class="pip" viewBox="0 0 11 11" aria-hidden="true">' + b + "</svg>";
  }
  var BUD_LABEL = { spend: "Spend", tokens: "Tokens", time: "Time", agents: "Agents", live: "Live slots", depth: "Depth", turns: "Turns", children: "Children" };
  function budValue(b) {
    if (b.unit === "$") return money(b.used) + " <i>/ " + money(b.cap) + "</i>";
    var unit = b.unit === "M tok" || b.unit === "min" ? " " + b.unit : "";
    return b.used + " <i>/ " + b.cap + unit + "</i>";
  }
  function bud(key, b) {
    var none = b.cap === 0;
    var hit = none || b.used >= b.cap;
    var pct = none ? 0 : Math.min(100, Math.round((b.used / b.cap) * 100));
    return '<div class="bud"><span class="cap">' + BUD_LABEL[key] + (hit ? '<span class="hit">' + (none ? "none" : "at cap") + "</span>" : "") + "</span>" +
      '<span class="mono">' + budValue(b) + "</span>" +
      '<div class="bar' + (hit ? " cap-hit" : "") + '"><i style="width:' + pct + '%"></i></div></div>';
  }
  function budgets(obj, keys, one) {
    return '<div class="budgets' + (one ? " one" : "") + '">' + keys.filter(function (k) { return obj[k]; }).map(function (k) { return bud(k, obj[k]); }).join("") + "</div>";
  }
  function stateCounts(projectId) {
    var p = D.project(projectId), counts = {};
    if (!p.team) return counts;
    if (p.team === "m-7f3a") D.agents.forEach(function (a) { counts[a.state] = (counts[a.state] || 0) + 1; });
    else counts = D.team(p.team).counts || {};
    return counts;
  }
  function orderedStates(counts) { return Object.keys(S).filter(function (k) { return counts[k]; }); }

  /* ---------- frame: top ---------- */
  function top() {
    var g = D.global;
    var other = theme === "dark" ? "light" : "dark";
    return '<header class="top">' +
      '<a class="mark" href="' + href("overview") + '">Conductor</a>' +
      '<span class="gap"></span>' +
      topRest(g, other);
  }
  function zoombar(tag, ruled) {
    var cur = { overview: 1, project: 2, agent: 4 }[view];
    var zoom = [
      [1, "All projects", "overview"], [2, "ledger-api", "project"], [3, "Payments migration", "project"], [4, "refunds", "agent"]
    ].map(function (z) {
      return '<a class="' + (z[0] === cur ? "cur" : "") + '" href="' + href(z[2]) + '"><b>' + z[0] + "</b>" + (z[0] === 3 ? '<span title="' + z[1] + '">team</span>' : z[1]) + "</a>";
    }).join(icon("chevron-right", 13));
    return '<div class="zoombar' + (ruled ? " ruled" : "") + '"><nav class="zoom" aria-label="Zoom level">' + zoom + '</nav><span class="ztag">' + tag + "</span></div>";
  }
  function topRest(g, other) {
    return '<div class="res">' +
        '<div class="meter" title="Spend today against the daily cap"><span class="cap">Spend today</span><span class="mono">' + money(g.spend.usedUsd) + " <i>/ " + money(g.spend.capUsd) + "</i></span>" +
          '<div class="bar"><i style="width:' + Math.round((g.spend.usedUsd / g.spend.capUsd) * 100) + '%"></i></div></div>' +
        '<div class="meter" title="Agents running now against the cap"><span class="cap">Live agents</span><span class="mono">' + g.agents.live + " <i>/ " + g.agents.cap + "</i></span>" +
          '<div class="bar"><i style="width:' + Math.round((g.agents.live / g.agents.cap) * 100) + '%"></i></div></div>' +
        '<a class="needs" href="' + href("agent") + '" title="Jump to the next thing that needs you">' + icon("hand", 15) + "Needs you <b>" + g.needsYou + "</b></a>" +
        '<span class="pulse" title="Repository signals are read from repo-pulse">' + icon("activity", 14) + 'repo-pulse <span class="long">' + esc(g.repoPulse.freshness) + "</span></span>" +
        '<span class="clock mono">' + g.clock + "</span>" +
      "</div>" +
      '<div class="ctl">' +
        '<span class="btn" role="button" title="Hold every agent at its next tool call">' + icon("pause", 14) + "Hold<kbd>H</kbd></span>" +
        '<span class="btn stop" role="button" title="Stop every agent now">' + icon("octagon-x", 14) + "Stop all<kbd>Shift K</kbd></span>" +
        '<a class="btn icon" href="' + href(view, other) + '" title="Switch to the ' + other + ' theme" aria-label="Switch to the ' + other + ' theme">' + icon(theme === "dark" ? "sun" : "moon", 15) + "</a>" +
      "</div></header>";
  }

  /* ---------- frame: alert stack ---------- */
  var HINTS = {
    approval: [["A", "approve"], ["D", "deny"], ["Enter", "open"]],
    stuck: [["Enter", "open"], ["R", "recall"]],
    failed: [["Enter", "open"], ["R", "recall"]],
    review: [["Enter", "review"], ["M", "merge"]],
    capped: [["Enter", "raise cap"], ["R", "recall"]]
  };
  function alerts() {
    var items = D.attention.map(function (a, i) {
      var t = tone(a.kind), curr = i === 0;
      var hints = curr ? '<div class="al-a">' + HINTS[a.kind].map(function (h) { return "<span><kbd>" + h[0] + "</kbd>" + h[1] + "</span>"; }).join("") + "</div>" : "";
      var inner = '<div class="al-k">' + icon(S[a.kind].icon, 14) + "<span>" + esc(S[a.kind].label) + '</span><span class="where">' + esc(a.project) + '</span><span class="age">' + esc(a.age) + "</span></div>" +
        '<div class="al-t">' + esc(a.title) + "</div>" +
        '<div class="al-d mono">' + esc(a.detail) + "</div>" + hints;
      var cls = "al tone-" + t + (curr ? " cur" : "");
      return "<li>" + (curr ? '<a class="' + cls + '" href="' + href("agent") + '">' + inner + "</a>" : '<div class="' + cls + '">' + inner + "</div>") + "</li>";
    }).join("");
    var events = D.events.slice(0, 5).map(function (e) {
      return '<li><span class="mono">' + e.t + "</span><span><em>" + esc(e.project) + "</em> " + esc(e.text) + "</span></li>";
    }).join("");
    return '<aside class="alerts" aria-label="Needs you">' +
      '<div class="ah"><span class="cap">Needs you</span><span class="n">' + D.attention.length + '</span><span class="keys"><kbd>Space</kbd>next <span class="back"><kbd>Shift Space</kbd> back</span></span></div>' +
      "<ol>" + items + "</ol>" +
      '<div class="eh cap">Recent, no action needed</div><ul class="events">' + events + "</ul></aside>";
  }

  /* ---------- frame: bottom band ---------- */
  function verbs(list) {
    return '<div class="verbs">' + list.map(function (v) {
      var cls = "verb" + (v.off ? " off" : "") + (v.hot ? " hot" : "") + (v.danger && !v.off ? " danger" : "");
      return '<span class="' + cls + '" role="button"' + (v.off ? ' aria-disabled="true"' : "") + ' title="' + esc(v.note) + '">' + icon(v.icon, 15) +
        "<span>" + v.label + "<small>" + esc(v.note) + "</small></span><kbd>" + v.key + "</kbd></span>";
    }).join("") + "</div>";
  }
  function commandCard() {
    var unit = view !== "overview";
    var list = [
      { key: "N", label: "Create team", icon: "users", off: unit, note: unit ? "select a territory" : "in ledger-api" },
      { key: "G", label: "Assign goal", icon: "target", off: !unit, note: unit ? "redirect this unit" : "select a team or unit" },
      { key: "X", label: "Split", icon: "split", off: true, note: unit ? "no child budget" : "select a unit" },
      { key: "W", label: "Spawn", icon: "plus", off: true, note: unit ? "depth 3 of 3" : "select a unit" },
      { key: "P", label: "Pause", icon: "pause", note: unit ? "this unit" : "team, 6 live" },
      { key: "A", label: "Approve", icon: "check", hot: true, note: unit ? "the migration" : "1 waiting" },
      { key: "M", label: "Merge", icon: "git-merge", off: true, note: unit ? "not done yet" : "nothing ready" },
      { key: "R", label: "Recall", icon: "undo-2", note: "stop, keep the work" },
      { key: "K", label: "Kill", icon: "octagon-x", danger: true, note: "stop now" }
    ];
    return '<div class="cmd"><div class="cmd-h"><span class="cap">Commands</span><span>dashed = not available for this selection</span></div>' + verbs(list) + "</div>";
  }
  function selection() {
    var team = D.team("m-7f3a"), p = D.project("ledger-api"), a = D.agent("adapter-refunds"), d = D.detail, head, body;
    if (view === "overview") {
      var counts = stateCounts("ledger-api");
      head = '<span class="cap">Territory</span><span class="what">northwind / ledger-api</span><span class="sub">' + p.lang + " · " + p.branch + " · last commit " + p.pulse.lastCommit + "</span>";
      body = '<div class="sel-b c3">' +
        "<div><span class=\"cap\">repo-pulse reports</span><p><b class=\"t-red\">" + icon("octagon-x", 13) + " CI failing</b> · " + p.pulse.openPrs + " open PRs, " + p.pulse.stalePrs + " stale · " + p.pulse.issues + " issues</p>" +
          '<span class="cap" style="margin-top:8px">Team</span><p><b>' + esc(team.name) + "</b> · " + esc(team.formation) + "</p><p>started " + team.started + " · " + team.elapsed + "</p><p class=\"xtra\">from " + esc(team.source) + "</p></div>" +
        '<div><span class="cap">Goal</span><p>' + esc(team.goal) + '</p><span class="cap" style="margin-top:8px">Units</span><div class="counts">' +
          orderedStates(counts).map(function (k) { return "<span>" + pip(k) + counts[k] + " " + S[k].label.toLowerCase() + "</span>"; }).join("") + "</div></div>" +
        "<div><span class=\"cap\">Team budgets</span>" + budgets(team.budget, ["spend", "tokens", "time", "agents", "live", "depth"]) + "</div></div>";
    } else if (view === "project") {
      head = '<span class="cap">Unit</span>' + tok(a.role, a.state, 22) + '<span class="what">refunds</span><span class="sub">' + a.role + " · depth " + a.depth + " of 3 · " + a.model + " · lead › adapter › refunds</span>";
      body = '<div class="sel-b c3">' +
        '<div><span class="cap">Goal</span><p>' + esc(a.goal) + '</p><span class="cap" style="margin-top:8px">Plot</span><span class="mono">' + esc(d.worktree) + '</span><span class="mono">' + esc(a.branch) + "</span></div>" +
        '<div><span class="cap">Now</span><p><b class="t-warm">' + icon("hand", 13) + " " + esc(a.now) + "</b></p><p>waiting " + a.waiting + " · checklist " + a.progress[0] + " of " + a.progress[1] + "</p>" +
          "<p>next: Apply the migration to the dev database</p><p>" + a.files + " files changed, +" + a.add + " −" + a.del + "</p></div>" +
        "<div><span class=\"cap\">Unit budgets</span>" + budgets(d.budget, ["spend", "time", "turns", "children"]) + "</div></div>";
    } else {
      var rows = [["Lead", [D.agent("lead")]], ["Specialists", D.childrenOf("lead")], ["Workers", D.agents.filter(function (x) { return x.depth === 3; })]];
      head = '<span class="cap">Unit</span>' + tok(a.role, a.state, 22) + '<span class="what">refunds</span><span class="sub">in ' + esc(team.name) + " · " + D.agents.length + " units · started " + team.started + " · " + team.elapsed + "</span>";
      body = '<div class="sel-b c3">' +
        '<div><span class="cap">Where it stands in the formation</span><div class="mini">' + rows.map(function (r) {
          return '<div><span class="cap">' + r[0] + "</span>" + r[1].map(function (x) { return tok(x.role, x.state, 20, x.id === a.id ? "me" : ""); }).join("") + "</div>";
        }).join("") + "</div></div>" +
        "<div><span class=\"cap\">Unit budgets</span>" + budgets(d.budget, ["spend", "time", "turns", "children"], true) + "</div>" +
        "<div><span class=\"cap\">Team budgets</span>" + budgets(team.budget, ["spend", "agents", "live", "depth"]) + "</div></div>";
    }
    return '<div class="sel"><div class="sel-h">' + head + "</div>" + body + "</div>";
  }
  function band() { return '<footer class="band">' + selection() + commandCard() + "</footer>"; }

  function gridBg() {
    var d = "";
    for (var x = 40; x < 1500; x += 40) d += "M" + x + " 0V1000";
    for (var y = 40; y < 1000; y += 40) d += "M0 " + y + "H1500";
    return '<svg class="gridbg" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function legend(hint) {
    var keys = ["approval", "review", "capped", "failed", "working", "blocked", "queued", "done"];
    var names = { approval: "needs approval", review: "ready to review", capped: "paused at budget", failed: "failed or stuck", working: "working", blocked: "blocked", queued: "queued", done: "done" };
    return '<div class="legend"><span class="cap">Unit marks</span>' + keys.map(function (k) { return "<span>" + pip(k) + names[k] + "</span>"; }).join("") + '<span class="hint">' + hint + "</span></div>";
  }

  /* ---------- zoom 1: the map ---------- */
  // Position is by owner, so it means something and never moves: each owner is a region, each repository a fixed place in it.
  var PLACE = { "ledger-api": [5, 13], storefront: [25, 32], "pixel-forge": [67, 16], "field-notes": [5, 59.5], "tide-charts": [23, 76], "docs-site": [58, 59], "infra-scripts": [74, 75] };
  var REGIONS = [
    { owner: "northwind", pts: "2,8 58,8 60,33 56,53 2,51", at: [4, 8] },
    { owner: "lumen", pts: "63,8 98,8 98,42 65,46 62,30", at: [65, 8] },
    { owner: "kestrel", pts: "2,56 50,58 51,92 2,92", at: [4, 56.2] },
    { owner: "harbor", pts: "54,58 66,50 98,47 98,92 55,92", at: [70, 49.6] }
  ];
  function isle(p, selected) {
    var r = [0, 26, 37, 50][p.map.size], pad = 9, size = 2 * r + 2 * pad, c = size / 2;
    var seed = 0, i;
    for (i = 0; i < p.id.length; i++) seed += p.id.charCodeAt(i) * (i + 3);
    var a = (seed % 17) / 17 * 6.283, b = (seed % 29) / 29 * 6.283, rings = p.map.size + 1, paths = "";
    for (var k = 0; k < rings; k++) {
      var scale = 1 - k * (0.8 / rings), dd = "";
      for (var t = 0; t <= 60; t++) {
        var th = (t / 60) * 6.2832, rr = r * scale * (1 + 0.085 * Math.sin(2 * th + a) + 0.05 * Math.sin(3 * th + b + k));
        dd += (t ? "L" : "M") + (c + rr * Math.cos(th)).toFixed(1) + " " + (c + rr * Math.sin(th)).toFixed(1);
      }
      paths += '<path class="' + (k === 0 ? "shore" : "") + '" d="' + dd + 'Z"/>';
    }
    var br = "";
    if (selected) {
      var m = 1, n = size - 1, L = 11;
      br = '<g class="brackets"><path d="M' + m + " " + (m + L) + "V" + m + "H" + (m + L) + '"/><path d="M' + (n - L) + " " + m + "H" + n + "V" + (m + L) + '"/><path d="M' + n + " " + (n - L) + "V" + n + "H" + (n - L) + '"/><path d="M' + (m + L) + " " + n + "H" + m + "V" + (n - L) + '"/></g>';
    }
    var mark = p.team ? tok("Lead", p.state, p.map.size === 1 ? 24 : 28) : '<span class="dot"></span>';
    return '<span class="isle" style="width:' + size + "px;height:" + size + 'px"><svg class="rings" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '" aria-hidden="true">' + paths + br + "</svg>" + mark + "</span>";
  }
  function territory(p) {
    var t = tone(p.state), selected = p.id === "ledger-api", counts = stateCounts(p.id), team = p.team ? D.team(p.team) : null;
    var pips = "";
    orderedStates(counts).forEach(function (k) { for (var i = 0; i < counts[k]; i++) pips += pip(k); });
    var ci = p.pulse.ci === "failing" ? '<span class="bad">' + icon("octagon-x", 11) + "CI failing</span>" : p.pulse.ci === "none" ? "<span>no CI</span>" : "<span>CI " + p.pulse.ci + "</span>";
    var prs = "<span>" + p.pulse.openPrs + (p.pulse.openPrs === 1 ? " PR" : " PRs") + (p.pulse.stalePrs ? ", " + p.pulse.stalePrs + " stale" : "") + "</span>";
    var needs = p.agents.needsYou ? '<span class="more">' + p.agents.needsYou + (p.agents.needsYou === 1 ? " needs you" : " need you") + "</span>" : "";
    var label = '<div class="tl">' +
      '<div class="tn"><span>' + esc(p.name) + "</span><small>" + esc(p.lang) + "</small></div>" +
      '<div class="ts">' + icon(S[p.state].icon, 14) + esc(S[p.state].label) + needs + "</div>" +
      (team ? '<div class="tt">' + esc(team.name) + " · " + esc(team.elapsed) + "</div>" +
        '<div class="tu"><span class="pips">' + pips + "</span>" + p.agents.total + " units, " + p.agents.live + " live</div>"
        : '<div class="tt">' + esc(p.pulse.note || "") + "</div>") +
      '<div class="tp mono">' + ci + prs + (team ? '<span class="spend">' + money(p.spendUsd) + "</span>" : "<span>idle " + p.pulse.lastCommit.replace(" ago", "") + "</span>") + "</div></div>";
    var cls = "terr tone-" + t + (selected ? " sel" : "");
    var style = ' style="left:' + PLACE[p.id][0] + "%;top:" + PLACE[p.id][1] + '%"';
    var inner = isle(p, selected) + label;
    return selected ? '<a class="' + cls + '"' + style + ' href="' + href("project") + '">' + inner + "</a>" : '<div class="' + cls + '"' + style + ">" + inner + "</div>";
  }
  function overview() {
    var owners = {};
    D.projects.forEach(function (p) { owners[p.owner] = (owners[p.owner] || 0) + 1; });
    return '<main class="stage">' + gridBg() +
      '<div class="mapcanvas" id="mapcanvas">' +
      '<svg class="regions" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + REGIONS.map(function (r) { return '<polygon points="' + r.pts + '"/>'; }).join("") + "</svg>" +
      REGIONS.map(function (r) { return '<span class="rname" style="left:' + r.at[0] + "%;top:" + r.at[1] + '%">' + r.owner + "<small>" + owners[r.owner] + (owners[r.owner] === 1 ? " repo" : " repos") + "</small></span>"; }).join("") +
      zoombar(D.projects.length + " territories in 4 regions · " + D.teams.length + " teams · " + D.global.agents.live + " live units · a region is one owner, and a place never moves") +
      D.projects.map(territory).join("") + "</div>" +
      legend("<kbd>Enter</kbd> zoom into the selection &nbsp; <kbd>N</kbd> send a team") + "</main>";
  }

  function fitMap() {
    var canvas = document.getElementById("mapcanvas");
    if (!canvas) return;
    var W = canvas.parentNode.clientWidth, H = canvas.parentNode.clientHeight, s = Math.min(1.3, W / 1120, H / 670);
    canvas.style.transform = "translate(" + ((W - 1120 * s) / 2).toFixed(1) + "px," + ((H - 670 * s) / 2).toFixed(1) + "px) scale(" + s.toFixed(4) + ")";
  }

  /* ---------- zoom 2 and 3: the formation on its territory ---------- */
  function project() {
    var team = D.team("m-7f3a");
    return '<main class="stage">' + gridBg() +
      zoombar("each plot is one worktree · lines run from parent to child · ranks are depth", true) +
      '<div class="teamhead"><div class="th1"><span class="name">' + esc(team.name) + '</span><span class="meta">' + team.id + " · " + esc(team.formation) + " · started " + team.started + " · " + team.elapsed + '</span><span class="src">' + icon("activity", 13) + "from " + esc(team.source) + "</span></div>" +
      '<div class="th2">' + ["spend", "tokens", "time", "agents", "live", "depth"].map(function (k) { return bud(k, team.budget[k]); }).join("") + "</div></div>" +
      '<div class="field" id="field"></div>' +
      legend("<kbd>Tab</kbd> next unit &nbsp; <kbd>Enter</kbd> zoom in") + "</main>";
  }
  function layoutField() {
    var field = document.getElementById("field");
    if (!field) return;
    var W = field.clientWidth, H = field.clientHeight, gutter = 98;
    var compact = H - 56 < 3 * 122 + 2 * 36;
    field.className = "field" + (compact ? " compact" : "");
    var pitch = Math.min(200, (W - gutter - 18) / 5.5), pw = Math.round(pitch - 16), ph = compact ? 86 : 122;
    var gapY = Math.max(30, Math.min(70, (H - 56 - 3 * ph) / 2));
    var top0 = 22, rows = [top0, top0 + ph + gapY, top0 + 2 * (ph + gapY)];
    var workers = ["adapter-charges", "adapter-refunds", "adapter-webhooks", "tests-fixtures", "tests-contract"];
    var cx = {};
    workers.forEach(function (id, i) { cx[id] = gutter + (i + 0.5) * pitch; });
    cx.adapter = cx["adapter-refunds"];
    cx.tests = (cx["tests-fixtures"] + cx["tests-contract"]) / 2;
    cx.schema = cx.adapter - pitch;
    cx.docs = cx.tests + pitch;
    cx.lead = (cx.schema + cx.docs) / 2;
    var html = "", lines = "";
    lines += '<path class="rank" d="M' + gutter + " " + (rows[1] - gapY / 2) + "H" + W + '"/><path class="rank" d="M' + gutter + " " + (rows[2] - gapY / 2) + "H" + W + '"/>';
    D.agents.forEach(function (a) {
      var x = Math.round(cx[a.id] - pw / 2), y = Math.round(rows[a.depth - 1]), t = tone(a.state), total = a.progress[1], segs = "";
      for (var i = 0; i < total; i++) segs += '<i class="' + (i < a.progress[0] ? "on" : "") + '"></i>';
      var right = a.waiting ? "waiting " + a.waiting : a.state === "queued" ? "not started" : a.files ? "+" + a.add + " −" + a.del : "no edits";
      var left = a.state === "queued" ? a.elapsed : "<b>" + money(a.spendUsd) + "</b>" + (a.waiting ? "" : " · " + a.elapsed);
      var inner = '<span class="parcel">wt/' + a.id + "</span>" +
        '<div class="ph">' + tok(a.role, a.state, 26) + '<span class="pn">' + esc(a.name) + '</span><span class="pst">' + S[a.state].short + "</span></div>" +
        '<div class="pnow">' + esc(a.now) + "</div>" +
        '<div class="pchk">' + (total ? '<span class="segs">' + segs + '</span><span class="mono">' + a.progress[0] + "/" + total + "</span>" : '<span class="mono">no checklist yet</span>') + "</div>" +
        '<div class="pft mono"><span>' + left + "</span><span>" + right + "</span></div>";
      var cls = "plot tone-" + t + (a.id === "adapter-refunds" ? " sel" : "");
      var style = ' style="left:' + x + "px;top:" + y + "px;width:" + pw + 'px"';
      html += a.id === "adapter-refunds" ? '<a class="' + cls + '"' + style + ' href="' + href("agent") + '">' + inner + "</a>" : '<div class="' + cls + '"' + style + ">" + inner + "</div>";
      if (a.parent) {
        var py = rows[a.depth - 2] + ph, cy = rows[a.depth - 1] - 8, mid = Math.round(py + (cy - py) / 2) + 0.5;
        lines += '<path class="' + (a.state === "queued" || a.state === "blocked" ? "dash" : "") + '" d="M' + Math.round(cx[a.parent]) + " " + (py + 1) + "V" + mid + "H" + Math.round(cx[a.id]) + "V" + cy + '"/>';
      }
    });
    var ranks = [["Lead", "depth 1"], ["Specialists", "depth 2"], ["Workers", "depth 3 of 3</span><span>no splits below"]];
    var labels = ranks.map(function (r, i) { return '<div class="rank-l" style="top:' + (rows[i] + 4) + 'px"><b>' + r[0] + "</b><span>" + r[1] + "</span></div>"; }).join("");
    field.innerHTML = '<svg class="lines" aria-hidden="true">' + lines + "</svg>" + labels + html;
  }

  /* ---------- zoom 4: one unit and its approval ---------- */
  var TRACE_ICON = { ask: "hand", edit: "file-diff", run: "terminal", read: "eye", note: "file-text", spawn: "split" };
  function agent() {
    var d = D.detail, a = D.agent(d.agent), ap = d.approval;
    var ladderIcons = ["folder-git-2", "users", "hexagon", "square", "circle"], ladderNote = ["territory", "team m-7f3a", "depth 1", "depth 2", "depth 3"];
    var left = '<section><h2>Unit · Worker · depth 3 of 3</h2>' +
      '<div class="uid">' + tok(a.role, a.state, 40) + '<div><div class="nm">refunds</div><div class="st">' + icon("hand", 13) + "Needs approval · " + ap.waiting + "</div></div></div>" +
      '<p class="goal">' + esc(a.goal) + "</p>" +
      "<h2>Lineage</h2><ol class=\"ladder\">" + d.path.map(function (p, i) {
        return '<li class="' + (i === d.path.length - 1 ? "cur" : "") + '" style="padding-left:' + i * 9 + 'px">' + icon(ladderIcons[i], 13) + esc(p) + '<span class="mono">' + ladderNote[i] + "</span></li>";
      }).join("") + "</ol>" +
      '<h2>Plot · worktree, base, session</h2><div class="plotlines"><span>' + esc(d.worktree) + "</span><span>" + esc(d.base) + "</span><span>" + esc(d.session) + " · " + a.model + "</span></div>" +
      "<h2>Checklist · " + a.progress[0] + " of " + a.progress[1] + '</h2><ol class="chk">' + d.checklist.map(function (c) {
        return '<li class="' + (c.done ? "done" : c.current ? "cur" : "") + '">' + icon(c.done ? "check" : c.current ? "hand" : "circle", 13) + "<span>" + esc(c.text) + "</span></li>";
      }).join("") + "</ol></section>";
    var mid = '<section class="appr"><div class="appr-h">' + icon("hand", 16) + "Approval requested<span class=\"mono\">" + ap.id + " · asked " + ap.asked + " · waiting " + ap.waiting + "</span></div>" +
      '<div class="appr-b"><h1>refunds wants to <span>·</span> ' + esc(ap.action.toLowerCase()) + "</h1>" +
      '<pre class="cmdline"><i>$ </i>' + esc(ap.command) + "</pre>" +
      '<dl class="facts"><dt>In</dt><dd>' + esc(ap.cwd) + "</dd><dt>Rule</dt><dd>" + esc(ap.rule) + '</dd><dt>Risk</dt><dd class="risk">' + icon("shield-exclamation-point", 15) + esc(ap.riskClass) + "</dd></dl>" +
      '<p class="why"><b>Why it asks</b>' + esc(ap.why) + "</p>" +
      '<div class="reach"><div class="yes"><h3>Reaches</h3><ul>' + ap.reaches.map(function (r) { return "<li>" + icon("arrow-up-right", 13) + "<span>" + esc(r) + "</span></li>"; }).join("") + "</ul></div>" +
      '<div class="no"><h3>Does not</h3><ul>' + ap.doesNot.map(function (r) { return "<li>" + icon("ban", 13) + "<span>" + esc(r) + "</span></li>"; }).join("") + "</ul></div></div>" +
      '<p class="undo">' + icon("rotate-ccw", 13) + "<span><b>Undo:</b> " + esc(ap.undo) + "</span></p>" +
      '<div class="opts">' + ap.options.map(function (o) { return '<span class="opt' + (o.tone === "primary" ? " primary" : "") + '" role="button"><kbd>' + o.key + "</kbd>" + esc(o.label) + "</span>"; }).join("") + "</div>" +
      '<p class="fine">The unit is held until you answer. An unanswered request is never approved by default.</p></div></section>';
    var right = "<section><h2>Recent trace · newest first</h2><ol class=\"trace\">" + d.trace.map(function (t) {
        return '<li class="' + t.kind + '"><span class="mono">' + t.t + "</span>" + icon(TRACE_ICON[t.kind], 13) + "<span>" + esc(t.text) + "</span></li>";
      }).join("") + "</ol>" +
      "<h2>Files changed · " + d.diff.length + " · +" + a.add + " −" + a.del + '</h2><ul class="files">' + d.diff.map(function (f) {
        return "<li><span>" + esc(f.file) + '</span><span class="a">+' + f.add + '</span><span class="d">−' + f.del + "</span></li>";
      }).join("") + "</ul></section>";
    return '<main class="stage">' + zoombar("close zoom: one unit, what it asks, what it has done", true) + '<div class="close">' + left + mid + right + "</div></main>";
  }

  var stage = view === "overview" ? overview() : view === "project" ? project() : agent();
  document.body.insertAdjacentHTML("afterbegin", top() + stage + alerts() + band());
  if (view === "project") { layoutField(); window.addEventListener("resize", layoutField); }
  if (view === "overview") { fitMap(); window.addEventListener("resize", fitMap); }
})();
