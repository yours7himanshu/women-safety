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
    <main className="mx-auto max-w-2xl space-y-6 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-950">
        <p className="font-semibold">Not for active emergencies</p>
        <a href="tel:112" className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-4 font-bold text-white">Dial 112</a>
      </div>
      <div>
        <h1 className="text-3xl font-bold text-gray-950">Safety &amp; Rights Guide</h1>
        <p className="mt-2 text-gray-700">Find public resources for India. Leave out names, contact details and locations.</p>
        <Link className="mt-2 inline-block text-sm font-semibold text-pink-800 underline" to="/emergency">Open the SOS screen</Link>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Example questions">
        {starterQuestions.map((example) => (
          <button type="button" key={example} disabled={pending} onClick={() => setQuestion(example)}
            className="min-h-11 rounded-full border border-gray-300 px-4 text-sm font-semibold text-gray-800">
            {example}
          </button>
        ))}
      </div>
      <form method="post" autoComplete="off" onSubmit={submit} className="space-y-3">
        <label htmlFor="guide-question" className="block font-semibold">Your question</label>
        <textarea id="guide-question" rows={3} required maxLength={800} value={question}
          onChange={(event) => setQuestion(event.target.value)}
          className="w-full rounded-xl border border-gray-400 px-3 py-2 focus:outline-2 focus:outline-pink-700" />
        <button type="submit" disabled={pending || !question.trim()}
          className="min-h-11 rounded-lg bg-pink-800 px-5 font-semibold text-white disabled:opacity-60">
          {pending ? 'Checking sources…' : 'Ask the guide'}
        </button>
      </form>
      {error && <p role="alert" className="text-red-900">{error}{' '}
        {needsLogin && <Link to="/login" className="font-semibold underline">Sign in</Link>}
      </p>}
      <div aria-live="polite" aria-busy={pending}>
        {answer && (
          <section className="space-y-3 rounded-xl border border-gray-300 p-5" aria-label="Guide answer">
            <p className="whitespace-pre-line">{answer.answer}</p>
            {answer.citations.length > 0 && (
              <>
                <h2 className="font-semibold">Sources</h2>
                <ul className="space-y-2">
                  {answer.citations.map(({ title, source, verifiedDate }) => (
                    <li key={source}>
                      <a href={source} className="font-medium text-pink-800 underline">{title}</a>
                      <span className="ml-2 text-sm text-gray-700">Verified <time dateTime={verifiedDate}>{verifiedDate}</time></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
