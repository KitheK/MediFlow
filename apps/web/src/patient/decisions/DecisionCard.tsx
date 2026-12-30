import { useState } from 'react';
import { Button, TextField } from 'ui/forms';
import { Icon } from 'ui/icons';
import { canAnswer, doctorReply, yourAnswer, type Choice, type Decision } from './decisions';

export function DecisionCard({
  decision,
  onAnswer,
}: {
  decision: Decision;
  onAnswer: (decision: Decision, choice: Choice, note: string) => Promise<string | null>;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const reply = doctorReply(decision);

  const send = async (choice: Choice, text: string) => {
    setBusy(true);
    const result = await onAnswer(decision, choice, text);
    setBusy(false);
    setProblem(result ?? '');
    if (!result) {
      setAsking(false);
      setNote('');
    }
  };

  return (
    <section className="mf-decision" aria-label={decision.summary}>
      <h2>{decision.summary}</h2>
      {reply !== null && <p className="mf-decision-reply">Your doctor replied: {reply}</p>}
      <p role="status" className="mf-decision-state">{yourAnswer(decision)}</p>
      {canAnswer(decision) ? (
        <>
          <div className="mf-decision-buttons">
            <Button disabled={busy} onClick={() => send('accepted', '')}>
              <Icon name="accept" size={20} />Accept
            </Button>
            <Button disabled={busy} onClick={() => setAsking(true)}>
              <Icon name="ask" size={20} />Ask a question
            </Button>
            <Button disabled={busy} onClick={() => send('declined', '')}>
              <Icon name="decline" size={20} />Decline
            </Button>
          </div>
          {asking && (
            <div className="mf-decision-ask">
              <TextField label="Your question" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
              <Button disabled={busy || !note.trim()} onClick={() => send('question', note.trim())}>Send question</Button>
            </div>
          )}
          {problem && <p role="alert" className="mf-decision-error">{problem}</p>}
          <p className="mf-decision-hint">You can change your answer until the treatment starts.</p>
        </>
      ) : (
        <p className="mf-decision-hint">This treatment has started, so the answer can no longer be changed.</p>
      )}
    </section>
  );
}
