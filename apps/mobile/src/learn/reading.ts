type Block = { kind: "title" | "section" | "paragraph" | "row"; text: string; marker?: string };

// Поддерживаем только разметку уроков. Ссылки остаются текстом даже офлайн.
export function reading(text: string) {
  const lines = text.replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1").split("\n").map(line => line.trim());
  const blocks: Block[] = [];
  const cells = (line: string) => line.replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const item = /^([-*+]|\d+\.)\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: heading[1] === "#" ? "title" : "section", text: heading[2]! });
    } else if (item) {
      blocks.push({ kind: "paragraph", marker: item[1]!.length === 1 ? "•" : item[1], text: item[2]! });
    } else if (line.includes("|") && cells(lines[i + 1] ?? "").every(cell => /^:?-{3,}:?$/.test(cell))) {
      // На телефоне показываем каждую строку вертикально вместе с названиями столбцов.
      const labels = cells(line);
      i++;
      while (lines[i + 1]?.includes("|")) {
        const values = cells(lines[++i]!);
        const fields = values.map((value, j) => labels[j] ? labels[j] + ": " + value : value);
        blocks.push({ kind: "row", text: fields.join("\n") });
      }
    } else {
      const prev = blocks.at(-1);
      if (lines[i - 1] && prev?.kind === "paragraph") prev.text += " " + line;
      else blocks.push({ kind: "paragraph", text: line });
    }
  }
  return blocks;
}
