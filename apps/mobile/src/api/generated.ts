// Сгенерировано scripts/generate-api.mjs из docs/api/openapi.json.

export type GuestRequest = {
  device: DeviceInfo;
};

export type DeviceInfo = {
  platform: "ios" | "android" | "web";
  app_version: string;
};

export type AuthResponse = {
  tokens: TokenPair;
  user: User;
  created: boolean;
  merged_guest: boolean;
};

export type TokenPair = {
  token_type?: "Bearer";
  access_token: string;
  access_expires_in_s: number;
  refresh_token: string;
  refresh_expires_in_s: number;
};

export type User = {
  id: number;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  locale: "ru" | "uz" | "en";
  timezone: string;
  is_guest: boolean;
  identities: Array<"email" | "phone" | "apple" | "google">;
  created_at: string;
};

export type RefreshRequest = {
  refresh_token: string;
};

export type LogoutRequest = {
  refresh_token: string;
};

export type Manifest = {
  content_version: string;
  published_at: string;
  tracks: Array<ContentRef>;
  lessons: Array<ContentRef>;
  scenarios: Array<ContentRef>;
  questions: Array<ContentRef>;
  decks: Array<ContentRef>;
  glossary_version: number;
  i18n: Partial<Record<"ru" | "uz" | "en", number>>;
};

export type ContentRef = {
  id: string;
  version: number;
};

type Call = <T>(path: string, method: string, status: number, body?: unknown, access?: string) => Promise<T>;

export function client(call: Call) {
  return {
    guest: (body: GuestRequest) => call<AuthResponse>("/v1/auth/guest", "POST", 201, body),
    refresh: (body: RefreshRequest) => call<TokenPair>("/v1/auth/refresh", "POST", 200, body),
    logout: (body: LogoutRequest) => call<void>("/v1/auth/logout", "POST", 204, body),
    manifest: (access: string) => call<Manifest>("/v1/content/manifest", "GET", 200, undefined, access),
  };
}
