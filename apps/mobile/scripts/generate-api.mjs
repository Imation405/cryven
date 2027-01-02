import { readFileSync, writeFileSync } from "node:fs";

const spec = JSON.parse(readFileSync(new URL("../../../docs/api/openapi.json", import.meta.url), "utf8"));
const types = new Map();
function type(schema) {
  if (schema.$ref) {
    const name = schema.$ref.split("/").pop();
    if (!types.has(name)) {
      types.set(name, "");
      types.set(name, type(spec.components.schemas[name]));
    }
    return name;
  }
  if (schema.anyOf) return schema.anyOf.map(type).join(" | ");
  if (schema.enum) return schema.enum.map(v => JSON.stringify(v)).join(" | ");
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.type === "object" && schema.properties) {
    return "{\n" + Object.entries(schema.properties).map(([k, v]) =>
      "  " + k + (schema.required?.includes(k) ? "" : "?") + ": " + type(v) + ";").join("\n") + "\n}";
  }
  if (schema.additionalProperties) return "Partial<Record<" + (schema.propertyNames ? type(schema.propertyNames) : "string") + ", " + type(schema.additionalProperties) + ">>";
  if (schema.type === "array") return "Array<" + type(schema.items) + ">";
  if (schema.type === "integer") return "number";
  if (["string", "boolean", "number", "null"].includes(schema.type)) return schema.type;
  throw Error("Unsupported contract: " + JSON.stringify(schema));
}
const methods = [];
for (const name of ["guest", "refresh", "logout", "manifest"]) {
  const ops = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item).filter(([, op]) => op.operationId?.startsWith(name + "_"))
      .map(([verb, op]) => ({ path, verb, op })));
  if (ops.length !== 1) throw Error(name);
  const [{ path, verb, op }] = ops;
  const [status, response] = Object.entries(op.responses).find(([s]) => s.startsWith("2"));
  const body = op.requestBody?.content["application/json"].schema;
  const args = body ? "body: " + type(body) : "access: string";
  const result = status === "204" ? "void" : type(response.content["application/json"].schema);
  methods.push(`    ${name}: (${args}) => call<${result}>("${path}", "${verb.toUpperCase()}", ${status}, ${body ? "body" : "undefined, access"}),`);
}
const output = [
  "// Сгенерировано scripts/generate-api.mjs из docs/api/openapi.json.",
  ...Array.from(types, ([name, value]) => "export type " + name + " = " + value + ";"),
  "type Call = <T>(path: string, method: string, status: number, body?: unknown, access?: string) => Promise<T>;",
  "export function client(call: Call) {\n  return {\n" + methods.join("\n") + "\n  };\n}",
].join("\n\n") + "\n";
const file = new URL("../src/api/generated.ts", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== output) throw Error("Обновите клиент API");
} else writeFileSync(file, output);
