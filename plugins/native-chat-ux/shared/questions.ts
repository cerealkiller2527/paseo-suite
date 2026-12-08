import { z } from "zod";

export const questionOptionSchema = z.object({
  label: z.string(),
  description: z.string().optional(),
  preview: z.string().optional(),
});

export type QuestionOption = z.infer<typeof questionOptionSchema>;

export const questionItemSchema = z.object({
  id: z.string().optional(),
  header: z.string(),
  question: z.string(),
  options: z.array(questionOptionSchema),
  multiSelect: z.boolean(),
  allowOther: z.boolean(),
  allowEmpty: z.boolean(),
  placeholder: z.string().optional(),
  dismissLabel: z.string().optional(),
});

export type QuestionItem = z.infer<typeof questionItemSchema>;

export const questionDraftSchema = z.object({
  activeIndex: z.number().int().min(0).default(0),
  selectedLabels: z.record(z.string(), z.array(z.string())).default({}),
  customText: z.record(z.string(), z.string()).default({}),
});

export type QuestionDraft = z.infer<typeof questionDraftSchema>;

export function createEmptyQuestionDraft(): QuestionDraft {
  return {
    activeIndex: 0,
    selectedLabels: {},
    customText: {},
  };
}

function dedupeKeys(bases: readonly string[]): string[] {
  const used = new Set<string>();
  return bases.map((base) => {
    let key = base;
    for (let n = 2; used.has(key); n += 1) key = `${base}#${n}`;
    used.add(key);
    return key;
  });
}

export function getQuestionDraftKeys(questions: readonly QuestionItem[]): string[] {
  return dedupeKeys(questions.map((q) => q.id?.trim() || q.header));
}

export function applyOptionToggleToDraft(
  draft: QuestionDraft,
  questions: readonly QuestionItem[],
  index: number,
  label: string,
): QuestionDraft {
  const qKey = getQuestionDraftKeys(questions)[index];
  if (qKey === undefined) return draft;
  if (questions[index]?.multiSelect) {
    const current = draft.selectedLabels[qKey] ?? [];
    const nextSelected = current.includes(label)
      ? current.filter((entry) => entry !== label)
      : [...current, label];
    return { ...draft, selectedLabels: { ...draft.selectedLabels, [qKey]: nextSelected } };
  }
  const nextCustom = { ...draft.customText };
  if (Object.hasOwn(nextCustom, qKey)) {
    delete nextCustom[qKey];
  }
  return {
    ...draft,
    selectedLabels: { ...draft.selectedLabels, [qKey]: [label] },
    customText: nextCustom,
  };
}

export function applyCustomTextToDraft(
  draft: QuestionDraft,
  questions: readonly QuestionItem[],
  index: number,
  text: string,
): QuestionDraft {
  const qKey = getQuestionDraftKeys(questions)[index];
  if (qKey === undefined) return draft;
  const nextSelected = { ...draft.selectedLabels };
  if (!questions[index]?.multiSelect && text.trim().length > 0) {
    nextSelected[qKey] = [];
  }
  return {
    ...draft,
    selectedLabels: nextSelected,
    customText: { ...draft.customText, [qKey]: text },
  };
}

function readDraftValue<T>(
  record: Record<string, T>,
  questions: readonly QuestionItem[],
  index: number,
): T | undefined {
  const qKey = getQuestionDraftKeys(questions)[index];
  if (qKey !== undefined && Object.hasOwn(record, qKey)) return record[qKey];
  return record[String(index)];
}

export function getDraftSelectedLabels(
  questions: readonly QuestionItem[],
  index: number,
  draft: QuestionDraft,
): string[] {
  return readDraftValue(draft.selectedLabels, questions, index) ?? [];
}

