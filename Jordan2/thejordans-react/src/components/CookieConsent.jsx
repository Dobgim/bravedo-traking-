import { useEffect, useState } from 'react';
import { CATEGORIES, getConsent, setConsent } from '../lib/consent.js';
import './cookieConsent.css';

/*
 * Cookie consent bar ("We value your privacy") with Customise / Reject All /
 * Accept All. Shown until the visitor chooses; "Cookie Settings" in the footer
 * (any element with data-cookie-settings) opens the preferences again.
 */
export default function CookieConsent() {
  const [bar, setBar] = useState(false);
  const [panel, setPanel] = useState(false);
  const [prefs, setPrefs] = useState(() => {
    const c = getConsent();
    return { functional: c?.functional ?? true, analytics: c?.analytics ?? false, marketing: c?.marketing ?? false };
  });

  useEffect(() => {
    // after the Christmas welcome pop-up (if it is showing) has been closed
    const show = () => !getConsent() && !window.__wbxWelcomeOpen && setBar(true);
    const t = setTimeout(show, 1800);
    window.addEventListener('wbx:welcome-closed', show);
    const onClick = (e) => {
      if (!e.target.closest?.('[data-cookie-settings]')) return;
      e.preventDefault();
      setPanel(true);
    };
    document.addEventListener('click', onClick);
    return () => {
      clearTimeout(t);
      window.removeEventListener('wbx:welcome-closed', show);
      document.removeEventListener('click', onClick);
    };
  }, []);

  useEffect(() => {
    if (!panel) return undefined;
    const onKey = (e) => e.key === 'Escape' && setPanel(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel]);

  const save = (choice) => {
    setConsent(choice);
    setPrefs({ functional: choice.functional, analytics: choice.analytics, marketing: choice.marketing });
    setBar(false);
    setPanel(false);
  };
  const all = (on) => save({ functional: on, analytics: on, marketing: on });

  return (
    <>
      {bar && !panel && (
        <div className="wbxc-bar" role="region" aria-label="Cookie consent">
          <div className="wbxc-bar__text">
            <h2>We value your privacy</h2>
            <p>
              We use cookies and similar technologies to improve website functionality, understand how visitors use our
              website, and support our marketing and business development efforts. Some technologies may help us identify
              the companies and individuals visiting our website.
            </p>
            <p>
              You can accept all cookies, manage your preferences, or decline non-essential cookies. You can change your
              preferences at any time.
            </p>
          </div>
          <div className="wbxc-bar__actions">
            <button type="button" className="wbxc-btn wbxc-btn--ghost" onClick={() => setPanel(true)}>
              Customise
            </button>
            <button type="button" className="wbxc-btn" onClick={() => all(false)}>
              Reject All
            </button>
            <button type="button" className="wbxc-btn" onClick={() => all(true)}>
              Accept All
            </button>
          </div>
        </div>
      )}

      {panel && (
        <div className="wbxc-backdrop" onClick={() => setPanel(false)}>
          <div
            className="wbxc-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wbxc-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="wbxc-panel__head">
              <h2 id="wbxc-title">Customise consent preferences</h2>
              <button type="button" className="wbxc-x" onClick={() => setPanel(false)} aria-label="Close">
                ×
              </button>
            </div>
            <div className="wbxc-panel__body">
              <p className="wbxc-intro">
                Choose which cookies WorldBridgeXpress may use. Necessary cookies are always on because the website needs
                them to work.
              </p>
              {CATEGORIES.map((c) => (
                <div key={c.id} className="wbxc-cat">
                  <div className="wbxc-cat__row">
                    <strong>{c.title}</strong>
                    {c.always ? (
                      <span className="wbxc-always">Always active</span>
                    ) : (
                      <label className="wbxc-switch">
                        <input
                          type="checkbox"
                          checked={!!prefs[c.id]}
                          onChange={(e) => setPrefs((p) => ({ ...p, [c.id]: e.target.checked }))}
                        />
                        <span aria-hidden="true" />
                        <span className="wbxc-sr">{c.title}</span>
                      </label>
                    )}
                  </div>
                  <p>{c.text}</p>
                </div>
              ))}
            </div>
            <div className="wbxc-panel__foot">
              <button type="button" className="wbxc-btn wbxc-btn--ghost-dark" onClick={() => all(false)}>
                Reject All
              </button>
              <button type="button" className="wbxc-btn wbxc-btn--ghost-dark" onClick={() => save(prefs)}>
                Save My Preferences
              </button>
              <button type="button" className="wbxc-btn" onClick={() => all(true)}>
                Accept All
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
