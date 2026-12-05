import type { Question } from '@/api/tpaper';

export function normalizeChoice(value: string) {
  return value.trim().toUpperCase();
}

export function isChoiceAnswer(question: Question) {
  return question.type === 'single-choice' || question.type === 'multiple-choice';
}

export function selectedChoices(question: Question, answer: string) {
  return question.type === 'multiple-choice' ? answer.split(',').filter(Boolean) : [answer];
}

export function isCorrectChoice(question: Question, answer: string) {
  if (question.answerUnconfirmed || !answer.trim()) return false;
  const expected = [question.correctAnswer].flat().map(normalizeChoice);
  const selected = selectedChoices(question, answer).map(normalizeChoice);
  return selected.length === expected.length && expected.every((key) => selected.includes(key));
}

export function getPracticeChoiceScore(questions: readonly Question[], answers: Record<number, string>) {
  let score = 0;
  let max = 0;
  for (const question of questions) {
    if (!isChoiceAnswer(question) || question.answerUnconfirmed) continue;
    max += question.points;
    if (isCorrectChoice(question, answers[question.id] ?? '')) score += question.points;
  }
  return { score, max };
}

export function getAnsweredChoiceScore(questions: readonly Question[], answers: Record<number, string>) {
  let score = 0;
  let max = 0;
  for (const question of questions) {
    if (!isChoiceAnswer(question) || question.answerUnconfirmed) continue;
    const response = answers[question.id] ?? '';
    if (!response.trim()) continue;
    max += question.points;
    if (isCorrectChoice(question, response)) score += question.points;
  }
  return { score, max };
}
