// Configurable in-page shortcuts: definitions, normalization, validation, and
// key matching. Kept free of DOM and chrome APIs so both surfaces share it.

import { t } from './i18n.js';

const IS_MAC = (() => {
    try {
        return /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
    } catch (error) {
        return false;
    }
})();

export const SHORTCUT_COMMANDS = Object.freeze([
    Object.freeze({ id: 'bold', label: 'Bold', labelKey: 'shortcutBold', defaultBinding: 'Alt+Shift+KeyB' }),
    Object.freeze({ id: 'highlight', label: 'Highlight', labelKey: 'shortcutHighlight', defaultBinding: 'Alt+Shift+KeyH' }),
    Object.freeze({ id: 'read', label: 'Read Aloud', labelKey: 'shortcutRead', defaultBinding: 'Alt+Shift+KeyR' }),
    Object.freeze({ id: 'continueReading', label: 'Continue Reading', labelKey: 'shortcutContinueReading', defaultBinding: 'Alt+Shift+KeyC' }),
    Object.freeze({ id: 'previousSentence', label: 'Previous Sentence', labelKey: 'shortcutPreviousSentence', defaultBinding: 'Alt+Shift+ArrowLeft' }),
    Object.freeze({ id: 'nextSentence', label: 'Next Sentence', labelKey: 'shortcutNextSentence', defaultBinding: 'Alt+Shift+ArrowRight' }),
    Object.freeze({ id: 'translate', label: 'Translate', labelKey: 'shortcutTranslate', defaultBinding: 'Alt+Shift+KeyG' }),
    Object.freeze({ id: 'language', label: 'Translation Language', labelKey: 'shortcutTranslationLanguage', defaultBinding: 'Alt+Shift+KeyS' }),
    Object.freeze({ id: 'focusMode', label: 'Focus Mode', labelKey: 'shortcutFocusMode', defaultBinding: 'Alt+Shift+KeyD' }),
    Object.freeze({ id: 'readingRuler', label: 'Reading Ruler', labelKey: 'shortcutReadingRuler', defaultBinding: 'Alt+Shift+KeyL' }),
    Object.freeze({ id: 'selectParagraph', label: 'Select Paragraph', labelKey: 'shortcutSelectParagraph', defaultBinding: 'Alt+Shift+ArrowUp' }),
    Object.freeze({ id: 'selectSentence', label: 'Select Sentence', labelKey: 'shortcutSelectSentence', defaultBinding: 'Alt+Shift+ArrowDown' })
]);

/**
 * The user-facing name for one command definition.
 * @param {{label?: string, labelKey?: string}|null} item
 * @returns {string}
 */
export function shortcutCommandLabel(item) {
    if (!item) {
        return t('shortcutFallback', 'Shortcut');
    }
    return t(item.labelKey, item.label);
}

export const DEFAULT_SHORTCUT_BINDINGS = Object.freeze(
    Object.fromEntries(SHORTCUT_COMMANDS.map((item) => [item.id, item.defaultBinding]))
);

// Chrome keeps these Alt+Shift combinations for its own UI. A content script
// never receives them, so a custom binding must not use one.
const RESERVED_CODES = new Set(['KeyA', 'KeyI', 'KeyN', 'KeyT']);

const KEY_CODES = new Set([
    ...Array.from({ length: 26 }, (_, index) =>
        `Key${String.fromCharCode(65 + index)}`),
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown'
]);

/**
 * Parse a canonical binding such as Alt+Shift+KeyB.
 * @param {unknown} binding
 * @returns {{code: string}|null}
 */
export function parseShortcutBinding(binding) {
    if (typeof binding !== 'string') {
        return null;
    }

    const parts = binding.split('+').map((part) => part.trim());
    if (parts.length !== 3 || parts[0] !== 'Alt' || parts[1] !== 'Shift') {
        return null;
    }

    const code = parts[2];
    if (!KEY_CODES.has(code) || RESERVED_CODES.has(code)) {
        return null;
    }

    return { code };
}

/**
 * The label shown to the user, for example Alt+Shift+B or Option+Shift+B.
 * @param {string} binding
 * @param {{aria?: boolean}} [options]
 * @returns {string}
 */
