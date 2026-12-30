import type {Issue, Patch} from "./model";
import {validateChanges} from "./validation";
import {copyJson, isRecord, unsafeKey} from "./validationJson";
import {infographicSchema, type Schema} from "./validationSchema";

function problem(path: string, expected: string, message: string): Issue {
  return {path, code: "patch", expected, message};
}

function pointer(path: string): string[] | undefined {
  if (path === "") return [];
  if (path.length > 512 || !path.startsWith("/") || /~(?![01])/.test(path)) return;
  const parts = path.slice(1).split("/").map(key => key.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (parts.length > 10 || parts.some(key => key.length > 96 || unsafeKey(key))) return;
  return parts;
}

function edit(root: unknown, parts: string[], {op, path, value}: Patch): Issue | undefined {
  let node = root;
  let schema: Schema = infographicSchema;
  for (const [index, key] of parts.entries()) {
    const last = index === parts.length - 1;
    const missing = () => problem(path, "an existing field", "The field to remove does not exist.");
    const container = () => problem(path, "an object or array", "Replace the invalid parent field first.");
    if (Array.isArray(node) && schema.type === "array") {
      schema = schema.items;
      const append = key === "-" && op === "add";
      const at = append ? node.length : /^(0|[1-9][0-9]*)$/.test(key) ? Number(key) : -1;
      if (at < 0 || at > node.length || (at === node.length && op === "remove")) {
        return problem(path, "a contiguous array index", "Use an existing index or add at the end with /-.");
      }
      if (last) {
        if (op === "remove") node.splice(at, 1);
        else if (op === "add") node.splice(at, 0, value);
        else node[at] = value;
        return;
      }
      if (at === node.length) {
        if (schema.type !== "object" && schema.type !== "array") return container();
        node.push(schema.type === "array" ? [] : {});
      }
      node = node[at];
    } else if (isRecord(node) && schema.type === "object") {
      const exists = Object.hasOwn(node, key);
      if (op === "remove" && !exists) return missing();
      // A repair must be able to remove a field the schema did not recognize.
      if (last && op === "remove") {
        delete node[key];
        return;
      }
      if (!Object.hasOwn(schema.properties, key)) {
        return problem(path, Object.keys(schema.properties).join(", "), "Choose a field from the schema.");
      }
      schema = schema.properties[key];
      if (last) {
        node[key] = value;
        return;
      }
      if (!exists) {
        if (schema.type !== "object" && schema.type !== "array") return container();
        node[key] = schema.type === "array" ? [] : {};
      }
      node = node[key];
    } else return container();
  }
}

/**
 * Apply a batch in order on detached data. A bad operation rejects the whole
 * batch by reference. Valid edits keep the repaired draft even if more fields
 * need work. A missing field can be filled by add or replace without inventing
 * placeholder values for siblings or leaving holes in an array.
 */
export function applyPatches(value: unknown, patches: Patch[]): {value: unknown; issues: Issue[]} {
  const reject = (issue: Issue) => ({value, issues: [issue]});
  if (!Array.isArray(patches) || patches.length > 64) {
    return reject(problem("", "up to 64 patches", "Supply a short array of patch operations."));
  }
  const source = copyJson(value);
  if (source.issue) return reject(source.issue);
  const operations = copyJson(patches);
  if (operations.issue) return reject(operations.issue);
  let result = source.value;
  const changed = new Set<string>();
  for (const patch of operations.value as Patch[]) {
    if (!isRecord(patch) || typeof patch.path !== "string" || !["add", "replace", "remove"].includes(patch.op)
      || Object.keys(patch).some(key => !["op", "path", "value"].includes(key))) {
      return reject(problem("", "add, replace or remove with a JSON pointer", "Invalid patch operation."));
    }
    const {op, path} = patch;
    const parts = pointer(path);
    if (!parts) return reject(problem(path.slice(0, 512), "a safe JSON pointer", "Use a valid path without reserved keys."));
    if (op !== "remove" && !Object.hasOwn(patch, "value")) {
      return reject(problem(path, "a JSON value", "Supply value for add or replace."));
    }
    if (!parts.length) {
      if (op === "remove") return reject(problem("", "a JSON document", "Replace the root instead of deleting it."));
      result = patch.value;
      changed.clear();
    } else {
      const issue = edit(result, parts, patch);
      if (issue) return reject(issue);
      changed.add(parts[0]);
    }
  }
  const issues = validateChanges(result, changed);
  if (issues.some(issue => issue.code === "unsafe" || issue.code === "limit")) return {value, issues};
  return {value: result, issues};
}
