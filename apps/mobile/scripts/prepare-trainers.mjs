// Временный источник @cryven/trainers до слияния PR №13. Без переключения веток и сетевых запросов.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const commit = "a90d14c8efcf01bb696239545b5483936428f06a";
// git rev-parse <commit>:packages/trainers/src — то же дерево доступно после squash.
const source = "4712aeb87f09f507b64aa2445e6b795c91f5e9a5";
const cwd = new URL("../../../", import.meta.url);
const git = (...args) => execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
// После интеграции A используем тренажёры из той же версии, что и схема контента.
function prepare() {
  if (existsSync(new URL("packages/trainers/src/generate.ts", cwd))) {
    const file = new URL("../build/trainers/index.ts", import.meta.url);
    const entry = 'export * from "../../../../packages/trainers/src/index";\n';
    mkdirSync(new URL(".", file), { recursive: true });
    if (!existsSync(file) || readFileSync(file, "utf8") !== entry) writeFileSync(file, entry);
    return;
  }
  let names;
  try {
    names = git("ls-tree", "-r", "--name-only", source).toString().trim().split("\n");
  } catch {
    throw new Error(`Нет исходников A1.8. Выполните git fetch --depth=1 origin ${commit} и повторите команду.`);
  }
  for (const name of names) {
    const file = new URL("../build/trainers/" + name, import.meta.url);
    const data = git("show", source + ":" + name);
    if (existsSync(file) && readFileSync(file).equals(data)) continue;
    mkdirSync(new URL(".", file), { recursive: true });
    writeFileSync(file, data);
  }
}
prepare();
