/* arggraph v2.1 — force-directed SVG graph with live original-comment lookup */
(async () => {
  const svg = document.getElementById("board");
  const NS = "http://www.w3.org/2000/svg";
  const [data, hnRes] = await Promise.all([
    fetch("data/graph.json").then(r => r.json()),
    fetch("data/hn_comments.json").then(r => r.json()).catch(() => ({})),
  ]);
  const snapshot = data.snapshot || {};
  const nodes = data.nodes, edges = data.edges;
  const hn = hnRes; // hn_id -> {author, created_at, points, text, ...}

  const byId = new Map(nodes.map(n => [n.id, n]));
  const degree = new Map(nodes.map(n => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }

  const kindColor = { thread: "#58a6ff", topic: "#3fb950", comment: "#d29922" };
  function edgeFamily(rel) {
    if (rel === "about" || rel === "in_thread") return "struct";
    if (/^attacks|^challenges|^contradicts|^demands/.test(rel)) return "attack";
    if (/^qualifies|^corrects|^answers/.test(rel)) return "qualify";
    if (/^supports|^adds|^offers|^expands/.test(rel)) return "support";
    return "other";
  }
  const famColor = { struct: "#3a4149", attack: "#f85149", qualify: "#58a6ff", support: "#3fb950", other: "#8b949e" };

  // ---------- force layout (d3-force style, hand-rolled, no deps) ----------
  const W = () => svg.clientWidth, H = () => svg.clientHeight;
  const cx = () => W() / 2, cy = () => H() / 2;
  const topicNodes = nodes.filter(n => n.kind === "topic");
  const commentNodes = nodes.filter(n => n.kind === "comment");
  const thread = nodes.find(n => n.kind === "thread");

  nodes.forEach(n => { n.x = cx() + (Math.random() - 0.5) * W() * 0.7; n.y = cy() + (Math.random() - 0.5) * H() * 0.7; n.vx = 0; n.vy = 0; });
  if (thread) { thread.x = cx(); thread.y = cy(); }

  const linkForce = 0.045, repulse = 2600, centerPull = 0.012;
  function tick() {
    // links
    for (const e of edges) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) continue;
      const dx = t.x - s.x, dy = t.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      let want = 95;
      if (e.relationship === "about") want = 165;
      else if (e.relationship === "in_thread") want = 135;
      else if (edgeFamily(e.relationship) !== "struct") want = 105;
      const f = (d - want) * linkForce / d;
      s.vx += dx * f; s.vy += dy * f;
      t.vx -= dx * f; t.vy -= dy * f;
    }
    // repulsion (O(n^2), n=67 fine)
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = (Math.random() - 0.5); dy = (Math.random() - 0.5); d2 = 1; }
        const f = repulse / d2;
        const d = Math.sqrt(d2);
        a.vx -= dx / d * f; a.vy -= dy / d * f;
        b.vx += dx / d * f; b.vy += dy / d * f;
      }
    }
    // gentle centering; topics biased to outer ring
    topicNodes.forEach((n, i) => {
      const a = (i / topicNodes.length) * Math.PI * 2;
      const tx = cx() + Math.cos(a) * Math.min(W(), H()) * 0.40;
      const ty = cy() + Math.sin(a) * Math.min(W(), H()) * 0.40;
      n.vx += (tx - n.x) * 0.006 + (cx() - n.x) * centerPull * 0.3;
      n.vy += (ty - n.y) * 0.006 + (cy() - n.y) * centerPull * 0.3;
    });
    for (const n of nodes) {
      if (n === thread) { n.vx += (cx() - n.x) * 0.03; n.vy += (cy() - n.y) * 0.03; continue; }
      n.vx += (cx() - n.x) * centerPull;
      n.vy += (cy() - n.y) * centerPull;
      n.vx *= 0.82; n.vy *= 0.82;
      n.x = Math.max(20, Math.min(W() - 20, n.x + n.vx));
      n.y = Math.max(20, Math.min(H() - 20, n.y + n.vy));
    }
  }

  // ---------- render ----------
  const edgeEls = edges.map(e => {
    const el = document.createElementNS(NS, "line");
    el.setAttribute("class", "edge" + (e.relationship === "in_thread" ? " in_thread" : ""));
    el.setAttribute("stroke", famColor[edgeFamily(e.relationship)]);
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
    g.addEventListener("click", ev => { ev.stopPropagation(); select(n); });
    svg.appendChild(g);
    return { n, g, r };
  });

  function draw() {
    for (const { e, el } of edgeEls) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) continue;
      el.setAttribute("x1", s.x); el.setAttribute("y1", s.y);
      el.setAttribute("x2", t.x); el.setAttribute("y2", t.y);
    }
    for (const { n, g } of nodeEls) g.setAttribute("transform", `translate(${n.x},${n.y})`);
  }

  // live simulation with reheat on interaction
  let alpha = 1, raf = null;
  function loop() {
    alpha *= 0.985;
    const boost = alpha > 0.02 ? 1 : 0.4; // keep drifting slowly so it stays alive
    tick();
    draw();
    raf = requestAnimationFrame(loop);
  }
  loop();

  // ---------- pan & zoom ----------
  let view = { x: 0, y: 0, k: 1 }, drag = null, moved = false;
  function applyView() {
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${W() / view.k} ${H() / view.k}`);
  }
  svg.addEventListener("pointerdown", ev => { drag = { x: ev.clientX, y: ev.clientY }; moved = false; svg.setPointerCapture(ev.pointerId); });
  svg.addEventListener("pointermove", ev => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    view.x -= dx / view.k; view.y -= dy / view.k;
    drag = { x: ev.clientX, y: ev.clientY };
    applyView();
  });
  svg.addEventListener("pointerup", () => { drag = null; });
  svg.addEventListener("click", () => { if (!moved) select(null); });
  function clearFilterDims() {
    const q = search.value.trim().toLowerCase();
    const st = stanceSel.value;
    const keep = new Set();
    for (const n of nodes) {
      if (activeTopics.size) {
        if (n.kind === "topic" && !activeTopics.has(n.id)) continue;
        if (n.kind === "thread") continue;
        if (n.kind === "comment") {
          const inAny = edges.some(e => e.relationship === "about" && activeTopics.has(e.target) && e.source === n.id)
            || (n.topics || "").split(";").some(tp => activeTopics.has("t_" + tp));
          if (!inAny) continue;
        }
      }
      if (st && n.kind === "comment" && n.stance !== st) continue;
      if (q) {
        const hay = `${n.label} ${n.author} ${n.stance} ${n.evidence} ${n.summary} ${n.topics}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      keep.add(n.id);
    }
    if (keep.size === 0) nodes.forEach(n => keep.add(n.id));
    for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
    for (const { e, el } of edgeEls) {
      el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target)));
      el.classList.remove("hl");
    }
  }
  svg.addEventListener("wheel", ev => {
    ev.preventDefault();
    const f = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    view.k = Math.max(0.3, Math.min(5, view.k * f));
    applyView();
  }, { passive: false });
  applyView();

  // ---------- selection ----------
  let selected = null;
  function select(n) {
    selected = n;
    for (const { n: nn, g } of nodeEls) g.classList.toggle("selected", nn === n);
    if (!n) { document.getElementById("detail").classList.add("hidden"); clearFilterDims(); return; }
    // highlight neighborhood
    const keep = new Set([n.id]);
    for (const e of edges) {
      if (e.source === n.id) keep.add(e.target);
      if (e.target === n.id) keep.add(e.source);
    }
    for (const { n: nn, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(nn.id));
    for (const { e, el } of edgeEls) {
      const hl = keep.has(e.source) && keep.has(e.target);
      el.classList.toggle("dimmed", !hl);
      el.classList.toggle("hl", hl && (e.source === n.id || e.target === n.id));
    }
    showDetail(n);
  }

  // ---------- filtering ----------
  const search = document.getElementById("search");
  const stanceSel = document.getElementById("stance");
  const labelsChk = document.getElementById("labels");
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
    chip.className = "chip"; chip.textContent = t.label; chip.title = t.id;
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
        if (n.kind === "thread") continue;
        if (n.kind === "comment") {
          const inAny = edges.some(e => e.relationship === "about" && activeTopics.has(e.target) && e.source === n.id)
            || (n.topics || "").split(";").some(tp => activeTopics.has("t_" + tp));
          if (!inAny) continue;
        }
      }
      if (st && n.kind === "comment" && n.stance !== st) continue;
      if (q) {
        const hay = `${n.label} ${n.author} ${n.stance} ${n.evidence} ${n.summary} ${n.topics}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      keep.add(n.id);
    }
    if (keep.size === 0) nodes.forEach(n => keep.add(n.id));
    if (!selected) {
      for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
      for (const { e, el } of edgeEls) el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target)));
    }
  }
  search.addEventListener("input", applyFilter);
  stanceSel.addEventListener("change", applyFilter);
  labelsChk.addEventListener("change", () => svg.classList.toggle("nolabels", !labelsChk.checked));
  labelsChk.checked = true;

  // ---------- legend ----------
  const legend = document.getElementById("legend");
  [["thread", "#58a6ff"], ["comment", "#d29922"], ["topic", "#3fb950"],
   ["attacks / challenges", "#f85149"], ["qualifies / corrects", "#58a6ff"],
   ["supports / offers", "#3fb950"], ["about / in_thread", "#3a4149"]].forEach(([label, c]) => {
    const s = document.createElement("span");
    s.style.setProperty("--c", c); s.textContent = label;
    legend.appendChild(s);
  });

  // ---------- detail panel with original comment ----------
  const detail = document.getElementById("detail");
  document.getElementById("close").addEventListener("click", () => select(null));

  function hnToText(html) {
    // HN text is safe-ish HTML subset (p, a, i, pre); render as-is but no scripts possible
    return html;
  }

  function showDetail(n) {
    document.getElementById("d-label").textContent =
      n.kind === "comment" ? (n.author || n.id) : n.label;
    document.getElementById("d-meta").textContent =
      `${n.kind}${n.author && n.kind !== "comment" ? " · " + n.author : ""}` +
      `${n.stance && n.stance !== "topic" ? " · stance: " + n.stance : ""}` +
      `${n.evidence ? " · " + n.evidence : ""}`;

    // original comment from bundled Algolia snapshot (fetched at build time), live fallback
    const box = document.getElementById("d-comment");
    const ctext = document.getElementById("d-ctext");
    const chead = document.getElementById("d-chead");
    const cnote = document.getElementById("d-cnote");
    if (n.hn_id && hn[n.hn_id] && hn[n.hn_id].text) {
      const c = hn[n.hn_id];
      chead.innerHTML = "";
      const a = document.createElement("a");
      a.href = n.url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "HN item " + n.hn_id;
      chead.append(a, " · " + (c.author || "") + " · " + (c.created_at || "").slice(0, 10) +
        (c.points != null ? " · " + c.points + " pts" : ""));
      ctext.innerHTML = hnToText(c.text);
      cnote.textContent = "original comment text via hn.algolia.com (archived snapshot bundled in data/hn_comments.json)";
      box.classList.remove("hidden");
    } else if (n.hn_id) {
      const c = hn[n.hn_id];
      box.classList.remove("hidden");
      chead.textContent = "HN item " + n.hn_id + (c && c.error ? " — " + c.error : " — no text available");
      ctext.textContent = "";
      cnote.textContent = "fetching live…";
      fetch("https://hn.algolia.com/api/v1/items/" + n.hn_id)
        .then(r => r.ok ? r.json() : Promise.reject(new Error("http " + r.status)))
        .then(j => {
          if (j.text) {
            ctext.innerHTML = hnToText(j.text);
            chead.textContent = "HN item " + n.hn_id + " · " + (j.author || "") + " · " + (j.created_at || "").slice(0, 10) + (j.points != null ? " · " + j.points + " pts" : "");
            cnote.textContent = "original comment text fetched live from hn.algolia.com";
          } else {
            cnote.textContent = "comment has no text (deleted/dead or is the story post)";
          }
        })
        .catch(e => { cnote.textContent = "live fetch failed: " + e.message; });
    } else {
      box.classList.add("hidden");
    }

    document.getElementById("d-summary").textContent = n.summary || "";
    const topicLabels = (n.topics || "").split(";").filter(Boolean)
      .map(tp => { const t = byId.get("t_" + tp); return t ? t.label : tp; });
    document.getElementById("d-topics").textContent = topicLabels.length ? "topics: " + topicLabels.join(" · ") : "";
    const out = edges.filter(e => e.source === n.id && e.relationship !== "in_thread")
      .map(e => `${e.relationship} → ${byId.get(e.target)?.label || e.target}`);
    const inc = edges.filter(e => e.target === n.id && e.relationship !== "about" && e.relationship !== "in_thread")
      .map(e => `${byId.get(e.source)?.author || e.source} → ${e.relationship}`);
    document.getElementById("d-edges").textContent = (inc.concat(out)).join("\n") || "no analytical edges";
    const a = document.getElementById("d-url");
    if (n.url) { a.href = n.url; a.textContent = n.url; a.style.display = ""; } else a.style.display = "none";
    detail.classList.remove("hidden");
  }

  // ---------- stats ----------
  const topics = topicNodes.length, comments = commentNodes.length;
  const rels = new Set(edges.map(e => e.relationship));
  const withText = nodes.filter(n => n.hn_id && hn[n.hn_id] && hn[n.hn_id].text).length;
  const snap = snapshot.reported_total_comments
    ? ` · snapshot ${snapshot.reported_total_comments} reported / ${snapshot.loaded_comments} loaded` : "";
  document.getElementById("stats").textContent =
    `${nodes.length} nodes (${comments} comments, ${topics} topics, 1 thread) · ${edges.length} edges · ${rels.size} relation types · ${withText} original comments bundled${snap}`;
})();
