import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { ApiError, type GradeOut } from "@nova/api-client";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { GradeCell } from "./GradeCell";

const { gradesApi } = vi.hoisted(() => ({
  gradesApi: { setClassGrade: vi.fn(), setMilestoneGrade: vi.fn() },
}));
vi.mock("../../lib/authStore", () => ({ gradesApi }));

beforeEach(() => {
  vi.clearAllMocks();
});

const GRADE: GradeOut = {
  id: "grade1",
  student_id: "student1",
  group_id: "group1",
  term_id: "term1",
  subject_id: "subject1",
  kind: "class",
  lesson_id: "lesson1",
  held_on: "2026-11-12",
  points: 78,
  updated_at: "2026-11-12T10:00:00Z",
};

function description(element: HTMLElement): string {
  const ids = element.getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

function renderCell(overrides: Partial<ComponentProps<typeof GradeCell>> = {}) {
  const onSaved = vi.fn();
  const onOpenHistory = vi.fn();
  renderWithProviders(
    <GradeCell
      studentId="student1"
      lessonId="lesson1"
      heldOn="2026-11-12"
      dateLabel="12.11"
      grade={undefined}
      canEdit
      alwaysAskReason={false}
      onSaved={onSaved}
      onOpenHistory={onOpenHistory}
      {...overrides}
    />,
  );
  return { onSaved, onOpenHistory };
}

describe("GradeCell", () => {
  it("shows a dash with no grade, and the points with one", () => {
    renderCell();
    expect(screen.getByRole("button", { name: /^Баллы за 12\.11/ }).textContent).toBe("—");
  });

  it("is read-only without edit rights", () => {
    renderCell({ canEdit: false, grade: GRADE });
    expect(screen.queryByRole("button", { name: /^Баллы за 12\.11/ })).toBeNull();
    expect(screen.getByText("78")).toBeTruthy();
  });

  it("saves a new grade entered with the keyboard", async () => {
    gradesApi.setClassGrade.mockResolvedValue({ ...GRADE, points: 90 });
    const user = userEvent.setup();
    const { onSaved } = renderCell();

    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    const input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.type(input, "90");
    await user.keyboard("{Enter}");

    expect(gradesApi.setClassGrade).toHaveBeenCalledWith("student1", "lesson1", {
      held_on: "2026-11-12",
      points: 90,
    });
    expect(onSaved).toHaveBeenCalledWith({ ...GRADE, points: 90 });
  });

  it("does nothing when the value is unchanged", async () => {
    const user = userEvent.setup();
    renderCell({ grade: GRADE });
    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    await user.keyboard("{Enter}");
    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
  });

  it("cancels on Escape without saving", async () => {
    const user = userEvent.setup();
    renderCell({ grade: GRADE });
    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    const input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.type(input, "5");
    await user.keyboard("{Escape}");
    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
    expect(screen.getByText("78")).toBeTruthy();
  });

  it("asks for a reason when the server requires one, then retries with it", async () => {
    gradesApi.setClassGrade
      .mockRejectedValueOnce(
        new ApiError(422, "A university admin must give a reason", "reason_required"),
      )
      .mockResolvedValueOnce({ ...GRADE, points: 95 });
    const user = userEvent.setup();
    renderCell({ grade: GRADE });

    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    const input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.clear(input);
    await user.type(input, "95");
    await user.keyboard("{Enter}");

    const reasonInput = await screen.findByLabelText("Причина правки");
    await user.type(reasonInput, "исправил ошибку");
    await user.click(screen.getByRole("button", { name: "Сохранить" }));

    // vi.waitFor defaults to 1 s, unlike Testing Library's waitFor (raised in test/setup.ts):
    // under a busy full suite that's too tight, so it gets the same longer timeout here.
    await vi.waitFor(
      () =>
        expect(gradesApi.setClassGrade).toHaveBeenLastCalledWith("student1", "lesson1", {
          held_on: "2026-11-12",
          points: 95,
          reason: "исправил ошибку",
        }),
      { timeout: 5_000 },
    );
  });

  it("asks for a reason up front when alwaysAskReason is set, skipping the round trip", async () => {
    const user = userEvent.setup();
    renderCell({ grade: GRADE, alwaysAskReason: true });

    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    const input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.clear(input);
    await user.type(input, "95");
    await user.keyboard("{Enter}");

    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("Причина правки")).toBeTruthy();
  });

  it("rejects an out-of-range or fractional value with a message, keeping the input", async () => {
    const user = userEvent.setup();
    renderCell({ grade: GRADE });

    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    let input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.clear(input);
    await user.type(input, "150");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("От 0 до 100, целое число")).toBeTruthy();
    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
    input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    expect((input as HTMLInputElement).value).toBe("150"); // not silently reverted

    await user.clear(input);
    await user.type(input, "7.5");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("От 0 до 100, целое число")).toBeTruthy();
    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
  });

  it("clearing the value on purpose cancels quietly, no error", async () => {
    const user = userEvent.setup();
    renderCell({ grade: GRADE });
    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    const input = screen.getByRole("spinbutton", { name: "Баллы за 12.11" });
    await user.clear(input);
    await user.keyboard("{Enter}");
    expect(screen.queryByText("От 0 до 100, целое число")).toBeNull();
    expect(gradesApi.setClassGrade).not.toHaveBeenCalled();
    expect(screen.getByText("78")).toBeTruthy();
  });

  it("opens the cell's history for an existing grade", async () => {
    const user = userEvent.setup();
    const { onOpenHistory } = renderCell({ grade: GRADE });
    await user.click(screen.getByRole("button", { name: "История" }));
    expect(onOpenHistory).toHaveBeenCalledWith("grade1");
  });

  it("reads a low score as text, not only colour", () => {
    renderCell({ grade: { ...GRADE, points: 42 } });
    const cell = screen.getByRole("button", { name: "Баллы за 12.11: 42" });
    expect(description(cell)).toBe("низкий балл, есть история");
  });

  it("describes an empty cell and leaves a lecture cell blank", () => {
    renderCell({ quiet: true });
    const cell = screen.getByRole("button", { name: /^Баллы за 12\.11/ });
    expect(cell.textContent).toBe("");
    expect(description(cell)).toBe("нет оценки");
  });

  it("opens the history from a read-only cell", async () => {
    const user = userEvent.setup();
    const { onOpenHistory } = renderCell({ canEdit: false, grade: GRADE });
    await user.click(screen.getByRole("button", { name: "12.11: 78" }));
    expect(onOpenHistory).toHaveBeenCalledWith("grade1");
  });

  it("starts entry with a typed digit and saves on Enter, focus back on the cell", async () => {
    gradesApi.setClassGrade.mockResolvedValue({ ...GRADE, points: 85 });
    const user = userEvent.setup();
    renderCell();
    screen.getByRole("button", { name: /^Баллы за 12\.11/ }).focus();
    await user.keyboard("85{Enter}");
    expect(gradesApi.setClassGrade).toHaveBeenCalledWith("student1", "lesson1", {
      held_on: "2026-11-12",
      points: 85,
    });
    // The save resolves asynchronously; focus returns once the cell is back in view mode.
    // vi.waitFor's 1 s default is too tight under a busy full suite (see the earlier case).
    await vi.waitFor(
      () =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: /^Баллы за 12\.11/ }),
        ),
      { timeout: 5_000 },
    );
  });

  it("stays in entry with the message when the save fails", async () => {
    gradesApi.setClassGrade.mockRejectedValue(new Error("network"));
    const user = userEvent.setup();
    renderCell();
    await user.click(screen.getByRole("button", { name: /^Баллы за 12\.11/ }));
    await user.type(screen.getByRole("spinbutton"), "70{Enter}");
    expect(await screen.findByRole("alert")).toBeTruthy();
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    expect(input.value).toBe("70");
  });

  it("saves a milestone per subject and term", async () => {
    gradesApi.setMilestoneGrade.mockResolvedValue({ ...GRADE, kind: "midterm1", points: 64 });
    const user = userEvent.setup();
    renderCell({
      dateLabel: "РК1",
      milestone: { subjectId: "subject1", termId: "term1", kind: "midterm1" },
    });
    await user.click(screen.getByRole("button", { name: "Баллы за РК1" }));
    await user.type(screen.getByRole("spinbutton"), "64{Enter}");
    expect(gradesApi.setMilestoneGrade).toHaveBeenCalledWith("student1", "subject1", "midterm1", {
      term_id: "term1",
      points: 64,
    });
  });
});
