import { useId, useState } from 'react';
import PropTypes from 'prop-types';
import { request } from '../../api';

export default function NewsLetter({ standalone = false }) {
  const Heading = standalone ? "h1" : "h2";
  const id = useId();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setPending(true);
    setStatus('');
    setFailed(false);
    try {
      await request('/api/v1/u/submit-newsletter', { method: 'POST', body: { email } });
      setStatus('Subscription received.');
      setEmail('');
    } catch {
      setFailed(true);
      setStatus('Subscription failed. Check your email and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={standalone ? "page page-narrow page-stack" : "panel space-y-3"} aria-labelledby={id + '-heading'}>
      <Heading id={id + '-heading'} className={standalone ? undefined : "text-xl"}>Project updates</Heading>
      <form method="post" onSubmit={handleSubmit} className="space-y-3">
        <div className="field">
          <label htmlFor={id + '-email'}>Email address</label>
          <input id={id + '-email'} type="email" autoComplete="email" value={email} required
            onChange={(event) => setEmail(event.target.value)} aria-describedby={id + '-help ' + id + '-status'} />
          <p id={id + '-help'} className="field-help">Use an address where you want to receive project updates.</p>
        </div>
        <button className="action action-secondary" type="submit" disabled={pending}>{pending ? 'Subscribing…' : 'Subscribe'}</button>
        <p id={id + '-status'} role="status" className={status ? (failed ? 'inline-error' : 'inline-note') : undefined}>{status}</p>
      </form>
    </section>
  );
}

NewsLetter.propTypes = { standalone: PropTypes.bool };
