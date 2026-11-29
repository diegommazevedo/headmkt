const state = {
  data: null,
  selectedStage: "all",
  search: "",
};

const els = {
  connectionBadge: document.getElementById("connectionBadge"),
  btnConnect: document.getElementById("btnConnect"),
  btnDisconnect: document.getElementById("btnDisconnect"),
  kpiGrid: document.getElementById("kpiGrid"),
  pipeline: document.getElementById("pipeline"),
  kanbanBoard: document.getElementById("kanbanBoard"),
  btnAutoKanban: document.getElementById("btnAutoKanban"),
  stageTools: document.getElementById("stageTools"),
  stageToolsHint: document.getElementById("stageToolsHint"),
  humanPending: document.getElementById("humanPending"),
  opsAlerts: document.getElementById("opsAlerts"),
  decisions: document.getElementById("decisions"),
  contentRows: document.getElementById("contentRows"),
  stageFilter: document.getElementById("stageFilter"),
  searchInput: document.getElementById("searchInput"),
  dialog: document.getElementById("contentDialog"),
  dialogTitle: document.getElementById("dialogTitle"),
  dialogMsg: document.getElementById("dialogMsg"),
  dlgId: document.getElementById("dlgId"),
  dlgStage: document.getElementById("dlgStage"),
  dlgAffiliate: document.getElementById("dlgAffiliate"),
  dlgVideo: document.getElementById("dlgVideo"),
  dlgTitle: document.getElementById("dlgTitle"),
  dlgQa: document.getElementById("dlgQa"),
  dlgAigc: document.getElementById("dlgAigc"),
  dlgPrivacy: document.getElementById("dlgPrivacy"),
  dlgNotes: document.getElementById("dlgNotes"),
  dlgTools: document.getElementById("dlgTools"),
  btnSaveContent: document.getElementById("btnSaveContent"),
  btnPublish: document.getElementById("btnPublish"),
};

function toolMap() {
  const map = {};
  for (const t of state.data.tools) map[t.id] = t;
  return map;
}

function toolsForStage(stageId) {
  const map = toolMap();
  const stage = state.data.pipeline.find((s) => s.id === stageId);
  if (!stage) return [];
  return (stage.toolIds || []).map((id) => map[id]).filter(Boolean);
}

function renderConnection() {
  const c = state.data.connection;
  const connected = c.status === "connected";
  els.connectionBadge.textContent = connected
    ? `${c.demo ? "DEMO · " : ""}@${c.username || c.openId}`
    : "Desconectado";
  els.connectionBadge.className = `badge ${connected ? "ok" : "bad"}`;
  els.btnDisconnect.hidden = !connected;
  els.btnConnect.textContent = connected ? "Reconectar OAuth" : "Conectar TikTok (OAuth)";
}

function renderKpis() {
  const s = state.data.summary;
  const items = [
    ["Conteúdos", s.total],
    ["Com afiliado", s.withAffiliate],
    ["QA ok", s.qaReady],
    ["Publicados", s.published],
  ];
  els.kpiGrid.innerHTML = items
    .map(([label, value]) => `<div class="kpi"><strong>${value}</strong><span>${label}</span></div>`)
    .join("");
}

function renderPipeline() {
  const counts = state.data.summary.byStage || {};
  els.pipeline.innerHTML = state.data.pipeline
    .map((stage) => {
      const active = state.selectedStage === stage.id ? "active" : "";
      return `
        <button class="stage ${active}" data-stage="${stage.id}" type="button">
          <span class="count">${counts[stage.id] || 0} itens</span>
          <span class="name">${stage.name}</span>
          <span class="owner">${stage.owner}</span>
        </button>`;
    })
    .join("");

  els.stageFilter.innerHTML =
    `<option value="all">Todos os estágios</option>` +
    state.data.pipeline.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
  els.stageFilter.value = state.selectedStage;

  els.dlgStage.innerHTML = state.data.pipeline
    .map((s) => `<option value="${s.id}">${s.name}</option>`)
    .join("");
}

