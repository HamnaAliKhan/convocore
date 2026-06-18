import { io } from "socket.io-client";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";
const TOKEN_KEY = "convocore_token";

type ApiFetchOptions = RequestInit & {
  headers?: Record<string, string>;
};

interface QueryFilter {
  type: "eq" | "in" | "ilike";
  field: string;
  value: any;
}

interface TableQueryOrder {
  field: string;
  ascending: boolean;
}

interface UpsertOptions {
  onConflict?: string;
  [key: string]: any;
}

let authState = { user: null, token: null };
const authListeners = new Set<(event: string, session: any) => void>();

function notifyAuth(event: string, session: any) {
  for (const cb of authListeners) {
    try { cb(event, session); } catch (err) { console.error(err); }
  }
}

function getToken() {
  if (authState.token) return authState.token;
  const stored = sessionStorage.getItem(TOKEN_KEY);
  if (stored) authState.token = stored;
  return authState.token;
}

function setToken(token) {
  authState.token = token;
  sessionStorage.setItem(TOKEN_KEY, token);
}

function clearToken() {
  authState.token = null;
  authState.user = null;
  sessionStorage.removeItem(TOKEN_KEY);
}

async function apiFetch(path: string, options: ApiFetchOptions = {}) {
  // Central HTTP helper:
  // - attaches JWT when available
  // - normalizes error shape for UI code
  const token = getToken();
  const headers = { "Content-Type": "application/json" } as Record<string, string>;
  if (options.headers) Object.assign(headers, options.headers as Record<string, string>);
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `${API_BASE}${path}`;
  console.log("apiFetch", { url, method: options.method || "GET", headers, body: options.body });
  try {
    const res = await fetch(url, { ...options, headers });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.error || body.message || "API error", status: res.status };
    return body;
  } catch (err) {
    console.error("apiFetch failed", { url, err });
    return { error: err?.message || "Failed to fetch" };
  }
}

export async function apiRequest(path: string, options: ApiFetchOptions = {}) {
  return apiFetch(path, options);
}

const auth = {
  signInWithPassword: async ({ email, password }) => {
    const data = await apiFetch("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    if (data.error) return { error: { message: data.error } };
    setToken(data.token);
    authState.user = data.user;
    notifyAuth("SIGNED_IN", { user: data.user });
    return { data: { user: data.user }, error: null };
  },
  signUp: async ({ email, password, options }) => {
    // Frontend payload intentionally mirrors backend /api/auth/signup contract.
    const payload = { email, password, username: options?.data?.username, phone: options?.data?.phone };
    const data = await apiFetch("/api/auth/signup", { method: "POST", body: JSON.stringify(payload) });
    if (data.error) return { error: { message: data.error, status: data.status } };
    setToken(data.token);
    authState.user = data.user;
    notifyAuth("SIGNED_IN", { user: data.user });
    return { data: { user: data.user }, error: null };
  },
  signOut: async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore logout network failures and still clear client session.
    }
    clearToken();
    notifyAuth("SIGNED_OUT", null);
    return { error: null };
  },
  getSession: async () => {
    const token = getToken();
    if (!token) return { data: { session: null }, error: null };
    const data = await apiFetch("/api/auth/me");
    if (data.error) { clearToken(); return { data: { session: null }, error: null }; }
    authState.user = data.user;
    return { data: { session: { user: data.user, access_token: token } }, error: null };
  },
  onAuthStateChange: (callback) => {
    authListeners.add(callback);
    return { data: { subscription: { unsubscribe: () => authListeners.delete(callback) } } };
  },
};

class TableQuery {
  table: string;
  filters: QueryFilter[];
  _select: string;
  _order: TableQueryOrder | null;
  _limit: number | null;
  _method: string;
  _payload: any;
  _upsertOptions?: UpsertOptions;

  constructor(table: string) {
    this.table = table;
    this.filters = [];
    this._select = "*";
    this._order = null;
    this._limit = null;
    this._method = "GET";
    this._payload = null;
  }

  select(fields) {
    this._select = fields || "*";
    return this;
  }

  eq(field, value) {
    this.filters.push({ type: "eq", field, value });
    return this;
  }

  in(field, values) {
    this.filters.push({ type: "in", field, value: values });
    return this;
  }

  ilike(field, value) {
    this.filters.push({ type: "ilike", field, value });
    return this;
  }

  order(field, opts) {
    this._order = { field, ascending: opts?.ascending !== false };
    return this;
  }

  limit(n) {
    this._limit = n;
    return this;
  }

  insert(payload) {
    this._method = "POST";
    this._payload = payload;
    return this;
  }

  update(payload) {
    this._method = "PATCH";
    this._payload = payload;
    return this;
  }

  delete() {
    this._method = "DELETE";
    this._payload = null;
    return this;
  }

  upsert(payload, options = {}) {
    this._method = "UPSERT";
    this._payload = payload;
    this._upsertOptions = options;
    return this;
  }

  async _run() {
    // Converts chained query builder calls into the backend /api/raw URL format.
    const query = new URLSearchParams();
    query.set("select", this._select);
    if (this._order) query.set("order", `${this._order.field}.${this._order.ascending ? "asc" : "desc"}`);
    if (this._limit != null) query.set("limit", String(this._limit));
    for (const f of this.filters) {
      if (f.type === "eq") query.append("eq", `${f.field}:${f.value}`);
      if (f.type === "in") query.append("in", `${f.field}:${(f.value || []).join(",")}`);
      if (f.type === "ilike") query.append("ilike", `${f.field}:${f.value}`);
    }
    let path = `/api/raw/${this.table}?${query.toString()}`;
    let method = this._method;

    if (this._method === "UPSERT") {
      method = "POST";
      if (this._upsertOptions?.onConflict) {
        query.set("onConflict", this._upsertOptions.onConflict);
      }
      path = `/api/raw/${this.table}/upsert?${query.toString()}`;
    }

    const data = await apiFetch(path, {
      method,
      body: this._payload ? JSON.stringify(this._payload) : undefined,
    });
    if (data.error) return { data: null, error: { message: data.error } };
    return { data: data.data ?? data, error: null };
  }

  async maybeSingle() {
    const r = await this._run();
    if (r.error) return r;
    return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null };
  }

  async single() {
    const r = await this._run();
    if (r.error) return r;
    const row = Array.isArray(r.data) ? r.data[0] : r.data;
    return { data: row ?? null, error: null };
  }

  then(resolve, reject) {
    this._run().then(result => {
      if (result.error) reject(result.error);
      else resolve(result);
    }).catch(reject);
  }

  catch(reject) {
    return this.then((v) => v, reject);
  }
}

const supabase = {
  auth,
  from: (table) => new TableQuery(table),
  channel: (_name) => ({ on: () => ({ subscribe: () => {} }), subscribe: () => {}, send: () => {} }),
  removeChannel: () => {},
  rpc: async (name) => {
    const data = await apiFetch(`/api/rpc/${name}`, { method: "POST" });
    if (data.error) return { data: null, error: { message: data.error } };
    return { data, error: null };
  },
};

let socket;

export const connectRealtime = () => {
  if (!socket) {
    socket = io(API_BASE, { auth: { token: getToken() } });
  }
  return socket;
};

export const disconnectRealtime = () => { if (socket) socket.disconnect(); socket = null; };

export { supabase };

export const isSupabaseConfigured = () => true;