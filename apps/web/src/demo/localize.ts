/**
 * Demo data in the interface language (FE7, A27). The fixture is the seed's output and
 * stays in Russian (an API test compares the two), so the mock API translates on the way
 * out instead, by the request's `Accept-Language`:
 *
 * - subject, term and building names from the table below (Russian text is the key);
 * - people's names stay Cyrillic in Kazakh and Russian and are transliterated for English.
 *
 * A real API answers with whatever the university typed in; only the demo does this.
 */

export type DemoLocale = "kk" | "ru" | "en";

/** Russian name in the fixture → Kazakh and English. `localize.test.ts` checks every one is here. */
export const NAMES: Readonly<Record<string, { kk: string; en: string }>> = {
  // Subjects
  "Алгоритмы и структуры данных": {
    kk: "Алгоритмдер және деректер құрылымдары",
    en: "Algorithms and Data Structures",
  },
  "Базы данных": { kk: "Деректер қорлары", en: "Databases" },
  "Разработка веб-приложений": {
    kk: "Веб-қосымшаларды әзірлеу",
    en: "Web Application Development",
  },
  "Проектирование программного обеспечения": {
    kk: "Бағдарламалық қамтамасыз етуді жобалау",
    en: "Software Design",
  },
  "Основы программирования": { kk: "Бағдарламалау негіздері", en: "Programming Fundamentals" },
  "Объектно-ориентированное программирование": {
    kk: "Объектіге бағытталған бағдарламалау",
    en: "Object-Oriented Programming",
  },
  "Операционные системы": { kk: "Операциялық жүйелер", en: "Operating Systems" },
  "Компьютерные сети": { kk: "Компьютерлік желілер", en: "Computer Networks" },
  "Машинное обучение": { kk: "Машиналық оқыту", en: "Machine Learning" },
  "Математический анализ": { kk: "Математикалық талдау", en: "Calculus" },
  "Математический анализ I": { kk: "Математикалық талдау I", en: "Calculus I" },
  "Линейная алгебра": { kk: "Сызықтық алгебра", en: "Linear Algebra" },
  "Дискретная математика": { kk: "Дискретті математика", en: "Discrete Mathematics" },
  "Теория вероятностей и статистика": {
    kk: "Ықтималдықтар теориясы және статистика",
    en: "Probability and Statistics",
  },
  "Казахский язык": { kk: "Қазақ тілі", en: "Kazakh" },
  "Английский язык": { kk: "Ағылшын тілі", en: "English" },
  "Современная история Казахстана": {
    kk: "Қазақстанның қазіргі заман тарихы",
    en: "Modern History of Kazakhstan",
  },
  Философия: { kk: "Философия", en: "Philosophy" },
  // Faculty and departments
  "Факультет информационных технологий": {
    kk: "Ақпараттық технологиялар факультеті",
    en: "Faculty of Information Technology",
  },
  "Кафедра программной инженерии": {
    kk: "Бағдарламалық инженерия кафедрасы",
    en: "Department of Software Engineering",
  },
  "Кафедра компьютерных наук": {
    kk: "Компьютерлік ғылымдар кафедрасы",
    en: "Department of Computer Science",
  },
  "Кафедра математики": { kk: "Математика кафедрасы", en: "Department of Mathematics" },
  "Кафедра языков": { kk: "Тілдер кафедрасы", en: "Department of Languages" },
  "Кафедра социально-гуманитарных дисциплин": {
    kk: "Әлеуметтік-гуманитарлық пәндер кафедрасы",
    en: "Department of Social Sciences and Humanities",
  },
  // Terms
  "Весенний семестр 2026": { kk: "2026 жылғы көктемгі семестр", en: "Spring term 2026" },
  "Осенний семестр 2026": { kk: "2026 жылғы күзгі семестр", en: "Autumn term 2026" },
  // The onboarding account's placeholder name (accounts.ts)
  "Новый преподаватель (демо онбординга)": {
    kk: "Жаңа оқытушы (онбординг демосы)",
    en: "New teacher (onboarding demo)",
  },
  // Buildings
  "Главный корпус": { kk: "Бас корпус", en: "Main building" },
  "Лабораторный корпус": { kk: "Зертханалық корпус", en: "Laboratory building" },
  // Student profiles
  "Делаю веб-приложения и люблю порядок в базах данных. Ищу команду на хакатон.": {
    kk: "Веб-қосымшалар жасаймын, деректер қорындағы тәртіпті ұнатамын. Хакатонға команда іздеймін.",
    en: "I build web apps and like tidy databases. Looking for a hackathon team.",
  },
  "Где автобус": { kk: "Автобус қайда", en: "Where is the bus" },
  "Карта автобусов города: показывает, когда придёт следующий.": {
    kk: "Қала автобустарының картасы: келесісі қашан келетінін көрсетеді.",
    en: "A map of city buses that shows when the next one comes.",
  },
  "Конспекты группы": { kk: "Топ конспектілері", en: "Group notes" },
  "Общий поиск по конспектам. Делали втроём за один семестр.": {
    kk: "Конспектілер бойынша ортақ іздеу. Үшеуміз бір семестрде жасадық.",
    en: "Shared search over lecture notes. Three of us built it in one term.",
  },
  "Пишу на Python и объясняю алгоритмы одногруппникам перед рубежным контролем.": {
    kk: "Python тілінде жазамын, межелік бақылау алдында топтастарыма алгоритмдерді түсіндіремін.",
    en: "I write Python and explain algorithms to my group before midterms.",
  },
  "Бот-напоминалка": { kk: "Еске салғыш бот", en: "Reminder bot" },
  "Пишет про дедлайны за день до сдачи.": {
    kk: "Дедлайн туралы бір күн бұрын жазады.",
    en: "Writes about deadlines the day before they are due.",
  },
  "Компьютерные сети и железо. Собрал дома сервер из старого ноутбука.": {
    kk: "Компьютерлік желілер мен техника. Үйде ескі ноутбуктан сервер құрастырдым.",
    en: "Networks and hardware. Built a home server out of an old laptop.",
  },
  "Рисую интерфейсы и проверяю их на живых людях.": {
    kk: "Интерфейстер салып, оларды нақты адамдармен тексеремін.",
    en: "I draw interfaces and test them with real people.",
  },
  "Меню столовой": { kk: "Асхана мәзірі", en: "Canteen menu" },
  "Прототип: что сегодня на обед и большая ли очередь.": {
    kk: "Прототип: бүгін түскі асқа не бар және кезек ұзын ба.",
    en: "A prototype: what is for lunch today and how long the queue is.",
  },
};

