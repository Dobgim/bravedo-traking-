// Cookie consent choices, kept in this browser (localStorage).
// necessary: always on. functional: live chat (Tawk.to). analytics / marketing:
// nothing uses them yet; they are recorded so future tools can respect them.
const KEY = 'wbx-cookie-consent';

export const CATEGORIES = [
  {
    id: 'necessary',
    title: 'Necessary',
    always: true,
    text: 'Needed for the website to work: page security, sign-in, and remembering this choice. These cannot be switched off.',
  },
  {
    id: 'functional',
    title: 'Functional',
    text: 'Lets features such as our live chat work and remember you between pages.',
  },
  {
    id: 'analytics',
    title: 'Analytics',
    text: 'Helps us understand how visitors use the website, so we can improve it.',
  },
  {
    id: 'marketing',
    title: 'Marketing',
    text: 'Used to support our marketing and business development, and to show relevant information about our services.',
  },
];

export function getConsent() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

export function setConsent(choice) {
  const value = { ...choice, necessary: true, at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
  window.dispatchEvent(new CustomEvent('wbx:consent', { detail: value }));
  return value;
}

/** True unless the visitor turned this category off. */
export function allowed(category) {
  const c = getConsent();
  return !c || c[category] !== false;
}
