/*
 * Direction C, "Living tree". One tree, three levels of detail:
 *   overview = far (state glyphs), project = middle (compact nodes), agent = near (one node opened in place).
 * Everything is rendered from window.DEMO. The tree is laid out by a small tidy-tree pass:
 * leaves take the next row in spawn order, a parent sits midway between its first and last child,
 * and depth decides the column, so a new child only ever pushes later rows down.
 */
(function () {
  "use strict";
  var D = window.DEMO, S = D.STATES, icon = window.icon;
  var view = document.body.getAttribute("data-view");

  // ----- theme -----
  var theme = new URLSearchParams(location.search).get("theme");
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.setAttribute("data-theme", theme);
  function href(v, t) { return v + ".html?theme=" + (t || theme); }

  // ----- helpers -----
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function usd(n) { return "$" + Number(n).toFixed(2); }
  function kbd(k) { return "<kbd>" + esc(k) + "</kbd>"; }
  function bar(used, cap) {
    var f = cap > 0 ? Math.min(1, used / cap) : 1;
    return '<div class="bar' + (f >= 1 ? " full" : "") + '"><i style="width:' + (f * 100).toFixed(1) + '%"></i></div>';
  }
  var SIGNAL = { approval: 1, review: 1, capped: 1 }, FAIL = { failed: 1, stuck: 1 };
  function tone(state) { return FAIL[state] ? " t-fail" : SIGNAL[state] ? " t-signal" : ""; }
  function stateWord(state, extra) {
    return '<span class="st">' + icon(S[state].icon, 12) + esc(state === "approval" ? S[state].label : S[state].short) + (extra ? '<span class="x">· ' + esc(extra) + "</span>" : "") + "</span>";
  }

  // ----- tidy tree: rows for a list of {id, parent} in spawn order -----
  function tidy(nodes) {
    var kids = {}, row = {}, next = 0, roots = [];
    nodes.forEach(function (n) {
      if (n.parent === null) roots.push(n); else (kids[n.parent] = kids[n.parent] || []).push(n);
    });
    function place(n) {
      var c = kids[n.id] || [];
      if (!c.length) { row[n.id] = next++; return; }
      c.forEach(place);
      row[n.id] = (row[c[0].id] + row[c[c.length - 1].id]) / 2;
    }
    roots.forEach(place);
    return { row: row, rows: next };
  }

  // ----- connectors: a plain trunk per parent, then one branch per child drawn in the child's state.
  // A break mark on the branch means failed or stuck, so state reads without colour.
  var EDGE_ORDER = { done: 0, queued: 1, blocked: 1, working: 2, capped: 3, review: 3, failed: 4, stuck: 4, approval: 5 };
  function trunk(x1, y1, mx, ys, extra) {
    var lo = Math.min.apply(null, ys.concat(y1)), hi = Math.max.apply(null, ys.concat(y1));
    return { z: -1, svg: '<path class="e e-trunk' + (extra ? " " + extra : "") + '" d="M' + x1 + " " + y1 + "H" + mx + "M" + mx + " " + lo + "V" + hi + '"/>' };
  }
  function branch(mx, y, x2, state, extra, small) {
    var cls = "e e-" + state + (extra ? " " + extra : ""), z = EDGE_ORDER[state];
    if (state !== "failed" && state !== "stuck") return { z: z, svg: '<path class="' + cls + '" d="M' + mx + " " + y + "H" + x2 + '"/>' };
    var t = small ? 3 : 5, bx = x2 - (small ? 11 : 26);
    return { z: z, svg: '<path class="' + cls + '" d="M' + mx + " " + y + "H" + (bx - t) + '"/>' +
      '<path class="' + cls + ' brk" d="M' + (bx - t) + " " + (y + t) + "L" + bx + " " + (y - t) + "M" + (bx + 1) + " " + (y + t) + "L" + (bx + t + 1) + " " + (y - t) + '"/>' +
      '<path class="' + cls + '" d="M' + (bx + t + 1) + " " + y + "H" + x2 + '"/>' };
  }
  // links(nodes, box): box(node) -> {l, r, y}; mid(parentBox, childBox) -> trunk x.
  function links(nodes, box, mid, small, extraFor) {
    var byParent = {}, out = [];
    nodes.forEach(function (n) { if (n.parent !== null) (byParent[n.parent] = byParent[n.parent] || []).push(n); });
    nodes.forEach(function (p) {
      var kids = byParent[p.id];
      if (!kids) return;
      var pb = box(p), mx = mid(pb, box(kids[0]));
      out.push(trunk(pb.r, pb.y, mx, kids.map(function (k) { return box(k).y; }), extraFor ? extraFor(p, null) : ""));
      kids.forEach(function (k) { var kb = box(k); out.push(branch(mx, kb.y, kb.l, k.state, extraFor ? extraFor(p, k) : "", small)); });
    });
    return out;
  }
  function sortedEdges(list) {
    return list.sort(function (a, b) { return a.z - b.z; }).map(function (e) { return e.svg; }).join("");
  }
  var DOTS = '<defs><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.9" style="fill:var(--grid)"/></pattern></defs><rect width="100%" height="100%" fill="url(#dots)"/>';

  // ----- top bar: zoom ladder, resources, hold, stop all -----
  function topbar() {
    var g = D.global;
    var steps = [
      { v: "overview", k: "1", label: "All projects", lvl: "far" },
      { v: "project", k: "2", label: "ledger-api", lvl: "middle" },
      { v: "agent", k: "3", label: "refunds", lvl: "near" }
    ];
    var ladder = steps.map(function (s) {
      return '<a class="' + (s.v === view ? "on" : "") + '" href="' + href(s.v) + '"' + (s.v === view ? ' aria-current="page"' : "") + ">" +
        kbd(s.k) + esc(s.label) + "</a>";
    }).join("");
    return '<header class="top">' +
      '<span class="mark">Conductor</span>' +
      '<nav class="ladder" aria-label="Zoom level">' + ladder + "</nav>" +
      '<span class="sp"></span>' +
      '<div class="meter" title="Spend today against the daily cap"><span class="cap">Spend today</span><span class="val">' + usd(g.spend.usedUsd) + " <small>/ " + usd(g.spend.capUsd) + "</small></span>" + bar(g.spend.usedUsd, g.spend.capUsd) + "</div>" +
      '<div class="meter" title="Agents running now against the concurrency cap"><span class="cap">Live agents</span><span class="val">' + g.agents.live + " <small>/ " + g.agents.cap + "</small></span>" + bar(g.agents.live, g.agents.cap) + "</div>" +
      '<a class="needs" href="' + href("agent") + '" title="Jump to the next item that needs you">' + icon("hand", 15) + "<b>" + g.needsYou + "</b> need you " + kbd("Space") + "</a>" +
      '<span class="pulse-chip" title="repo-pulse connection">' + icon("activity", 14) + '<span class="lbl">repo-pulse </span>' + esc(g.repoPulse.freshness) + "</span>" +
      '<button class="btn" type="button" title="Hold every agent at its next tool call">' + icon("pause", 14) + "Hold " + kbd("H") + "</button>" +
      '<button class="btn stop" type="button" title="Kill every agent process now">' + icon("octagon-x", 14) + "Stop all " + kbd("Shift+X") + "</button>" +
      '<a class="btn icon" href="' + href(view, theme === "dark" ? "light" : "dark") + '" title="Switch to the ' + (theme === "dark" ? "light" : "dark") + ' theme">' + icon(theme === "dark" ? "sun" : "moon", 15) + '<span class="sr">Switch theme</span></a>' +
      "</header>";
  }

  // ----- attention column: the same queue on every view -----
  function attention() {
    var items = D.attention.map(function (a, i) {
      var st = S[a.kind], team = D.team(a.team);
      var open = view === "agent" && a.agent === D.detail.agent;
      var acts = "";
      if (i === 0) {
        acts = '<div class="acts">' +
          '<button class="btn sm solid" type="button">Approve ' + kbd("A") + "</button>" +
          '<button class="btn sm" type="button">Deny ' + kbd("D") + "</button>" +
          '<a class="btn sm" href="' + href("agent") + '">Open ' + kbd("Enter") + "</a></div>";
      }
      return '<li class="' + tone(a.kind).trim() + (open ? " open" : "") + '">' +
        '<span class="aico">' + icon(st.icon, 14) + "</span><div>" +
        '<div class="kind"><span class="cap">' + esc(st.label) + '</span><span class="age">' + esc(a.age) + "</span></div>" +
        '<div class="ttl">' + esc(a.title) + "</div>" +
        '<div class="det">' + esc(a.detail) + "</div>" +
        '<div class="where">' + esc(a.project) + " › " + esc(team.name) + "</div>" + acts +
        "</div></li>";
    }).join("");
    var recent = D.events.slice(0, 6).map(function (e) {
      return "<li><time>" + esc(e.t) + "</time><span><b>" + esc(e.project) + "</b> " + esc(e.text) + "</span></li>";
    }).join("");
    return '<aside class="attn" aria-label="Needs you">' +
      "<h2>" + icon("inbox", 16) + 'Needs you <span class="n">' + D.attention.length + '</span><span class="sp"></span><span class="hint">next ' + kbd("Space") + "</span></h2>" +
      '<ol class="att">' + items + "</ol>" +
      '<div class="recent"><span class="cap">Recent, no action needed</span><ul>' + recent + "</ul></div>" +
      "</aside>";
  }

  // =====================================================================
  // FAR: every project as a plot with its team's tree as state glyphs
  // =====================================================================
  function teamNodes(team) {
    if (team.id === "m-7f3a") {
      return D.agents.map(function (a) { return { id: a.id, parent: a.parent, depth: a.depth, state: a.state, name: a.name }; });
    }
    // Other teams only carry counts: one lead plus children, live states first.
    var list = [];
    ["working", "capped", "blocked", "queued", "failed", "stuck", "done"].forEach(function (st) {
      for (var i = 0; i < ((team.counts || {})[st] || 0); i++) list.push(st);
    });
    return list.map(function (st, i) {
      return { id: team.id + "-" + i, parent: i === 0 ? null : team.id + "-0", depth: i === 0 ? 1 : 2, state: st, name: i === 0 ? "lead" : "agent " + i };
    });
  }

  // Glyph trees are drawn after mount so they can use the plot's real size.
  function drawPlots() {
    Array.prototype.forEach.call(document.querySelectorAll(".plot"), function (el) {
      var team = el.getAttribute("data-team"), w = el.clientWidth, h = el.clientHeight;
      var G = 24, X0 = 20, COL = Math.max(54, Math.min(78, Math.floor((w - X0 - G - 40) / 2)));
      var ROW = Math.min(30, Math.floor((h - 30) / 7));
      var lv = "";
      for (var i = 0; i < 3; i++) lv += '<span class="lv" style="left:' + (X0 + i * COL + G / 2) + 'px">L' + (i + 1) + "</span>";
      if (!team) {
        el.innerHTML = '<svg aria-hidden="true">' + DOTS + "</svg>" + lv + el.innerHTML;
        return;
      }
      var nodes = teamNodes(D.team(team)), t = tidy(nodes), mid = 16 + (h - 16) / 2, pos = {};
      nodes.forEach(function (n) {
        pos[n.id] = { l: X0 + (n.depth - 1) * COL, r: X0 + (n.depth - 1) * COL + G, y: Math.round(mid + (t.row[n.id] - (t.rows - 1) / 2) * ROW) };
      });
      var edges = links(nodes, function (n) { return pos[n.id]; }, function (pb) { return pb.r + 14; }, true);
      var glyphs = nodes.map(function (n) {
        var p = pos[n.id];
        return '<span class="g s-' + n.state + tone(n.state) + '" style="left:' + p.l + "px;top:" + (p.y - G / 2) + 'px" title="' + esc(n.name) + ": " + esc(S[n.state].label) + '">' + icon(S[n.state].icon, 14) + "</span>";
      }).join("");
      var capX = X0 + 2 * COL + G + 13;
      el.innerHTML = '<svg aria-hidden="true">' + DOTS + '<path class="capline" d="M' + capX + " 18V" + (h - 20) + '"/>' + sortedEdges(edges) + "</svg>" +
        lv + '<span class="capnote">depth cap 3</span>' + glyphs;
    });
  }

  function pulseLine(p) {
    var pr = p.pulse, bits = [];
    if (pr.ci === "failing" || pr.ci === "flaky") bits.push(icon("triangle-exclamation-point", 13) + "<b>CI " + pr.ci + "</b>");
    else bits.push(icon("activity", 13) + (pr.ci === "none" ? "no CI" : "CI " + pr.ci));
    bits.push(pr.openPrs + " PR" + (pr.openPrs === 1 ? "" : "s") + (pr.stalePrs ? ", " + pr.stalePrs + " stale" : ""));
    bits.push(pr.issues + " issue" + (pr.issues === 1 ? "" : "s"));
    return '<div class="rp" title="repo-pulse: last commit ' + esc(pr.lastCommit) + '">' + bits.join(" · ") + "</div>";
  }

  function overview() {
    var teamKey = 0;
    var panels = D.projects.map(function (p) {
      var team = p.team ? D.team(p.team) : null, st = S[p.state], needy = p.agents.needsYou > 0;
      var head = "<header>" + (team ? kbd(String(++teamKey)) : "") +
        '<span class="pn"><span class="own">' + esc(p.owner) + "/</span><b>" + esc(p.name) + '</b></span><span class="lang">' + esc(p.lang) + "</span></header>";
      var tag, plot, foot;
      if (team) {
        tag = '<div class="tag">' + icon(st.icon, 14) + esc(st.label) +
          '<span class="more">' + (needy ? "· " + p.agents.needsYou + " need" + (p.agents.needsYou === 1 ? "s" : "") + " you" : "· " + p.agents.live + " live") + "</span></div>";
        plot = '<div class="plot" data-team="' + team.id + '"></div>';
        foot = '<div class="pf">' +
          '<div class="team"><b>' + esc(team.name) + "</b> <span>" + esc(team.formation) + "</span></div>" +
          '<div class="row"><span>' + p.agents.total + " agents · " + p.agents.live + " live · " + esc(team.elapsed) + "</span></div>" +
          '<div class="row"><span class="mono">' + usd(team.budget.spend.used) + " / " + usd(team.budget.spend.cap) + "</span>" + bar(team.budget.spend.used, team.budget.spend.cap) + "</div>" +
          pulseLine(p) + "</div>";
      } else {
        tag = '<div class="tag">' + icon(st.icon, 14) + esc(st.label) + (p.pulse.note ? '<span class="more">· ' + esc(p.pulse.note) + "</span>" : "") + "</div>";
        plot = '<div class="plot"><div class="empty"><p>Empty plot. Nothing is running here.</p><button class="btn sm solid" type="button">' + icon("send", 13) + "Send a team " + kbd("N") + "</button></div></div>";
        foot = '<div class="pf"><div class="team"><span>No team today · last commit ' + esc(p.pulse.lastCommit) + "</span></div>" +
          '<div class="row"><span>0 agents</span></div><div class="row"><span class="mono">' + usd(0) + "</span></div>" + pulseLine(p) + "</div>";
      }
      var cls = "pp" + (needy ? " needy" : "") + tone(p.state);
      var title = team ? esc(team.name) + ": " + esc(team.goal) : "";
      return p.id === "ledger-api"
        ? '<a class="' + cls + '" href="' + href("project") + '" title="' + title + '">' + head + tag + plot + foot + "</a>"
        : '<section class="' + cls + '" title="' + title + '">' + head + tag + plot + foot + "</section>";
    }).join("");

    var keys = ["approval", "stuck", "review", "capped", "working", "blocked", "queued", "done"].map(function (k) {
      return '<span class="k"><span class="g s-' + k + tone(k) + '">' + icon(S[k].icon, 11) + "</span>" + esc(S[k].label) + "</span>";
    }).join("");
    function ln(cls, d2) { return '<svg class="ln" aria-hidden="true"><path class="e ' + cls + '" d="M0 6H30"/>' + (d2 || "") + "</svg>"; }
    var lines = '<span class="k">' + ln("e-working") + "working</span>" +
      '<span class="k">' + ln("e-queued") + "queued, blocked</span>" +
      '<span class="k"><svg class="ln" aria-hidden="true">' + branch(0, 6, 30, "failed", "", true).svg + "</svg>failed, stuck</span>" +
      '<span class="k">' + ln("e-approval") + "needs you</span>";
    var forms = D.formations.map(function (f) {
      return "<div><b>" + esc(f.name) + '</b><span title="' + esc(f.shape) + '">' + esc(f.cap) + "</span></div>";
    }).join("");
    var legend = '<section class="pp legend" aria-label="Legend">' +
      "<h3>Reading the sheet</h3>" +
      '<span class="cap">Agent states</span><div class="keys">' + keys + "</div>" +
      '<span class="cap">Connectors</span><div class="keys">' + lines + "</div>" +
      '<span class="cap">Formations ' + kbd("N") + '</span><div class="forms">' + forms + "</div>" +
      '<span class="cap">Keys</span><div class="keys">' +
      [["Space", "next alert"], ["Enter", "open"], ["1 2 3", "zoom level"], ["Ctrl+1–5", "focus team"], ["H", "hold all"], ["Shift+X", "stop all"]]
        .map(function (k) { return '<span class="k">' + kbd(k[0]) + k[1] + "</span>"; }).join("") + "</div>" +
      "</section>";

    var totals = D.projects.reduce(function (a, p) { a.total += p.agents.total; a.live += p.agents.live; return a; }, { total: 0, live: 0 });
    return '<div class="head"><h1>All projects</h1>' +
      '<span class="meta"><b>' + D.projects.length + "</b> projects · <b>" + D.teams.length + "</b> teams · <b>" + totals.total + "</b> agents, <b>" + totals.live + "</b> live · " + esc(D.global.date) + " " + esc(D.global.clock) + "</span>" +
      '<span class="sp"></span>' +
      '<button class="btn sm solid" type="button">' + icon("send", 13) + "Send a team " + kbd("N") + "</button>" +
      '<button class="btn sm" type="button">Focus team ' + kbd("Ctrl+1–5") + "</button>" +
      '<span class="zoomtag">zoom 1 of 3 · far</span></div>' +
      '<div class="plots">' + panels + legend + "</div>";
  }

  // =====================================================================
  // MIDDLE: the ledger-api canvas with ten compact nodes
  // =====================================================================
  function segs(pr) {
    if (!pr[1]) return '<span>no checklist yet</span>';
    var s = "";
    for (var i = 0; i < pr[1]; i++) s += '<i class="' + (i < pr[0] ? "on" : "") + '"></i>';
    return '<span class="segs" aria-hidden="true">' + s + "</span><b>" + pr[0] + "/" + pr[1] + "</b>";
  }

  function nodeHtml(a, x, y, w, h, selected) {
    var st = S[a.state], extra = a.waiting && (a.state === "approval" || a.state === "stuck") ? a.waiting : "";
    var l3 = a.state === "queued"
      ? '<span>slot reserved</span><span class="sp"></span><span>' + esc(a.elapsed) + "</span>"
      : segs(a.progress) + '<span class="sp"></span><b>' + usd(a.spendUsd) + "</b><span>· " + esc(a.elapsed) + "</span>";
    var inner = '<div class="l1">' + icon(st.icon, 14) + '<span class="nm">' + esc(a.name) + '</span><span class="role">' + esc(a.role) + "</span>" + stateWord(a.state, extra) + "</div>" +
      '<div class="l2" title="' + esc(a.goal) + '">' + esc(a.now) + "</div>" +
      '<div class="l3">' + l3 + "</div>";
    var cls = "node s-" + a.state + tone(a.state) + (selected ? " sel" : "");
    var style = "left:" + x + "px;top:" + (y - h / 2) + "px;width:" + w + "px;height:" + h + "px";
    return a.id === D.detail.agent
      ? '<a class="' + cls + '" style="' + style + '" href="' + href("agent") + '">' + inner + "</a>"
      : '<div class="' + cls + '" style="' + style + '">' + inner + "</div>";
  }

  function projectShell() {
    var p = D.project("ledger-api"), team = D.team(p.team), pr = p.pulse;
    var labels = { spend: "Spend", tokens: "Tokens", time: "Time", agents: "Agents ever", live: "Live at once", depth: "Depth" };
    var rail = ["spend", "tokens", "time", "agents", "live", "depth"].map(function (k) {
      var b = team.budget[k], at = b.used >= b.cap;
      var val = b.unit === "$" ? usd(b.used) + " <small>/ " + usd(b.cap) + "</small>" : b.used + " <small>/ " + b.cap + " " + esc(b.unit) + "</small>";
      return '<div class="b"><div class="l"><span class="cap">' + labels[k] + "</span>" + (at ? '<span class="atcap">' + icon("lock", 10) + "AT CAP</span>" : "") + "</div>" +
        '<div class="v">' + val + "</div>" + bar(b.used, b.cap) + "</div>";
    }).join("");
    return '<div class="head"><h1><span class="own">' + esc(p.owner) + "/</span>" + esc(p.name) + "</h1>" +
      '<span class="meta">' + esc(p.lang) + " · " + esc(p.branch) + " · repo-pulse: " + icon("triangle-exclamation-point", 13) + " <b>CI " + esc(pr.ci) + "</b> · " + pr.openPrs + " open PRs, " + pr.stalePrs + " stale · " + pr.issues + " issues · last commit " + esc(pr.lastCommit) + "</span>" +
      '<span class="sp"></span><span class="zoomtag">zoom 2 of 3 · middle</span></div>' +
      '<div class="rail" aria-label="Team budgets, used of cap">' + rail + "</div>" +
      '<div class="canvas" id="canvas"></div>';
  }

  function drawProject() {
    var el = document.getElementById("canvas"), W = el.clientWidth, H = el.clientHeight;
    var team = D.team("m-7f3a"), t = tidy(D.agents);
    var PAD = 16, CAPW = 26, TOP = 30, VERBS = W < 1040 ? 98 : 70;
    var nodeW = Math.min(276, Math.floor((W - PAD * 2 - CAPW - 2 * 60) / 3));
    var gap = (W - PAD * 2 - CAPW - nodeW * 3) / 2;
    var pitch = Math.min(90, Math.floor((H - TOP - VERBS - 8) / t.rows));
    var nodeH = Math.min(76, pitch - 12);
    function cx(depth) { return Math.round(PAD + (depth - 1) * (nodeW + gap)); }
    function cy(id) { return Math.round(TOP + t.row[id] * pitch + pitch / 2); }

    var nodes = "";
    D.agents.forEach(function (a) { nodes += nodeHtml(a, cx(a.depth), cy(a.id), nodeW, nodeH, a.id === D.detail.agent); });
    var edges = links(D.agents,
      function (a) { return { l: cx(a.depth), r: cx(a.depth) + nodeW, y: cy(a.id) }; },
      function (pb) { return Math.round(pb.r + gap / 2); }, false);

    var counts = [0, 0, 0];
    D.agents.forEach(function (a) { counts[a.depth - 1]++; });
    var names = ["Lead", "Specialists", "Workers"], labels = "";
    for (var i = 0; i < 3; i++) {
      labels += '<div class="collab" style="left:' + cx(i + 1) + 'px"><b>' + (i + 1) + " · " + names[i] + "</b><span>" + counts[i] + "</span></div>";
    }
    var capX = cx(3) + nodeW + 13, rowsBottom = TOP + t.rows * pitch;
    var svg = '<svg aria-hidden="true">' + DOTS +
      '<path class="capline" d="M' + capX + " " + (TOP - 4) + "V" + (rowsBottom + 2) + '"/>' + sortedEdges(edges) + "</svg>";

    // The root side of a tree is empty by nature; it holds the canvas controls, the line key and the title block.
    var lead = cy("lead");
    var controls = '<div class="dock ctl" style="left:' + PAD + "px;top:" + (TOP + 6) + "px;width:" + nodeW + 'px">' +
      '<div class="r"><button class="btn sm" type="button">' + icon("maximize-2", 12) + "Fit " + kbd("F") + "</button>" +
      '<button class="btn sm icon" type="button" title="Zoom out">' + icon("minus", 12) + '</button><span class="pct">100%</span>' +
      '<button class="btn sm icon" type="button" title="Zoom in">' + icon("plus", 12) + "</button>" +
      '<button class="btn sm" type="button">Collapse done ' + kbd("C") + "</button></div>" +
      '<div class="elegend">' +
      '<div><svg aria-hidden="true"><path class="e e-working" d="M0 6H34"/></svg>working</div>' +
      '<div><svg aria-hidden="true"><path class="e e-queued" d="M0 6H34"/></svg>queued or blocked</div>' +
      '<div><svg aria-hidden="true"><path class="e e-failed" d="M0 6H10"/><path class="e e-failed brk" d="M10 10L14 2M15 10L19 2"/><path class="e e-failed" d="M19 6H34"/></svg>failed or stuck</div>' +
      '<div><svg aria-hidden="true"><path class="e e-approval" d="M0 6H34"/></svg>needs you</div>' +
      "</div></div>";
    var tbTop = lead + nodeH / 2 + 26;
    var titleBlock = '<div class="dock tb" style="left:' + PAD + "px;top:" + tbTop + "px;width:" + nodeW + 'px">' +
      '<span class="k cap">Team</span><span class="v big">' + esc(team.name) + "</span>" +
      '<span class="k cap">Goal</span><span class="v">' + esc(team.goal) + "</span>" +
      '<span class="k cap">Shape</span><span class="v">' + esc(team.formation) + ' · <span class="mono">' + esc(team.id) + "</span></span>" +
      '<span class="k cap">Started</span><span class="v">' + esc(team.started) + ", running " + esc(team.elapsed) + "</span>" +
      '<span class="k cap">Source</span><span class="v">' + esc(team.source) + "</span>" +
      '<span class="k cap">Branch</span><span class="v"><span class="mono">' + esc(team.teamBranch) + "</span></span>" +
      "</div>";

    var sel = D.agent(D.detail.agent), vx = cx(2);
    var verbs = '<div class="dock verbs" style="left:' + vx + "px;right:" + PAD + "px;top:" + (rowsBottom + 10) + 'px">' +
      '<div class="who">' + icon("crosshair", 14) + "<b>" + esc(sel.name) + "</b><span>selected · " + esc(sel.role) + ", level " + sel.depth + " · " + esc(S[sel.state].label.toLowerCase()) + ", waiting " + esc(sel.waiting) + "</span></div>" +
      '<div class="r">' +
      '<a class="btn sm solid" href="' + href("agent") + '">Open ' + kbd("Enter") + "</a>" +
      '<button class="btn sm" type="button">Approve ' + kbd("A") + "</button>" +
      '<button class="btn sm" type="button">Deny ' + kbd("D") + "</button>" +
      '<button class="btn sm" type="button">Pause ' + kbd("P") + "</button>" +
      '<button class="btn sm" type="button">Redirect ' + kbd("G") + "</button>" +
      '<button class="btn sm" type="button">Recall ' + kbd("R") + "</button>" +
      '<button class="btn sm" type="button">Kill ' + kbd("X") + "</button>" +
      '<button class="btn sm off" type="button" disabled title="Level 3 is the depth cap">' + icon("lock", 11) + "Split " + kbd("S") + "</button>" +
      "</div></div>";

    el.innerHTML = svg + labels +
      '<div class="capmark vert" style="left:' + (capX + 4) + "px;top:" + (TOP + 4) + 'px">' + icon("lock", 11) + "depth cap 3: no further splits</div>" +
      nodes + controls + titleBlock + verbs;
  }

  // =====================================================================
  // NEAR: the same tree, dimmed, with refunds opened in place
  // =====================================================================
  function drawAgent() {
    var el = document.getElementById("canvas"), W = el.clientWidth, H = el.clientHeight;
    var d = D.detail, ap = d.approval, me = D.agent(d.agent);
    var lineage = {};
    for (var cur = me; cur; cur = cur.parent ? D.agent(cur.parent) : null) lineage[cur.id] = true;

    var PAD = 14, TOP = 28, STEP = 29, CH = 24;
    var w1 = 114, w2 = 126, g1 = 34, g2 = 40, wChip = 176;
    var x = [PAD, PAD + w1 + g1, PAD + w1 + g1 + w2 + g2], wCol = [w1, w2, W - (PAD + w1 + g1 + w2 + g2) - PAD];
    // Rows above the opened node keep their place; rows below are pushed down by its height, like any new growth.
    var t = tidy(D.agents), rowsAfter = t.rows - 1 - t.row[me.id];
    var panelTop = TOP + t.row[me.id] * STEP + 4, panelH = H - panelTop - rowsAfter * STEP - 12;
    var y = {};
    D.agents.forEach(function (a) {
      var r = t.row[a.id];
      if (a.id === me.id) y[a.id] = panelTop + panelH / 2;
      else if (Number.isInteger(r)) y[a.id] = r < t.row[me.id] ? TOP + r * STEP + STEP / 2 : panelTop + panelH + (r - t.row[me.id] - 1) * STEP + STEP / 2 + 6;
    });
    // Parents sit between their first and last child, deepest level first.
    [2, 1].forEach(function (depth) {
      D.agents.forEach(function (a) {
        var kids = D.childrenOf(a.id);
        if (a.depth === depth && kids.length) y[a.id] = Math.round((y[kids[0].id] + y[kids[kids.length - 1].id]) / 2);
      });
    });

    var chips = "";
    D.agents.forEach(function (a) {
      var col = a.depth - 1, onPath = !!lineage[a.id];
      if (a.id !== me.id) {
        var w = col === 2 ? wChip : wCol[col];
        chips += '<div class="chip s-' + a.state + tone(a.state) + (onPath ? " lin" : "") + '" style="left:' + x[col] + "px;top:" + Math.round(y[a.id] - CH / 2) + "px;width:" + w + 'px" title="' + esc(a.now) + '">' +
          icon(S[a.state].icon, 12) + '<span class="nm">' + esc(a.name) + "</span>" + '<span class="st">' + esc(S[a.state].short) + "</span></div>";
      }
    });
    function boxOf(a) { var c = a.depth - 1; return { l: x[c], r: x[c] + wCol[c], y: Math.round(y[a.id]) }; }
    var edges = links(D.agents, boxOf, function (pb, kb) { return Math.round(pb.r + (kb.l - pb.r) / 2); }, true, function () { return "dim"; });
    // The lineage is drawn last and whole, so the path from the lead to the opened node reads as one line.
    D.agents.forEach(function (a) {
      if (!lineage[a.id] || a.parent === null) return;
      var pb = boxOf(D.agent(a.parent)), kb = boxOf(a), mx = Math.round(pb.r + (kb.l - pb.r) / 2);
      edges.push({ z: 9, svg: '<path class="e lin" d="M' + pb.r + " " + pb.y + "H" + mx + "V" + kb.y + "H" + kb.l + '"/>' });
    });

    var names = ["Lead", "Specialists", "Workers"], labels = "";
    for (var i = 0; i < 3; i++) labels += '<div class="collab" style="left:' + x[i] + 'px"><b>' + (i + 1) + " · " + names[i] + "</b>" + (i === 2 ? '<span class="note">refunds opened in place · the rest of the tree is dimmed</span>' : "") + "</div>";

    // ----- the opened node -----
    var path = d.path.map(function (p, i) {
      return (i ? icon("chevron-right", 11) : "") + '<span class="' + (i === d.path.length - 1 ? "here" : "") + '">' + esc(p) + "</span>";
    }).join("");
    var head = '<div class="dh">' +
      '<div class="path">' + path + '<span class="sp"></span><span class="zoomtag">zoom 3 of 3 · near</span></div>' +
      '<div class="ttl"><b>' + esc(me.name) + "</b><span>" + esc(me.role) + ", level " + me.depth + " · " + esc(me.goal) + '</span><a class="btn sm" href="' + href("project") + '">Back to the tree ' + kbd("Esc") + "</a></div>" +
      '<div class="ids">' + esc(me.model) + " · " + esc(d.session) + " · " + esc(d.worktree) + " · " + esc(me.branch) + "</div></div>";

    var reaches = ap.reaches.map(function (r) { return "<li>" + icon("arrow-up-right", 13) + "<span>" + esc(r) + "</span></li>"; }).join("");
    var not = ap.doesNot.map(function (r) { return "<li>" + icon("ban", 12) + esc(r) + "</li>"; }).join("");
    var opts = ap.options.map(function (o) {
      return '<button class="btn' + (o.tone === "primary" ? " solid" : "") + '" type="button">' + esc(o.label) + " " + kbd(o.key) + "</button>";
    }).join("");
    var approval = '<section class="ap" aria-label="Approval request">' +
      '<div class="band" title="No answer means it stays denied">' + icon("hand", 15) + "Needs your approval" + '<span class="w"><span class="asked">asked ' + esc(ap.asked) + " · </span>waiting " + esc(ap.waiting) + "</span></div>" +
      '<div class="body">' +
      '<div><h4 class="cap">' + esc(ap.action) + ' · request <span>' + esc(ap.id) + '</span></h4><div class="cmd">' + esc(ap.command) + "</div></div>" +
      '<div class="kv">' +
      '<span class="k cap">Runs in</span><span class="v mono">' + esc(ap.cwd) + "</span>" +
      '<span class="k cap">Matched rule</span><span class="v mono">' + esc(ap.rule) + "</span>" +
      '<span class="k cap">Risk class</span><span class="v risk">' + icon("triangle-exclamation-point", 14) + esc(ap.riskClass) + "</span>" +
      '<span class="k cap">Undo</span><span class="v">' + esc(ap.undo) + "</span>" +
      "</div>" +
      '<div><h4 class="cap">Why the agent asks</h4><p>' + esc(ap.why) + "</p></div>" +
      '<div><h4 class="cap">What it reaches</h4><ul>' + reaches + "</ul></div>" +
      '<div><h4 class="cap">What it does not do</h4><ul class="not">' + not + "</ul></div>" +
      '<p class="foot">No answer means it stays denied. The agent waits; its siblings keep working.</p>' +
      "</div>" +
      '<div class="opts">' + opts + "</div>" +
      "</section>";

    var done = d.checklist.filter(function (c) { return c.done; }).length;
    var checklist = d.checklist.map(function (c) {
      return '<li class="' + (c.done ? "" : c.current ? "cur" : "todo") + '">' + icon(c.done ? "check" : c.current ? "hand" : "square", 12) + '<span title="' + esc(c.text) + '">' + esc(c.text) + "</span></li>";
    }).join("");
    var bl = { spend: "Spend", time: "Time", turns: "Turns", children: "Children" };
    var budgets = ["spend", "time", "turns", "children"].map(function (k) {
      var b = d.budget[k];
      var txt = b.unit === "$" ? usd(b.used) + " / " + usd(b.cap) : k === "children" ? "none allowed" : b.used + " / " + b.cap + " " + b.unit;
      return '<div class="bx"><div class="t"><span>' + bl[k] + "</span><b>" + txt + "</b></div>" + bar(b.used, b.cap) + "</div>";
    }).join("");
    var files = d.diff.map(function (f) {
      return '<li><span title="' + esc(f.file) + '">' + esc(f.file) + '</span><span class="a">+' + f.add + '</span><span class="d">−' + f.del + "</span></li>";
    }).join("");
    var kindIcon = { ask: "hand", edit: "file-diff", run: "terminal", read: "eye", note: "file-text", spawn: "split" };
    var trace = d.trace.map(function (e) {
      return "<li><time>" + esc(e.t) + "</time>" + icon(kindIcon[e.kind] || "minus", 12) + '<span title="' + esc(e.text) + '">' + esc(e.text) + "</span></li>";
    }).join("");
    var side = '<section class="side">' +
      '<div><h4 class="cap">Checklist<span>' + done + " of " + d.checklist.length + ' done</span></h4><ul class="chk">' + checklist + "</ul></div>" +
      '<div><h4 class="cap">Budget, from adapter<span>hard caps</span></h4><div class="bud">' + budgets + "</div></div>" +
      '<div><h4 class="cap">Files changed<span>' + me.files + " files · +" + me.add + " −" + me.del + '</span></h4><ul class="files">' + files + "</ul></div>" +
      '<div><h4 class="cap">Trace, newest first<span>' + me.turns + ' turns</span></h4><ul class="trace">' + trace + "</ul></div>" +
      "</section>";

    var panel = '<article class="detail" style="left:' + x[2] + "px;top:" + panelTop + "px;width:" + wCol[2] + "px;height:" + panelH + 'px">' +
      head + '<div class="db">' + approval + side + "</div></article>";

    el.innerHTML = '<svg aria-hidden="true">' + DOTS + sortedEdges(edges) + "</svg>" + labels +
      '<div class="capmark">' + icon("lock", 12) + "depth cap 3: no further splits</div>" + chips + panel;
  }

  // ----- mount -----
  var body = view === "overview" ? overview() : view === "project" ? projectShell() : '<div class="canvas" id="canvas"></div>';
  var app = document.createElement("div");
  app.className = "app";
  app.innerHTML = topbar() + "<main>" + body + "</main>" + attention();
  document.body.appendChild(app);
  var draw = view === "project" ? drawProject : view === "agent" ? drawAgent : null;
  if (view === "overview") drawPlots();
  if (draw) {
    draw();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
    window.addEventListener("resize", draw);
  }
})();
