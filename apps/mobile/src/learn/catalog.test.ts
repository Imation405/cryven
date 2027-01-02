import { describe, expect, it, vi } from "vitest";
import { checkCatalog } from "./catalog";

function server(manifest: Response) {
  return vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ user: { is_guest: true }, tokens: { token_type: "Bearer", access_token: "test-access", refresh_token: "test-refresh" } }, { status: 201 }))
    .mockResolvedValueOnce(manifest)
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
}

describe("Локальная проверка каталога", () => {
  it("читает манифест с авторизацией и завершает отдельную сессию", async () => {
    const api = server(Response.json({ lessons: [], scenarios: [{ id: "arp" }] }));
    expect(await checkCatalog("ios", api)).toEqual({ lessons: 0, scenarios: 1 });
    expect(api.mock.calls.map(([url]) => url)).toEqual(["auth/guest", "content/manifest", "auth/logout"]
      .map(path => "http://127.0.0.1:18763/v1/" + path));
    expect(api.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: "Bearer test-access" });
    expect(api.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ refresh_token: "test-refresh" }));
  });

  it.each([503, 200])("выходит и при ошибке манифеста (%i)", async status => {
    const api = server(Response.json({}, { status }));
    await expect(checkCatalog("android", api)).rejects.toThrow();
    expect(api.mock.calls.at(-1)?.[0]).toBe("http://10.0.2.2:18763/v1/auth/logout");
  });

  it("останавливается при отказе во входе", async () => {
    const api = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));
    await expect(checkCatalog("ios", api)).rejects.toThrow("429");
    expect(api).toHaveBeenCalledTimes(1);
  });
});
