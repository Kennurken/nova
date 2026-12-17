import { describe, expect, it } from "vitest";
import { localeOf, localizeBody, NAMES, personName, placeName, transliterate } from "./localize";
import raw from "./university.json";

describe("demo names in three languages", () => {
  it("has Kazakh and English for every subject, term and building in the fixture", () => {
    const names = [
      ...raw.subjects.map((s) => s.name),
      ...raw.terms.map((t) => t.name),
      ...raw.faculties.map((f) => f.name),
      ...raw.departments.map((d) => d.name),
      ...raw.rooms.map((r) => r.building_name),
      ...raw.profiles.flatMap((p) => [
        p.about,
        ...p.projects.flatMap((project) => [project.title, project.about]),
      ]),
    ];
    const missing = [...new Set(names)].filter((name) => !NAMES[name]?.kk || !NAMES[name]?.en);
    expect(missing).toEqual([]);
  });

  it("transliterates every person's name to plain Latin for English", () => {
    const people = [...raw.staff, ...raw.students].map((p) => transliterate(p.full_name));
    expect(people.filter((name) => /[^A-Za-z' -]/.test(name))).toEqual([]);
  });

  it("spells names close to Kazakhstan passports", () => {
    expect(transliterate("Ермеков Асхат Бауржанович")).toBe("Yermekov Askhat Baurzhanovich");
    expect(transliterate("Ахметов Алихан")).toBe("Akhmetov Alikhan");
    expect(transliterate("Соколова Ирина Викторовна")).toBe("Sokolova Irina Viktorovna");
    expect(transliterate("Морозов Дмитрий Игоревич")).toBe("Morozov Dmitriy Igorevich");
    expect(transliterate("Жаксыбек Нурлан")).toBe("Zhaksybek Nurlan");
    expect(transliterate("Әлібек Құдайберген-Өмір")).toBe("Alibek Kudaybergen-Omir");
    expect(transliterate("Ли Ю")).toBe("Li Yu");
    expect(transliterate("Nova University")).toBe("Nova University");
  });

  it("reads the language from Accept-Language and falls back to Russian", () => {
    expect(localeOf(new Headers({ "Accept-Language": "kk" }))).toBe("kk");
    expect(localeOf(new Headers({ "Accept-Language": "en-US,en;q=0.9" }))).toBe("en");
    expect(localeOf(new Headers({ "Accept-Language": "de" }))).toBe("ru");
    expect(localeOf(new Headers())).toBe("ru");
  });

  it("keeps people Cyrillic in Kazakh and Russian, and unknown names as they are", () => {
    expect(personName("Ким Виктор Сергеевич", "kk")).toBe("Ким Виктор Сергеевич");
    expect(personName("Ким Виктор Сергеевич", "en")).toBe("Kim Viktor Sergeevich");
    expect(personName("Новый преподаватель (демо онбординга)", "en")).toBe(
      "New teacher (onboarding demo)",
    );
    expect(placeName("Базы данных", "kk")).toBe("Деректер қорлары");
    expect(placeName("Базы данных", "ru")).toBe("Базы данных");
    expect(placeName("101", "en")).toBe("101");
  });

  it("translates names anywhere in an answer and leaves everything else alone", () => {
    const lesson = {
      id: "l1",
      subject: { id: "s1", code: "DB", name: "Базы данных" },
      teacher: { id: "t1", full_name: "Абенов Ерлан Маратович" },
      room: { id: "r1", name: "101", building_name: "Главный корпус" },
      group: { id: "g1", code: "SE-24-1" },
      history: [{ actor_name: "Волков Сергей Павлович", reason: "Опечатка" }],
      curator_name: null,
    };
    expect(localizeBody(lesson, "en")).toEqual({
      ...lesson,
      subject: { ...lesson.subject, name: "Databases" },
      teacher: { ...lesson.teacher, full_name: "Abenov Yerlan Maratovich" },
      room: { ...lesson.room, building_name: "Main building" },
      history: [{ actor_name: "Volkov Sergey Pavlovich", reason: "Опечатка" }],
    });
    expect(localizeBody(lesson, "ru")).toBe(lesson);
  });
});
