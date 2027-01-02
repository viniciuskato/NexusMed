import { describe, expect, it } from 'vitest';
import { tentativasDasQuestoes } from '../../src/utils/questoesDeResidencia';
import type { QuestionAttemptSummary } from '../../src/types';

const questoes = ['q1', 'q2', 'q3', 'q4'].map((id) => ({ id }));

describe('tentativasDasQuestoes', () => {
  it('só as tentativas das questões dadas, todas elas (inclusive as repetidas da mesma questão)', () => {
    const t = (questionId: string): QuestionAttemptSummary => ({ questionId, isCorrect: true, timestamp: '2026-10-06T12:00:00.000Z' });
    expect(tentativasDasQuestoes([t('q1'), t('q1'), t('fora'), t('q2')], questoes).map((x) => x.questionId)).toEqual([
      'q1',
      'q1',
      'q2',
    ]);
  });
});
