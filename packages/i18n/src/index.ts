import type { Locale } from "@nova/types";
import en from "../locales/en/common.json" with { type: "json" };
import kk from "../locales/kk/common.json" with { type: "json" };
import ru from "../locales/ru/common.json" with { type: "json" };

export { LOCALES, isLocale, type Locale } from "@nova/types";

/** Russian is the source file: its shape defines the set of keys. */
export type Messages = typeof ru;

/**
 * Raw message trees per language. Web and mobile can feed these to any
 * i18n library; `translate` below is enough for simple cases and tests.
 */
export const resources: Record<Locale, Messages> = { kk, ru, en };

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Dot path to a string, for example `action.signIn`. */
export type MessageKey = Leaves<Messages>;

export type MessageParams = Readonly<Record<string, string | number>>;

/** Flattens a message tree into `{ "action.signIn": "Войти", ... }`. */
export function flattenMessages(tree: object, prefix = ""): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key}`;
    if (typeof value === "string") flat[path] = value;
    else if (value !== null && typeof value === "object") {
      Object.assign(flat, flattenMessages(value, `${path}.`));
    }
  }
  return flat;
}

const flat: Record<Locale, Record<string, string>> = {
  kk: flattenMessages(kk),
  ru: flattenMessages(ru),
  en: flattenMessages(en),
};

/** Returns the string for `key` in `locale`, filling `{name}` placeholders. */
export function translate(locale: Locale, key: MessageKey, params: MessageParams = {}): string {
  const template = flat[locale][key];
  if (template === undefined) return key;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}
