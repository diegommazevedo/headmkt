const fs = require("fs");
const path = require("path");

const STORE_PATH = path.join(__dirname, "..", "data", "runtime-store.json");

const defaultStore = {
  connection: {
    status: "disconnected",
    openId: null,
    username: null,
    connectedAt: null,
    scopes: [],
    demo: true,
  },
  tokens: {
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
  },
  contents: {},
  metrics: {},
  decisions: [],
};

function readStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      writeStore(defaultStore);
      return structuredClone(defaultStore);
    }
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
    return {
      ...structuredClone(defaultStore),
      ...raw,
      connection: { ...defaultStore.connection, ...(raw.connection || {}) },
      tokens: { ...defaultStore.tokens, ...(raw.tokens || {}) },
      contents: raw.contents || {},
      metrics: raw.metrics || {},
      decisions: raw.decisions || [],
    };
  } catch {
    return structuredClone(defaultStore);
  }
}

function writeStore(store) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

function updateStore(mutator) {
  const store = readStore();
  const next = mutator(store) || store;
  writeStore(next);
  return next;
}

function pushDecision(message) {
  return updateStore((store) => {
    store.decisions.unshift({
      at: new Date().toISOString(),
      message,
    });
    store.decisions = store.decisions.slice(0, 50);
    return store;
  });
}

module.exports = {
  readStore,
  writeStore,
  updateStore,
  pushDecision,
};