function renderKanban() {
  const lanes = state.data.kanban?.lanes || [];
  const buckets = {};
  for (const lane of lanes) buckets[lane.id] = [];
  for (const c of state.data.contents) {
    if (c.human_pending?.length) {
      buckets.pendencia_humana = buckets.pendencia_humana || [];
      buckets.pendencia_humana.push(c);
    } else {
      const lane = c.kanban_lane || "backlog_semanal";
      buckets[lane] = buckets[lane] || [];
      buckets[lane].push(c);
    }
  }

  els.kanbanBoard.innerHTML = lanes
    .map((lane) => {
      const cards = buckets[lane.id] || [];
      return `
        <section class="lane">
          <div class="lane-head">
            <strong>${lane.name}</strong>
            <span class="pill">${cards.length}</span>
          </div>
          <ul class="lane-list">
            ${
              cards.length
                ? cards
                    .slice(0, 20)
                    .map((c) => {
                      const pendTag = c.human_pending?.length ? `<span class="dot">pendencia humana</span>` : "";
                      const qaTag = c.qa_passed ? `<span class="dot">qa ok</span>` : "";
                      const affTag = c.affiliate_url ? `<span class="dot">afiliado</span>` : "";
                      const slaTag = c.sla ? `<span class="dot ${c.sla.status}">sla ${c.sla.status} (${c.sla.age_days}/${c.sla.limit_days}d)</span>` : "";
                      return `
                        <li class="card-mini" data-open="${c.id_conteudo}">
                          <span class="id">${c.id_conteudo}</span>
                          <span class="title">${c.objetivo}</span>
                          <div class="meta">${qaTag}${affTag}${pendTag}${slaTag}</div>
                        </li>
                      `;
                    })
                    .join("")
                : `<li class="card-mini"><span class="title">Sem cards</span></li>`
            }
          </ul>
        </section>
      `;
    })
    .join("");
}

function renderStageTools(stageId) {
  const stage = state.data.pipeline.find((s) => s.id === stageId);
  const tools = stageId && stageId !== "all" ? toolsForStage(stageId) : state.data.tools.slice(0, 6);

  els.stageToolsHint.textContent = stage
    ? `${stage.name}: ${stage.description}`
    : "Visão geral das principais ferramentas do fluxo.";

  if (!tools.length) {
    els.stageTools.innerHTML = `<div class="tool"><div><h4>Sem ferramenta externa</h4><p>Esta etapa é coberta pela IA/API do painel.</p></div></div>`;
    return;
  }

  els.stageTools.innerHTML = tools
    .map(
      (t) => `
      <article class="tool">
        <div>
          <h4>${t.name}</h4>
          <p>${t.role}. ${t.notes}</p>
          <div class="meta">${t.cost}</div>
        </div>
        <a class="btn small primary" href="${t.url}" target="_blank" rel="noopener noreferrer">Abrir</a>
      </article>`
    )
    .join("");
}

function renderPending() {
  els.humanPending.innerHTML = state.data.humanPending.map((x) => `<li>${x}</li>`).join("");
  els.opsAlerts.innerHTML = (state.data.alerts || [])
    .slice(0, 20)
    .map((a) => `<li class="${a.level}"><strong>${a.content_id}</strong> — ${a.message}</li>`)
    .join("") || `<li class="info">Sem alertas no momento.</li>`;
  els.decisions.innerHTML = (state.data.decisions || [])
    .slice(0, 8)
    .map((d) => `<li>${d.at?.slice(0, 19).replace("T", " ")} · ${d.message}</li>`)
    .join("") || `<li>Sem decisões ainda.</li>`;
}

