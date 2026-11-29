// Чистая логика: что нужно сделать, чтобы каналы категории совпали с layout.json.
// Без сети, чтобы её можно было проверить тестами.

export const TEXT_CHANNEL = 0;

/**
 * @param {{categoryId: string, channels: {name: string, topic?: string, pin?: string}[], legacy?: {name: string, id: string}[]}} layout
 * @param {{id: string, name: string, type: number, parent_id?: string|null, topic?: string|null, permission_overwrites?: unknown[]}[]} existing
 * @param {{deleteLegacy?: string[]}} [opts] имена устаревших каналов, удаление которых подтверждено явно
 */
export function plan(layout, existing, opts = {}) {
  const category = existing.find((c) => c.id === layout.categoryId);
  if (!category) throw new Error(`категория ${layout.categoryId} не найдена на сервере`);
  const inCategory = existing.filter((c) => c.parent_id === layout.categoryId);
  const actions = [];

  for (const want of layout.channels) {
    const have = inCategory.find((c) => c.name === want.name && c.type === TEXT_CHANNEL);
    if (!have) {
      actions.push({
        kind: "create",
        name: want.name,
        body: {
          name: want.name,
          type: TEXT_CHANNEL,
          parent_id: layout.categoryId,
          topic: want.topic ?? "",
          permission_overwrites: category.permission_overwrites ?? [],
        },
        pin: want.pin ?? null,
      });
    } else if ((want.topic ?? "") !== (have.topic ?? "")) {
      actions.push({
        kind: "topic",
        name: want.name,
        id: have.id,
        body: { topic: want.topic ?? "" },
      });
    }
  }

  const confirmed = new Set(opts.deleteLegacy ?? []);
  for (const old of layout.legacy ?? []) {
    const have = existing.find((c) => c.id === old.id);
    if (!have) continue;
    if (have.name !== old.name)
      throw new Error(`канал ${old.id} называется «${have.name}», а не «${old.name}» — не трогаю`);
    actions.push(
      confirmed.has(old.name)
        ? { kind: "delete", name: old.name, id: old.id }
        : { kind: "keep-legacy", name: old.name, id: old.id },
    );
  }
  return actions;
}
