import { useCustomer } from '../lib/customerAuth.js';
import './headerAccount.css';

/*
 * Sign In / Sign Up buttons in the header (hand-written). "top" sits in the
 * desktop top bar after "Support"; "mobile" sits beside the mobile menu
 * button. Signed-in customers see "My Account" instead.
 */
const UserIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </svg>
);

export default function HeaderAccount({ variant = 'top' }) {
  const { user, loading } = useCustomer();
  const cls = `wbx-acct wbx-acct--${variant}${loading ? ' is-loading' : ''}`;

  if (user) {
    return (
      <div className={cls}>
        <a className="wbx-acct__btn wbx-acct__btn--solid" href="/account">
          <UserIcon />
          My Account
        </a>
      </div>
    );
  }

  if (variant === 'mobile') {
    return (
      <div className={cls}>
        <a className="wbx-acct__btn wbx-acct__btn--solid" href="/login" aria-label="Sign in or create an account">
          <UserIcon />
          Sign In
        </a>
      </div>
    );
  }

  return (
    <div className={cls}>
      <a className="wbx-acct__btn wbx-acct__btn--ghost" href="/login">
        <UserIcon />
        Sign In
      </a>
      <a className="wbx-acct__btn wbx-acct__btn--solid" href="/signup">
        Sign Up
      </a>
    </div>
  );
}
