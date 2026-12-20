import type { Locale } from "@nova/types";
import enCommon from "../locales/en/common.json" with { type: "json" };
import enHomeAdmin from "../locales/en/home-admin.json" with { type: "json" };
import enHomeCurator from "../locales/en/home-curator.json" with { type: "json" };
import enHomeStudent from "../locales/en/home-student.json" with { type: "json" };
import enHomeTeacher from "../locales/en/home-teacher.json" with { type: "json" };
import enMobile from "../locales/en/mobile.json" with { type: "json" };
import enProfile from "../locales/en/profile.json" with { type: "json" };
import enRating from "../locales/en/rating.json" with { type: "json" };
import enShop from "../locales/en/shop.json" with { type: "json" };
import kkCommon from "../locales/kk/common.json" with { type: "json" };
import kkHomeAdmin from "../locales/kk/home-admin.json" with { type: "json" };
import kkHomeCurator from "../locales/kk/home-curator.json" with { type: "json" };
import kkHomeStudent from "../locales/kk/home-student.json" with { type: "json" };
import kkHomeTeacher from "../locales/kk/home-teacher.json" with { type: "json" };
import kkMobile from "../locales/kk/mobile.json" with { type: "json" };
import kkProfile from "../locales/kk/profile.json" with { type: "json" };
import kkRating from "../locales/kk/rating.json" with { type: "json" };
import kkShop from "../locales/kk/shop.json" with { type: "json" };
import ruCommon from "../locales/ru/common.json" with { type: "json" };
import ruHomeAdmin from "../locales/ru/home-admin.json" with { type: "json" };
import ruHomeCurator from "../locales/ru/home-curator.json" with { type: "json" };
import ruHomeStudent from "../locales/ru/home-student.json" with { type: "json" };
import ruHomeTeacher from "../locales/ru/home-teacher.json" with { type: "json" };
import ruMobile from "../locales/ru/mobile.json" with { type: "json" };
import ruProfile from "../locales/ru/profile.json" with { type: "json" };
import ruRating from "../locales/ru/rating.json" with { type: "json" };
import ruShop from "../locales/ru/shop.json" with { type: "json" };

/*
 * Each role's home page keeps its strings in its own file (`home-<role>.json`, one
 * top-level key `home<Role>`), so parallel work on different roles never touches the
 * same file. They are merged here into the one dictionary per language.
 */
const ru = {
  ...ruCommon,
  ...ruHomeCurator,
  ...ruHomeTeacher,
  ...ruHomeStudent,
  ...ruHomeAdmin,
  ...ruProfile,
  ...ruRating,
  ...ruShop,
  ...ruMobile,
};
const kk: typeof ru = {
  ...kkCommon,
  ...kkHomeCurator,
  ...kkHomeTeacher,
  ...kkHomeStudent,
  ...kkHomeAdmin,
  ...kkProfile,
  ...kkRating,
  ...kkShop,
  ...kkMobile,
};
const en: typeof ru = {
  ...enCommon,
  ...enHomeCurator,
  ...enHomeTeacher,
  ...enHomeStudent,
  ...enHomeAdmin,
  ...enProfile,
  ...enRating,
  ...enShop,
  ...enMobile,
};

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
