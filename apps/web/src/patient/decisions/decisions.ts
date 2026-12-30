export interface Answer {
  id: string;
  by: string;
  choice: string | null;
  note: string | null;
}

export interface Decision {
  id: string;
  version: number;
  status: string;
  summary: string;
  answers: Answer[];
}

export type Choice = 'accepted' | 'declined' | 'question';

export const canAnswer = (decision: Decision) => decision.status !== 'started';

export const yourAnswer = (decision: Decision): string => {
  const own = decision.answers.filter((answer) => answer.by === 'patient').at(-1);
  if (own?.choice === 'accepted') return 'You accepted this.';
  if (own?.choice === 'declined') return 'You declined this.';
  if (own?.choice === 'question') return 'You asked a question.';
  return 'You have not answered yet.';
};

export const doctorReply = (decision: Decision): string | null => {
  const last = decision.answers.filter((answer) => answer.by === 'doctor').at(-1);
  return last ? (last.note ?? '') : null;
};

export const needsAnswer = (decision: Decision) =>
  decision.status === 'proposed' || (decision.status === 'question' && decision.answers.at(-1)?.by === 'doctor');

export const sortWaitingFirst = (decisions: Decision[]) =>
  [...decisions].sort((a, b) => Number(needsAnswer(b)) - Number(needsAnswer(a)));

export const refusal = (error: unknown) =>
  (error as { message?: string } | undefined)?.message ?? 'That could not be saved. Please try again.';
