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

export function applyOptionToggleToDraft(
  draft: QuestionDraft,
  question: QuestionItem,
  label: string,
): QuestionDraft {
  const qKey = getQuestionDraftKey(question);
  if (question.multiSelect) {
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
  question: QuestionItem,
  text: string,
): QuestionDraft {
  const qKey = getQuestionDraftKey(question);
  const nextSelected = { ...draft.selectedLabels };
  if (!question.multiSelect && text.trim().length > 0) {
    nextSelected[qKey] = [];
  }
  return {
    ...draft,
    selectedLabels: nextSelected,
    customText: { ...draft.customText, [qKey]: text },
  };
}

export function getQuestionDraftKey(question: QuestionItem): string {
  return question.id && question.id.trim().length > 0 ? question.id.trim() : question.header;
}

export function getDraftSelectedLabels(
  question: QuestionItem,
  index: number,
  draft: QuestionDraft,
): string[] {
  const idKey = question.id?.trim();
  if (idKey && Object.hasOwn(draft.selectedLabels, idKey)) {
    return draft.selectedLabels[idKey] ?? [];
  }
  if (Object.hasOwn(draft.selectedLabels, question.header)) {
    return draft.selectedLabels[question.header] ?? [];
  }
  const indexKey = String(index);
  if (Object.hasOwn(draft.selectedLabels, indexKey)) {
    return draft.selectedLabels[indexKey] ?? [];
  }
  return [];
}

export function getDraftCustomText(
  question: QuestionItem,
  index: number,
  draft: QuestionDraft,
): string {
  const idKey = question.id?.trim();
  if (idKey && Object.hasOwn(draft.customText, idKey)) {
    return draft.customText[idKey] ?? "";
  }
  if (Object.hasOwn(draft.customText, question.header)) {
    return draft.customText[question.header] ?? "";
  }
  const indexKey = String(index);
  if (Object.hasOwn(draft.customText, indexKey)) {
    return draft.customText[indexKey] ?? "";
  }
  return "";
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
      getDraftSelectedLabels(q, index, draft),
      getDraftCustomText(q, index, draft),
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

  for (let index = 0; index < questions.length; index += 1) {
    const q = questions[index];
    if (!q) continue;
    const selected = getDraftSelectedLabels(q, index, draft);
    const trimmedCustom = getDraftCustomText(q, index, draft).trim();

    if (q.multiSelect) {
      const parts = [...selected];
      if (q.allowOther && trimmedCustom.length > 0) {
        parts.push(trimmedCustom);
      }
      if (parts.length > 0) {
        answers[q.header] = parts.join(", ");
      } else if (q.allowEmpty) {
        answers[q.header] = "";
      }
      continue;
    }

    if ((q.options.length === 0 || q.allowOther) && trimmedCustom.length > 0) {
      answers[q.header] = trimmedCustom;
    } else if (selected[0] !== undefined) {
      answers[q.header] = selected[0];
    } else if (q.allowEmpty) {
      answers[q.header] = "";
    }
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

  for (const q of questions) {
    const rawValue = Object.hasOwn(answers, q.header) ? answers[q.header] : "";
    const display = rawValue && rawValue.trim().length > 0 ? rawValue.trim() : "(skipped)";
    const label = q.header === q.question ? `**${q.header}**` : `**${q.header}** (${q.question})`;
    lines.push(`- ${label}: ${display}`);
  }

  return lines.join("\n");
}