export function getDraftCustomText(
  questions: readonly QuestionItem[],
  index: number,
  draft: QuestionDraft,
): string {
  return readDraftValue(draft.customText, questions, index) ?? "";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptions(raw: unknown): QuestionOption[] {
  if (!Array.isArray(raw)) return [];
  const options: QuestionOption[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue;
    const label = readNonEmptyString(entry.label);
    if (!label) continue;
    const description = readNonEmptyString(entry.description);
    const preview = readNonEmptyString(entry.preview);
    options.push({
      label,
      ...(description ? { description } : {}),
      ...(preview ? { preview } : {}),
    });
  }
  return options;
}

export function parseQuestionItems(input: unknown): QuestionItem[] {
  if (!isPlainRecord(input) || !Array.isArray(input.questions)) {
    return [];
  }

  const parsed: QuestionItem[] = [];
  for (let i = 0; i < input.questions.length; i += 1) {
    const raw = input.questions[i];
    if (!isPlainRecord(raw)) continue;

    const rawHeader = readNonEmptyString(raw.header);
    const rawQuestion = readNonEmptyString(raw.question);
    const questionText = rawQuestion ?? rawHeader;
    if (!questionText) continue;

    const header = rawHeader ?? `Question ${i + 1}`;
    const id = readNonEmptyString(raw.id);
    const placeholder = readNonEmptyString(raw.placeholder);
    const dismissLabel = readNonEmptyString(raw.dismissLabel);

    parsed.push({
      ...(id ? { id } : {}),
      header,
      question: questionText,
      options: parseOptions(raw.options),
      multiSelect: raw.multiSelect === true,
      allowOther: raw.allowOther === true || raw.isOther === true,
      allowEmpty: raw.allowEmpty === true,
      ...(placeholder ? { placeholder } : {}),
      ...(dismissLabel ? { dismissLabel } : {}),
    });
  }
  return parsed;
}

export function isQuestionItemAnswered(
  q: QuestionItem,
  selectedLabels: readonly string[],
  customText: string,
): boolean {
  if (q.allowEmpty) {
    return true;
  }
  const trimmed = customText.trim();
  if (q.multiSelect) {
    return selectedLabels.length > 0 || (q.allowOther && trimmed.length > 0);
  }
  if (q.options.length === 0) {
    return trimmed.length > 0;
  }
  if (q.allowOther && trimmed.length > 0) {
    return true;
  }
  return selectedLabels.length > 0;
}

export function areAllQuestionsAnswered(
  questions: readonly QuestionItem[],
  draft: QuestionDraft,
): boolean {
  if (questions.length === 0) return false;
  return questions.every((q, index) =>
    isQuestionItemAnswered(
      q,
      getDraftSelectedLabels(questions, index, draft),
      getDraftCustomText(questions, index, draft),
    ),
  );
}

export function shouldSubmitEmptyOnDismiss(questions: readonly QuestionItem[]): boolean {
  return questions.length > 0 && questions.every((q) => q.allowEmpty && q.options.length === 0);
}

export function buildQuestionAnswers(
  questions: readonly QuestionItem[],
  draft: QuestionDraft,
): Record<string, string> {
  const answers: Record<string, string> = {};
  const answerKeys = dedupeKeys(questions.map((q) => q.header));

  for (let index = 0; index < questions.length; index += 1) {
    const q = questions[index];
    const key = answerKeys[index];
    if (!q || key === undefined) continue;
    const selected = getDraftSelectedLabels(questions, index, draft);
    const trimmedCustom = getDraftCustomText(questions, index, draft).trim();

    if (q.multiSelect) {
      const parts = [...selected];
      if (q.allowOther && trimmedCustom.length > 0) {
        parts.push(trimmedCustom);
      }
      if (parts.length > 0) {
        answers[key] = parts.join(", ");
      } else if (q.allowEmpty) {
        answers[key] = "";
      }
      continue;
    }

    if ((q.options.length === 0 || q.allowOther) && trimmedCustom.length > 0) {
      answers[key] = trimmedCustom;
    } else if (selected[0] !== undefined) {
      answers[key] = selected[0];
    } else if (q.allowEmpty) {
      answers[key] = "";
    }
  }

  // Paseo looks answers up by header, so "Header#2" alone never reaches the agent.
  // Claude also accepts the full question text.
  for (let index = 0; index < questions.length; index += 1) {
    const q = questions[index];
    const key = answerKeys[index];
    if (!q || key === undefined || !Object.hasOwn(answers, key)) continue;
    const duplicated = questions.filter((other) => other.header === q.header).length > 1;
    if (duplicated) answers[q.question] ??= answers[key] ?? "";
  }

  return answers;
}

export function formatDeferredAnswersMarkdown(
  title: string,
  questions: readonly QuestionItem[],
  draft: QuestionDraft,
): string {
  const answers = buildQuestionAnswers(questions, draft);
  const heading = title.trim() || "Follow-up questions";
  const lines = [`Answers for **${heading}**:`];

  const answerKeys = dedupeKeys(questions.map((q) => q.header));

  for (const [index, q] of questions.entries()) {
    const key = answerKeys[index] ?? q.header;
    const rawValue = Object.hasOwn(answers, key) ? answers[key] : "";
    const display = rawValue && rawValue.trim().length > 0 ? rawValue.trim() : "(skipped)";
    const label = q.header === q.question ? `**${q.header}**` : `**${q.header}** (${q.question})`;
    lines.push(`- ${label}: ${display}`);
  }

  return lines.join("\n");
}
