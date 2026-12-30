import { File, Paths } from "expo-file-system";

const file = () => new File(Paths.document, "cryven-guest-v1.json");
export function read() {
  const f = file();
  return f.exists ? f.textSync() : null;
}
export function write(value: string) {
  file().write(value);
}

// Настройка тестировщика хранится отдельно от гостевой попытки.
const developer = () => new File(Paths.document, "cryven-developer-v1.txt");
export function readDeveloper() {
  const f = developer();
  return f.exists && f.textSync() === "1";
}
export function writeDeveloper(enabled: boolean) {
  developer().write(enabled ? "1" : "0");
}
