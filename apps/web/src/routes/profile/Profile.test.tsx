import { ApiError, type ProfileOut } from "@nova/api-client";
import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { squareOf } from "../../lib/photo";
import { renderWithProviders } from "../../test/render";
import { checkDraft, draftOf } from "./draft";
import { Profile } from "./Profile";
import { shownContact } from "./contact";

const { profilesApi, squarePhoto } = vi.hoisted(() => ({
  profilesApi: { get: vi.fn(), save: vi.fn(), savePhoto: vi.fn(), removePhoto: vi.fn() },
  squarePhoto: vi.fn(),
}));
vi.mock("../../lib/authStore", () => ({ profilesApi }));
vi.mock("../../lib/photo", async (original) => ({ ...(await original<object>()), squarePhoto }));

const EMPTY: ProfileOut = {
  student_id: "s1",
  full_name: "Ахметова Асель",
  group_code: "SE-24-1",
  course: 2,
  department: { code: "SE", name: "Кафедра программной инженерии" },
  faculty: { code: "IT", name: "Факультет информационных технологий" },
  about: "",
  photo: null,
  contacts: { github: null, linkedin: null, telegram: null, whatsapp: null },
  projects: [],
  cosmetics: { theme: null, frame: null, portfolio: null },
};
const FULL: ProfileOut = {
  ...EMPTY,
  about: "Ищу команду.",
  contacts: {
    ...EMPTY.contacts,
    github: { value: "octocat", public: true },
    whatsapp: { value: "77001234567", public: false },
  },
  projects: [{ title: "Где автобус", about: "Карта", url: "https://www.example.com/bus" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  profilesApi.get.mockResolvedValue(FULL);
  profilesApi.save.mockImplementation(() => Promise.resolve(FULL));
});

async function openForm(profile: ProfileOut = FULL) {
  profilesApi.get.mockResolvedValue(profile);
  const onDirty = vi.fn();
  renderWithProviders(<Profile studentId="s1" own onDirty={onDirty} />);
  await userEvent.click(await screen.findByRole("button", { name: /Изменить|Заполнить/ }));
  return { onDirty };
}

describe("Profile", () => {
  it("shows the person, their words, work and contacts as safe links", async () => {
    renderWithProviders(<Profile studentId="s1" own={false} />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Ахметова Асель");
    expect(screen.getByText("SE-24-1, 2 курс")).toBeTruthy();
    const github = screen.getByRole("link", { name: /octocat/ });
    expect(github.getAttribute("href")).toEqual("https://github.com/octocat");
    expect(github.getAttribute("rel")).toEqual(expect.stringContaining("noopener"));
    expect(screen.getByRole("link", { name: /открыть проект/i }).getAttribute("href")).toEqual(
      "https://www.example.com/bus",
    );
    expect(screen.queryByRole("button", { name: "Изменить профиль" })).toBeNull();
  });

  it("shows the worn frame as a ring on the avatar, and the theme and portfolio as labels", async () => {
    profilesApi.get.mockResolvedValue({
      ...FULL,
      cosmetics: { theme: "theme.midnight", frame: "frame.gold", portfolio: "portfolio.grid" },
    });
    renderWithProviders(<Profile studentId="s1" own={false} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Тема: Ночь")).toBeTruthy();
    expect(screen.getByText("Портфолио: Сетка")).toBeTruthy();
    const avatar = document.querySelector(
      'span[aria-hidden="true"][translate="no"]',
    ) as HTMLElement;
    expect(avatar.className).toContain("--color-gold)");
  });

  it.each(["minimal", "grid", "magazine", "gallery"])(
    "lays the projects out in the %s look, every one with its words and link",
    async (look) => {
      const projects = [
        ...FULL.projects,
        { title: "Конспекты группы", about: "Общий поиск", url: null },
        { title: "Бот-напоминалка", about: "", url: null },
      ];
      profilesApi.get.mockResolvedValue({
        ...FULL,
        projects,
        cosmetics: { theme: null, frame: null, portfolio: `portfolio.${look}` },
      });
      const { container } = renderWithProviders(<Profile studentId="s1" own={false} />);
      await screen.findByRole("heading", { level: 1 });
      const list = container.querySelector(`[data-look="${look}"]`) as HTMLElement;
      const titles = within(list).getAllByRole("heading", { level: 3 });
      expect(titles.map((title) => title.textContent)).toEqual(projects.map((p) => p.title));
      expect(within(list).getByText("Общий поиск")).toBeTruthy();
      expect(within(list).getByRole("link", { name: /открыть проект/i })).toBeTruthy();
    },
  );

  it("keeps the plain list for a look the web does not know", async () => {
    profilesApi.get.mockResolvedValue({
      ...FULL,
      cosmetics: { theme: null, frame: null, portfolio: "portfolio.gone" },
    });
    const { container } = renderWithProviders(<Profile studentId="s1" own={false} />);
    expect(await screen.findByRole("heading", { level: 3, name: "Где автобус" })).toBeTruthy();
    expect(container.querySelector("[data-look]")).toBeNull();
  });

  it("takes the colours of the owner's theme for this page only", async () => {
    profilesApi.get.mockResolvedValue({
      ...FULL,
      cosmetics: { theme: "theme.cosmos", frame: null, portfolio: null },
    });
    renderWithProviders(<Profile studentId="s1" own={false} />);
    const cover = await screen.findByTestId("profile-cover");
    expect(cover.parentElement?.dataset["skin"]).toBe("cosmos");
    expect(document.documentElement.dataset["skin"]).toBeUndefined();
  });

  it("draws no ring and no labels without any cosmetics worn", async () => {
    renderWithProviders(<Profile studentId="s1" own={false} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/^Тема:/)).toBeNull();
    expect(screen.queryByText(/^Портфолио:/)).toBeNull();
    const avatar = document.querySelector(
      'span[aria-hidden="true"][translate="no"]',
    ) as HTMLElement;
    expect(avatar.className).not.toContain("ring-");
    expect(screen.queryByTestId("profile-cover")).toBeNull();
  });

  it("tells the owner which contacts nobody else sees", async () => {
    renderWithProviders(<Profile studentId="s1" own />);
    const row = (await screen.findByText("WhatsApp")).closest("div") as HTMLElement;
    expect(within(row).getByText("Видно только вам")).toBeTruthy();
    expect(within(row).getByRole("link", { name: /\+7 700 123 45 67/ })).toBeTruthy();
  });

  it("invites the owner to fill an empty profile, and is brief about somebody else's", async () => {
    profilesApi.get.mockResolvedValue(EMPTY);
    const { unmount } = renderWithProviders(<Profile studentId="s1" own />);
    expect(await screen.findByRole("button", { name: "Заполнить профиль" })).toBeTruthy();
    unmount();
    renderWithProviders(<Profile studentId="s1" own={false} />);
    expect(await screen.findByText("Пока ничего не написано.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([404, 422])("says the profile is not found on %d", async (status) => {
    profilesApi.get.mockRejectedValue(new ApiError(status, "no"));
    renderWithProviders(<Profile studentId="s1" own={false} />);
    expect(await screen.findByRole("heading", { name: "Профиль не найден" })).toBeTruthy();
  });

  it("offers a retry when loading fails", async () => {
    profilesApi.get.mockRejectedValueOnce(new ApiError(0, "offline"));
    renderWithProviders(<Profile studentId="s1" own={false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Ищу команду.")).toBeTruthy();
  });
});

describe("ProfileForm", () => {
  it("saves everything at once and returns to the page", async () => {
    await openForm(EMPTY);
    await userEvent.type(screen.getByLabelText("О себе"), "Пишу на Go");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Telegram" }),
      "https://t.me/nova_demo",
    );
    const telegram = screen.getByRole("group", { name: "Telegram" });
    const show = within(telegram).getByRole("checkbox", { name: "Показывать другим" });
    expect((show as HTMLInputElement).checked).toBe(false); // hidden unless asked
    await userEvent.click(show);
    await userEvent.click(screen.getByRole("button", { name: "Добавить проект" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Название")));
    await userEvent.type(screen.getByLabelText("Название"), "Бот");
    await userEvent.click(screen.getByRole("button", { name: "Добавить проект" })); // left blank
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    expect(profilesApi.save).toHaveBeenCalledWith({
      about: "Пишу на Go",
      contacts: { telegram: { value: "nova_demo", public: true } },
      projects: [{ title: "Бот", about: "", url: null }],
    });
    expect(document.activeElement).toBe(
      await screen.findByRole("heading", { level: 1, name: "Ахметова Асель" }),
    );
  });

  it("marks what is wrong, keeps the text and sends nothing", async () => {
    await openForm(EMPTY);
    const github = screen.getByRole("textbox", { name: "GitHub" });
    await userEvent.type(github, "octo cat");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(profilesApi.save).not.toHaveBeenCalled();
    expect(screen.getByText(/github\.com\/имя/)).toBeTruthy();
    expect(github.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(github));
    await userEvent.type(github, "x");
    expect(github.hasAttribute("aria-invalid")).toBe(false);
  });

  it("keeps the text when the server cannot be reached", async () => {
    profilesApi.save.mockRejectedValue(new ApiError(0, "offline"));
    await openForm();
    await userEvent.type(screen.getByLabelText("О себе"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByText(/Не удалось сохранить/)).toBeTruthy();
    expect((screen.getByLabelText("О себе") as HTMLTextAreaElement).value).toBe("Ищу команду.!");
  });

  it("asks before unsaved text is thrown away", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { onDirty } = await openForm();
    await userEvent.type(screen.getByLabelText("О себе"), "!");
    expect(onDirty).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByRole("button", { name: "Отмена" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("О себе")).toBeTruthy();
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole("button", { name: "Отмена" }));
    expect(await screen.findByText("Ищу команду.")).toBeTruthy();
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it("saves a photo at once, and says so when the file is not a picture", async () => {
    await openForm();
    const input = screen.getByLabelText("Фото", { selector: "input" });
    const file = new File(["x"], "me.png", { type: "image/png" });
    squarePhoto.mockRejectedValueOnce(new Error("not a picture"));
    await userEvent.upload(input, file);
    expect(await screen.findByText(/Не удалось прочитать файл/)).toBeTruthy();
    expect(profilesApi.savePhoto).not.toHaveBeenCalled();

    squarePhoto.mockResolvedValueOnce("data:image/jpeg;base64,small");
    profilesApi.savePhoto.mockResolvedValue({ photo: "data:image/jpeg;base64,clean" });
    await userEvent.upload(input, file);
    expect(
      (await screen.findByRole("img", { name: "Фото: Ахметова Асель" })).getAttribute("src"),
    ).toEqual("data:image/jpeg;base64,clean");
    await userEvent.click(screen.getByRole("button", { name: "Удалить фото" }));
    await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
  });
});

describe("the rules around the form", () => {
  it("saving an untouched profile changes nothing", () => {
    expect(checkDraft(draftOf(FULL))).toEqual({
      body: {
        about: FULL.about,
        contacts: {
          github: { value: "octocat", public: true },
          whatsapp: { value: "77001234567", public: false },
        },
        projects: FULL.projects,
      },
    });
  });

  it("writes phone numbers the way people read them", () => {
    expect(shownContact("whatsapp", "77001234567")).toBe("+7 700 123 45 67");
    expect(shownContact("whatsapp", "905551234567")).toBe("+905551234567");
    expect(shownContact("telegram", "nova_demo")).toBe("@nova_demo");
  });

  it("crops to the centre", () => {
    expect(squareOf(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(squareOf(300, 400)).toEqual({ x: 0, y: 50, side: 300 });
  });
});
