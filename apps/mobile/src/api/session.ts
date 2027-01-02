import { client, type DeviceInfo, type TokenPair } from "./generated";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfter?: number) {
    super("API " + status);
  }

  static async from(response: Response) {
    const data = await response.json().catch(() => null);
    const error = data?.error;
    const code = typeof error?.code === "string" ? error.code : "unknown";
    const header = response.headers.get("Retry-After");
    const seconds = header && /^\d+$/.test(header) ? Number(header) : error?.details?.retry_after_s;
    return new ApiError(response.status, code,
      response.status === 429 && Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : undefined);
  }
}

function valid(pair: TokenPair) {
  if (typeof pair?.access_token !== "string" || !pair.access_token ||
      typeof pair.refresh_token !== "string" || !pair.refresh_token ||
      pair.token_type !== "Bearer") throw new Error("Invalid session");
  return pair;
}

// Сессия живёт только в памяти. Запросы выполняются последовательно для одноразового refresh.
export async function openGuest(device: DeviceInfo, request = fetch) {
  const host = device.platform === "android" ? "10.0.2.2" : "127.0.0.1";
  const api = client(async (path, method, status, body, access) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const headers: Record<string, string> = {};
      if (body) headers["Content-Type"] = "application/json";
      if (access) headers.Authorization = "Bearer " + access;
      const response = await request(`http://${host}:18763${path}`, {
        method, headers, body: JSON.stringify(body), signal: controller.signal, redirect: "error", credentials: "omit",
      });
      if (response.status !== status) throw await ApiError.from(response);
      return status === 204 ? undefined : await response.json();
    } finally { clearTimeout(timer); }
  });
  const guest = await api.guest({ device });
  if (guest?.user?.is_guest !== true) throw new Error("Expected guest");
  let tokens: TokenPair | undefined = valid(guest.tokens);
  let queue = Promise.resolve();
  function serial<T>(task: () => Promise<T>) {
    const result = queue.then(task);
    queue = result.then(() => {}, () => {});
    return result;
  }
  async function rotate() {
    if (!tokens) throw new Error("Session closed");
    try {
      tokens = valid(await api.refresh({ refresh_token: tokens.refresh_token }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) tokens = undefined;
      throw error;
    }
  }
  return {
    refresh: () => serial(rotate),
    manifest: () => serial(async () => {
      if (!tokens) throw new Error("Session closed");
      try { return await api.manifest(tokens.access_token); }
      catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401 || error.code !== "token_expired") throw error;
        await rotate();
        return api.manifest(tokens.access_token);
      }
    }),
    logout: () => serial(async () => {
      if (!tokens) return;
      const refresh_token = tokens.refresh_token;
      tokens = undefined;
      await api.logout({ refresh_token });
    }),
  };
}
