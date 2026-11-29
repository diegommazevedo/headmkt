require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./lib/csv");
const { readStore, updateStore, pushDecision } = require("./lib/store");
const tiktok = require("./lib/tiktok");

const app = express();
const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;
const OPS_ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");

const oauthStates = new Map();

app.use(express.json({ limit: "2mb" }));
app.use(express.static(PUBLIC_DIR));

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
}

function loadCalendar() {
  const primaryCsvPath = path.join(OPS_ROOT, "02_calendario_editorial_30_dias.csv");
  const fallbackCsvPath = path.join(ROOT, "data", "02_calendario_editorial_30_dias.csv");
  const csvPath = fs.existsSync(primaryCsvPath) ? primaryCsvPath : fallbackCsvPath;
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const store = readStore();
  return rows.map((row) => {
    const override = store.contents[row.id_conteudo] || {};
    return {
      ...row,
      stage: override.stage || inferStage(row.status),
      kanban_lane: override.kanban_lane || "",
      first_seen_at: override.first_seen_at || null,
      affiliate_url: override.affiliate_url || "",
      video_url: override.video_url || "",
      qa_passed: Boolean(override.qa_passed),
      publish_id: override.publish_id || "",
      last_update: override.last_update || null,
      notes: override.notes || "",
    };
  });
}

function inferStage(status) {
  const map = {
    Planejado: "calendario",
    Produzido: "edicao",
    Aprovado: "qa",
    Publicado: "metricas",
  };
  return map[status] || "pesquisa";
}

app.get("/api/health", (_req, res) => {
  const cfg = tiktok.requiredConfig(process.env);
  res.json({
    ok: true,
    service: "headmkt-painel-tiktok",
    demoMode: cfg.demoMode || !cfg.clientKey,
    port: PORT,
  });
});

app.get("/api/dashboard", (_req, res) => {
  try {
    const store = readStore();
    const weekKey = isoWeekKey();
    const calendarRaw = loadCalendar();
    const unpublished = calendarRaw.filter((c) => c.status !== "Publicado" && c.stage !== "metricas");
    const dailySet = new Set(
      unpublished
        .sort((a, b) => String(a.id_conteudo).localeCompare(String(b.id_conteudo)))
        .slice(0, 7)
        .map((c) => c.id_conteudo)
    );
    const policy = getSlaPolicy();
    const now = new Date();
    const calendar = calendarRaw.map((c) => {
      const lane = c.kanban_lane || laneForContent(c, dailySet);
      const merged = {
        ...c,
        kanban_lane: lane,
        human_pending: buildHumanPendingByContent({ ...c, kanban_lane: lane }),
      };
      return {
        ...merged,
        sla: buildSlaForContent(merged, now, policy),
      };
    });
    const alerts = buildOperationalAlerts(calendar);
    const slaSummary = {
      green: calendar.filter((c) => c.sla.status === "green").length,
      yellow: calendar.filter((c) => c.sla.status === "yellow").length,
      red: calendar.filter((c) => c.sla.status === "red").length,
    };
    const tools = loadJson("data/tools.json").tools;
    const pipeline = loadJson("data/pipeline.json").stages;
    const kanbanLanes = [
      { id: "backlog_semanal", name: "Product Backlog (Semanal)" },
      { id: "cards_posts_semanais", name: "Cards Posts Semanais" },
      { id: "cards_posts_diarios", name: "Cards Posts Diarios" },
      { id: "em_producao", name: "Em Producao" },
      { id: "em_revisao", name: "Em Revisao/QA" },
      { id: "agendado", name: "Agendado/Publicacao" },
      { id: "publicado", name: "Publicado/Metricas" },
      { id: "pendencia_humana", name: "Pendencia Humana" },
    ];
    const byStage = pipeline.reduce((acc, s) => {
      acc[s.id] = calendar.filter((c) => c.stage === s.id).length;
      return acc;
    }, {});
    const byLane = kanbanLanes.reduce((acc, lane) => {
      if (lane.id === "pendencia_humana") {
        acc[lane.id] = calendar.filter((c) => c.human_pending.length > 0).length;
      } else {
        acc[lane.id] = calendar.filter((c) => c.kanban_lane === lane.id).length;
      }
      return acc;
    }, {});

    res.json({
      connection: {
        ...store.connection,
        hasCredentials: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
        demoMode: String(process.env.TIKTOK_DEMO_MODE || "true").toLowerCase() !== "false",
      },
      summary: {
        total: calendar.length,
        byStage,
        byLane,
        sla: slaSummary,
        qaReady: calendar.filter((c) => c.qa_passed).length,
        withAffiliate: calendar.filter((c) => c.affiliate_url).length,
        published: calendar.filter((c) => c.stage === "metricas" || c.status === "Publicado").length,
      },
      kanban: {
        weekKey,
        lanes: kanbanLanes,
        sla_policy: policy,
      },
      pipeline,
      tools,
      contents: calendar,
      alerts,
      decisions: store.decisions,
      humanPending: [
        !store.connection.openId ? "Conectar conta TikTok via OAuth" : null,
        "Validar links afiliados no TikTok Shop Affiliate Center",
        "Gerar/editar vídeos nas ferramentas externas quando o estágio exigir",
        "Confirmar publicação pública (app TikTok precisa de auditoria para Direct Post público)",
      ].filter(Boolean),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: `Falha ao montar dashboard: ${err.message}` });
  }
});

