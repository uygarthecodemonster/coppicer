/*
 * Direction B: Flight strips. Renders the three views from window.DEMO (synthetic data).
 * Nothing here is interactive beyond links between views and the theme toggle: it is a static mockup.
 */
(function () {
  var D = window.DEMO, S = D.STATES, ORDER = Object.keys(S);

  // ---- theme: ?theme=light|dark wins, otherwise the system preference ----
  var asked = new URLSearchParams(location.search).get("theme");
  var theme = asked === "light" || asked === "dark" ? asked
    : (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
  var view = document.body.getAttribute("data-view");

  // ---- small helpers ----
  // Abnormal states are the only ones that carry a hue. Failed and stuck share red: both mean "broken", the icon and word differ.
  var HUE = { approval: "amber", failed: "red", stuck: "red", review: "blue", capped: "teal" };
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function ic(name, size) { return window.icon(name, size || 14); }
  function key(t) { return '<kbd class="k">' + esc(t) + "</kbd>"; }
  function href(v, t) { return v + ".html?theme=" + (t || theme); }
  function usd(n) { return "$" + Number(n).toFixed(2); }
  function cap(n) { return n % 1 === 0 ? "$" + n : usd(n); }
  function pct(u, c) { return c > 0 ? Math.min(100, Math.round((u / c) * 100)) : 0; }
  function bar(u, c) { return '<span class="bar' + (c > 0 && u >= c ? " cap" : "") + '"><i style="width:' + pct(u, c) + '%"></i></span>'; }
  function st(state) {
    var d = S[state];
    return '<span class="st' + (HUE[state] ? " ab " + HUE[state] : "") + '" title="' + esc(d.label) + '">' + ic(d.icon, 14) + "<span>" + d.short + "</span></span>";
  }
  function agentName(id) { var a = D.agent(id); return a ? a.name : id; }
  function shortModel(m) { return m.replace("claude-", ""); }

  // ---- top bar: resources, hold, stop all ----
  function topbar() {
    var g = D.global;
    var nav = [["overview", "Projects", "1"], ["queue", "ledger-api", "2"], ["project", "Payments migration", "3"], ["agent", "refunds", "4"]];
    var other = theme === "dark" ? "light" : "dark";
    return '<header class="top">' +
      '<span class="brand">CONDUCTOR</span>' +
      '<a class="needs" href="' + href("agent") + '" title="Jump to the oldest unanswered item">' + ic("hand", 15) + "NEEDS YOU <b>" + g.needsYou + "</b>" + key("Space") + "</a>" +
      '<nav class="nav" aria-label="Zoom level">' + nav.map(function (n, i) {
        return (i ? ic("chevron-right", 12) : "") + '<a class="' + (n[0] === view ? "on" : "") + '" href="' + href(n[0]) + '" title="Zoom level ' + n[2] + '">' + esc(n[1]) + "</a>";
      }).join("") + "</nav>" +
      '<span class="sp"></span>' +
      '<span class="ro" title="Spend today against the daily cap"><span class="lb">Today</span><span class="v">' + usd(g.spend.usedUsd) + " <i>/ " + usd(g.spend.capUsd) + "</i></span>" + bar(g.spend.usedUsd, g.spend.capUsd) + "</span>" +
      '<span class="ro" title="Agents running now against the concurrency cap"><span class="lb">Live</span><span class="v">' + g.agents.live + " <i>/ " + g.agents.cap + "</i></span>" + bar(g.agents.live, g.agents.cap) + "</span>" +
      '<span class="ro pulse" title="repo-pulse connection">' + ic("activity", 13) + '<span class="lb">repo-pulse</span><span class="opt">' + esc(g.repoPulse.freshness.replace("synced ", "")) + "</span></span>" +
      '<span class="clock opt" title="' + esc(g.date) + '">' + esc(g.clock) + "</span>" +
      '<button class="btn" type="button" title="Hold every agent at its next tool call">' + ic("pause", 13) + "Hold" + key("H") + "</button>" +
      '<button class="btn stop" type="button" title="Kill every agent process now">' + ic("octagon-x", 14) + "Stop all" + key("Shift X") + "</button>" +
      '<a class="btn theme" href="' + href(view, other) + '" title="Switch to the ' + other + ' theme" aria-label="Switch to the ' + other + ' theme">' + ic(other === "dark" ? "moon" : "sun", 14) + "</a>" +
      "</header>";
  }

  function keysbar(list) {
    return '<footer class="keys">' + list.map(function (k) { return "<span>" + key(k[0]) + esc(k[1]) + "</span>"; }).join("") +
      '<span class="held">' + ic("play", 12) + "Running · nothing held</span></footer>";
  }

  // ---- the attention queue ----
  var ACTS = {
    approval: [["A", "Approve"], ["Shift A", "For team"], ["D", "Deny"]],
    stuck: [["Enter", "Open"], ["E", "Reply"], ["R", "Recall"]],
    failed: [["Enter", "Open"], ["W", "Respawn"], ["R", "Recall"]],
    review: [["Enter", "Review diff"], ["M", "Merge"]],
    capped: [["+", "Raise cap"], ["R", "Recall team"]]
  };
  // Only a lead asks the operator: an agent's request is shown under the lead that brought it.
  function where(a) {
    var place = [a.project, D.team(a.team).name].map(esc).join(" › ");
    if (!a.agent) return place;
    return (a.via ? "<b>" + esc(a.via) + " asks</b>, for " : "") + esc(agentName(a.agent)) + " · " + place;
  }
  // The agents a request passed through on its way up, nearest first.
  function passedUpBy(a) {
    var names = [], p = a.parent;
    while (p) { names.push(agentName(p)); p = D.agent(p).parent; }
    return names;
  }
  function bayHead(right) {
    return '<div class="hd"><h2>Needs you</h2><span class="n">' + D.attention.length + '</span><span class="r">' + right + "</span></div>";
  }
  function fullStrips() {
    return D.attention.map(function (a, i) {
      var d = S[a.kind], tag = i === 0 ? "a" : "div";
      return "<" + tag + ' class="strip h-' + HUE[a.kind] + (i === 0 ? " cur" : "") + '"' + (i === 0 ? ' href="' + href("agent") + '"' : "") + ">" +
        '<div class="tag">' + ic(d.icon, 18) + "<span>" + d.short + '</span><div class="age"><b>' + esc(a.age) + "</b><span>waiting</span></div></div>" +
        '<div class="body"><div class="t">' + esc(a.title) + '</div><div class="d mono">' + esc(a.detail) + '</div><div class="m el">' + where(a) + "</div>" +
        '<div class="acts">' + ACTS[a.kind].map(function (x) { return "<span>" + key(x[0]) + esc(x[1]) + "</span>"; }).join("") + "</div></div>" +
        "</" + tag + ">";
    }).join("");
  }
  function compactStrips(bare) {
    return D.attention.map(function (a, i) {
      var d = S[a.kind], tag = i === 0 ? "a" : "div", here = a.project === "ledger-api";
      return "<" + tag + ' class="cstrip h-' + HUE[a.kind] + (i === 0 ? " cur" : "") + (here ? " here" : "") + '"' + (i === 0 ? ' href="' + href("agent") + '"' : "") + ">" +
        '<div class="l1">' + st(a.kind) + "<b>" + esc(a.age) + "</b></div>" +
        '<div class="t">' + esc(a.title) + "</div>" +
        (bare ? "" : '<div class="m"><span class="el">' + (here ? "<b>this team</b>" : esc(a.project)) + (a.via ? " · via " + esc(a.via) : "") + "</span><span>" + key(ACTS[a.kind][0][0]) + " " + esc(ACTS[a.kind][0][1]) + "</span></div>") +
        "</" + tag + ">";
    }).join("");
  }
  function miniStrips() {
    return D.attention.map(function (a, i) {
      return '<div class="mstrip' + (i === 0 ? " cur" : "") + '">' + st(a.kind) + '<span class="el">' + esc(a.title) + "</span><b>" + esc(a.age) + "</b></div>";
    }).join("");
  }
  // Conditions that clear themselves and need no decision: kept apart from the queue, and quiet.
  function standing(all) {
    var rows = [];
    D.agents.forEach(function (a) {
      if (a.state === "queued" || a.state === "blocked") rows.push([S[a.state].icon, a.name + ": " + a.now.charAt(0).toLowerCase() + a.now.slice(1), "ledger-api"]);
    });
    if (all) D.projects.forEach(function (p) {
      if (p.pulse.ci === "failing" || p.pulse.ci === "flaky") rows.push(["activity", p.name + ": CI " + p.pulse.ci + " on " + p.branch, "repo-pulse"]);
    });
    return '<div class="sub"><div class="hd"><h2>Standing</h2><span class="n">' + rows.length + '</span><span class="r">clears by itself</span></div><ul class="stand">' +
      rows.map(function (r) { return "<li>" + ic(r[0], 13) + '<span>' + esc(r[1]) + '</span><span class="src">' + esc(r[2]) + "</span></li>"; }).join("") + "</ul></div>";
  }

  // ---- overview ----
  var CI = { failing: ["circle-x", "red"], flaky: ["triangle-exclamation-point", "amber"], passing: ["circle-check", ""], none: ["minus", ""] };
  function countsFor(p) {
    if (!p.team) return null;
    var c = {};
    if (p.team === "m-7f3a") D.agents.forEach(function (a) { c[a.state] = (c[a.state] || 0) + 1; });
    else c = D.team(p.team).counts;
    return ORDER.filter(function (s) { return c[s]; }).map(function (s) {
      return '<span class="' + (HUE[s] || "") + '" title="' + c[s] + " " + esc(S[s].label.toLowerCase()) + '">' + ic(S[s].icon, 12) + c[s] + "</span>";
    }).join("");
  }
  function projectRow(p) {
    var t = p.team ? D.team(p.team) : null, ci = CI[p.pulse.ci], flag = S[p.state].needsYou;
    var pulse2 = p.pulse.note || (p.pulse.openPrs + " PRs · " + p.pulse.stalePrs + " stale · " + p.pulse.issues + " issues");
    var el = t ? (/^\d/.test(t.elapsed) ? [t.elapsed, "since " + t.started] : [t.elapsed.split(" ")[0], "at " + t.elapsed.split(" ")[1]]) : ["", ""];
    return '<div class="prow pgrid' + (flag ? " flag h-" + HUE[p.state] : "") + (t ? "" : " quiet") + '">' +
      '<div><div class="l1"><span><span class="own">' + esc(p.owner) + "/</span><b>" + esc(p.name) + '</b></span></div><div class="l2 mono">' + esc(p.lang) + " · " + esc(p.branch) + "</div></div>" +
      '<div><div class="l1"><span class="' + ci[1] + '" style="display:inline-flex;gap:4px;align-items:center">' + ic(ci[0], 13) + (p.pulse.ci === "none" ? "no CI" : "CI " + esc(p.pulse.ci)) + '</span><span class="q">· ' + esc(p.pulse.lastCommit) + '</span></div><div class="l2">' + esc(pulse2) + "</div></div>" +
      (t
        ? '<div><div class="l1"><b style="font-weight:500">' + esc(t.name) + '</b></div><div class="l2" title="' + esc(t.formation) + '">' + (D.queued[p.id] ? D.queued[p.id] + " queued · " : "") + esc(t.formation) + "</div></div>"
        : '<div><span class="btn sm">' + ic("send", 12) + "Send a team" + key("N") + "</span></div>") +
      "<div>" + st(p.state) + "</div>" +
      (t
        ? '<div><div class="counts">' + countsFor(p) + '</div><div class="l2">' + p.agents.live + " live of " + p.agents.total + "</div></div>"
        : '<div class="q">—</div>') +
      (t
        ? '<div class="spend"><span class="v">' + usd(p.spendUsd) + " <i>/ " + cap(t.budget.spend.cap) + "</i></span>" + bar(p.spendUsd, t.budget.spend.cap) + "</div>"
        : '<div class="q">—</div>') +
      (t ? '<div class="c-el"><div class="l1 mono">' + esc(el[0]) + '</div><div class="l2 mono">' + esc(el[1]) + "</div></div>" : '<div class="q c-el">—</div>') +
      "</div>";
  }
  function overview() {
    var sorted = D.projects.slice().sort(function (a, b) { return ORDER.indexOf(a.state) - ORDER.indexOf(b.state); });
    var groups = [
      ["Needs you", sorted.filter(function (p) { return S[p.state].needsYou; })],
      ["Working", sorted.filter(function (p) { return !S[p.state].needsYou && p.team; })],
      ["No team", sorted.filter(function (p) { return !p.team; })]
    ];
    var cols = ["Project", "repo-pulse", "Team", "State", "Agents by state", "Spend / cap", "Elapsed"];
    return topbar() + '<main class="overview">' +
      '<aside class="bay" aria-label="Needs you">' + bayHead("oldest 1 h 48 m · " + key("J") + key("K") + " move") + fullStrips() + standing(true) + "</aside>" +
      '<section class="board">' +
      '<div class="hd"><h2>Projects</h2><span class="n">' + D.projects.length + '</span><span class="r">sorted by what needs you · ' + D.global.date + "</span></div>" +
      '<div class="phead pgrid">' + cols.map(function (c, i) { return '<span class="lb' + (i === 6 ? " c-el" : "") + '">' + c + "</span>"; }).join("") + "</div>" +
      groups.map(function (g) {
        return '<div class="pgroup">' + g[0] + " <i>" + g[1].length + "</i></div>" + g[1].map(projectRow).join("");
      }).join("") +
      '<div class="lower">' +
      '<div><div class="hd"><h2>Events</h2><span class="r">newest first · one line each</span></div><ul class="ev">' +
      D.events.map(function (e) { return '<li><span class="mono">' + e.t + '</span><span class="p el">' + esc(e.project) + '</span><span class="el">' + esc(e.text) + "</span></li>"; }).join("") + "</ul></div>" +
      '<div><div class="hd"><h2>Formations</h2><span class="r">' + key("N") + " send a team</span></div><ul class=\"fm\">" +
      D.formations.map(function (f) { return "<li><b>" + esc(f.name) + "</b><span>" + esc(f.shape) + '</span><span class="c mono">' + esc(f.cap) + "</span></li>"; }).join("") + "</ul></div>" +
      "</div></section></main>" +
      keysbar([["Space", "next alert"], ["J K", "move"], ["Enter", "open"], ["A", "approve"], ["D", "deny"], ["N", "send a team"], ["Q", "queue a goal"], ["H", "hold all"], ["1-4", "zoom"], ["?", "all keys"]]);
  }

  // ---- project: outline + time lane ----
  // Minutes after 13:54 (the team's start). Consistent with each agent's elapsed value and the event log.
  var T0 = 13 * 60 + 54, SPAN = 38;
  var LANE = {
    "lead": { s: 0 }, "schema": { s: 2, e: 15 }, "adapter": { s: 9 },
    "adapter-charges": { s: 21 }, "adapter-refunds": { s: 24, halt: 35 }, "adapter-webhooks": { wait: 32 },
    "tests": { s: 12 }, "tests-fixtures": { s: 16, e: 27 }, "tests-contract": { s: 24, halt: 32 }, "docs": { s: 10, halt: 29 }
  };
  function x(m) { return (m / SPAN * 100).toFixed(2) + "%"; }
  function w(a, b) { return ((b - a) / SPAN * 100).toFixed(2) + "%"; }
  function laneTicks() { return [6, 16, 26, 36].map(function (m) { return '<i class="tick" style="left:' + x(m) + '"></i>'; }).join(""); }
  function lane(a) {
    var l = LANE[a.id], out = laneTicks();
    if (l.wait != null) out += '<i class="b wait" style="left:' + x(l.wait) + ";width:" + w(l.wait, SPAN) + '" title="queued"></i>';
    else if (l.e != null) out += '<i class="b fin" style="left:' + x(l.s) + ";width:" + w(l.s, l.e) + '"></i><span class="end" style="left:calc(' + x(l.e) + ' + 3px)">' + ic("check", 13) + "</span>";
    else if (l.halt != null) out += '<i class="b ran" style="left:' + x(l.s) + ";width:" + w(l.s, l.halt) + '"></i><i class="b halt ' + (HUE[a.state] ? "h-" + HUE[a.state] : "") + '" style="left:' + x(l.halt) + ";width:" + w(l.halt, SPAN) + '" title="stopped moving"></i>';
    else out += '<i class="b live" style="left:' + x(l.s) + ";width:" + w(l.s, SPAN) + '"></i>';
    return '<div class="lane">' + out + '<i class="nowl"></i></div>';
  }
  function guides(depth) {
    var g = "";
    for (var i = 1; i < depth; i++) g += '<span class="g' + (i === depth - 1 ? " e" : "") + '"></span>';
    return g;
  }
  function result(a) {
    if (a.state === "done") {
      var into = a.parent === "lead" ? "team" : agentName(a.parent), at = (a.now.match(/\d\d:\d\d/) || [""])[0];
      return '<div class="two"><div class="a">' + ic("git-merge", 12) + 'Merged</div><div class="b" title="Merged into ' + esc(into) + " at " + at + '">→ ' + esc(into) + " " + at + "</div></div>";
    }
    if (a.files > 0) return '<div class="two"><div class="a">Unmerged</div><div class="b">own branch</div></div>';
    return '<div class="q">—</div>';
  }
  function checklist(p) {
    if (!p[1]) return '<div class="chk q">—</div>';
    var s = "";
    for (var i = 0; i < p[1]; i++) s += '<i class="' + (i < p[0] ? "on" : "") + '"></i>';
    return '<div class="chk" title="' + p[0] + " of " + p[1] + ' checklist items done"><span class="n">' + p[0] + "/" + p[1] + '</span><span class="seg">' + s + "</span></div>";
  }
  var SELECTED = { "adapter-charges": 1, "adapter-webhooks": 1 };
  function agentRow(a) {
    var flag = S[a.state].needsYou, sel = SELECTED[a.id], tag = a.id === "adapter-refunds" ? "a" : "div";
    return "<" + tag + ' class="orow ogrid' + (flag ? " flag h-" + HUE[a.state] : "") + (sel ? " sel" : "") + '"' + (tag === "a" ? ' href="' + href("agent") + '"' : "") + ">" +
      '<div><i class="mark" style="display:block"></i></div>' +
      "<div>" + st(a.state) + (a.waiting ? '<div class="wt ' + HUE[a.state] + '" title="With you for ' + esc(a.waiting) + ", passed up by " + esc(passedUpBy(a).join(", then ")) + '">' + esc(a.waiting) + "</div>" : "") + "</div>" +
      '<div class="who">' + guides(a.depth) + '<div class="nm"><b class="el">' + esc(a.name) + "</b><span>" + esc(a.role) + " · " + esc(shortModel(a.model)) + "</span></div></div>" +
      (flag && a.parent
        ? '<div class="now up" title="' + esc(a.now) + '"><span class="el">' + esc(a.now) + '</span><span class="by el">with you · passed up by ' + esc(passedUpBy(a).join(", then ")) + "</span></div>"
        : '<div class="now">' + esc(a.now) + "</div>") +
      checklist(a.progress) +
      '<div class="two c-diff">' + (a.files ? '<div class="a">' + a.files + ' files</div><div class="b">+' + a.add + " −" + a.del + "</div>" : '<span class="q">—</span>') + "</div>" +
      result(a) +
      '<div class="num">' + (a.spendUsd ? usd(a.spendUsd) : '<span class="q">—</span>') + "</div>" +
      '<div class="num">' + esc(a.elapsed.replace("queued ", "")) + "</div>" +
      lane(a) +
      "</" + tag + ">";
  }
  function budget(label, b, note, isMoney, title) {
    var at = b.cap > 0 && b.used >= b.cap, u = isMoney ? usd(b.used) : b.used, c = isMoney ? cap(b.cap) : b.cap;
    return '<div class="bud' + (at ? " atcap" : "") + '"' + (title ? ' title="' + esc(title) + '"' : "") + '><span class="lb">' + label + '</span><span class="v">' + u + " <i>/ " + c + "</i></span>" + bar(b.used, b.cap) +
      '<span class="note">' + (at ? ic("lock", 11) : "") + esc(note) + "</span></div>";
  }
  function project() {
    var p = D.project("ledger-api"), t = D.team("m-7f3a"), b = t.budget;
    var heads = ["", "State", "Agent", "Now", "Checklist", "Changes", "Result", "Spend", "Run"];
    return topbar() + '<main class="project">' +
      '<aside class="bay" aria-label="Needs you">' + bayHead(key("Space") + " next") + compactStrips() +
      '<div class="sub"><div class="hd"><h2>Groups</h2><span class="r">' + key("Ctrl 1-9") + ' save</span></div><ul class="groups">' +
      [["1", "adapter crew", "4 agents"], ["2", "tests crew", "3 agents"], ["3", "waiting on me", "2 agents"]].map(function (g) {
        return "<li>" + key(g[0]) + '<span class="el">' + g[1] + '</span><span class="mono q">' + g[2] + "</span></li>";
      }).join("") + "</ul></div>" +
      "</aside>" +
      '<section class="work">' +
      '<div class="team"><div>' +
      '<div class="crumb">' + ic("folder-git-2", 13) + esc(p.owner + "/" + p.name) + " · " + esc(p.lang) + " · " + esc(p.branch) + ' · <span class="red" style="display:inline-flex;gap:4px;align-items:center">' + ic("circle-x", 12) + "CI failing</span> (repo-pulse)</div>" +
      "<h1>" + esc(t.name) + '<span class="id">' + t.id + "</span></h1>" +
      '<p class="goal">' + esc(t.goal) + "</p>" +
      '<div class="meta"><span>Formation <b>' + esc(t.formation) + "</b></span><span>Started <b>" + t.started + "</b></span><span>From <b>" + esc(t.source) + '</b></span><span>Team branch <b class="mono">' + esc(t.teamBranch) + '</b></span><span title="Permitted by you at ' + t.permissions[0].given + ": " + esc(t.permissions[0].pattern) + '. Ends with the mission.">Team permissions <b>' + t.permissions.length + " command, no class</b></span></div>" +
      '</div><div class="budgets" aria-label="Team budgets">' +
      budget("Spend", b.spend, usd(b.spend.cap - b.spend.used) + " left", true) +
      budget("Tokens, M", b.tokens, (b.tokens.cap - b.tokens.used).toFixed(1) + " M left") +
      budget("Minutes", b.time, (b.time.cap - b.time.used) + " min left") +
      budget("Agents", b.agents, (b.agents.cap - b.agents.used) + " left") +
      budget("Live", b.live, "at cap", false, "1 agent is queued for a slot") +
      budget("Depth", b.depth, "at cap", false, "Workers at level 3 cannot split") +
      "</div></div>" +
      '<div class="ohead ogrid">' + heads.map(function (h, i) { return '<span class="lb' + (i === 5 ? " c-diff" : "") + '"' + (i > 6 ? ' style="text-align:right"' : "") + ">" + h + "</span>"; }).join("") +
      '<div class="lanehd"><div class="lg"><span><i class="ran"></i>ran</span><span><i class="halt"></i>stopped</span><span><i class="wait"></i>queued</span><span style="margin-left:auto">now</span></div>' +
      '<span class="s">13:54</span>' + [[16, "14:10"], [26, "14:20"]].map(function (k) { return '<span style="left:' + x(k[0]) + '">' + k[1] + "</span>"; }).join("") + '<span class="e" title="now">14:32</span></div></div>' +
      D.agents.map(agentRow).join("") +
      '<div class="cmd"><div class="si"><b>2 selected</b> · charges, webhooks<span class="q">Workers under adapter · 1 working, 1 queued · $0.79 spent · ' + key("Shift") + " click adds, " + key("Tab") + " cycles by state</span></div>" +
      '<div><div class="verbs">' +
      [["S", "Split", "split", 0], ["W", "Spawn", "plus", 0], ["P", "Pause", "pause", 1], ["A", "Approve", "check", 0], ["M", "Merge", "git-merge", 0], ["R", "Recall", "undo-2", 1], ["X", "Kill", "octagon-x", 1]].map(function (v) {
        return '<span class="verb' + (v[3] ? "" : " off") + '"' + (v[3] ? "" : ' aria-disabled="true"') + ">" + ic(v[2], 13) + v[1] + key(v[0]) + "</span>";
      }).join("") + '</div><div class="why">Split and Spawn are off: depth is at its cap. Approve and Merge: nothing pending in this selection.</div></div></div>' +
      "</section></main>" +
      keysbar([["Space", "next alert"], ["J K", "move"], ["Enter", "open agent"], ["Shift J K", "extend selection"], ["1-9", "recall group"], ["P", "pause"], ["R", "recall"], ["X", "kill"], ["H", "hold all"], ["Esc", "project"]]);
  }

  // ---- one project: its queue of goals, what is running, and its history ----
  var ENDING = { complete: ["circle-check", "Complete"], gaps: ["circle-exclamation-point", "With gaps"], notdone: ["circle-x", "Not completed"] };
  function fromCell(f) { return (f === "you" ? ic("user", 12) : ic("activity", 12)) + '<span class="el">' + esc(f) + "</span>"; }
  function queuePage() {
    var p = D.project("ledger-api"), t = D.team("m-7f3a"), run = D.queueRun, last = D.lastRun;
    var qh = ["#", "Goal, in your words", "Formation", "Cap", "From", "Added"];
    var hh = ["Started", "Goal", "Formation", "Ended", "Landed", "Changes", "Spend", "Took"];
    return topbar() + '<main class="project">' +
      '<aside class="bay" aria-label="Needs you">' + bayHead(key("Space") + " next") + compactStrips() + standing(false) + "</aside>" +
      '<section class="work">' +
      '<div class="team"><div>' +
      '<div class="crumb">' + ic("folder-git-2", 13) + esc(p.owner + "/" + p.name) + " · " + esc(p.lang) + " · " + esc(p.branch) + ' · <span class="red" style="display:inline-flex;gap:4px;align-items:center">' + ic("circle-x", 12) + "CI failing</span> (repo-pulse)</div>" +
      "<h1>" + esc(p.name) + "</h1>" +
      '<p class="goal">1 team running, ' + D.queue.length + " goals queued, " + D.history.length + " finished. Only you add or reorder goals.</p>" +
      "</div>" +
      '<div class="run" aria-label="Queue run"><div class="l1"><span class="lb">Queue run</span><b>' + ic("play", 12) + "On</b><span>mission " + run.missions.started + " of " + run.missions.max + '</span><span>ends <b class="mono">' + run.ends + "</b></span></div>" +
      '<div class="l2">Starts your queued goals one at a time. Adds none, raises no cap, merges nothing.</div>' +
      '<div class="acts"><span class="btn sm">' + ic("square", 11) + 'Stop run</span><span class="btn sm">Mark me away</span><span class="q">away denies requests to you at once</span></div></div>' +
      "</div>" +

      '<div class="sec"><div class="hd"><h2>Running</h2><span class="n">1</span><span class="r">started by the queue run at ' + t.started + "</span></div>" +
      '<a class="qrow rgrid flag h-amber" href="' + href("project") + '">' +
      "<div>" + st(p.state) + "</div>" +
      '<div><b class="el">' + esc(t.name) + '</b><span class="s el">' + esc(t.goal) + "</span></div>" +
      '<div class="s1">' + esc(t.formation) + "</div>" +
      '<div><div class="counts">' + countsFor(p) + '</div><span class="s">' + p.agents.live + " live of " + p.agents.total + "</span></div>" +
      '<div class="spend"><span class="v">' + usd(p.spendUsd) + " <i>/ " + cap(t.budget.spend.cap) + "</i></span>" + bar(p.spendUsd, t.budget.spend.cap) + "</div>" +
      '<div class="num">' + esc(t.elapsed) + "</div></a></div>" +

      '<div class="sec"><div class="hd"><h2>Queue</h2><span class="n">' + D.queue.length + '</span><span class="r">' + key("Q") + " add a goal · " + key("Shift J K") + " reorder · " + key("Enter") + " edit</span></div>" +
      '<div class="qhead qgrid">' + qh.map(function (h) { return '<span class="lb">' + h + "</span>"; }).join("") + "</div>" +
      D.queue.map(function (q, i) {
        return '<div class="qrow qgrid' + (i === 0 ? " next" : "") + '">' +
          '<div class="num">' + q.n + "</div>" +
          '<div><b class="el">' + esc(q.goal) + "</b>" + (q.continues
            ? '<span class="s el">' + ic("corner-down-right", 11) + "continues " + esc(q.continues) + ": starts from its result, and only if that ends complete</span>"
            : '<span class="s el">starts from ' + esc(p.branch) + "</span>") + "</div>" +
          '<div class="s1">' + esc(q.formation) + "</div>" +
          '<div class="mono">' + esc(q.cap) + "</div>" +
          '<div class="from">' + fromCell(q.from) + "</div>" +
          '<div class="mono q">' + esc(q.added) + "</div></div>";
      }).join("") + "</div>" +

      '<div class="sec"><div class="hd"><h2>Suggested by teams</h2><span class="n">' + D.suggestions.length + '</span><span class="r">not queued unless you add them</span></div>' +
      D.suggestions.map(function (s) {
        return '<div class="qrow sgrid"><div class="q">' + ic("flag", 13) + '</div><div class="el">' + esc(s.text) + '</div><div class="s1 q el">' + esc(s.from) + " · " + esc(s.when) + '</div><div class="acts"><span>' + key("Q") + "Queue it</span><span>" + key("Del") + "Dismiss</span></div></div>";
      }).join("") + "</div>" +

      '<div class="sec"><div class="hd"><h2>History</h2><span class="n">' + D.history.length + '</span><span class="r">last queue run ' + esc(last.when) + ": " + last.complete + " complete, " + last.gaps + " with gaps, " + last.denied + " requests denied · " + key("/") + " search</span></div>" +
      '<div class="qhead hgrid">' + hh.map(function (h, i) { return '<span class="lb"' + (i > 5 ? ' style="text-align:right"' : "") + ">" + h + "</span>"; }).join("") + "</div>" +
      D.history.map(function (h) {
        var e = ENDING[h.ending];
        return '<div class="qrow hgrid">' +
          '<div class="mono q">' + esc(h.when) + "</div>" +
          '<div><b class="el">' + esc(h.name) + "</b>" + (h.note ? '<span class="s el" title="' + esc(h.note) + '">' + esc(h.note) + "</span>" : "") + "</div>" +
          '<div><span class="s1 el">' + esc(h.formation) + '</span><span class="s">' + (h.by === "you" ? "sent by you" : "queue run") + "</span></div>" +
          '<div class="end' + (h.ending === "complete" ? "" : " mark") + '">' + ic(e[0], 13) + "<span>" + e[1] + (h.gaps ? " · " + h.gaps : "") + "</span></div>" +
          '<div class="two"><div class="a">' + (h.landed === "merged" ? ic("git-merge", 12) + "Merged" : "Closed") + '</div><div class="b el">' + esc(h.landedNote) + "</div></div>" +
          '<div class="two"><div class="a">' + h.files + ' files</div><div class="b">+' + h.add + " −" + h.del + "</div></div>" +
          '<div class="num">' + usd(h.spendUsd) + "</div>" +
          '<div class="num">' + esc(h.took) + "</div></div>";
      }).join("") + "</div>" +
      "</section></main>" +
      keysbar([["Space", "next alert"], ["J K", "move"], ["Enter", "open"], ["Q", "queue a goal"], ["Shift J K", "reorder"], ["N", "send a team now"], ["H", "hold all"], ["Esc", "all projects"]]);
  }

  // ---- agent: the approval packet ----
  // Each answer sits beside its consequence, so the decision does not need the transcript.
  var ANSWERS = [
    ["A", "Approve once", "The command runs once in refunds' worktree, and refunds goes on to “Run the refund tests”. The rule still asks next time."],
    ["Shift A", "Approve for the team", "This command is permitted to lead's whole team until the mission ends. Conductor matches it, and nobody is asked again."],
    ["D", "Deny with a note", "Your note goes back down through lead and adapter. refunds must find another way or report back."],
    ["T", "Scratch database", "A denial with the note already written. Conductor creates ledger_dev_refunds for this agent only; ledger_dev is untouched."],
    ["P", "Pause agent", "refunds stops at this call and keeps its worktree. The request stays open, and the 14:44 deadline is suspended."]
  ];
  var TRACE_ICON = { ask: "hand", edit: "file-diff", run: "terminal", read: "eye", note: "file-text", spawn: "split" };
  function agent() {
    var d = D.detail, a = D.agent(d.agent), ap = d.approval;
    var totAdd = 0, totDel = 0;
    d.diff.forEach(function (f) { totAdd += f.add; totDel += f.del; });
    var done = d.checklist.filter(function (c) { return c.done; }).length;
    return topbar() + '<main class="agent">' +
      '<aside class="ctx">' + bayHead(key("Space") + " next") + compactStrips(true) +
      '<div class="sub"><div class="hd"><h2>Team tree</h2><span class="n">' + D.agents.length + '</span><span class="r">' + key("[") + key("]") + " step</span></div>" +
      D.agents.map(function (g) {
        var gs = "";
        for (var i = 1; i < g.depth; i++) gs += '<span class="g"></span>';
        return '<div class="crow' + (g.id === d.agent ? " sel" : "") + '">' + gs + '<span class="' + (HUE[g.state] || "") + '" style="display:inline-flex">' + ic(S[g.state].icon, 13) + '</span><span class="nm el">' + esc(g.name) + '</span><span class="stw ' + (HUE[g.state] || "") + '">' + S[g.state].short + "</span></div>";
      }).join("") + "</div>" + standing(false) + "</aside>" +

      '<section class="packet" aria-label="Approval request">' +
      '<div class="pk-head">' + ic("hand", 16) + "NEEDS APPROVAL<span class=\"mono\">" + ap.id + " · asked " + ap.asked + " · brought by " + esc(ap.askedBy) + '</span><span class="w">' + ic("clock", 13) + "waiting " + esc(ap.waiting) + "</span></div>" +
      "<h1>" + esc(ap.askedBy) + " asks, for refunds: run a database migration</h1>" +
      '<div class="path">' + d.path.map(function (s, i) { return i === d.path.length - 1 ? "<b>" + esc(s) + "</b>" : esc(s); }).join(" › ") + "</div>" +
      '<div class="form">' +
      '<div class="r"><span class="lb">Command</span><div class="cmdline"><i>$</i>' + esc(ap.command) + "</div></div>" +
      '<div class="r"><span class="lb">Runs in</span><div class="mono">' + esc(ap.cwd) + "</div></div>" +
      '<div class="r"><span class="lb">Rule that asked</span><div class="mono">' + esc(ap.rule) + "</div></div>" +
      '<div class="r"><span class="lb">Risk class</span><div><span class="risk amber">' + ic("triangle-exclamation-point", 14) + esc(ap.riskClass) + "</span></div></div>" +
      '<div class="r"><span class="lb">Reaches</span><ul class="reach">' + ap.reaches.map(function (r) { return "<li>" + ic("arrow-up-right", 13) + "<span>" + esc(r) + "</span></li>"; }).join("") + "</ul></div>" +
      '<div class="r"><span class="lb">Does not</span><ul class="inline">' + ap.doesNot.map(function (r) { return "<li>" + ic("ban", 13) + "<span>" + esc(r) + "</span></li>"; }).join("") + "</ul></div>" +
      '<div class="r"><span class="lb">Undo</span><div>' + esc(ap.undo) + "</div></div>" +
      '<div class="r"><span class="lb">Why, in the agent\'s words</span><div class="said">' + esc(ap.why) + "</div></div>" +
      '<div class="r"><span class="lb">Agents above it</span><ul class="chain">' + ap.chain.map(function (c) {
        return '<li><span class="by"><b>' + esc(c.agent) + '</b><i class="mono">' + c.at + '</i></span><span class="said"><b>' + esc(c.verdict) + ".</b> " + esc(c.text) + "</span></li>";
      }).join("") + "</ul></div>" +
      "</div>" +
      '<div class="answers"><div class="hd"><h2>Your answer</h2><span class="r">goes back down through lead and adapter</span></div><ul>' + ANSWERS.map(function (r, i) {
        return '<li><button type="button" class="btn' + (i === 0 ? " pri" : "") + '">' + r[1] + key(r[0]) + "</button><span>" + r[2] + "</span></li>";
      }).join("") + "</ul></div>" +
      '<div class="deadline">' + ic("timer", 14) + "<span>No answer by <b>14:44</b> means <b>deny</b>. Nothing else in the team waits on it. Every step is written to the trace.</span></div>" +
      "</section>" +

      '<aside class="side">' +
      '<section><div class="hd"><h2>refunds</h2><span class="r">' + esc(a.role) + " · " + esc(a.model) + '</span></div>' +
      '<div class="idline" title="Worktree">' + ic("folder-git-2", 13) + '<b class="mono">' + esc(d.worktree) + "</b></div>" +
      '<div class="idline" title="Base branch and commit">' + ic("git-branch", 13) + '<b class="mono">' + esc(d.base) + "</b></div></section>" +
      '<section><div class="hd"><h2>Budget</h2><span class="r">from adapter\'s remainder</span></div><div class="abud">' +
      budget("Spend", d.budget.spend, usd(d.budget.spend.cap - d.budget.spend.used) + " left", true) +
      budget("Minutes", d.budget.time, (d.budget.time.cap - d.budget.time.used) + " min left") +
      budget("Turns", d.budget.turns, (d.budget.turns.cap - d.budget.turns.used) + " left") +
      '<div class="bud"><span class="lb">Children</span><span class="v">0 <i>/ 0</i></span>' + bar(0, 0) + '<span class="note">none allowed</span></div>' +
      "</div></section>" +
      '<section><div class="hd"><h2>Checklist</h2><span class="n">' + done + "/" + d.checklist.length + '</span><span class="r">the agent\'s own list</span></div><ul class="cl">' +
      d.checklist.map(function (c) {
        return '<li class="' + (c.current ? "cur" : c.done ? "" : "todo") + '">' + ic(c.done ? "check" : c.current ? "hand" : "circle-dashed", 13) + '<span class="el">' + esc(c.text) + "</span></li>";
      }).join("") + "</ul></section>" +
      '<section><div class="hd"><h2>Changes</h2><span class="n">' + d.diff.length + ' files</span><span class="r">unmerged · ' + key("V") + ' view diff</span></div><ul class="fl">' +
      d.diff.map(function (f) { return '<li><b class="el" style="font-weight:400">' + esc(f.file) + "</b><span>+" + f.add + "</span><span>−" + f.del + "</span></li>"; }).join("") +
      '<li class="tot"><b style="font-weight:500">Total</b><span>+' + totAdd + "</span><span>−" + totDel + "</span></li></ul></section>" +
      '<section><div class="hd"><h2>Trace</h2><span class="r"><span class="mono">' + esc(d.session) + '</span> · ' + key("L") + ' full log</span></div><ul class="tr">' +
      d.trace.map(function (e) { return '<li class="' + e.kind + '"><span class="t">' + e.t + "</span>" + ic(TRACE_ICON[e.kind], 13) + '<span>' + esc(e.text) + "</span></li>"; }).join("") + "</ul></section>" +
      "</aside></main>" +
      keysbar([["A", "approve once"], ["Shift A", "approve for team"], ["D", "deny with a note"], ["T", "scratch database"], ["P", "pause agent"], ["V", "view diff"], ["[ ]", "previous, next agent"], ["Space", "next alert"], ["H", "hold all"], ["Esc", "back to team"]]);
  }

  document.body.innerHTML = (view === "project" ? project : view === "agent" ? agent : view === "queue" ? queuePage : overview)();
})();
