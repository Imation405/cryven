import { expect, it, vi } from "vitest";
import { openGuest } from "./session";

const device = { platform: "ios", app_version: "dev" } as const;
const pair = (n: number) => ({ token_type: "Bearer", access_token: "access-" + n, refresh_token: "refresh-" + n });
const guest = () => Response.json({ user: { is_guest: true }, tokens: pair(1) }, { status: 201 });
const denied = (code = "token_expired") => Response.json({ error: { code } }, { status: 401 });

it("обновляет сессию один раз для двух запросов и выходит с новой парой", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(guest()).mockResolvedValueOnce(denied())
    .mockResolvedValueOnce(Response.json(pair(2))).mockResolvedValueOnce(Response.json({ lessons: [] }))
    .mockResolvedValueOnce(Response.json({ lessons: [] })).mockResolvedValueOnce(new Response(null, { status: 204 }));
  const session = await openGuest(device, request);
  await Promise.all([session.manifest(), session.manifest(), session.logout()]);
  expect(request.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ refresh_token: "refresh-1" }));
  for (const index of [3, 4]) expect(request.mock.calls[index]?.[1]?.headers).toEqual({ Authorization: "Bearer access-2" });
  expect(request.mock.calls[5]?.[1]?.body).toBe(JSON.stringify({ refresh_token: "refresh-2" }));
  await expect(session.manifest()).rejects.toThrow("closed");
  await session.logout();
  expect(request).toHaveBeenCalledTimes(6);
});

it("при отклонении refresh не создаёт другого гостя", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(guest()).mockResolvedValueOnce(denied()).mockResolvedValueOnce(denied("invalid_refresh"));
  const session = await openGuest(device, request);
  await expect(session.manifest()).rejects.toThrow("401");
  await expect(session.refresh()).rejects.toThrow("closed");
  expect(request).toHaveBeenCalledTimes(3);
});

it("не повторяет запрос бесконечно", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(guest()).mockResolvedValueOnce(denied())
    .mockResolvedValueOnce(Response.json(pair(2))).mockResolvedValueOnce(denied());
  const session = await openGuest(device, request);
  await expect(session.manifest()).rejects.toThrow("401");
  expect(request).toHaveBeenCalledTimes(4);
});

it("не обновляет токены при обычном отказе в доступе", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(guest()).mockResolvedValueOnce(denied("unauthorized"));
  const session = await openGuest(device, request);
  await expect(session.manifest()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([["15", 15], [null, 8], ["invalid", 8]] as const)("читает лимит с Retry-After %s", async (header, expected) => {
  const error = { code: "rate_limited", details: { retry_after_s: 8 } };
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ error }, {
    status: 429, headers: header ? { "Retry-After": header } : {},
  }));
  await expect(openGuest(device, request)).rejects.toMatchObject({ status: 429, retryAfter: expected });
  expect(request).toHaveBeenCalledTimes(1);
});

it("восстанавливает гостя, заменяет refresh и очищает хранилище при выходе", async () => {
  const store = { read: vi.fn().mockResolvedValue("refresh-1"), write: vi.fn(), clear: vi.fn() };
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(pair(2)))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const session = await openGuest(device, request, store);
  expect(request.mock.calls[0]?.[0]).toMatch(/auth\/refresh$/);
  expect(store.write).toHaveBeenCalledWith("refresh-2");
  await session.logout();
  expect(store.clear).toHaveBeenCalledOnce();
});

it.each([401, 503])("не создаёт нового гостя при ошибке восстановления %i", async status => {
  const store = { read: vi.fn().mockResolvedValue("saved"), write: vi.fn(), clear: vi.fn() };
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ error: { code: "invalid_refresh" } }, { status }));
  await expect(openGuest(device, request, store)).rejects.toMatchObject({ status });
  expect(store.clear).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  expect(request).toHaveBeenCalledTimes(1);
});

it("при недоступности хранилища не запрашивает новую сессию", async () => {
  const store = { read: vi.fn().mockRejectedValue(new Error("locked")), write: vi.fn(), clear: vi.fn() };
  const request = vi.fn<typeof fetch>();
  await expect(openGuest(device, request, store)).rejects.toThrow("locked");
  expect(request).not.toHaveBeenCalled();
});
