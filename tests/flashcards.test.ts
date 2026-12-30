import assert from "node:assert/strict";
import {afterEach, beforeEach, describe, it} from "node:test";
import {
  deckCards,
  dueCards,
  flashKeyAction,
  formatTimeUntil,
  isUndoKey,
  nextReviewText,
  returnCard,
  reviewWording,
  type CardEntry
} from "../renderer/utils/flashcards";

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const card = (word: string, updTime: number): CardEntry => [word, {level: 1, updTime}];

describe("dueCards", () => {
  it("keeps only cards whose time has come, most overdue first", () => {
    const cards = [card("b", NOW - DAY), card("later", NOW + 2 * DAY), card("a", NOW - 3 * DAY), card("now", NOW)];
    assert.deepEqual(dueCards(cards, NOW).map(([word]) => word), ["a", "b", "now"]);
  });

  it("is empty when nothing is due", () => {
    assert.deepEqual(dueCards([card("x", NOW + 1)], NOW), []);
  });
});

describe("deckCards", () => {
  const words = {
    new: {level: 0, updTime: 1}, known: {level: 2, updTime: 2}, learning: {level: 1, updTime: 4}, old: {level: 3, updTime: 3}
  };

  it("never makes a card of a New word, and keeps levels from older versions", () => {
    assert.deepEqual(deckCards(words, "all").map(([word]) => word), ["known", "old", "learning"]);
  });

  it("holds only Learning words when that is the choice", () => {
    assert.deepEqual(deckCards(words, "learning"), [["learning", {level: 1, updTime: 4}]]);
  });
});

describe("returnCard", () => {
  const cards = [card("a", 1), card("b", 2), card("c", 3)];

  it("goes back to a card still in the deck and shows its restored date", () => {
    assert.deepEqual(returnCard(cards, 2, card("a", 9)), {cards: [card("a", 9), cards[1], cards[2]], index: 0});
  });

  it("puts a card that left the deck before the one that was showing", () => {
    assert.deepEqual(returnCard(cards, 1, card("x", 9)), {cards: [cards[0], card("x", 9), cards[1], cards[2]], index: 1});
    assert.deepEqual(returnCard([], 4, card("x", 9)), {cards: [card("x", 9)], index: 0});
  });
});

describe("formatTimeUntil", () => {
  it("speaks in days, hours and minutes", () => {
    assert.equal(formatTimeUntil(NOW + 3 * DAY, NOW), "3 days");
    assert.equal(formatTimeUntil(NOW + 2 * DAY - HOUR, NOW), "2 days");
    assert.equal(formatTimeUntil(NOW + 5 * HOUR, NOW), "5 hours");
    assert.equal(formatTimeUntil(NOW + 20 * 60 * 1000, NOW), "20 minutes");
    assert.equal(formatTimeUntil(NOW + 1000, NOW), "1 minute");
  });

  it("calls about a day a day", () => {
    assert.equal(formatTimeUntil(NOW + DAY, NOW), "1 day");
    assert.equal(formatTimeUntil(NOW + 24 * HOUR - 10 * 60 * 1000, NOW), "1 day");
  });
});

describe("nextReviewText", () => {
  it("names the soonest upcoming card", () => {
    const cards = [card("a", NOW + 5 * DAY), card("b", NOW + 2 * DAY), card("c", NOW - DAY)];
    assert.equal(nextReviewText(cards, NOW), "Next review in 2 days");
  });

  it("is null when nothing is waiting", () => {
    assert.equal(nextReviewText([card("a", NOW - DAY)], NOW), null);
    assert.equal(nextReviewText([], NOW), null);
  });
});

describe("flashKeyAction", () => {
  it("shows the answer on Space, once", () => {
    assert.deepEqual(flashKeyAction(" ", false), {type: "show"});
    assert.equal(flashKeyAction(" ", true), null);
  });

  it("grades 1-4 as hard, good, easy, banish once the answer shows", () => {
    assert.deepEqual(flashKeyAction("1", true), {type: "grade", difficulty: "hard"});
    assert.deepEqual(flashKeyAction("2", true), {type: "grade", difficulty: "good"});
    assert.deepEqual(flashKeyAction("3", true), {type: "grade", difficulty: "easy"});
    assert.deepEqual(flashKeyAction("4", true), {type: "grade", difficulty: "banish"});
  });

  it("ignores grades before the answer and other keys", () => {
    assert.equal(flashKeyAction("2", false), null);
    assert.equal(flashKeyAction("5", true), null);
    assert.equal(flashKeyAction("a", true), null);
  });
});

describe("isUndoKey", () => {
  class Field { tagName = "DIV"; isContentEditable = false; }
  class Input extends Field { tagName = "INPUT"; type = "text"; }
  const globals = globalThis as Record<string, unknown>;
  const names = ["HTMLElement", "HTMLInputElement"];
  const before = names.map((name) => globals[name]);
  const press = (change: object = {}) => isUndoKey({
    key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false, target: null, ...change
  });
  beforeEach(() => { globals.HTMLElement = Field; globals.HTMLInputElement = Input; });
  afterEach(() => names.forEach((name, i) => {
    if (before[i] === undefined) delete globals[name];
    else globals[name] = before[i];
  }));

  it("takes back a grade once per press", () => {
    assert.ok(press() && press({key: "Z"}) && press({target: new Field()}));
    for (const change of [{ctrlKey: false}, {shiftKey: true}, {altKey: true}, {repeat: true}, {key: "x"}]) assert.ok(!press(change));
  });

  it("leaves a note and other text fields their own undo", () => {
    assert.ok(!press({target: new Input()}));
    assert.ok(!press({target: Object.assign(new Field(), {tagName: "TEXTAREA"})}));
    assert.ok(!press({target: Object.assign(new Field(), {isContentEditable: true})}));
  });
});

describe("reviewWording", () => {
  it("says Review in … for a future date", () => {
    assert.equal(reviewWording(NOW + 3 * DAY, NOW, "3 days from now"), "Review in 3 days");
    assert.equal(reviewWording(NOW + 90 * 60 * 1000, NOW, "x"), "Review in 2 hours");
  });

  it("keeps Learned … ago for a past date", () => {
    assert.equal(reviewWording(NOW - 2 * DAY, NOW, "2 days ago"), "Learned 2 days ago");
  });
});
