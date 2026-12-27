import { File, Paths } from "expo-file-system";

const file = () => new File(Paths.document, "cryven-guest-v1.json");
export function read() {
  const f = file();
  return f.exists ? f.textSync() : null;
}
export function write(value: string) {
  file().write(value);
}