function filteredContents() {
  const q = state.search.trim().toLowerCase();
  return state.data.contents.filter((c) => {
    const stageOk = state.selectedStage === "all" || c.stage === state.selectedStage;
    if (!stageOk) return false;
    if (!q) return true;
    return [c.id_conteudo, c.objetivo, c.formato, c.angulo, c.cta, c.gancho_3s]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

function renderTable() {
  const rows = filteredContents();
  els.contentRows.innerHTML = rows
    .map((c) => {
      const stageName = state.data.pipeline.find((s) => s.id === c.stage)?.name || c.stage;
      return `
        <tr>
          <td class="mono" data-label="ID">${c.id_conteudo}</td>
          <td data-label="Objetivo">
            <strong>${c.objetivo}</strong><br />
            <span style="color:var(--muted)">${c.angulo}</span>
          </td>
          <td data-label="Formato">${c.formato}<br /><span class="mono">${c.duracao_seg}s</span></td>
          <td data-label="Estágio"><span class="pill">${stageName}</span>${c.sla ? `<br /><span class="mono">SLA ${c.sla.status}: ${c.sla.age_days}/${c.sla.limit_days}d</span>` : ""}</td>
          <td data-label="Afiliado">${c.affiliate_url ? `<a href="${c.affiliate_url}" target="_blank" rel="noopener">link</a>` : "—"}</td>
          <td class="actions" data-label="Ações">
            <button class="btn small" data-open="${c.id_conteudo}" type="button">Operar</button>
            ${toolsForStage(c.stage)
              .slice(0, 2)
              .map((t) => `<a class="btn small ghost" href="${t.url}" target="_blank" rel="noopener">${t.name}</a>`)
              .join("")}
          </td>
        </tr>`;
    })
    .join("");
}

async function runKanbanAutomation() {
  const res = await fetch("/api/kanban/auto", { method: "POST" });
  const json = await res.json();
  if (!res.ok) {
    alert(json.error || "Falha na automacao do kanban");
    return;
  }
  await loadDashboard();
}

function openContent(id) {
  const c = state.data.contents.find((x) => x.id_conteudo === id);
  if (!c) return;
  els.dlgId.value = c.id_conteudo;
  els.dialogTitle.textContent = `${c.id_conteudo} · ${c.objetivo}`;
  els.dlgStage.value = c.stage;
  els.dlgAffiliate.value = c.affiliate_url || "";
  els.dlgVideo.value = c.video_url || "";
  els.dlgTitle.value = `${c.gancho_3s || ""}\n\n${c.cta || ""}`.trim();
  els.dlgQa.checked = Boolean(c.qa_passed);
  els.dlgNotes.value = c.notes || "";
  els.dialogMsg.textContent = "";

  const tools = toolsForStage(c.stage);
  els.dlgTools.innerHTML =
    `<strong style="color:var(--text)">Ferramentas desta etapa</strong>` +
    (tools.length
      ? tools
          .map(
            (t) =>
              `<a class="btn small" href="${t.url}" target="_blank" rel="noopener">${t.name} — ${t.role}</a>`
          )
          .join("")
      : `<p style="color:var(--muted);margin:0">Nenhuma ferramenta externa necessária neste estágio.</p>`);

  els.dialog.showModal();
}

async function saveContent() {
  const id = els.dlgId.value;
  const payload = {
    stage: els.dlgStage.value,
    affiliate_url: els.dlgAffiliate.value.trim(),
    video_url: els.dlgVideo.value.trim(),
    qa_passed: els.dlgQa.checked,
    notes: els.dlgNotes.value.trim(),
  };
  const res = await fetch(`/api/contents/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) {
    els.dialogMsg.textContent = json.error || "Falha ao salvar";
    return;
  }
  els.dialogMsg.textContent = "Salvo no painel.";
  await loadDashboard();
}

async function publishContent() {
  const id = els.dlgId.value;
  await saveContent();
  const res = await fetch("/api/tiktok/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contentId: id,
      title: els.dlgTitle.value.trim(),
      videoUrl: els.dlgVideo.value.trim(),
      privacyLevel: els.dlgPrivacy.value,
      brandContentToggle: Boolean(els.dlgAffiliate.value.trim()),
      isAigc: els.dlgAigc.checked,
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    els.dialogMsg.textContent = json.error || "Falha na publicação";
    return;
  }
  els.dialogMsg.textContent = json.result?.message || `Publicação OK (${json.result?.publish_id || "ok"})`;
  await loadDashboard();
}

function bindEvents() {
  els.pipeline.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-stage]");
    if (!btn) return;
    state.selectedStage = btn.dataset.stage;
    renderPipeline();
    renderStageTools(state.selectedStage);
    renderTable();
  });

  els.stageFilter.addEventListener("change", () => {
    state.selectedStage = els.stageFilter.value;
    renderPipeline();
    renderStageTools(state.selectedStage);
    renderTable();
  });

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    renderTable();
  });

  els.contentRows.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-open]");
    if (!btn) return;
    openContent(btn.dataset.open);
  });

  els.kanbanBoard.addEventListener("click", (e) => {
    const card = e.target.closest("[data-open]");
    if (!card) return;
    openContent(card.dataset.open);
  });

  els.btnAutoKanban.addEventListener("click", () => {
    runKanbanAutomation().catch((err) => alert(err.message));
  });

  els.btnSaveContent.addEventListener("click", () => {
    saveContent().catch((err) => {
      els.dialogMsg.textContent = err.message;
    });
  });

  els.btnPublish.addEventListener("click", () => {
    publishContent().catch((err) => {
      els.dialogMsg.textContent = err.message;
    });
  });

  els.btnDisconnect.addEventListener("click", async () => {
    await fetch("/api/tiktok/disconnect", { method: "POST" });
    await loadDashboard();
  });

  els.dlgStage.addEventListener("change", () => {
    const tools = toolsForStage(els.dlgStage.value);
    els.dlgTools.innerHTML =
      `<strong style="color:var(--text)">Ferramentas desta etapa</strong>` +
      (tools.length
        ? tools
            .map(
              (t) =>
                `<a class="btn small" href="${t.url}" target="_blank" rel="noopener">${t.name} — ${t.role}</a>`
            )
            .join("")
        : `<p style="color:var(--muted);margin:0">Nenhuma ferramenta externa necessária neste estágio.</p>`);
  });
}

async function loadDashboard() {
  const res = await fetch("/api/dashboard");
  state.data = await res.json();
  renderConnection();
  renderKpis();
  renderPipeline();
  renderKanban();
  renderStageTools(state.selectedStage);
  renderPending();
  renderTable();
}

function showQueryFeedback() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("connected")) {
    history.replaceState({}, "", "/");
  }
  if (params.get("error")) {
    alert(`Erro OAuth: ${params.get("error")}`);
    history.replaceState({}, "", "/");
  }
}

bindEvents();
showQueryFeedback();
loadDashboard().catch((err) => {
  document.body.innerHTML = `<pre style="color:#fff;padding:2rem">Falha ao carregar painel: ${err.message}</pre>`;
});
