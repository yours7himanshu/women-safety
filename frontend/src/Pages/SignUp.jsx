import SafetyMasthead from '../Components/SafetyMasthead';
import headerPhoto from '../Components/Assets/phone-support.webp';
import { useState } from 'react';
import { FiUserPlus } from 'react-icons/fi';
import { Link, useNavigate } from 'react-router-dom';
import { request } from '../api';
import { useAdaptiveUi } from '../context/useAdaptiveUi';

export default function SignUp() {
  const { offline } = useAdaptiveUi();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const navigate = useNavigate();

  async function handleSubmit(event) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage('');
    try {
      await request('/api/v1/u/register', { method: 'POST', body: { name, username, email, password } });
      navigate('/login');
    } catch (error) {
      setErrorMessage(error.status === 422 ? 'Check your details. Use at least 10 password characters and at most 72 UTF-8 bytes.' :
        error.status === 429 ? 'Too many attempts. Try again later.' : 'Could not complete registration. Try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page account-page">
      <SafetyMasthead photo={headerPhoto} description="Women looking at a shared phone">
        <span className="section-label"><FiUserPlus aria-hidden="true" /> New account</span>
        <h1>Create an account</h1>
        <p>Set up trusted contacts for rehearsal check-ins.</p>
      </SafetyMasthead>
      <form method="post" onSubmit={handleSubmit} aria-busy={loading} className="panel space-y-4">
        {offline && <p className="inline-note" role="status">You’re offline. Creating an account requires an internet connection.</p>}
        <div className="field">
          <label htmlFor="signup-name">Full name</label>
          <input id="signup-name" name="name" autoComplete="name" required maxLength={100} value={name}
            aria-describedby="signup-error" onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="signup-username">Username</label>
          <input id="signup-username" name="username" autoComplete="username" required minLength={3} maxLength={60} value={username}
            aria-describedby="signup-username-help signup-error" onChange={(event) => setUsername(event.target.value)} />
          <p id="signup-username-help" className="field-help">Choose a username between 3 and 60 characters.</p>
        </div>
        <div className="field">
          <label htmlFor="signup-email">Email address</label>
          <input id="signup-email" name="email" type="email" autoComplete="email" required value={email}
            aria-describedby="signup-error" onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="signup-password">Password</label>
          <input id="signup-password" name="password" type="password" autoComplete="new-password" minLength={10} required value={password}
            aria-describedby="signup-password-help signup-error" onChange={(event) => setPassword(event.target.value)} />
          <p id="signup-password-help" className="field-help">Use at least 10 characters and at most 72 UTF-8 bytes.</p>
        </div>
        <label className="check-option" htmlFor="signup-rehearsal">
          <input id="signup-rehearsal" type="checkbox" required aria-describedby="signup-rehearsal-help signup-error" />
          <span>I understand that check-ins are for rehearsal.</span>
        </label>
        <p id="signup-rehearsal-help" className="field-help">In an emergency, use the 112 dialler directly.</p>
        <p id="signup-error" className={errorMessage ? 'inline-error' : 'sr-only'} role="alert">{errorMessage}</p>
        <button className="action action-primary" type="submit" disabled={offline || loading}>{loading ? 'Creating account…' : 'Create account'}</button>
      </form>
      <p>Already registered? <Link className="text-link" to="/login">Sign in</Link></p>
    </div>
  );
}
