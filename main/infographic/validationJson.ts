import type {Issue} from "./model";

export const MAX_CANDIDATE_LENGTH = 32768;
export const unsafeKey = (name: string) => ["__proto__", "constructor", "prototype"].includes(name);
export const childPath = (path: string, key: string) =>
  path + "/" + key.replace(/~/g, "~0").replace(/\//g, "~1");
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Bound even values supplied directly by a tool, before walking them as a model.
 * Copy data properties only. Never invoke getters, toJSON or inherited setters.
 * Leave headroom above the schema limits so invalid drafts can still be repaired.
 */
export function copyJson(input: unknown): {value?: unknown; issue?: Issue} {
  let budget = MAX_CANDIDATE_LENGTH;
  let nodes = 1024;
  let issue: Issue | undefined;
  function reject(path: string, code: string, expected: string, message: string): never {
    issue = {path, code, expected, message};
    throw new Error(message);
  }
  const limit = (path: string) => reject(path, "limit", "a small, shallow JSON document",
    "Reduce the size or nesting of this value.");
  const unsafe = (path: string) => reject(path, "unsafe", "plain JSON data",
    "Use only JSON values and ordinary property names.");

  function copy(value: unknown, path: string, depth: number): unknown {
    if (--nodes < 0 || depth > 10) limit(path);
    if (typeof value === "string") {
      budget -= value.length;
      if (budget < 0) limit(path);
      return value;
    }
    if (value === null || typeof value === "boolean" || Number.isFinite(value)) return value;
    if (typeof value !== "object") return unsafe(path);
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== (array ? Array.prototype : Object.prototype)) unsafe(path);
    if (array && value.length > 128) limit(path);
    const result = array ? [] : {};
    const keys = Reflect.ownKeys(value);
    if (keys.length > 129) limit(path);
    if (array && keys.length !== value.length + 1) unsafe(path);
    for (const key of keys) {
      if (typeof key !== "string") return unsafe(path);
      if (array && key === "length") continue;
      budget -= key.length;
      if (key.length > 96 || budget < 0) limit(path);
      const child = childPath(path, key);
      if (unsafeKey(key) || (array && key !== String((result as unknown[]).length))) unsafe(child);
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!property?.enumerable || !Object.hasOwn(property, "value")) unsafe(child);
      Object.defineProperty(result, key, {
        value: copy(property.value, child, depth + 1), writable: true, enumerable: true, configurable: true
      });
    }
    return result;
  }

  try {
    return {value: copy(input, "", 0)};
  } catch {
    return {issue: issue ?? {path: "", code: "unsafe", expected: "plain JSON data", message: "Invalid JSON object."}};
  }
}

// Some runtimes (including JavaScriptCore) omit a syntax location in JSON.parse
// errors. Locate the first bad token without echoing the submitted text.
export function syntaxIssue(raw: string): Issue {
  let i = 0;
  function space() {
    while (i < raw.length && /[ \t\r\n]/.test(raw[i])) i++;
  }
  function take(c: string) {
    if (raw[i] !== c) return false;
    i++;
    return true;
  }
  function fail(): never { throw new SyntaxError(); }
  function string() {
    if (!take('"')) fail();
    while (!take('"')) {
      if (i >= raw.length || raw.charCodeAt(i) < 32) fail();
      if (!take("\\")) { i++; continue; }
      if (take("u")) {
        for (let j = 0; j < 4; j++) {
          if (i >= raw.length || !/[0-9a-f]/i.test(raw[i])) fail();
          i++;
        }
      } else if (i < raw.length && '"\\/bfnrt'.includes(raw[i])) i++;
      else fail();
    }
  }
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  function value(depth: number) {
    space();
    if (depth > 64) fail();
    if (raw[i] === '"') return string();
    const object = take("{");
    if (object || take("[")) {
      const end = object ? "}" : "]";
      space();
      if (take(end)) return;
      do {
        if (object) {
          space();
          string();
          space();
          if (!take(":")) fail();
        }
        value(depth + 1);
        space();
        if (take(end)) return;
      } while (take(","));
      fail();
    }
    for (const word of ["null", "true", "false"]) {
      if (raw[i] !== word[0]) continue;
      for (const c of word) if (!take(c)) fail();
      return;
    }
    number.lastIndex = i;
    if (!number.test(raw)) fail();
    i = number.lastIndex;
  }
  try { value(0); space(); } catch { /* i points at the first unexpected token. */ }
  const lines = raw.slice(0, i).split(/\r\n?|\n/);
  const column = Array.from(lines[lines.length - 1]).length + 1;
  return {
    path: "", code: "syntax", expected: "one JSON object",
    message: `Invalid JSON at position ${i} (line ${lines.length}, column ${column}).`
  };
}
