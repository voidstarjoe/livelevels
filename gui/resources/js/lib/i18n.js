// Minimal i18n: dictionaries of "key": "text with {placeholders}".
// Missing keys fall back to the default language, then to the key itself.

export const DEFAULT_LANG = "en";
export const LANGUAGES = ["en", "it"];

export function createI18n(dicts, lang = DEFAULT_LANG) {
  const current = dicts[lang] ?? {};
  const fallback = dicts[DEFAULT_LANG] ?? {};
  function t(key, params = {}) {
    const text = current[key] ?? fallback[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
  }
  return { lang: lang in dicts ? lang : DEFAULT_LANG, t };
}

// Fills every element with data-i18n="key" (text), data-i18n-title="key"
// (tooltip), data-i18n-label="key" (aria-label, e.g. icon-only buttons) or
// data-i18n-placeholder="key" (input placeholder).
export function translatePage(root, t) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", t(el.dataset.i18nLabel));
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
}