// Russian and Kazakh Cyrillic → Latin, close to how Kazakhstan passports spell names
// (Ахметов → Akhmetov, Жанна → Zhanna, Ерлан → Yerlan).
const LATIN: Readonly<Record<string, string>> = {
  а: "a",
  ә: "a",
  б: "b",
  в: "v",
  г: "g",
  ғ: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "zh",
  з: "z",
  и: "i",
  і: "i",
  й: "y",
  к: "k",
  қ: "k",
  л: "l",
  м: "m",
  н: "n",
  ң: "ng",
  о: "o",
  ө: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ұ: "u",
  ү: "u",
  ф: "f",
  х: "kh",
  һ: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/** "Ермеков Асхат Бауржанович" → "Yermekov Askhat Baurzhanovich". Latin text passes through. */
export function transliterate(text: string): string {
  let out = "";
  let wordStart = true;
  for (const char of text) {
    const lower = char.toLowerCase();
    let latin = LATIN[lower];
    if (latin === undefined) {
      out += char;
      wordStart = !/\p{L}/u.test(char);
      continue;
    }
    // A word-initial "е" sounds "йе": Ерлан → Yerlan, Елена → Yelena.
    if (lower === "е" && wordStart) latin = "ye";
    if (char !== lower && latin) latin = latin.charAt(0).toUpperCase() + latin.slice(1);
    out += latin;
    wordStart = false;
  }
  return out;
}

/** The language a request asked for; anything unknown gets the fixture's Russian. */
export function localeOf(headers: Headers): DemoLocale {
  const tag = (headers.get("accept-language") ?? "").trim().slice(0, 2).toLowerCase();
  return tag === "kk" || tag === "en" ? tag : "ru";
}

/** A person's name as the interface shows it. */
export function personName(name: string, locale: DemoLocale): string {
  if (locale === "ru") return name;
  const known = NAMES[name]?.[locale];
  if (known) return known;
  return locale === "en" ? transliterate(name) : name;
}

/** A subject, term or building name as the interface shows it. */
export function placeName(name: string, locale: DemoLocale): string {
  if (locale === "ru") return name;
  return NAMES[name]?.[locale] ?? name;
}

const PERSON_KEYS = new Set(["full_name", "curator_name", "actor_name"]);
// `about` and `title` are the demo profiles (DF5); text a visitor types is not in the table.
const NAME_KEYS = new Set(["name", "building_name", "about", "title"]);

/** A copy of a mock API answer with every name in the requested language. */
export function localizeBody<T>(value: T, locale: DemoLocale): T {
  if (locale === "ru") return value;
  return walk(value, locale) as T;
}

function walk(value: unknown, locale: DemoLocale): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(item, locale));
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (typeof field === "string" && PERSON_KEYS.has(key)) out[key] = personName(field, locale);
    else if (typeof field === "string" && NAME_KEYS.has(key)) out[key] = placeName(field, locale);
    else out[key] = walk(field, locale);
  }
  return out;
}
