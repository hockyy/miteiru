import {randomUUID} from "node:crypto";
import {getStore} from "../handler/common/storeHandlers";
import {
  feedbackMessages, getPracticeLanguages, parsePracticeFeedback, parsePracticeSentence,
  parseWordMap, type PracticeFeedback, type PracticeLevel, sentenceMessages, wordMapMessages
} from "../../renderer/utils/translationPractice";
import {ToolError} from "./protocol";

export interface PracticeSubmission {
  lang: string;
  toEnglish: boolean;
  type: "generate" | "check" | "map";
  level: PracticeLevel;
  sentence: string;
  attempt: string;
  spoken?: boolean;
}

export interface PracticeAttempt {
  id: string;
  createdAt: number;
  attempt: string;
  spoken?: boolean;
}

export interface PracticeTry extends PracticeAttempt {
  feedback: PracticeFeedback;
}

export interface PracticeItem extends PracticeSubmission {
  id: string;
  createdAt: number;
  /** A retry keeps this row's id. The first request (including legacy rows) uses id itself. */
  requestId?: string;
  earlier?: PracticeTry[];
  /** Replaced before a review arrived. Private history only, never pending again. */
  superseded?: PracticeAttempt[];
  feedback?: PracticeFeedback;
  generated?: string;
}

const KEY = "practice.inbox";
const MAX_PENDING = 50;
const MAX_TRIES = 10;
const MAX_SUPERSEDED = 10;
const isPending = (item: PracticeItem) => !item.feedback && !item.generated;
function requireQueueSpace(items: PracticeItem[]) {
  if (items.filter(isPending).length >= MAX_PENDING) {
    throw new Error("The practice inbox is full. Wait for a reply or remove a pending request.");
  }
}
const requestId = (item: PracticeItem) => item.requestId ?? item.id;

function newItem(input: PracticeSubmission): PracticeItem {
  if (!input || typeof input.toEnglish !== "boolean" || !getPracticeLanguages(input.lang, input.toEnglish)
    || !["Beginner", "Intermediate", "Advanced"].includes(input.level)
    || !["generate", "check", "map"].includes(input.type)) {
    throw new Error("Choose a practice language, direction and level.");
  }
  const {lang, toEnglish, level, type} = input;
  // Only a check includes the learner's draft. Word maps use just the sentence.
  const sentence = type !== "generate" && typeof input.sentence === "string" ? input.sentence.trim() : "";
  const attempt = type === "check" && typeof input.attempt === "string" ? input.attempt.trim() : "";
  if (type === "map" && !sentence) throw new Error("Enter a sentence to map its words.");
  if (type === "check" && (!sentence || !attempt)) throw new Error("Enter a sentence and your translation.");
  if (type === "check" && input.spoken !== undefined && typeof input.spoken !== "boolean") {
    throw new Error("Choose whether the attempt was spoken.");
  }
  if (Array.from(sentence).length > 5000 || Array.from(attempt).length > 5000) {
    throw new Error("Keep each practice field to 5,000 characters or fewer.");
  }
  return {
    id: randomUUID(), createdAt: Date.now(), lang, toEnglish, level, type, sentence, attempt,
    ...(type === "check" && input.spoken !== undefined ? {spoken: input.spoken} : {})
  };
}

/** Expose only the requested work. A connected assistant cannot fetch an answered review. */
function describeRequest(item: PracticeItem) {
  const {createdAt, type, lang, toEnglish, level, sentence, attempt, spoken} = item;
  const languages = getPracticeLanguages(lang, toEnglish);
  const task = {id: requestId(item), createdAt, type, ...languages};
  if (type === "generate") {
    const topic = "a new everyday situation of your choice";
    return {...task, level, topic, instructions: sentenceMessages(languages, level, topic)[0].content};
  }
  if (type === "map") return {...task, sentence, instructions: wordMapMessages(languages, sentence)[0].content};
  return {
    ...task, sentence, attempt, ...(spoken !== undefined ? {spoken} : {}),
    instructions: feedbackMessages(languages, sentence, attempt, spoken)[0].content
  };
}

