// Shared UI localization. Chrome chooses the locale from _locales; the
// English source string is kept as a fallback so tests and untranslated
// strings stay usable.

/**
 * The browser UI language, used for the `lang` attribute on extension UI.
 * @returns {string}
 */
export function uiLanguage() {
    try {
        return chrome?.i18n?.getUILanguage?.() || 'en';
    } catch (error) {
        return 'en';
    }
}

/**
 * Translate a message key and interpolate {placeholders}.
 * @param {string} key
 * @param {string} fallback
 * @param {Record<string, string|number>} [values]
 * @returns {string}
 */
export function t(key, fallback, values = {}) {
    let message = '';

    try {
        message = chrome?.i18n?.getMessage?.(key) || '';
    } catch (error) {
        message = '';
    }

    const template = message || fallback || key;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
        values[name] === undefined ? match : String(values[name])
    );
}

/**
 * Localize static HTML marked with data-i18n attributes.
 * @param {ParentNode} [root]
 */
export function applyTranslations(root = document) {
    root.querySelectorAll('[data-i18n]').forEach((element) => {
        const key = element.dataset.i18n;
        const useHtml = element.dataset.i18nHtml === 'true';
        const fallback = element.dataset.i18nFallback ||
            (useHtml ? element.innerHTML.trim() : element.textContent.trim());
        const translated = t(key, fallback);
        if (useHtml) {
            element.innerHTML = translated;
        } else {
            element.textContent = translated;
        }
    });

    root.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
        const key = element.dataset.i18nAriaLabel;
        element.setAttribute('aria-label', t(key, element.getAttribute('aria-label') || ''));
    });

    root.querySelectorAll('[data-i18n-title]').forEach((element) => {
        const key = element.dataset.i18nTitle;
        element.setAttribute('title', t(key, element.getAttribute('title') || ''));
    });

    root.querySelectorAll('[data-i18n-tooltip]').forEach((element) => {
        const key = element.dataset.i18nTooltip;
        element.setAttribute('data-tooltip', t(
            key,
            element.getAttribute('data-tooltip') || ''
        ));
    });

    root.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
        const key = element.dataset.i18nPlaceholder;
        element.setAttribute('placeholder', t(key, element.getAttribute('placeholder') || ''));
    });
}