app.get("/api/tools", (_req, res) => {
  res.json(loadJson("data/tools.json"));
});

app.get("/api/pipeline", (_req, res) => {
  res.json(loadJson("data/pipeline.json"));
});

app.patch("/api/contents/:id", (req, res) => {
  const id = req.params.id;
  const allowed = ["stage", "affiliate_url", "video_url", "qa_passed", "notes", "status", "kanban_lane"];
  const patch = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }

  const store = updateStore((s) => {
    s.contents[id] = {
      ...(s.contents[id] || {}),
      ...patch,
      last_update: new Date().toISOString(),
    };
    return s;
  });

  pushDecision(`Conteúdo ${id} atualizado: ${Object.keys(patch).join(", ")}`);
  res.json({ ok: true, content: store.contents[id] });
});

function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function laneForContent(content, weeklyDailySet) {
  if (content.status === "Publicado" || content.stage === "metricas") return "publicado";
  if (content.stage === "publicacao" && content.video_url && content.qa_passed) return "agendado";
  if (content.stage === "qa" || content.qa_passed) return "em_revisao";
  if (["producao", "edicao", "criativo"].includes(content.stage) || content.video_url) return "em_producao";
  if (weeklyDailySet.has(content.id_conteudo)) return "cards_posts_diarios";
  if (content.stage === "calendario") return "cards_posts_semanais";
  return "backlog_semanal";
}

function buildHumanPendingByContent(content) {
  const pending = [];
  if (!content.affiliate_url && ["cards_posts_diarios", "em_producao", "agendado"].includes(content.kanban_lane)) {
    pending.push("Vincular link de afiliado oficial");
  }
  if (!content.video_url && ["em_producao", "em_revisao", "agendado"].includes(content.kanban_lane)) {
    pending.push("Gerar/subir URL pública do vídeo");
  }
  if (!content.qa_passed && ["em_revisao", "agendado"].includes(content.kanban_lane)) {
    pending.push("Concluir QA de conteúdo");
  }
  return pending;
}

function getSlaPolicy() {
  return {
    backlog_semanal: 7,
    cards_posts_semanais: 5,
    cards_posts_diarios: 2,
    em_producao: 2,
    em_revisao: 1,
    agendado: 1,
    publicado: 9999,
    pendencia_humana: 1,
  };
}

function daysBetween(fromIso, toDate = new Date()) {
  if (!fromIso) return 0;
  const from = new Date(fromIso);
  if (Number.isNaN(from.getTime())) return 0;
  return Math.max(0, Math.floor((toDate.getTime() - from.getTime()) / 86400000));
}

function buildSlaForContent(content, now, policy) {
  const lane = content.human_pending?.length ? "pendencia_humana" : content.kanban_lane;
  const limit = policy[lane] ?? 2;
  const age = daysBetween(content.first_seen_at || content.last_update, now);
  const ratio = limit > 0 ? age / limit : 0;
  let status = "green";
  if (ratio >= 1) status = "red";
  else if (ratio >= 0.7) status = "yellow";
  return {
    lane,
    limit_days: limit,
    age_days: age,
    remaining_days: Math.max(0, limit - age),
    status,
  };
}

function buildOperationalAlerts(contents) {
  const alerts = [];
  for (const c of contents) {
    if (c.sla.status === "red") {
      alerts.push({
        level: "critical",
        type: "sla_overdue",
        content_id: c.id_conteudo,
        message: `${c.id_conteudo} estourou SLA em ${c.sla.lane} (idade ${c.sla.age_days}d / limite ${c.sla.limit_days}d).`,
      });
    } else if (c.sla.status === "yellow") {
      alerts.push({
        level: "warning",
        type: "sla_risk",
        content_id: c.id_conteudo,
        message: `${c.id_conteudo} perto do limite de SLA em ${c.sla.lane} (${c.sla.age_days}/${c.sla.limit_days}d).`,
      });
    }
    if (c.human_pending.length > 0) {
      alerts.push({
        level: "info",
        type: "human_pending",
        content_id: c.id_conteudo,
        message: `${c.id_conteudo} requer ação humana: ${c.human_pending.join("; ")}.`,
      });
    }
  }
  const priority = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => priority[a.level] - priority[b.level]).slice(0, 50);
}

