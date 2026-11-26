import { test } from "node:test";
import assert from "node:assert/strict";
import { plan } from "./plan.mjs";

const layout = {
  categoryId: "cat",
  channels: [
    { name: "tasks", topic: "задачи", pin: "правила" },
    { name: "pr", topic: "PR" },
  ],
  legacy: [{ name: "ken-3", id: "k3" }],
};
const category = {
  id: "cat",
  name: "Zofu · ИИ",
  type: 4,
  permission_overwrites: [{ id: "everyone", type: 0, deny: "1024", allow: "0" }],
};

test("создаёт недостающий канал с правами категории и закрепом", () => {
  const actions = plan(layout, [
    category,
    { id: "p", name: "pr", type: 0, parent_id: "cat", topic: "PR" },
  ]);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].kind, "create");
  assert.equal(actions[0].body.parent_id, "cat");
  assert.deepEqual(actions[0].body.permission_overwrites, category.permission_overwrites);
  assert.equal(actions[0].pin, "правила");
});

test("обновляет только тему у существующего канала", () => {
  const actions = plan(layout, [
    category,
    { id: "t", name: "tasks", type: 0, parent_id: "cat", topic: "старое" },
    { id: "p", name: "pr", type: 0, parent_id: "cat", topic: "PR" },
  ]);
  assert.deepEqual(actions, [{ kind: "topic", name: "tasks", id: "t", body: { topic: "задачи" } }]);
});

test("канал с тем же именем в другой категории не считается", () => {
  const actions = plan(layout, [
    category,
    { id: "x", name: "tasks", type: 0, parent_id: "other" },
    { id: "p", name: "pr", type: 0, parent_id: "cat", topic: "PR" },
  ]);
  assert.equal(actions[0].kind, "create");
});

test("устаревший канал удаляется только с явным подтверждением", () => {
  const base = [
    category,
    { id: "t", name: "tasks", type: 0, parent_id: "cat", topic: "задачи" },
    { id: "p", name: "pr", type: 0, parent_id: "cat", topic: "PR" },
    { id: "k3", name: "ken-3", type: 0, parent_id: "cat" },
  ];
  assert.deepEqual(plan(layout, base), [{ kind: "keep-legacy", name: "ken-3", id: "k3" }]);
  assert.deepEqual(plan(layout, base, { deleteLegacy: ["ken-3"] }), [
    { kind: "delete", name: "ken-3", id: "k3" },
  ]);
});

test("не удаляет канал, если по ID лежит канал с другим именем", () => {
  const base = [category, { id: "k3", name: "important", type: 0, parent_id: "cat" }];
  assert.throws(() => plan(layout, base, { deleteLegacy: ["ken-3"] }), /не трогаю/);
});

test("падает, если категории нет", () => {
  assert.throws(() => plan(layout, []), /не найдена/);
});