/** The app owns the queue. The renderer and MCP share one ordered writer, including across disk flushes. */
export function createPracticeInbox(onChange: () => void, openStore = getStore) {
  let writing = Promise.resolve();
  const read = (store: Awaited<ReturnType<typeof openStore>>): PracticeItem[] => {
    const items = store.get(KEY, []);
    if (!Array.isArray(items)) throw new Error("Could not read the practice inbox.");
    return items;
  };
  const list = async () => {
    await writing;
    return read(await openStore());
  };
  function update<T>(change: (items: PracticeItem[]) => T): Promise<T> {
    const operation = writing.then(async () => {
      const store = await openStore();
      const items = [...read(store)];
      const result = change(items);
      if (store.setAndFlush) await store.setAndFlush(KEY, items);
      else await store.set(KEY, items);
      // A disconnected window must not make a committed reply look like a failed save.
      try { onChange(); } catch (error) { console.warn("[practice] Could not refresh the inbox:", error); }
      return result;
    });
    writing = operation.then(() => undefined, () => undefined);
    return operation;
  }
  const enqueue = (input: PracticeSubmission) => update(items => {
    requireQueueSpace(items);
    const item = newItem(input);
    items.unshift(item);
    return item;
  });
  const retry = (rowId: string, lastRequestId: string, input: Pick<PracticeSubmission, "attempt" | "spoken">) => update(items => {
    const index = items.findIndex(item => item.id === rowId);
    const prior = items[index];
    if (!prior || prior.type !== "check" || requestId(prior) !== lastRequestId) {
      throw new Error("This practice request changed or was removed. Open the latest review in Inbox.");
    }
    const earlier = [...(prior.earlier ?? [])];
    const superseded = [...(prior.superseded ?? [])];
    const {createdAt, attempt, spoken, feedback} = prior;
    const previous = {id: lastRequestId, createdAt, attempt, ...(spoken !== undefined ? {spoken} : {})};
    if (feedback) earlier.push({...previous, feedback});
    else superseded.push(previous);
    if (superseded.length > MAX_SUPERSEDED) {
      throw new Error("This sentence already has 10 replaced answers. Wait for the current review or start a new sentence.");
    }
    if (earlier.length >= MAX_TRIES) throw new Error("This sentence already has 10 reviews. Start a new sentence.");
    // Replacing a pending try reuses its slot, retrying a completed check needs a new one.
    if (feedback) requireQueueSpace(items);
    // The backend owns the sentence, direction and history. Only the new answer comes from the renderer.
    const next = newItem({...prior, attempt: input?.attempt, spoken: input?.spoken});
    const item: PracticeItem = {...prior, ...next, id: rowId, requestId: next.id, earlier, superseded};
    delete item.feedback;
    if (next.spoken === undefined) delete item.spoken;
    items.splice(index, 1);
    items.unshift(item);
    return item;
  });
  const remove = (id: string) => update(items => {
    const index = items.findIndex(item => item.id === id);
    if (index < 0) throw new Error("This practice item was already removed.");
    items.splice(index, 1);
    return true;
  });
  const pending = async (limit: number, id?: string) => {
    const items = (await list()).filter(item => isPending(item) && (id === undefined || requestId(item) === id)).reverse();
    return {total: items.length, requests: items.slice(0, limit).map(describeRequest)};
  };
  const answer = (id: string, response: string) => update(items => {
    const index = items.findIndex(item => requestId(item) === id);
    const item = items[index];
    if (!item || !isPending(item)) throw new ToolError("This practice request is no longer pending.", 409);
    if (item.type === "generate") {
      const generated = parsePracticeSentence(response);
      if (!generated || Array.from(generated).length > 5000) {
        throw new ToolError("Return a JSON object with one short sentence in the sentence field.");
      }
      items[index] = {...item, generated};
    } else {
      const feedback = item.type === "map"
        ? parseWordMap(response, item.sentence)
        : parsePracticeFeedback(response, item.sentence, item.attempt);
      if (!feedback || Array.from(feedback.translation).length > 5000) {
        if (item.type === "map") throw new ToolError("Return JSON with a translation and word mappings for the submitted sentence.");
        throw new ToolError("Return JSON with a boolean correct, a translation, an explanation, changes and word mappings.");
      }
      items[index] = {...item, feedback};
    }
    return {id, answered: true};
  });
  return {list, enqueue, retry, remove, pending, answer};
}

export type PracticeTools = Pick<ReturnType<typeof createPracticeInbox>, "pending" | "answer">;
