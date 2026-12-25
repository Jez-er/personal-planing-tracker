export type RuleKind = "title" | "tag" | "column" | "list";

export interface Rule {
  id: number;
  sphereId: number;
  kind: RuleKind;
  /** `*` у назві задачі — будь-яке закінчення слова, у списку, тегу чи колонці — будь-яке продовження. */
  value: string;
  position: number;
}

export interface Matchable {
  title: string;
  tags: string[];
  columnName: string | null;
  projectName: string;
}

const ORDER: RuleKind[] = ["title", "tag", "column", "list"];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (value: string, rest: string) =>
  value.trim().split(/\s+/).map((word) => (word.endsWith("*") ? escape(word.replace(/\*+$/, "")) + rest : escape(word))).join("\\s+");

/** Готує перевірку правила: регулярний вираз будується один раз. */
export function compileRule(rule: Pick<Rule, "kind" | "value">): (task: Matchable) => boolean {
  if (!rule.value.replace(/[*\s]/g, "")) return () => false;
  // Назва: ціле слово будь-де. Решта: повний збіг.
  const regex = rule.kind === "title"
    ? new RegExp(`(?<![\\p{L}\\p{N}])${pattern(rule.value, "[\\p{L}\\p{N}'’-]*")}(?![\\p{L}\\p{N}])`, "iu")
    : new RegExp(`^${pattern(rule.value, ".*")}$`, "iu");
  switch (rule.kind) {
    case "title": return (t) => regex.test(t.title);
    case "tag": return (t) => t.tags.some((tag) => regex.test(tag.trim()));
    case "column": return (t) => t.columnName !== null && regex.test(t.columnName.trim());
    case "list": return (t) => regex.test(t.projectName.trim());
  }
}

/** Перше збігання перемагає: назва → тег → колонка → список, усередині виду — за позицією. */
export function createMatcher(rules: Rule[]): (task: Matchable) => Rule | null {
  const compiled = [...rules]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.position - b.position || a.id - b.id)
    .map((rule) => ({ rule, test: compileRule(rule) }));
  return (task) => compiled.find((c) => c.test(task))?.rule ?? null;
}
