import * as SecureStore from "expo-secure-store";
import type { RefreshStore } from "./session";

// Отдельный ключ тестового API. Не использовать для других серверов.
const key = "cryven.local.18763.guest.v1";
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const localVault: RefreshStore = {
  read: () => SecureStore.getItemAsync(key, options),
  write: value => SecureStore.setItemAsync(key, value, options),
  clear: () => SecureStore.deleteItemAsync(key, options),
};
