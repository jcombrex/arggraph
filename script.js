/* arggraph v2 — interactive argument genealogy (no dependencies, SVG + force layout) */
(async () => {
  const svg = document.getElementById("board");
  const NS = "http://www.w3.org/2000/svg";
  const res = await fetch("data/graph.json");
  const data = await res.json();
  const snapshot = data.snapshot || {};
  const nodes = data.nodes, edges = data.edges;

  const byId = new Map(nodes.map(n => [n.id, n]));
  const degree = new Map(nodes.map(n => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }

  const kindColor = { thread: "#58a6ff", topic: "#3fb950", comment: "#d29922" };
  // edge color by relationship family
  function edgeFamily(rel) {
    if (rel === "about" || rel === "in_thread") return "struct";
    if (/^attacks|^challenges|^contradicts|^demands/.test(rel)) return "attack";
    if (/^qualifies|^corrects|^answers/.test(rel)) return "qualify";
    if (/^supports|^adds|^offers|^expands/.test(rel)) return "support";
    return "other";
  }
  const famColor = { struct: "#3a4149", attack: "#f85149", qualify: "#58a6ff", support: "#3fb950", other: "#8b949e" };

  // --- layout: force simulation, topics on outer ring, thread center ---
  const W = () => svg.clientWidth, H = () => svg.clientHeight;
  const cx = () => W() / 2, cy = () => H() / 2;
  const topicNodes = nodes.filter(n => n.kind === "topic");
  const commentNodes = nodes.filter(n => n.kind === "comment");
  topicNodes.forEach((n, i) => {
    const a = (i / topicNodes.length) * Math.PI * 2;
    n.x = cx() + Math.cos(a) * Math.min(W(), H()) * 0.42;
    n.y = cy() + Math.sin(a) * Math.min(W(), H()) * 0.42;
  });
  const thread = nodes.find(n => n.kind === "thread");
  if (thread) { thread.x = cx(); thread.y = cy(); }
  commentNodes.forEach(n => {
    n.x = cx() + (Math.random() - 0.5) * Math.min(W(), H()) * 0.5;
    n.y = cy() + (Math.random() - 0.5) * Math.min(W(), H()) * 0.5;
  });
  nodes.forEach(n => { n.vx = 0; n.vy = 0; });

  for (let iter = 0; iter < 450; iter++) {
    const k = 1 - iter / 450;
    for (const e of edges) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) continue;
      const dx = t.x - s.x, dy = t.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      let want = 90;
      if (e.relationship === "about") want = 150;
      else if (e.relationship === "in_thread") want = 130; // ring comments around the center thread
      else if (edgeFamily(e.relationship) !== "struct") want = 110;
      const f = (d - want) * 0.012 * k;
      s.vx += dx / d * f; s.vy += dy / d * f;
      t.vx -= dx / d * f; t.vy -= dy / d * f;
    }
    // thread anchors center
    if (thread) { thread.vx += (cx() - thread.x) * 0.02 * k; thread.vy += (cy() - thread.y) * 0.02 * k; }
    // topics anchored to their ring slots weakly
    topicNodes.forEach((n, i) => {
      const a = (i / topicNodes.length) * Math.PI * 2;
      n.vx += (cx() + Math.cos(a) * Math.min(W(), H()) * 0.42 - n.x) * 0.004 * k;
      n.vy += (cy() + Math.sin(a) * Math.min(W(), H()) * 0.42 - n.y) * 0.004 * k;
    });
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy || 1;
        const f = Math.min(1200 / d2, 0.5) * k;
        a.vx -= dx * f; a.vy -= dy * f;
        b.vx += dx * f; b.vy += dy * f;
      }
    }
    for (const n of nodes) {
      n.vx *= 0.86; n.vy *= 0.86;
      n.x = Math.max(24, Math.min(W() - 24, n.x + n.vx));
      n.y = Math.max(24, Math.min(H() - 24, n.y + n.vy));
    }
  }

  // --- render ---
  const edgeEls = edges.map(e => {
    const el = document.createElementNS(NS, "line");
    const fam = edgeFamily(e.relationship);
    el.setAttribute("class", "edge" + (e.relationship === "in_thread" ? " in_thread" : ""));
    el.setAttribute("stroke", famColor[fam]);
    el.setAttribute("title", e.relationship + (e.basis ? " (" + e.basis + ")" : ""));
    svg.appendChild(el);
    return { e, el };
  });
  const nodeEls = nodes.map(n => {
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "node");
    const deg = degree.get(n.id) || 0;
    const r = n.kind === "topic" ? 9 + Math.min(deg, 10) : n.kind === "thread" ? 15 : 4.5 + Math.min(deg, 12) * 0.6;
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("r", r);
    c.setAttribute("fill", kindColor[n.kind] || "#888");
    c.setAttribute("stroke", "#0d1117");
    c.setAttribute("stroke-width", "1.5");
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", r + 4); t.setAttribute("y", 3);
    t.textContent = n.kind === "comment" ? (n.author || n.id) : n.label.slice(0, 38);
    g.appendChild(c); g.appendChild(t);
    g.addEventListener("click", () => showDetail(n));
    svg.appendChild(g);
    return { n, g, r };
  });

  function draw() {
    for (const { e, el } of edgeEls) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) { el.remove(); continue; }
      el.setAttribute("x1", s.x); el.setAttribute("y1", s.y);
      el.setAttribute("x2", t.x); el.setAttribute("y2", t.y);
    }
    for (const { n, g } of nodeEls) g.setAttribute("transform", `translate(${n.x},${n.y})`);
  }
  draw();

  // --- pan & zoom ---
  let view = { x: 0, y: 0, k: 1 }, drag = null;
  function applyView() {
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${W() / view.k} ${H() / view.k}`);
  }
  svg.addEventListener("pointerdown", ev => { drag = { x: ev.clientX, y: ev.clientY }; svg.setPointerCapture(ev.pointerId); });
  svg.addEventListener("pointermove", ev => {
    if (!drag) return;
    view.x -= (ev.clientX - drag.x) / view.k;
    view.y -= (ev.clientY - drag.y) / view.k;
    drag = { x: ev.clientX, y: ev.clientY };
    applyView();
  });
  svg.addEventListener("pointerup", () => drag = null);
  svg.addEventListener("wheel", ev => {
    ev.preventDefault();
    const f = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    view.k = Math.max(0.3, Math.min(4, view.k * f));
    applyView();
  }, { passive: false });
  applyView();

  // --- filtering: search + stance select + topic chips ---
  const search = document.getElementById("search");
  const stanceSel = document.getElementById("stance");
  const activeTopics = new Set();
  const topicbar = document.getElementById("topicbar");

  const stances = [...new Set(commentNodes.map(n => n.stance).filter(Boolean))].sort();
  stances.forEach(s => {
    const o = document.createElement("option");
    o.value = s; o.textContent = s;
    stanceSel.appendChild(o);
  });

  topicNodes.forEach(t => {
    const chip = document.createElement("span");
    chip.className = "chip"; chip.textContent = t.label;
    chip.title = t.id;
    chip.addEventListener("click", () => {
      if (activeTopics.has(t.id)) { activeTopics.delete(t.id); chip.classList.remove("on"); }
      else { activeTopics.add(t.id); chip.classList.add("on"); }
      applyFilter();
    });
    topicbar.appendChild(chip);
  });

  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    const st = stanceSel.value;
    const keep = new Set();
    for (const n of nodes) {
      if (activeTopics.size) {
        if (n.kind === "topic" && !activeTopics.has(n.id)) continue;
        if (n.kind === "comment") {
          const inAny = edges.some(e => e.relationship === "about" && activeTopics.has(e.target) && e.source === n.id)
            || (n.topics || "").split(";").some(tp => activeTopics.has("t_" + tp));
          if (!inAny) continue;
        }
        if (n.kind === "thread" && activeTopics.size) continue;
      }
      if (st && n.kind === "comment" && n.stance !== st) continue;
      if (q) {
        const hay = `${n.label} ${n.author} ${n.stance} ${n.evidence} ${n.summary} ${n.topics}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      keep.add(n.id);
    }
    if (keep.size === 0) nodes.forEach(n => keep.add(n.id)); // never empty the board
    for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
    for (const { e, el } of edgeEls) el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target)));
  }
  search.addEventListener("input", applyFilter);
  stanceSel.addEventListener("change", applyFilter);

  // --- legend ---
  const legend = document.getElementById("legend");
  [["thread", "#58a6ff"], ["comment", "#d29922"], ["topic", "#3fb950"],
   ["attacks / challenges", "#f85149"], ["qualifies / corrects", "#58a6ff"],
   ["supports / offers", "#3fb950"], ["about / in_thread", "#3a4149"]].forEach(([label, c]) => {
    const s = document.createElement("span");
    s.style.setProperty("--c", c); s.textContent = label;
    legend.appendChild(s);
  });

  // --- detail panel ---
  const detail = document.getElementById("detail");
  document.getElementById("close").addEventListener("click", () => detail.classList.add("hidden"));
  function showDetail(n) {
    document.getElementById("d-label").textContent =
      n.kind === "comment" ? (n.author || n.id) : n.label;
    document.getElementById("d-meta").textContent =
      `${n.kind}${n.author && n.kind !== "comment" ? " · " + n.author : ""}` +
      `${n.stance && n.stance !== "topic" ? " · stance: " + n.stance : ""}` +
      `${n.evidence ? " · " + n.evidence : ""}`;
    document.getElementById("d-summary").textContent = n.summary || "";
    const topicLabels = (n.topics || "").split(";").filter(Boolean)
      .map(tp => { const t = byId.get("t_" + tp); return t ? t.label : tp; });
    document.getElementById("d-topics").textContent = topicLabels.length ? "topics: " + topicLabels.join(" · ") : "";
    const out = edges.filter(e => e.source === n.id && e.relationship !== "in_thread")
      .map(e => `${e.relationship} → ${byId.get(e.target)?.label || e.target}`);
    const inc = edges.filter(e => e.target === n.id && e.relationship !== "about" && e.relationship !== "in_thread")
      .map(e => `${byId.get(e.source)?.author || e.source} → ${e.relationship}`);
    document.getElementById("d-edges").textContent =
      (inc.concat(out)).join("\n") || "no analytical edges";
    const a = document.getElementById("d-url");
    if (n.url) { a.href = n.url; a.textContent = n.url; a.style.display = ""; } else a.style.display = "none";
    detail.classList.remove("hidden");
  }

  // --- stats ---
  const topics = topicNodes.length;
  const comments = commentNodes.length;
  const rels = new Set(edges.map(e => e.relationship));
  const snap = snapshot.reported_total_comments
    ? ` · snapshot ${snapshot.reported_total_comments} reported / ${snapshot.loaded_comments} loaded`
    : "";
  document.getElementById("stats").textContent =
    `${nodes.length} nodes (${comments} comments, ${topics} topics, 1 thread) · ${edges.length} edges · ${rels.size} relation types${snap}`;
})();
