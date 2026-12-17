/* arggraph v3 — any HN thread, fully client-side:
   URL/ID/title input -> Algolia search -> items/:id tree -> heuristic argument graph -> force layout */
(async () => {
  const $ = id => document.getElementById(id);
  const svg = $("board");
  const NS = "http://www.w3.org/2000/svg";

  // ---------------- state ----------------
  let nodes = [], edges = [], byId = new Map(), nodeEls = [], edgeEls = [];
  let topicNodes = [], commentNodes = [], thread = null;
  let selected = null;
  const activeTopics = new Set();
  let hnIndex = {}; // comment id -> raw algolia item

  // ---------------- input parsing ----------------
  function parseInput(v) {
    v = (v || "").trim();
    if (!v) return null;
    if (/^\d{1,15}$/.test(v)) return { kind: "id", id: v };
    const m = v.match(/news\.ycombinator\.com\/item\?(?:.*&)?id=(\d+)/i);
    if (m) return { kind: "id", id: m[1] };
    if (/^https?:\/\//i.test(v)) return { kind: "badurl", url: v };
    return { kind: "search", query: v };
  }

  async function searchStories(query) {
    const u = "https://hn.algolia.com/api/v1/search?query=" + encodeURIComponent(query) +
      "&tags=story&hitsPerPage=12";
    const j = await (await fetch(u)).json();
    return (j.hits || []).map(h => ({
      id: h.objectID, title: h.title || "(untitled)", author: h.author,
      points: h.points, num_comments: h.num_comments, created_at: h.created_at, url: h.url,
    }));
  }

  // ---------------- fetch & flatten thread ----------------
  async function fetchThread(id) {
    const r = await fetch("https://hn.algolia.com/api/v1/items/" + id);
    if (r.status === 404) throw new Error("HN item " + id + " not found (404)");
    if (!r.ok) throw new Error("Algolia HTTP " + r.status);
    const tree = await r.json();
    const flat = [];
    (function walk(n, parentId, depth) {
      flat.push({ item: n, parentId, depth });
      (n.children || []).forEach(c => walk(c, n.id, depth + 1));
    })(tree, null, 0);
    return { tree, flat };
  }

  // ---------------- heuristic argument-graph extraction ----------------
  const ATTACK = /\b(no|not true|wrong|false|incorrect|misleading|actually|in fact|that's not|you're wrong|debunk|exaggerat|overstat)\b/i;
  const QUALIFY = /\b(however|although|but|qualif|nuance|caveat|to be fair|partly|somewhat|depends|context)\b/i;
  const QUESTION = /^\s*(why|how|what|where|when|who|is |are |do |does |did |can |could |would )/i;
  const SOURCE = /\b(source|according to|reportedly|allegedly|claimed|claim|evidence|link|article|screenshot|tweet)\b/i;
  const SUPPORT = /\b(yes|indeed|exactly|agree|right|good point|well said|this)\b/i;
  const TOPIC_KWS = [
    ["timeline", /\b(microsoft|employ|fired|dismiss|hired|zero[- ]?day|vulnerabilit|chronolog|timeline|sequence|before|after)\b/i],
    ["cause", /\b(death|died|killed|murder|suicide|overdose|police|raid|foul play|cause)\b/i],
    ["drugs", /\b(fentanyl|drug|overdose|opioid|laced|contaminat|test strip)\b/i],
    ["immigration", /\b(visa|residency|green card|immigration|deport|legal|lawyer|court)\b/i],
    ["mental_health", /\b(mental health|depression|isolation|support|therap|provider)\b/i],
    ["ai_employment", /\b(AI|LLM|automation|job loss|unemploy|laid off|replace|disrupt)\b/i],
    ["trust", /\b(blocklist|malware|scam|phish|trust|safe|domain|dns|filter|warning)\b/i],
    ["culture", /\b(film|movie|anime|hacker culture|Antitrust|Sneakers|Hackers)\b/i],
    ["evidence", /\b(evidence|proof|sourced|verify|unverified|speculation|rumor|confirm)\b/i],
    ["politics", /\b(corporat|government|state|power|activis|protest|regulat)\b/i],
  ];

  function plainText(html) {
    if (!html) return "";
    const d = document.createElement("div");
    d.innerHTML = html;
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }

  function classify(text) {
    if (QUESTION.test(text)) return "question";
    if (ATTACK.test(text)) return "challenge";
    if (QUALIFY.test(text)) return "qualification";
    if (SOURCE.test(text)) return "source_reference";
    if (SUPPORT.test(text)) return "support";
    return "assertion";
  }

  function topicsOf(text) {
    const t = [];
    for (const [name, re] of TOPIC_KWS) if (re.test(text)) t.push(name);
    return t.length ? t : ["general"];
  }

  function relOf(parentText, text) {
    if (ATTACK.test(text) && !ATTACK.test(parentText || "")) return "attacks";
    if (QUALIFY.test(text)) return "qualifies";
    if (QUESTION.test(text)) return "asks";
    if (SOURCE.test(text) && SOURCE.test(parentText || "")) return "answers_source_question";
    return "reply_to";
  }

  function buildGraph(tree, flat, maxComments) {
    const story = tree;
    nodes = []; edges = []; byId = new Map(); hnIndex = {};
    thread = {
      id: "thread", kind: "thread", hn_id: String(story.id),
      label: story.title || ("HN item " + story.id),
      author: story.author || "", summary: plainText(story.text) || (story.url || ""),
      stance: "source_context", evidence: "reported_context",
      url: "https://news.ycombinator.com/item?id=" + story.id,
      points: story.points, num_comments: flat.length - 1, topics: "all",
    };
    nodes.push(thread); byId.set(thread.id, thread);
    hnIndex[String(story.id)] = story;

    const comments = flat.filter(f => f.item.type === "comment" && f.item.text && !f.item.deleted && !f.item.dead);
    comments.sort((a, b) => ((b.item.points || 0) - (a.item.points || 0)) || (a.depth - b.depth));
    const kept = comments.slice(0, maxComments);
    const keptIds = new Set(kept.map(k => String(k.item.id)));
    const parentOf = new Map(flat.map(f => [String(f.item.id), f.parentId]));

    const topicSet = new Map();
    for (const { item, depth } of kept) {
      const id = "c_" + item.id;
      const text = plainText(item.text);
      const stance = classify(text);
      const topics = topicsOf(text);
      const n = {
        id, kind: "comment", hn_id: String(item.id),
        label: item.author || id, author: item.author || "[deleted]",
        summary: text.slice(0, 280), stance,
        evidence: "commenter_claim_not_independently_verified",
        url: "https://news.ycombinator.com/item?id=" + item.id,
        topics: topics.join(";"), depth, points: item.points || 0, text,
      };
      nodes.push(n); byId.set(id, n);
      hnIndex[String(item.id)] = item;
      for (const tp of topics) {
        if (!topicSet.has(tp)) {
          const t = { id: "t_" + tp, kind: "topic", label: tp.replace(/_/g, " "), topics: "", summary: "heuristic keyword cluster", stance: "topic", evidence: "analytical_category", url: "" };
          topicSet.set(tp, t); nodes.push(t); byId.set(t.id, t);
        }
        edges.push({ source: id, target: "t_" + tp, relationship: "about", basis: "heuristic_keyword" });
      }
      // reply edge to nearest kept ancestor
      let p = parentOf.get(String(item.id)), replyTarget = null;
      while (p != null) {
        if (keptIds.has(String(p))) { replyTarget = "c_" + p; break; }
        p = parentOf.get(String(p));
      }
      if (replyTarget) {
        const parent = byId.get(replyTarget);
        edges.push({ source: id, target: replyTarget, relationship: relOf(parent.text, text), basis: "analyst_inferred" });
        edges.push({ source: id, target: replyTarget, relationship: "reply_to", basis: "hn_reply_tree" });
      } else {
        edges.push({ source: id, target: "thread", relationship: "in_thread", basis: "source_membership" });
      }
    }
    topicNodes = nodes.filter(n => n.kind === "topic");
    commentNodes = nodes.filter(n => n.kind === "comment");
    return { kept: kept.length, total: comments.length, dropped: comments.length - kept.length };
  }

  // ---------------- colors ----------------
  const kindColor = { thread: "#58a6ff", topic: "#3fb950", comment: "#d29922" };
  function edgeFamily(rel) {
    if (rel === "about" || rel === "in_thread" || rel === "reply_to") return "struct";
    if (rel === "attacks") return "attack";
    if (rel === "qualifies" || rel === "asks" || rel === "answers_source_question") return "qualify";
    return "other";
  }
  const famColor = { struct: "#3a4149", attack: "#f85149", qualify: "#58a6ff", other: "#8b949e" };

  // ---------------- force layout ----------------
  const W = () => svg.clientWidth, H = () => svg.clientHeight;
  const cx = () => W() / 2, cy = () => H() / 2;
  let raf = null, alpha = 1, lastMove = 0;
  const ALPHA_MIN = 0.001, ALPHA_DECAY = 0.022;
  function reheat(a) { alpha = Math.max(alpha, a || 0.3); if (!raf) raf = requestAnimationFrame(loop); }
  function seed() {
    nodes.forEach(n => { n.x = cx() + (Math.random() - 0.5) * W() * 0.7; n.y = cy() + (Math.random() - 0.5) * H() * 0.7; n.vx = 0; n.vy = 0; });
    if (thread) { thread.x = cx(); thread.y = cy(); }
    alpha = 1;
  }
  function tick() {
    alpha = Math.max(0, alpha - ALPHA_DECAY); // cool down; forces scale with alpha
    const a = alpha;
    for (const e of edges) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) continue;
      const dx = t.x - s.x, dy = t.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      let want = 95;
      if (e.relationship === "about") want = 165;
      else if (e.relationship === "in_thread") want = 135;
      else if (e.relationship === "reply_to") want = 90;
      else if (edgeFamily(e.relationship) !== "struct") want = 105;
      const f = (d - want) * 0.045 / d * a;
      s.vx += dx * f; s.vy += dy * f;
      t.vx -= dx * f; t.vy -= dy * f;
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const p = nodes[i], q = nodes[j];
        let dx = q.x - p.x, dy = q.y - p.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const f = 2600 / d2 * a, d = Math.sqrt(d2);
        p.vx -= dx / d * f; p.vy -= dy / d * f;
        q.vx += dx / d * f; q.vy += dy / d * f;
      }
    }
    topicNodes.forEach((n, i) => {
      const ang = (i / Math.max(1, topicNodes.length)) * Math.PI * 2;
      n.vx += (cx() + Math.cos(ang) * Math.min(W(), H()) * 0.40 - n.x) * 0.006 * a;
      n.vy += (cy() + Math.sin(ang) * Math.min(W(), H()) * 0.40 - n.y) * 0.006 * a;
    });
    for (const n of nodes) {
      if (n === thread) { n.vx += (cx() - n.x) * 0.03 * a; n.vy += (cy() - n.y) * 0.03 * a; }
      else {
        n.vx += (cx() - n.x) * 0.012 * a; n.vy += (cy() - n.y) * 0.012 * a;
        n.vx *= 0.82; n.vy *= 0.82;
      }
      n.x = Math.max(20, Math.min(W() - 20, n.x + n.vx));
      n.y = Math.max(20, Math.min(H() - 20, n.y + n.vy));
    }
  }
  function draw() {
    for (const { e, el } of edgeEls) {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) { el.setAttribute("visibility", "hidden"); continue; }
      el.setAttribute("x1", s.x); el.setAttribute("y1", s.y);
      el.setAttribute("x2", t.x); el.setAttribute("y2", t.y);
    }
    for (const { n, g } of nodeEls) g.setAttribute("transform", "translate(" + n.x + "," + n.y + ")");
  }
  function loop() {
    tick(); draw();
    // stop the loop once cooled; reheat() restarts it on interaction
    if (alpha <= ALPHA_MIN && performance.now() - lastMove > 800) { raf = null; return; }
    raf = requestAnimationFrame(loop);
  }

  // ---------------- render ----------------
  function render() {
    svg.innerHTML = "";
    edgeEls = edges.map(e => {
      const el = document.createElementNS(NS, "line");
      el.setAttribute("class", "edge" + (e.relationship === "reply_to" || e.relationship === "in_thread" ? " in_thread" : ""));
      el.setAttribute("stroke", famColor[edgeFamily(e.relationship)]);
      el.setAttribute("title", e.relationship + " (" + (e.basis || "") + ")");
      svg.appendChild(el);
      return { e, el };
    });
    const degree = new Map(nodes.map(n => [n.id, 0]));
    for (const e of edges) { degree.set(e.source, (degree.get(e.source) || 0) + 1); degree.set(e.target, (degree.get(e.target) || 0) + 1); }
    nodeEls = nodes.map(n => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "node");
      const deg = degree.get(n.id) || 0;
      const r = n.kind === "topic" ? 9 + Math.min(deg, 10) : n.kind === "thread" ? 15 : 4.5 + Math.min(deg, 12) * 0.6;
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", r); c.setAttribute("fill", kindColor[n.kind] || "#888");
      c.setAttribute("stroke", "#0d1117"); c.setAttribute("stroke-width", "1.5");
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", r + 4); t.setAttribute("y", 3);
      t.textContent = n.kind === "comment" ? (n.author || n.id) : n.label.slice(0, 38);
      g.appendChild(c); g.appendChild(t);
      g.addEventListener("click", ev => { ev.stopPropagation(); select(n); });
      svg.appendChild(g);
      return { n, g, r };
    });
    seed();
    alpha = 1;
    if (!raf) raf = requestAnimationFrame(loop);
    renderTopicbar();
    renderStanceSelect();
    applyFilter();
  }

  // ---------------- pan & zoom ----------------
  let view = { x: 0, y: 0, k: 1 }, drag = null, moved = false;
  function applyView() { svg.setAttribute("viewBox", view.x + " " + view.y + " " + (W() / view.k) + " " + (H() / view.k)); }
  svg.addEventListener("pointerdown", ev => { drag = { x: ev.clientX, y: ev.clientY }; moved = false; lastMove = performance.now(); reheat(0.25); svg.setPointerCapture(ev.pointerId); });
  svg.addEventListener("pointermove", ev => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) { moved = true; lastMove = performance.now(); reheat(0.12); }
    view.x -= dx / view.k; view.y -= dy / view.k;
    drag = { x: ev.clientX, y: ev.clientY };
    applyView();
  });
  svg.addEventListener("pointerup", () => { drag = null; });
  svg.addEventListener("click", () => { if (!moved) select(null); });
  svg.addEventListener("wheel", ev => {
    ev.preventDefault();
    lastMove = performance.now(); reheat(0.15);
    const f = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    view.k = Math.max(0.3, Math.min(5, view.k * f));
    applyView();
  }, { passive: false });
  applyView();

  // ---------------- selection ----------------
  function select(n) {
    selected = n;
    for (const { n: nn, g } of nodeEls) g.classList.toggle("selected", nn === n);
    if (!n) { $("detail").classList.add("hidden"); clearFilterDims(); return; }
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

  // ---------------- filters ----------------
  function renderTopicbar() {
    const bar = $("topicbar"); bar.innerHTML = ""; activeTopics.clear();
    topicNodes.forEach(t => {
      const chip = document.createElement("span");
      chip.className = "chip"; chip.textContent = t.label; chip.title = t.id;
      chip.addEventListener("click", () => {
        if (activeTopics.has(t.id)) { activeTopics.delete(t.id); chip.classList.remove("on"); }
        else { activeTopics.add(t.id); chip.classList.add("on"); }
        applyFilter();
      });
      bar.appendChild(chip);
    });
  }
  function renderStanceSelect() {
    const sel = $("stance"); sel.innerHTML = '<option value="">all stances</option>';
    [...new Set(commentNodes.map(n => n.stance).filter(Boolean))].sort().forEach(s => {
      const o = document.createElement("option"); o.value = s; o.textContent = s; sel.appendChild(o);
    });
  }
  function filterKeep() {
    const q = $("search").value.trim().toLowerCase();
    const st = $("stance").value;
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
        const hay = (n.label + " " + n.author + " " + n.stance + " " + n.evidence + " " + n.summary + " " + n.topics).toLowerCase();
        if (!hay.includes(q)) continue;
      }
      keep.add(n.id);
    }
    if (keep.size === 0) nodes.forEach(n => keep.add(n.id));
    return keep;
  }
  function applyFilter() {
    const keep = filterKeep();
    if (!selected) {
      for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
      for (const { e, el } of edgeEls) el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target)));
    }
  }
  function clearFilterDims() {
    const keep = filterKeep();
    for (const { n, g } of nodeEls) g.classList.toggle("dimmed", !keep.has(n.id));
    for (const { e, el } of edgeEls) { el.classList.toggle("dimmed", !(keep.has(e.source) && keep.has(e.target))); el.classList.remove("hl"); }
  }
  $("search").addEventListener("input", applyFilter);
  $("stance").addEventListener("change", applyFilter);
  $("labels").addEventListener("change", () => svg.classList.toggle("nolabels", !$("labels").checked));
  $("labels").checked = true;

  // ---------------- detail panel ----------------
  $("close").addEventListener("click", () => select(null));
  function showDetail(n) {
    $("d-label").textContent = n.kind === "comment" ? (n.author || n.id) : n.label;
    $("d-meta").textContent =
      n.kind + (n.author && n.kind !== "comment" ? " · " + n.author : "") +
      (n.stance && n.stance !== "topic" ? " · stance: " + n.stance : "") +
      (n.evidence ? " · " + n.evidence : "") +
      (n.points != null && n.kind === "comment" ? " · " + n.points + " pts" : "") +
      (n.num_comments != null ? " · " + n.num_comments + " comments in thread" : "");
    const box = $("d-comment");
    if (n.hn_id && hnIndex[n.hn_id] && hnIndex[n.hn_id].text) {
      const c = hnIndex[n.hn_id];
      $("d-chead").innerHTML = "";
      const a = document.createElement("a");
      a.href = n.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "HN item " + n.hn_id;
      $("d-chead").append(a, " · " + (c.author || "") + " · " + (c.created_at || "").slice(0, 10) + (c.points != null ? " · " + c.points + " pts" : ""));
      $("d-ctext").innerHTML = c.text; // HN-safe HTML subset
      $("d-cnote").textContent = "original text fetched live from hn.algolia.com";
      box.classList.remove("hidden");
    } else if (n.hn_id) {
      box.classList.remove("hidden");
      $("d-chead").textContent = "HN item " + n.hn_id;
      $("d-ctext").textContent = "";
      $("d-cnote").textContent = "no text available (deleted/dead, or the story post)";
    } else box.classList.add("hidden");
    $("d-summary").textContent = n.summary || "";
    const topicLabels = (n.topics || "").split(";").filter(Boolean).map(tp => { const t = byId.get("t_" + tp); return t ? t.label : tp; });
    $("d-topics").textContent = topicLabels.length && n.kind !== "thread" ? "topics: " + topicLabels.join(" · ") : "";
    const out = edges.filter(e => e.source === n.id && e.relationship !== "in_thread" && e.relationship !== "reply_to").map(e => e.relationship + " → " + (byId.get(e.target)?.label || e.target));
    const inc = edges.filter(e => e.target === n.id && e.relationship !== "about" && e.relationship !== "in_thread" && e.relationship !== "reply_to").map(e => (byId.get(e.source)?.author || e.source) + " → " + e.relationship);
    $("d-edges").textContent = (inc.concat(out)).join("\n") || "no analytical edges";
    const a = $("d-url");
    if (n.url) { a.href = n.url; a.textContent = n.url; a.style.display = ""; } else a.style.display = "none";
    $("detail").classList.remove("hidden");
  }

  // ---------------- load flow ----------------
  function setStatus(msg, isErr) {
    const el = $("status");
    el.textContent = msg;
    el.classList.toggle("err", !!isErr);
    el.classList.toggle("hidden", !msg);
  }
  function showPicker(hits) {
    const p = $("picker");
    p.innerHTML = "";
    if (!hits.length) p.innerHTML = '<p class="meta">no stories matched</p>';
    hits.forEach(h => {
      const b = document.createElement("button");
      b.className = "pick";
      const t = document.createElement("strong"); t.textContent = h.title;
      const m = document.createElement("span"); m.className = "meta";
      m.textContent = " #" + h.id + " · " + h.author + " · " + (h.points || 0) + " pts · " + (h.num_comments || 0) + " comments · " + (h.created_at || "").slice(0, 10);
      b.append(t, m);
      b.addEventListener("click", () => { p.classList.add("hidden"); loadThread(h.id); });
      p.appendChild(b);
    });
    p.classList.remove("hidden");
  }

  async function loadThread(id) {
    setStatus("fetching thread " + id + " from hn.algolia.com…");
    $("picker").classList.add("hidden");
    try {
      const { tree, flat } = await fetchThread(id);
      const maxC = parseInt($("maxc").value, 10) || 120;
      const stats = buildGraph(tree, flat, maxC);
      render();
      view = { x: 0, y: 0, k: 1 }; applyView();
      const rels = new Set(edges.map(e => e.relationship));
      $("stats").textContent =
        (thread.label || "") + " — #" + id + " · " +
        nodes.length + " nodes (" + commentNodes.length + " comments kept of " + stats.total + " live, " + topicNodes.length + " topics, 1 thread) · " +
        edges.length + " edges · " + rels.size + " relation types" +
        (stats.dropped ? " · " + stats.dropped + " lower-ranked comments dropped (raise max)" : "");
      setStatus("");
      document.title = "arggraph — " + (thread.label || id);
    } catch (e) {
      setStatus("error: " + e.message, true);
    }
  }

  $("go").addEventListener("click", async () => {
    const input = parseInput($("thread").value);
    if (!input) { setStatus("enter an HN item URL, numeric ID, or title keywords", true); return; }
    if (input.kind === "badurl") { setStatus("not an HN item URL — paste news.ycombinator.com/item?id=…, a bare ID, or keywords", true); return; }
    if (input.kind === "id") { loadThread(input.id); return; }
    setStatus("searching stories for “" + input.query + "”…");
    try {
      const hits = await searchStories(input.query);
      setStatus("");
      showPicker(hits);
    } catch (e) { setStatus("search failed: " + e.message, true); }
  });
  $("thread").addEventListener("keydown", ev => { if (ev.key === "Enter") $("go").click(); });
  $("maxc").addEventListener("change", () => { const id = thread && thread.hn_id; if (id) loadThread(id); });

  // ---------------- legend ----------------
  [["thread", "#58a6ff"], ["comment", "#d29922"], ["topic", "#3fb950"],
   ["attacks", "#f85149"], ["qualifies / asks", "#58a6ff"],
   ["about / reply_to", "#3a4149"]].forEach(([label, c]) => {
    const s = document.createElement("span");
    s.style.setProperty("--c", c); s.textContent = label;
    $("legend").appendChild(s);
  });

  // default: load the MSNightmare thread
  loadThread("50856761");
})();
