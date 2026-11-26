import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { DataTable, type Column } from "./DataTable";
import { RoomPlate } from "./RoomPlate";
import { Select } from "./Select";
import { ErrorState } from "./States";
import { StatusChip } from "./StatusChip";
import { TextField } from "./TextField";

describe("Button", () => {
  it("calls onClick", async () => {
    const onClick = vi.fn();
    renderWithProviders(<Button onClick={onClick}>Сохранить</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("ignores clicks while loading but stays focusable and announces it", async () => {
    const onClick = vi.fn();
    renderWithProviders(
      <Button loading onClick={onClick}>
        Сохранить
      </Button>,
    );
    const button = screen.getByRole("button", { name: /Сохранить/ });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(within(button).getByText("Загрузка…")).toBeTruthy();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    button.blur();
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
  });

  it("does not fire when disabled", async () => {
    const onClick = vi.fn();
    renderWithProviders(
      <Button disabled onClick={onClick}>
        Сохранить
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is a plain button by default, so it never submits a form by accident", () => {
    renderWithProviders(<Button>OK</Button>);
    expect(screen.getByRole("button").getAttribute("type")).toBe("button");
  });
});

describe("TextField", () => {
  it("links label, hint and error to the input", () => {
    renderWithProviders(
      <TextField label="Электронная почта" hint="Рабочая почта" error="Неверный адрес" required />,
    );
    const input = screen.getByRole("textbox", { name: /Электронная почта/ });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.hasAttribute("required")).toBe(true);
    const describedBy = (input.getAttribute("aria-describedby") ?? "").split(" ");
    const texts = describedBy.map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual(["Рабочая почта", "Неверный адрес"]);
    expect(screen.getByText("(обязательное поле)", { exact: false })).toBeTruthy();
  });

  it("is valid without an error", () => {
    renderWithProviders(<TextField label="Имя" />);
    const input = screen.getByRole("textbox", { name: "Имя" });
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("Select", () => {
  it("shows a placeholder option and changes value", async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <Select
        label="Группа"
        options={[
          { value: "a", label: "ИС-23-1" },
          { value: "b", label: "ИС-23-2" },
        ]}
        defaultValue=""
        onChange={(event) => onChange(event.target.value)}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Группа" });
    expect(within(select).getByRole("option", { name: "Выберите…" })).toBeTruthy();
    await userEvent.selectOptions(select, "b");
    expect(onChange).toHaveBeenCalledWith("b");
  });
});

describe("Checkbox", () => {
  it("toggles from its label and describes itself with the hint", async () => {
    renderWithProviders(<Checkbox label="Копия куратору" hint="Куратор увидит рассылку" />);
    const box = screen.getByRole("checkbox", { name: "Копия куратору" });
    await userEvent.click(screen.getByText("Копия куратору"));
    expect((box as HTMLInputElement).checked).toBe(true);
    const hintId = box.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(hintId)?.textContent).toBe("Куратор увидит рассылку");
  });
});

describe("RoomPlate", () => {
  it("reads as a room to screen readers", () => {
    renderWithProviders(<RoomPlate number="312" caption="3 этаж" />);
    expect(screen.getByText("Аудитория 312")).toBeTruthy();
  });
});

describe("StatusChip", () => {
  it.each([
    ["free", "Свободна"],
    ["soon", "Скоро освободится"],
    ["busy", "Занята"],
  ] as const)("names the %s status in words, not only colour", (status, word) => {
    renderWithProviders(<StatusChip status={status} until="14:20" />);
    expect(screen.getByText(word)).toBeTruthy();
    expect(screen.getByText("до 14:20")).toBeTruthy();
  });
});

describe("ErrorState", () => {
  it("is an alert with a retry button", async () => {
    const onRetry = vi.fn();
    renderWithProviders(<ErrorState onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("Не удалось загрузить данные");
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("DataTable", () => {
  interface Row {
    id: string;
    name: string;
    score: number | null;
  }
  const columns: Column<Row>[] = [
    { id: "name", header: "Студент", cell: (row) => row.name },
    { id: "score", header: "Балл", cell: (row) => row.score, numeric: true },
  ];
  const empty = { title: "Нет студентов" };

  it("renders rows and marks empty values in words", () => {
    renderWithProviders(
      <DataTable
        caption="Студенты"
        columns={columns}
        rows={[{ id: "1", name: "Айгерім Сейітова", score: null }]}
        rowKey={(row) => row.id}
        empty={empty}
      />,
    );
    const table = screen.getByRole("table", { name: "Студенты" });
    expect(within(table).getByRole("columnheader", { name: "Балл" })).toBeTruthy();
    expect(within(table).getByText("Не указано")).toBeTruthy();
  });

  it("shows the empty state without rows", () => {
    renderWithProviders(
      <DataTable
        caption="Студенты"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        empty={empty}
      />,
    );
    expect(screen.getByText("Нет студентов")).toBeTruthy();
  });

  it("marks itself busy while loading and shows no data rows", () => {
    renderWithProviders(
      <DataTable
        caption="Студенты"
        columns={columns}
        rows={[{ id: "1", name: "Айгерім", score: 1 }]}
        rowKey={(row) => row.id}
        loading
        empty={empty}
      />,
    );
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Айгерім")).toBeNull();
  });

  it("shows the error state instead of rows", () => {
    renderWithProviders(
      <DataTable
        caption="Студенты"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        error={{ text: "Сервер не ответил" }}
        empty={empty}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Сервер не ответил");
  });
});
