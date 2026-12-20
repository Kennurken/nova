import { ApiError } from "@nova/api-client";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { clearToasts, Toaster } from "../../ui/Toast";
import { MapEditor } from "./MapEditor";

const { structureApi } = vi.hoisted(() => ({
  structureApi: {
    listBuildings: vi.fn(),
    listRooms: vi.fn(),
    listFloorPlans: vi.fn(),
    putFloorPlan: vi.fn(),
    createRoom: vi.fn(),
    deleteRoom: vi.fn(),
  },
}));
vi.mock("../../lib/authStore", () => ({ structureApi }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

const B = "b-main";
const stored = {
  building_id: B,
  floor: 1,
  width: 300,
  height: 150,
  revision: 4,
  updated_at: "2026-12-01T09:00:00Z",
  shapes: [
    { id: "s1", kind: "room", x: 20, y: 20, w: 90, h: 70, room_id: "r101", label: null },
    { id: "s2", kind: "corridor", x: 20, y: 90, w: 200, h: 30, room_id: null, label: null },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  structureApi.listBuildings.mockResolvedValue([{ id: B, name: "Главный корпус" }]);
  structureApi.listRooms.mockResolvedValue([
    { id: "r101", building_id: B, name: "101" },
    { id: "r102", building_id: B, name: "102" },
  ]);
  structureApi.listFloorPlans.mockResolvedValue([stored]);
  structureApi.putFloorPlan.mockImplementation(async (_b, floor, body) => ({
    ...body,
    building_id: B,
    floor,
    revision: body.revision + 1,
    updated_at: "2026-12-09T10:00:00Z",
  }));
});

describe("MapEditor", () => {
  it("drafts the floor from room numbers when a building has no stored plan yet (B6)", async () => {
    structureApi.listFloorPlans.mockRejectedValue(new Error("not built on this server"));
    renderWithProviders(<MapEditor />);
    expect(
      await screen.findByText(
        "Этаж ещё не нарисован: это черновик по номерам аудиторий. Сохраните, и он станет планом.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists the floor's layers and the rooms not yet placed", async () => {
    renderWithProviders(<MapEditor />);
    const layers = await screen.findByRole("list", { name: "Слои" });
    expect(layers.textContent).toContain("101");
    expect(layers.textContent).toContain("Коридор");
    expect(screen.getByRole("button", { name: "Аудитория 102" })).toBeTruthy();
    expect(screen.getByText("Изменений нет")).toBeTruthy();
  });

  it("adds a shape from the keyboard, edits it, undoes, and saves with the revision", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <MapEditor />
        <Toaster />
      </>,
    );
    await screen.findByRole("list", { name: "Слои" });
    // A keyboard press on a palette tile places the shape at once (WCAG 2.5.7).
    fireEvent.click(screen.getByRole("button", { name: "Лестница" }), { detail: 0 });
    expect(screen.getByText("Добавлено 1, изменено 0, удалено 0")).toBeTruthy();
    const width = screen.getByLabelText("Ширина, м");
    await user.clear(width);
    await user.type(width, "6{Enter}");
    expect((screen.getByLabelText("Ширина, м") as HTMLInputElement).value).toBe("6");
    await user.click(screen.getByRole("button", { name: "Отменить" }));
    expect((screen.getByLabelText("Ширина, м") as HTMLInputElement).value).toBe("4");
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(structureApi.putFloorPlan).toHaveBeenCalledTimes(1));
    const [building, floor, body] = structureApi.putFloorPlan.mock.calls[0] ?? [];
    expect([building, floor, body.revision, body.shapes.length]).toEqual([B, 1, 4, 3]);
    expect(await screen.findByText("Сохранено")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Уведомления" }).textContent).toBe(
      "План 1 этажа сохранён",
    );
    clearToasts();
  });

  it("puts an unplaced room on the floor linked to it, and keeps it unique", async () => {
    const user = userEvent.setup();
    renderWithProviders(<MapEditor />);
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    expect(screen.getByText("Все аудитории корпуса на плане.")).toBeTruthy();
    expect((screen.getByLabelText("Аудитория") as HTMLSelectElement).value).toBe("r102");
  });

  it("types a room number that isn't in the directory yet: creates it and links it", async () => {
    const user = userEvent.setup();
    structureApi.createRoom.mockResolvedValue({ id: "r103", building_id: B, name: "103" });
    renderWithProviders(<MapEditor />);
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    const input = screen.getByPlaceholderText("Новый номер аудитории");
    await user.type(input, "103{Enter}");
    await waitFor(() =>
      expect(structureApi.createRoom).toHaveBeenCalledWith({ building_id: B, name: "103" }),
    );
    expect((screen.getByLabelText("Аудитория") as HTMLSelectElement).value).toBe("r103");
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("deletes a room after confirming; the shape just loses the link", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    structureApi.deleteRoom.mockResolvedValue(undefined);
    renderWithProviders(<MapEditor />);
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    await user.click(screen.getByRole("button", { name: "Удалить аудиторию" }));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(structureApi.deleteRoom).toHaveBeenCalledWith("r102"));
    expect((screen.getByLabelText("Аудитория") as HTMLSelectElement).value).toBe("");
    expect(screen.queryByRole("option", { name: "102" })).toBeNull();
    confirm.mockRestore();
  });

  it("cancelling the confirm keeps the room", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithProviders(<MapEditor />);
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    await user.click(screen.getByRole("button", { name: "Удалить аудиторию" }));
    expect(structureApi.deleteRoom).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Аудитория") as HTMLSelectElement).value).toBe("r102");
    confirm.mockRestore();
  });

  it("shows a toast when the room has a booking and keeps it", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    structureApi.deleteRoom.mockRejectedValue(new ApiError(409, "room_has_bookings"));
    renderWithProviders(
      <>
        <MapEditor />
        <Toaster />
      </>,
    );
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    await user.click(screen.getByRole("button", { name: "Удалить аудиторию" }));
    expect(
      await screen.findByText(
        "На аудиторию есть бронирования, даже отменённые — их нельзя стереть, поэтому удалить аудиторию нельзя.",
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText("Аудитория") as HTMLSelectElement).value).toBe("r102");
    clearToasts();
    vi.restoreAllMocks();
  });

  it("shows a conflict when the typed room number is already taken", async () => {
    const user = userEvent.setup();
    structureApi.createRoom.mockRejectedValue(new ApiError(409, "conflict"));
    renderWithProviders(<MapEditor />);
    await user.click(await screen.findByRole("button", { name: "Аудитория 102" }));
    await user.type(screen.getByPlaceholderText("Новый номер аудитории"), "101{Enter}");
    expect(await screen.findByText("Такая аудитория уже есть в этом корпусе.")).toBeTruthy();
  });

  it("says when someone else saved first and keeps the edits", async () => {
    structureApi.putFloorPlan.mockRejectedValueOnce(new ApiError(409, "conflict"));
    const user = userEvent.setup();
    renderWithProviders(<MapEditor />);
    await screen.findByRole("list", { name: "Слои" });
    fireEvent.click(screen.getByRole("button", { name: "Вход" }), { detail: 0 });
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect((await screen.findByRole("alert")).textContent).toContain("сохранил кто-то другой");
    expect(screen.getByText("Добавлено 1, изменено 0, удалено 0")).toBeTruthy();
  });

  it("names the exact problem the server rejected the plan for, not one banner for all of them", async () => {
    structureApi.putFloorPlan.mockRejectedValueOnce(
      new ApiError(422, "A room is already on another floor", "room_placed_on_another_floor"),
    );
    const user = userEvent.setup();
    renderWithProviders(<MapEditor />);
    await screen.findByRole("list", { name: "Слои" });
    fireEvent.click(screen.getByRole("button", { name: "Вход" }), { detail: 0 });
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(
      await screen.findByText(
        "Сервер не принял план: эта аудитория уже стоит на другом этаже этого корпуса. Снимите её оттуда (сохраните тот этаж без неё), потом ставьте здесь.",
      ),
    ).toBeTruthy();
  });

  it("falls back to the general message for a code it does not recognise", async () => {
    structureApi.putFloorPlan.mockRejectedValueOnce(
      new ApiError(422, "something new", "some_future_code"),
    );
    const user = userEvent.setup();
    renderWithProviders(<MapEditor />);
    await screen.findByRole("list", { name: "Слои" });
    fireEvent.click(screen.getByRole("button", { name: "Вход" }), { detail: 0 });
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(
      await screen.findByText(
        "Сервер не принял план: фигура вне листа или аудитория стоит дважды.",
      ),
    ).toBeTruthy();
  });
});
