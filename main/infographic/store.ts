import {randomUUID} from "node:crypto";
import {isIdeograph} from "../../renderer/utils/radicals/ids";
import {getStore} from "../handler/common/storeHandlers";
import {ToolError} from "../mcp/protocol";
import {
  applyPatches, MAX_CANDIDATE_LENGTH, parseCandidate, validateInfographic,
  type InfographicContent, type Issue, type Patch
} from "./model";
import {generationInstructions, isStudyText} from "./prompts";
import {fillDictionary, type SheetFacts} from "./fill";
import {isRecord} from "./validationJson";

type Kind = InfographicContent["kind"];
type Image = {id: string; width: number; height: number};
export type Draft = {
  id: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  shared: boolean;
  source: string;
  kind: Kind;
  /** Most recent editable JSON. A syntax error leaves this and good intact. */
  candidate: unknown;
  good?: InfographicContent;
  raw?: string;
  issues: Issue[];
  image?: Image;
  requestId?: string;
  instruction?: string;
  includeFixes?: boolean;
};

export type DraftChange =
  | {op: "candidate"; raw: string; generated?: boolean}
  | {op: "patch"; patches: Patch[]}
  | {op: "image"; image?: Image}
  | {op: "request"; instruction?: string; includeFixes?: boolean}
  | {op: "share"; shared: boolean}
  | {op: "restore"};

const KEY = "infographic.drafts";
const isKind = (kind: unknown): kind is Kind => kind === "kanji" || kind === "word" || kind === "sentence";
const validId = (id: unknown) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
const isDraft = (row: Draft) => row && validId(row.id) && Number.isSafeInteger(row.revision) && row.revision >= 1
  && Number.isSafeInteger(row.createdAt) && Number.isSafeInteger(row.updatedAt)
  && isKind(row.kind) && typeof row.source === "string" && Object.hasOwn(row, "candidate");
const isQueued = (row: Draft) => isDraft(row) && row.shared === true && validId(row.requestId) && isStudyText(row.source);

function imageReference(image?: Image): Image | undefined {
  if (!image || typeof image.id !== "string" || !/^[a-f0-9]{32}$/.test(image.id)) return;
  const {id, width, height} = image;
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 8192) || width * height > 16_000_000) return;
  return {id, width, height};
}

/** Recheck the current edit before export. Never substitute the previous good version. */
export function checkDraft(draft: Draft): Issue[] {
  if (draft.raw === undefined) return validateInfographic(draft.candidate);
  const {issues} = parseCandidate(draft.raw);
  return issues.length ? issues : [{
    path: "", code: "unapplied", expected: "a saved candidate", message: "Apply the pending JSON before exporting."
  }];
}

// Leave unrelated and unrecognized records on disk. Legacy drafts without an
// explicit permission flag are private, even if a request id was saved.
function readDraft(row: Draft): Draft {
  const {id, revision, createdAt, updatedAt, source, kind, candidate} = row;
  const draft: Draft = {
    id, revision, createdAt, updatedAt, source, kind, candidate,
    shared: row.shared === true, issues: checkDraft(row)
  };
  if (typeof row.raw === "string") draft.raw = row.raw;
  if (!draft.issues.length) draft.good = candidate as InfographicContent;
  else if (row.good && !validateInfographic(row.good).length) draft.good = row.good;
  const image = imageReference(row.image);
  if (image) draft.image = image;
  if (isQueued(row)) {
    draft.requestId = row.requestId;
    if (isStudyText(row.instruction)) draft.instruction = row.instruction;
    if (row.includeFixes === true) draft.includeFixes = true;
  }
  return draft;
}

function rejectEdit(issues: Issue[]): never {
  const {path, message, expected} = issues[0];
  throw Object.assign(new ToolError(`${path || "Document"}: ${message} Expected ${expected}.`), {issues});
}

function setContent(draft: Draft, value: unknown, issues: Issue[]) {
  delete draft.raw;
  draft.candidate = value;
  draft.issues = issues;
  if (!issues.length) draft.good = value as InfographicContent;
  // Keep a usable title and generation seed during incomplete field repairs.
  const content = value as Partial<InfographicContent>;
  if (isKind(content?.kind)) draft.kind = content.kind;
  if (typeof content?.source === "string" && !issues.some(issue => issue.path === "/source")) {
    draft.source = content.source;
  }
}

function edit(draft: Draft, change: DraftChange) {
  // Each request authorizes one reply against exactly this revision.
  delete draft.requestId;
  delete draft.instruction;
  delete draft.includeFixes;
  switch (change?.op) {
    case "candidate": {
      const {value, issues} = parseCandidate(change.raw);
      if (typeof change.raw !== "string" || change.raw.length > MAX_CANDIDATE_LENGTH) rejectEdit(issues);
      if (value === undefined) {
        draft.raw = change.raw;
        draft.issues = issues;
      } else setContent(draft, value, issues);
      break;
    }
    case "patch": {
      const {value, issues} = applyPatches(draft.candidate, change.patches);
      if (value === draft.candidate && issues.some(issue => ["patch", "unsafe", "limit"].includes(issue.code))) {
        rejectEdit(issues);
      }
      setContent(draft, value, issues);
      break;
    }
    case "restore": {
      if (!draft.good && draft.raw === undefined) throw new ToolError("There is no earlier valid version to restore.");
      const value = draft.good ?? draft.candidate;
      setContent(draft, value, validateInfographic(value));
      break;
    }
    case "image": {
      if (change.image === undefined) delete draft.image;
      else {
        const image = imageReference(change.image);
        if (!image) throw new ToolError("Choose an imported image with a valid id and dimensions.");
        draft.image = image;
      }
      break;
    }
    case "share":
      if (typeof change.shared !== "boolean") throw new ToolError("Choose whether to share this draft.");
      draft.shared = change.shared;
      break;
    case "request":
      if (!isStudyText(draft.source) || (change.instruction !== undefined && !isStudyText(change.instruction))) {
        throw new ToolError("Remove links, file paths and credentials before asking an assistant.");
      }
      if (change.instruction && Array.from(change.instruction).length > 2000) {
        throw new ToolError("Keep the editing instruction to 2,000 characters or fewer.");
      }
      draft.shared = true;
      draft.requestId = randomUUID();
      if (change.instruction?.trim()) draft.instruction = change.instruction.trim();
      if (change.includeFixes === true && draft.issues.length) draft.includeFixes = true;
      break;
    default:
      throw new ToolError("Choose a supported infographic edit.");
  }
  draft.revision++;
  draft.updatedAt = Date.now();
  return draft;
}

