import { describe, expect, test } from "bun:test";
import { OutsiderReplies, pickLine } from "../src/outsider.ts";

const LINES = ["Занят.", "Мимо.", "Не сейчас."];
const MIN = 60_000;
const STRANGER = "221773638772129792";
const OTHER = "300000000000000001";

function setup(cooldownMinutes = 60, random = () => 0) {
  let now = 1_000_000;
  const replies = new OutsiderReplies({ cooldownMinutes, replies: LINES }, () => now, random);
  return {
    replies,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("pickLine", () => {
  test("maps random() across the whole list", () => {
    expect(pickLine(LINES, () => 0)).toBe("Занят.");
    expect(pickLine(LINES, () => 0.5)).toBe("Мимо.");
    expect(pickLine(LINES, () => 0.999)).toBe("Не сейчас.");
  });

  test("clamps a random source that strays outside [0, 1)", () => {
    expect(pickLine(LINES, () => 1)).toBe("Не сейчас.");
    expect(pickLine(LINES, () => -0.2)).toBe("Занят.");
  });

  test("refuses an empty list", () => {
    expect(() => pickLine([], () => 0)).toThrow();
  });
});

describe("OutsiderReplies", () => {
  test("the first message from a person gets a line", () => {
    const { replies } = setup();
    expect(replies.take(STRANGER)).toBe("Занят.");
  });

  test("within the cooldown the same person gets nothing", () => {
    const { replies, advance } = setup(60);
    replies.take(STRANGER);
    advance(59 * MIN);
    expect(replies.take(STRANGER)).toBeNull();
  });

  test("after the cooldown the person gets a line again", () => {
    const { replies, advance } = setup(60);
    replies.take(STRANGER);
    advance(60 * MIN);
    expect(replies.take(STRANGER)).not.toBeNull();
  });

  test("cooldown is counted from the reply, not from the latest message", () => {
    const { replies, advance } = setup(10);
    replies.take(STRANGER);
    advance(9 * MIN);
    expect(replies.take(STRANGER)).toBeNull();
    advance(1 * MIN);
    expect(replies.take(STRANGER)).not.toBeNull();
  });

  test("each person has their own cooldown", () => {
    const { replies } = setup();
    expect(replies.take(STRANGER)).not.toBeNull();
    expect(replies.take(OTHER)).not.toBeNull();
    expect(replies.take(STRANGER)).toBeNull();
  });

  test("the line comes from the injected random source", () => {
    const { replies } = setup(60, () => 0.7);
    expect(replies.take(STRANGER)).toBe("Не сейчас.");
  });

  test("expired cooldowns are forgotten so memory stays small", () => {
    const { replies, advance } = setup(1);
    replies.take(STRANGER);
    replies.take(OTHER);
    expect(replies.size).toBe(2);
    advance(MIN);
    replies.take("300000000000000002");
    expect(replies.size).toBe(1);
  });
});
