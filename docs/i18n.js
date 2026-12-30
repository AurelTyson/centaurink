// Two languages for both pages. The English text is the key, French lives in fr.js.
//   loc('Hello {0}', name)                        text, with values
//   locn(3, '{0} stroke', '{0} strokes')          text with a count, which is value {0}
//   <p data-t>Hello</p>                           content of an element
//   <button data-ta="title" title="Undo">         attributes of an element
globalThis.I18N = (() => {
  const KEY = 'centaurink-lang',
    LANGS = ['en', 'fr'];
  const asked = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try {
    if (LANGS.includes(asked)) localStorage.setItem(KEY, asked);
    saved = localStorage.getItem(KEY);
  } catch (e) {}
  const lang = [asked, saved, navigator.language?.slice(0, 2)].find((l) => LANGS.includes(l)) || 'en';

  const loc = (text, ...values) => ((lang === 'fr' && FR[text]) || text).replace(/\{(\d)\}/g, (m, i) => values[i] ?? m);
  // French uses the singular for 0 and 1, English for 1 only
  const locn = (n, one, many, ...values) => loc((lang === 'fr' ? n < 2 : n === 1) ? one : many, n, ...values);

  function page() {
    document.documentElement.lang = lang;
    for (const e of document.querySelectorAll('[data-t]')) e.innerHTML = loc(e.innerHTML.trim().replace(/\s+/g, ' '));
    for (const e of document.querySelectorAll('[data-ta]'))
      for (const a of e.dataset.ta.split(',')) e.setAttribute(a, loc(e.getAttribute(a)));
    for (const e of document.querySelectorAll('[data-lang]'))
      if (e.dataset.lang === lang) e.setAttribute('aria-current', 'true');
  }
  return { lang, loc, locn, page, comma: lang === 'fr' ? ',' : '.' };
})();