app.post("/api/kanban/auto", (_req, res) => {
  const calendar = loadCalendar();
  const weekKey = isoWeekKey();
  const unpublished = calendar.filter((c) => c.status !== "Publicado" && c.stage !== "metricas");
  const dailyBatch = unpublished
    .sort((a, b) => String(a.id_conteudo).localeCompare(String(b.id_conteudo)))
    .slice(0, 7)
    .map((c) => c.id_conteudo);
  const dailySet = new Set(dailyBatch);

  const changes = [];
  updateStore((s) => {
    for (const c of calendar) {
      const target = laneForContent(c, dailySet);
      const prev = s.contents[c.id_conteudo]?.kanban_lane;
      if (prev !== target) {
        s.contents[c.id_conteudo] = {
          ...(s.contents[c.id_conteudo] || {}),
          kanban_lane: target,
          first_seen_at: s.contents[c.id_conteudo]?.first_seen_at || new Date().toISOString(),
          last_update: new Date().toISOString(),
        };
        changes.push({ id: c.id_conteudo, from: prev || "(vazio)", to: target });
      } else if (!s.contents[c.id_conteudo]?.first_seen_at) {
        s.contents[c.id_conteudo] = {
          ...(s.contents[c.id_conteudo] || {}),
          first_seen_at: new Date().toISOString(),
        };
      }
    }
    return s;
  });

  pushDecision(`Kanban auto-organizado para ${weekKey} (${changes.length} cards atualizados).`);
  res.json({ ok: true, weekKey, changes });
});

app.post("/api/metrics/:id", (req, res) => {
  const id = req.params.id;
  const metrics = req.body || {};
  updateStore((s) => {
    s.metrics[id] = {
      ...metrics,
      updated_at: new Date().toISOString(),
    };
    s.contents[id] = {
      ...(s.contents[id] || {}),
      stage: "metricas",
      status: "Publicado",
      last_update: new Date().toISOString(),
    };
    return s;
  });
  pushDecision(`Métricas registradas para ${id}`);
  res.json({ ok: true });
});

app.get("/api/tiktok/status", async (_req, res) => {
  const store = readStore();
  const cfg = tiktok.requiredConfig(process.env);
  let creator = null;
  try {
    if (store.tokens.accessToken) {
      creator = await tiktok.queryCreatorInfo(store.tokens.accessToken, cfg.demoMode);
    }
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message, connection: store.connection });
  }
  res.json({
    ok: true,
    connection: store.connection,
    creator,
    demoMode: cfg.demoMode || !cfg.clientKey,
    authReady: Boolean(cfg.clientKey && cfg.clientSecret) || cfg.demoMode,
  });
});

app.get("/api/tiktok/connect", (req, res) => {
  const cfg = tiktok.requiredConfig(process.env);
  const state = tiktok.createState();
  oauthStates.set(state, Date.now());

  if (cfg.demoMode || !cfg.clientKey) {
    updateStore((s) => {
      s.connection = {
        status: "connected",
        openId: "demo_open_id",
        username: "conta_demo",
        connectedAt: new Date().toISOString(),
        scopes: cfg.scopes,
        demo: true,
      };
      s.tokens = {
        accessToken: `demo_access_${Date.now()}`,
        refreshToken: `demo_refresh_${Date.now()}`,
        expiresAt: Date.now() + 86400 * 1000,
      };
      return s;
    });
    pushDecision("Conta TikTok conectada em modo DEMO (sem credenciais reais).");
    return res.redirect("/?connected=demo");
  }

  const url = tiktok.buildAuthUrl(cfg, state);
  res.redirect(url);
});

app.get("/api/tiktok/callback", async (req, res) => {
  try {
    const { code, state, error, error_description: errorDescription } = req.query;
    if (error) throw new Error(errorDescription || error);
    if (!code || !state || !oauthStates.has(state)) {
      throw new Error("Estado OAuth inválido ou expirado. Tente conectar novamente.");
    }
    oauthStates.delete(state);

    const cfg = tiktok.requiredConfig(process.env);
    const token = await tiktok.exchangeCodeForToken(cfg, code);
    const creator = await tiktok.queryCreatorInfo(token.access_token, cfg.demoMode || token.demo);

    updateStore((s) => {
      s.connection = {
        status: "connected",
        openId: token.open_id || creator.creator_username,
        username: creator.creator_username || creator.creator_nickname,
        connectedAt: new Date().toISOString(),
        scopes: String(token.scope || cfg.scopes.join(",")).split(","),
        demo: Boolean(token.demo || cfg.demoMode),
      };
      s.tokens = {
        accessToken: token.access_token,
        refreshToken: token.refresh_token || null,
        expiresAt: Date.now() + Number(token.expires_in || 86400) * 1000,
      };
      return s;
    });

    pushDecision(`OAuth TikTok concluído para @${creator.creator_username || "conta"}.`);
    res.redirect("/?connected=1");
  } catch (err) {
    res.redirect(`/?error=${encodeURIComponent(err.message)}`);
  }
});

