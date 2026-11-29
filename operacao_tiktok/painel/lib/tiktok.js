const crypto = require("crypto");

function requiredConfig(env) {
  return {
    clientKey: env.TIKTOK_CLIENT_KEY || "",
    clientSecret: env.TIKTOK_CLIENT_SECRET || "",
    redirectUri: env.TIKTOK_REDIRECT_URI || `${env.APP_BASE_URL}/api/tiktok/callback`,
    scopes: (env.TIKTOK_SCOPES || "user.info.basic,video.publish").split(",").map((s) => s.trim()),
    demoMode: String(env.TIKTOK_DEMO_MODE || "true").toLowerCase() !== "false",
    baseUrl: env.APP_BASE_URL || "http://localhost:8787",
  };
}

function createState() {
  return crypto.randomBytes(16).toString("hex");
}

function buildAuthUrl(cfg, state) {
  const params = new URLSearchParams({
    client_key: cfg.clientKey || "DEMO_CLIENT_KEY",
    scope: cfg.scopes.join(","),
    response_type: "code",
    redirect_uri: cfg.redirectUri,
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

async function exchangeCodeForToken(cfg, code) {
  if (cfg.demoMode || !cfg.clientKey || !cfg.clientSecret) {
    return {
      demo: true,
      access_token: `demo_access_${Date.now()}`,
      refresh_token: `demo_refresh_${Date.now()}`,
      expires_in: 86400,
      open_id: "demo_open_id",
      scope: cfg.scopes.join(","),
    };
  }

  const body = new URLSearchParams({
    client_key: cfg.clientKey,
    client_secret: cfg.clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: cfg.redirectUri,
  });

  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error_description || json.message || "Falha no OAuth TikTok");
  }
  return json;
}

async function queryCreatorInfo(accessToken, demoMode) {
  if (demoMode || String(accessToken || "").startsWith("demo_")) {
    return {
      creator_username: "conta_demo",
      creator_nickname: "Conta Demo HeadMKT",
      privacy_level_options: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
      max_video_post_duration_sec: 60,
      comment_disabled: false,
      duet_disabled: false,
      stitch_disabled: false,
    };
  }

  const res = await fetch("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: "{}",
  });
  const json = await res.json();
  if (!res.ok || json.error?.code !== "ok") {
    throw new Error(json.error?.message || "Falha ao consultar creator_info");
  }
  return json.data;
}

async function initDirectPost(accessToken, payload, demoMode) {
  if (demoMode || String(accessToken || "").startsWith("demo_")) {
    return {
      demo: true,
      publish_id: `demo_publish_${Date.now()}`,
      upload_url: null,
      message: "Simulação de Direct Post concluída. Configure as credenciais reais para publicar de verdade.",
    };
  }

  const res = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || json.error?.code !== "ok") {
    throw new Error(json.error?.message || "Falha ao iniciar publicação");
  }
  return json.data;
}

module.exports = {
  requiredConfig,
  createState,
  buildAuthUrl,
  exchangeCodeForToken,
  queryCreatorInfo,
  initDirectPost,
};