/** One writer for the editor and local tools, including the atomic settings flush. */
export function createInfographicStore(onChange: () => void, openStore = getStore, enrich?: (source: string) => Promise<SheetFacts>) {
  let writing = Promise.resolve();
  const read = (store: Awaited<ReturnType<typeof openStore>>): Draft[] => {
    const rows = store.get(KEY, []);
    if (!Array.isArray(rows)) throw new Error("Could not read the infographic drafts.");
    return rows;
  };
  const list = async () => {
    await writing;
    return structuredClone(read(await openStore()).filter(isDraft).map(readDraft));
  };
  const get = async (id: string) => {
    await writing;
    const row = read(await openStore()).find(row => isDraft(row) && row.id === id);
    if (!row) throw new ToolError("Infographic draft not found.", 404);
    return structuredClone(readDraft(row));
  };
  function update<T>(change: (rows: Draft[]) => T | Promise<T>): Promise<T> {
    const operation = writing.then(async () => {
      const store = await openStore();
      const rows = [...read(store)];
      const result = await change(rows);
      if (store.setAndFlush) await store.setAndFlush(KEY, rows);
      else await store.set(KEY, rows);
      try { onChange(); } catch (error) { console.warn("[infographic] Could not refresh the drafts:", error); }
      return structuredClone(result);
    });
    writing = operation.then(() => undefined, () => undefined);
    return operation;
  }
  const create = (input: {source: string; kind?: Kind; shared: boolean}) => update(rows => {
    const source = typeof input?.source === "string" ? input.source.trim() : "";
    const kind = input?.kind ?? (isIdeograph(source.replace(/\p{Variation_Selector}$/u, "")) ? "kanji"
      : /[。！？、.!?\s]/u.test(source) || Array.from(source).length > 8 ? "sentence" : "word");
    const candidate = {kind, source};
    const issues = validateInfographic(candidate);
    const errors = issues.filter(issue => issue.path !== "/meaning");
    if (errors.length) rejectEdit(errors);
    const now = Date.now();
    const draft: Draft = {
      id: randomUUID(), revision: 1, createdAt: now, updatedAt: now, shared: input.shared === true,
      source, kind, candidate, issues
    };
    rows.unshift(draft);
    return draft;
  });
  const take = (rows: Draft[], id: string, revision: number) => {
    const index = rows.findIndex(row => isDraft(row) && row.id === id);
    if (index < 0 || rows[index].revision !== revision) {
      throw new ToolError("This infographic changed or was removed. Reopen the latest revision before editing.", 409);
    }
    return rows.splice(index, 1)[0];
  };
  // Both providers use the same guarded write. A manual save, including an
  // intentional field removal, never repopulates the sheet in the background.
  const apply = async (draft: Draft, change: DraftChange) => {
    const source = draft.source;
    const previous = draft.candidate;
    const result = edit(draft, change);
    if (!enrich || change.op !== "candidate" || !change.generated || result.raw !== undefined
      || !isRecord(result.candidate) || result.candidate.source !== source) return result;
    const facts = await enrich(source).catch(() => undefined);
    if (!facts) return result;
    const filled = fillDictionary(result.candidate, facts, previous);
    const issues = validateInfographic(filled);
    if (JSON.stringify(filled).length <= MAX_CANDIDATE_LENGTH && !issues.some(issue => issue.code === "limit")) {
      setContent(result, filled, issues);
    }
    return result;
  };
  const commit = (id: string, revision: number, change: DraftChange) => update(async rows => {
    const draft = await apply(readDraft(take(rows, id, revision)), change);
    rows.unshift(draft);
    return draft;
  });
  const remove = (id: string, revision: number) => update(rows => {
    take(rows, id, revision);
    return true;
  });
  const pending = async (limit: number, id?: string) => {
    await writing;
    const queued = read(await openStore()).filter(row => isQueued(row) && (id === undefined || row.requestId === id)).reverse();
    return {
      total: queued.length,
      requests: queued.slice(0, Math.max(0, limit)).map(draft => ({
        id: draft.requestId!, draftId: draft.id, revision: draft.revision, createdAt: draft.updatedAt,
        source: draft.source, kind: draft.kind, instructions: generationInstructions(draft, draft.instruction)
      }))
    };
  };
  const answer = (requestId: string, response: string) => update(async rows => {
    const index = rows.findIndex(row => isQueued(row) && row.requestId === requestId);
    if (index < 0) throw new ToolError("This infographic request is no longer pending.", 409);
    const draft = await apply(readDraft(rows.splice(index, 1)[0]), {op: "candidate", raw: response, generated: true});
    rows.unshift(draft);
    return draft;
  });
  return {list, get, create, commit, remove, pending, answer};
}
