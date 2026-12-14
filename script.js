/* arggraph — interactive argument graph (no dependencies, SVG + force layout) */
(async () => {
  const svg = document.getElementById("board");
  const NS = "http://www.w3.org/2000/svg";
  const res = await fetch("data/graph.json");
  const { nodes, edges } = await res.json();

  const byId = new Map(nodes.map(n => [n.id, n]));
  const degree = new Map(nodes.map(n => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }

  const kindColor = { thread: "#58a6ff", topic: "#3fb950", comment: "#d29922" };
  const edgeColor = {
    reply_to: "#2c333b", about: "#3a4149", related_to: "#3a4149",
    attacks: "#f85149", attacks_relevance: "#f85149", attacks_analogy: "#f85149",
    qualifies: "#58a6ff", expands: "#8b949e", expands_tangent: "#8b949e",
    answers_source_question: "#3fb950", offers_alternative_interpretation: "#3fb950",
    offers_alternative_explanation: "#3fb950", adds_context: "#8b949e",
    supports_suspicion_by_analogy: "#f0883e", challenges_suspicion: "#f85149",
    challenges_inference: "#f85149",
  };

  // --- layout: simple force simulation, seeded positions around a circle ---
  const W = () => svg.clientWidth, H = () => svg.clientHeight;
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2;
    n.x = W() / 2 + Math.cos(a) * Math.min(W(), H()) * 0.36 + (Math.random() - 0.5) * 40;
    n.y = H() / 2 + Math.sin(a) * Math.min(W(), H()) * 0.36 + (Math.random() - 0.5) * 40;
    n.vx = 0; n.vy = 0;
  });
  const topicNodes = nodes.filter(n => n.kind === "topic");
  for (let iter = 0; iter < 400; iter++) {
    const k = 1 - iter / 400;
    for (const e of edges) {
      const s = byId.get(e.source), t = byId.get(e.target);
      const dx = t.x - s.x, dy = t.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      const want = e.relationship === "reply_to" ? 90 : e.relationship === "about" ? 160 : 110;
      const f = (d - want) * 0.012 * k;
      s.vx += dx / d * f; s.vy += dy / d * f;
      t.vx -= dx / d * f; t.vy -= dy / d * f;
    }
    // topics repel comments slightly toward their own cluster; global repulsion
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy || 1;
        const f = Math.min(900 / d2, 0.6) * k;
        a.vx -= dx * f; a.vy -= dy * f;
        b.vx += dx * f; b.vy += dy * f;
      }
    }
    for (const n of nodes) {
      n.vx *= 0.86; n.vy *= 0.86;
      n.x = Math.max(30, Math.min(W() - 30, n.x + n.vx));
      n.y = Math.max(30, Math.min(H() - 30, n.y + n.vy));
    }
  }

  // --- render ---
  const edgeEls = edges.map(e => {
    const el = document.createElementNS(NS, "line");
    el.setAttribute("class", "edge" + (e.relationship === "reply_to" ? " reply_to" : ""));
    el.setAttribute("stroke", edgeColor[e.relationship] || "#3a4149");
    svg.appendChild(el);
    return { e, el };
  });
  const nodeEls = nodes.map(n => {
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "node");
    const r = n.kind === "topic" ? 10 + Math.min(degree.get(n.id) || 0, 8) : n.kind === "thread" ? 14 : 5 + Math.min(degree.get(n.id) || 0, 10) * 0.7;
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("r", r);
    c.setAttribute("fill", kindColor[n.kind] || "#888");
    c.setAttribute("stroke", "#0d1117");
    c.setAttribute("stroke-width", "1.5");
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", r + 4); t.setAttribute("y", 3);
    t.textContent = n.kind === "comment" ? (n.author || n.id) : n.label.slice(0, 34);
    g.appendChild(c); g.appendChild(t);
    g.addEventListener("click", () => showDetail(n));
    svg.appendChild(g);
    return { n, g, r };
  });

  function draw() {
    for (const { e, el } of edgeEls) {
      const s = byId.get(e.source), t = byId.get(e.target);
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

  // --- filtering ---
  const search = document.getElementById("search");
  const activeTopics = new Set();
  const topicbar = document.getElementById("topicbar");
  topicNodes.forEach(t => {
    const chip = document.createElement("span");
    chip.className = "chip"; chip.textContent = t.label;
    chip.addEventListener("click", () => {
      if (activeTopics.has(t.id)) { activeTopics.delete(t.id); chip.classList.remove("on"); }
      else { activeTopics.add(t.id); chip.classList.add("on"); }
      applyFilter();
    });
    topicbar.appendChild(chip);
  });

  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    const keep = new Set();
    for (const n of nodes) {
      if (activeTopics.size) {
        const inAny = edges.some(e => activeTopics.has(e.target) && e.relationship === "about" && e.source === n.id);
        if (n.kind !== "topic" && !inAny) continue;
        if (n.kind === "topic" && !activeTopics.has(n.id)) continue;
      }
      if (q) {
        const hay = `${n.label} ${n.author} ${n.evidence_status} ${n.summary}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      keep.add(n.id);
    }
    if (keep.size === 0) nodes.forEach(n => keep.add(n.id)); // never empty the board
    for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
    for (const { e, el } of edgeEls) el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target)));
  }
  search.addEventListener("input", applyFilter);

  // --- legend ---
  const legend = document.getElementById("legend");
  [["thread", "#58a6ff"], ["comment", "#d29922"], ["topic", "#3fb950"],
   ["attacks / challenges", "#f85149"], ["qualifies / answers", "#58a6ff"],
   ["about / reply_to", "#3a4149"]].forEach(([label, c]) => {
    const s = document.createElement("span");
    s.style.setProperty("--c", c); s.textContent = label;
    legend.appendChild(s);
  });

  // --- detail panel ---
  const detail = document.getElementById("detail");
  document.getElementById("close").addEventListener("click", () => detail.classList.add("hidden"));
  function showDetail(n) {
    document.getElementById("d-label").textContent = n.label;
    document.getElementById("d-meta").textContent =
      `${n.kind}${n.author ? " · " + n.author : ""}${n.evidence_status ? " · " + n.evidence_status : ""}`;
    document.getElementById("d-summary").textContent = n.summary || "";
    const out = edges.filter(e => e.source === n.id).map(e => `${e.relationship} → ${byId.get(e.target).label.slice(0, 40)}`);
    const inc = edges.filter(e => e.target === n.id && e.relationship !== "about").map(e => `${byId.get(e.source).author || byId.get(e.source).id} → ${e.relationship}`);
    document.getElementById("d-edges").textContent =
      (inc.concat(out)).join("\n") || "no analytical edges";
    const a = document.getElementById("d-url");
    if (n.url) { a.href = n.url; a.textContent = n.url; a.style.display = ""; } else a.style.display = "none";
    detail.classList.remove("hidden");
  }

  // --- stats ---
  const topics = nodes.filter(n => n.kind === "topic").length;
  const comments = nodes.filter(n => n.kind === "comment").length;
  const rels = new Set(edges.map(e => e.relationship));
  document.getElementById("stats").textContent =
    `${nodes.length} nodes (${comments} comments, ${topics} topics, 1 thread) · ${edges.length} edges · ${rels.size} relation types`;
})();