export function formatShortcutBinding(binding, options = {}) {
    const parsed = parseShortcutBinding(binding);
    if (!parsed) {
        return '';
    }

    const key = parsed.code.startsWith('Key')
        ? parsed.code.slice(3)
        : parsed.code.replace('Arrow', '');
    const modifier = IS_MAC && !options.aria ? 'Option' : 'Alt';

    return `${modifier}+Shift+${key}`;
}

/**
 * Capture a binding from a keydown event. Returns null while only modifiers
 * are down or when the key is not one of the supported codes. Reserved Chrome
 * combinations are returned so the editor can explain why they are refused.
 * @param {KeyboardEvent} event
 * @returns {string|null}
 */
export function bindingFromEvent(event) {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) {
        return null;
    }

    if (!KEY_CODES.has(event.code)) {
        return null;
    }

    return `Alt+Shift+${event.code}`;
}

/**
 * Whether a keydown event matches a stored binding.
 * @param {KeyboardEvent} event
 * @param {string} binding
 * @returns {boolean}
 */
export function matchesShortcut(event, binding) {
    const parsed = parseShortcutBinding(binding);
    if (!parsed) {
        return false;
    }

    const key = parsed.code.startsWith('Key')
        ? parsed.code.slice(3).toLowerCase()
        : parsed.code.toLowerCase();

    return event.altKey && event.shiftKey &&
        !event.ctrlKey && !event.metaKey &&
        (event.code === parsed.code ||
            (typeof event.key === 'string' &&
                event.key.toLowerCase() === key));
}

/**
 * Accept a stored map only when every entry is valid and unique. A corrupt
 * map falls back to the shipped defaults as a unit, which is predictable and
 * avoids half-reset shortcuts.
 * @param {unknown} value
 * @returns {Object<string, string>}
 */
export function normalizeShortcutBindings(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { ...DEFAULT_SHORTCUT_BINDINGS };
    }

    const result = {};
    const used = new Set();

    for (const item of SHORTCUT_COMMANDS) {
        const candidate = typeof value[item.id] === 'string'
            ? value[item.id]
            : item.defaultBinding;
        const parsed = parseShortcutBinding(candidate);

        if (!parsed || used.has(candidate)) {
            return { ...DEFAULT_SHORTCUT_BINDINGS };
        }

        result[item.id] = candidate;
        used.add(candidate);
    }

    return result;
}

/**
 * The command already using a binding, if any.
 * @param {Object<string, string>} bindings
 * @param {string} command
 * @param {string} binding
 * @returns {Object|null} The conflicting definition
 */
function conflictingShortcut(bindings, command, binding) {
    for (const item of SHORTCUT_COMMANDS) {
        if (item.id !== command && bindings[item.id] === binding) {
            return item;
        }
    }
    return null;
}

/**
 * Whether a candidate is valid for one command in the current map.
 * @param {Object<string, string>} bindings
 * @param {string} command
 * @param {string} binding
 * @returns {{ok: boolean, reason?: string, conflict?: Object}}
 */
export function validateShortcut(bindings, command, binding) {
    if (typeof binding !== 'string') {
        return {
            ok: false,
            reason: t(
                'shortcutUseModifiers',
                'Use Alt+Shift with a letter or an arrow key.'
            )
        };
    }

    if (!parseShortcutBinding(binding)) {
        if (binding.startsWith('Alt+Shift+')) {
            const code = binding.slice('Alt+Shift+'.length);
            if (RESERVED_CODES.has(code)) {
                return {
                    ok: false,
                    reason: t(
                        'shortcutReserved',
                        'That shortcut is reserved by Chrome.'
                    )
                };
            }
        }
        return {
            ok: false,
            reason: t(
                'shortcutUseModifiers',
                'Use Alt+Shift with a letter or an arrow key.'
            )
        };
    }

    const conflict = conflictingShortcut(bindings, command, binding);
    if (conflict) {
        return {
            ok: false,
            reason: t(
                'shortcutConflict',
                'That shortcut is already used by {command}.',
                { command: shortcutCommandLabel(conflict) }
            ),
            conflict
        };
    }

    return { ok: true };
}