app.post("/api/tiktok/disconnect", (_req, res) => {
  updateStore((s) => {
    s.connection = {
      status: "disconnected",
      openId: null,
      username: null,
      connectedAt: null,
      scopes: [],
      demo: true,
    };
    s.tokens = { accessToken: null, refreshToken: null, expiresAt: null };
    return s;
  });
  pushDecision("Conta TikTok desconectada do painel.");
  res.json({ ok: true });
});

app.post("/api/tiktok/publish", async (req, res) => {
  try {
    const store = readStore();
    if (!store.tokens.accessToken) {
      return res.status(401).json({ ok: false, error: "Conecte a conta TikTok antes de publicar." });
    }

    const {
      contentId,
      title = "",
      videoUrl = "",
      privacyLevel = "SELF_ONLY",
      brandContentToggle = true,
      isAigc = false,
    } = req.body || {};

    if (!contentId) {
      return res.status(400).json({ ok: false, error: "contentId é obrigatório." });
    }
    if (!videoUrl) {
      return res.status(400).json({
        ok: false,
        error: "Informe video_url (URL pública do MP4) ou gere o vídeo na ferramenta externa antes.",
      });
    }

    const cfg = tiktok.requiredConfig(process.env);
    const creator = await tiktok.queryCreatorInfo(store.tokens.accessToken, cfg.demoMode || store.connection.demo);
    const allowed = creator.privacy_level_options || ["SELF_ONLY"];
    const privacy = allowed.includes(privacyLevel) ? privacyLevel : allowed[0];

    const result = await tiktok.initDirectPost(
      store.tokens.accessToken,
      {
        post_info: {
          title: String(title).slice(0, 2200),
          privacy_level: privacy,
          disable_duet: false,
          disable_stitch: false,
          disable_comment: false,
          brand_content_toggle: Boolean(brandContentToggle),
          brand_organic_toggle: false,
          is_aigc: Boolean(isAigc),
        },
        source_info: {
          source: "PULL_FROM_URL",
          video_url: videoUrl,
        },
      },
      cfg.demoMode || store.connection.demo
    );

    updateStore((s) => {
      s.contents[contentId] = {
        ...(s.contents[contentId] || {}),
        stage: privacy === "SELF_ONLY" ? "publicacao" : "metricas",
        status: privacy === "SELF_ONLY" ? "Aprovado" : "Publicado",
        video_url: videoUrl,
        publish_id: result.publish_id || "",
        last_update: new Date().toISOString(),
        notes: result.message || s.contents[contentId]?.notes || "",
      };
      return s;
    });

    pushDecision(`Publicação iniciada para ${contentId} (${result.publish_id || "sem id"}).`);
    res.json({ ok: true, result, privacy });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get("/api/diagnostics", (_req, res) => {
  const store = readStore();
  const calendar = loadCalendar();
  const hasCreds = Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET);
  const demoMode = String(process.env.TIKTOK_DEMO_MODE || "true").toLowerCase() !== "false";

  res.json({
    ok: true,
    generated_at: new Date().toISOString(),
    modules: {
      dashboard_ui: "implemented",
      mobile_responsive_ui: "implemented",
      kanban_weekly_daily: "implemented",
      sla_semaphore_alerts: "implemented",
      tiktok_oauth: "implemented",
      tiktok_direct_post_api: "implemented",
      external_tools_links: "implemented",
      metrics_feedback_loop: "implemented",
      auto_lane_movement: "implemented",
      human_pending_notifications: "implemented",
      pwa_installable: "pending",
      domain_https_reverse_proxy: "pending",
    },
    integrations: {
      github_actions_vps_deploy: "implemented",
      pm2_runtime: "implemented",
      tiktok_api_mode: demoMode ? "demo" : "real",
    },
    operational_snapshot: {
      total_contents: calendar.length,
      connection_status: store.connection.status,
      has_credentials: hasCreds,
      demo_mode: demoMode,
    },
  });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Painel HeadMKT rodando em http://localhost:${PORT}`);
  console.log(`Modo demo TikTok: ${String(process.env.TIKTOK_DEMO_MODE || "true")}`);
});
