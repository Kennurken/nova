/**
 * "Фамилия И." for the journal's student column (FE5, A21): one line per row.
 * Full names are "Фамилия Имя [Отчество]". When two students would share the short
 * form, both get the patronymic initial too, and if that still clashes, the full name.
 */
export interface NamedMember {
  id: string;
  full_name: string | null;
  login: string | null;
}

function initial(word: string | undefined): string {
  return word ? `${word.charAt(0).toLocaleUpperCase()}.` : "";
}

function short(parts: string[], withPatronymic: boolean): string {
  const [surname = "", name, patronymic] = parts;
  const initials = initial(name) + (withPatronymic && patronymic ? ` ${initial(patronymic)}` : "");
  return initials ? `${surname} ${initials}` : surname;
}

/** The text shown for one member when no full name is known. */
export function displayName(member: NamedMember): string {
  return member.full_name?.trim() || member.login || "—";
}

/** Short name per member id, unique within the list wherever the data allows. */
export function shortNames(members: readonly NamedMember[]): Map<string, string> {
  const parts = new Map<string, string[]>();
  for (const member of members) {
    const full = member.full_name?.trim();
    if (full) parts.set(member.id, full.split(/\s+/));
  }

  const result = new Map<string, string>();
  const count = (values: Iterable<string>) => {
    const seen = new Map<string, number>();
    for (const value of values) seen.set(value, (seen.get(value) ?? 0) + 1);
    return seen;
  };

  const first = new Map([...parts].map(([id, words]) => [id, short(words, false)]));
  const firstCounts = count(first.values());
  const second = new Map(
    [...parts].map(([id, words]) => [
      id,
      (firstCounts.get(first.get(id) ?? "") ?? 0) > 1 ? short(words, true) : (first.get(id) ?? ""),
    ]),
  );
  const secondCounts = count(second.values());

  for (const member of members) {
    const candidate = second.get(member.id);
    if (candidate === undefined) result.set(member.id, displayName(member));
    else
      result.set(
        member.id,
        (secondCounts.get(candidate) ?? 0) > 1 ? displayName(member) : candidate,
      );
  }
  return result;
}
