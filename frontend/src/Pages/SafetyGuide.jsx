import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { querySafetyGuide } from '../api';

const starterQuestions = ['What is Zero FIR?', 'How does the 181 helpline work?', 'How do I rehearse a check-in alert?'];

export default function SafetyGuide() {
  const navigate = useNavigate();
  const current = useRef(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);

  async function submit(event) {
    event.preventDefault();
    const message = question.trim();
    if (!message || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setAnswer(null);
    setError('');
    setNeedsLogin(false);
    setPending(true);
    setQuestion('');
    try {
      const result = await querySafetyGuide(message, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (controller.signal.aborted) return;
      if (result.urgency === 'EMERGENCY') {
        navigate('/emergency', { replace: true });
        return;
      }
      setAnswer(result);
    } catch (problem) {
      if (controller.signal.aborted) return;
      if (problem.status === 401) {
        setNeedsLogin(true);
        setError('Sign in to ask the guide a question.');
      } else {
        setError(problem.status === 429 ? 'The guide’s request limit has been reached. Try again later.'
          : 'The guide is temporarily unavailable. You can still call 112 directly.');
      }
    } finally {
      if (current.current === controller) {
        current.current = null;
        setPending(false);
      }
    }
  }

  return (
    <div className="page page-stack">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-alert-surface p-4 text-alert-ink">
        <p className="font-semibold">Not for active emergencies</p>
        <a href="tel:112" className="action action-urgent">Dial 112</a>
      </div>
      <div className="page-intro">
        <h1 className="text-3xl font-bold text-ink">Safety &amp; Rights Guide</h1>
        <p className="mt-2 text-muted">Find public resources for India. Leave out names, contact details and locations.</p>
        <Link className="mt-2 inline-block text-sm font-semibold text-brand underline" to="/emergency">Open the SOS screen</Link>
      </div>
      <div className="split-layout">
        <section className="panel space-y-4" aria-labelledby="guide-prompt">
          <h2 id="guide-prompt" className="text-xl">Ask about public resources</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Example questions">
            {starterQuestions.map((example) => (
              <button type="button" key={example} disabled={pending} onClick={() => setQuestion(example)}
                className="action action-secondary text-sm">
                {example}
              </button>
            ))}
          </div>
          <form method="post" autoComplete="off" onSubmit={submit} className="space-y-3">
            <label htmlFor="guide-question" className="block font-semibold">Your question</label>
            <textarea id="guide-question" aria-describedby="guide-help guide-error" rows={3} required maxLength={800} value={question}
              onChange={(event) => setQuestion(event.target.value)} />
            <p id="guide-help" className="field-help">Use up to 800 characters. Keep names, contact details and locations private.</p>
            <button type="submit" disabled={pending || !question.trim()}
              className="action action-primary">
              {pending ? 'Checking sources…' : 'Ask the guide'}
            </button>
          </form>
          <p id="guide-error" role="alert" className={error ? "inline-error" : "sr-only"}>{error}{' '}
            {needsLogin && <Link to="/login" className="font-semibold underline">Sign in</Link>}
          </p>
        </section>
        <section className="panel space-y-3" aria-labelledby="guide-answer-heading">
          <h2 id="guide-answer-heading" className="text-xl">Answer and sources</h2>
          <div aria-live="polite" aria-busy={pending}>
            {pending && <p className="loading-state">Checking reviewed sources…</p>}
            {!pending && !answer && <p className="empty-state">Ask a question to see an answer and its sources here.</p>}
            {answer && (
              <div className="space-y-3">
                <p className="whitespace-pre-line">{answer.answer}</p>
                {answer.citations.length > 0 && (
                  <>
                    <h3 className="font-semibold">Sources</h3>
                    <ul className="space-y-2">
                      {answer.citations.map(({ title, source, verifiedDate }) => (
                        <li key={source}>
                          <a href={source} className="font-medium text-brand underline">{title}</a>
                          <span className="ml-2 text-sm text-muted">Verified <time dateTime={verifiedDate}>{verifiedDate}</time></span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
