import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request, serializeSessionChange } from '../api';

export default function LoginSignUp() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  async function handleLogin(event) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage('');
    try {
      await serializeSessionChange(() => request('/api/v1/u/login', {
        method: 'POST', body: { email, password },
      }));
      window.location.assign('/');
    } catch (error) {
      setErrorMessage(error.status === 401 ? 'Email or password is incorrect.' :
        error.status === 429 ? 'Too many attempts. Try again later.' : 'Could not sign in. Try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page page-narrow page-stack">
      <div className="page-intro">
        <h1>Sign in</h1>
        <p>Sign in to manage trusted contacts and check-ins.</p>
      </div>
      <form method="post" onSubmit={handleLogin} aria-busy={loading} className="panel space-y-4">
        <div className="field">
          <label htmlFor="login-email">Email address</label>
          <input id="login-email" name="email" type="email" autoComplete="username" required value={email}
            aria-describedby="login-email-help login-error" onChange={(event) => setEmail(event.target.value)} />
          <p id="login-email-help" className="field-help">Use the address you registered with.</p>
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <input id="login-password" name="password" type="password" autoComplete="current-password" required value={password}
            aria-describedby="login-error" onChange={(event) => setPassword(event.target.value)} />
        </div>
        <p id="login-error" className={errorMessage ? 'inline-error' : 'sr-only'} role="alert">{errorMessage}</p>
        <button className="action action-primary" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p>New to ProtectHerZone? <Link className="text-link" to="/signUp">Create an account</Link></p>
      <a className="action action-urgent justify-self-start" href="tel:112">Call 112</a>
    </div>
  );
}
