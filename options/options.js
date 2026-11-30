// options/options.js

import {
    loadSyncedPreferences,
    normalizeSiteRules,
    saveSyncedPreferences
} from '../content-scripts/modules/prefs.js';
import { CONFIG } from '../content-scripts/modules/core.js';
import {
    parseSettingsFile
} from '../content-scripts/modules/settings-io.js';
import {
    applyImportedPreferencesToState,
    buildSettingsFileFromState,
    downloadSettingsFile
} from '../content-scripts/modules/settings-transfer.js';
import {
    normalizeTextDefaults,
    TEXT_DEFAULT_KEYS
} from '../content-scripts/modules/style-defaults.js';
import { clampNumber } from '../content-scripts/modules/text.js';
import {
    normalizeStoredTranslationTarget,
    translationLanguageName,
    TRANSLATION_LANGUAGES
} from '../content-scripts/modules/translation.js';
import { readingPresetById } from '../content-scripts/modules/reading-profiles.js';
import {
    DEFAULT_FOCUS_DIM,
    DEFAULT_RULER_SOURCE,
    clampFocusDim,
    normalizeRulerSource
} from '../content-scripts/modules/reading-aids.js';
import { initTextStylingControls } from '../content-scripts/modules/text-styling-ui.js';
import { initSiteRulesControls } from '../content-scripts/modules/site-rules-ui.js';
import { initSettingsSearch } from '../content-scripts/modules/settings-search.js';
import { initShortcutEditor } from '../content-scripts/modules/shortcut-editor.js';
import { normalizeShortcutBindings } from '../content-scripts/modules/shortcut-defs.js';
import { applyTranslations, t, uiLanguage } from '../content-scripts/modules/i18n.js';

applyTranslations(document);
document.documentElement.lang = uiLanguage();
document.title = t('optionsTitle', 'Settings — Accessibility Text Enhancer');

// Chrome blocks direct chrome:// navigation from an extension page, so open
// the shortcut manager through the tabs API (the same workaround as the popup).
document.querySelector('a[href="chrome://extensions/shortcuts"]')
    ?.addEventListener('click', (event) => {
        event.preventDefault();
        chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    });

const DEFAULTS = {
    darkMode: true,
    ttsVoice: '',
    ttsRate: CONFIG.defaultTtsRate,
    ttsPitch: CONFIG.defaultTtsPitch,
    rulerSource: DEFAULT_RULER_SOURCE,
    focusDim: DEFAULT_FOCUS_DIM
};

const LIMITS = {
    minRate: CONFIG.minTtsRate,
    maxRate: CONFIG.maxTtsRate,
    minPitch: CONFIG.minTtsPitch,
    maxPitch: CONFIG.maxTtsPitch
};

const PRESET_LABEL_KEYS = {
    comfortable: 'presetComfortable',
    dyslexia: 'presetDyslexia',
    'low-vision': 'presetLowVision',
    focus: 'presetFocus'
};

const state = {
    ...DEFAULTS,
    textDefaults: normalizeTextDefaults(),
    siteRules: {},
    shortcutBindings: normalizeShortcutBindings()
};

let voices = [];
let statusTimer = null;

const themeSelect = document.getElementById('toolbar-theme');
const voiceSelect = document.getElementById('tts-voice');
const rateInput = document.getElementById('tts-rate');
const rateValue = document.getElementById('tts-rate-value');
const pitchInput = document.getElementById('tts-pitch');
const pitchValue = document.getElementById('tts-pitch-value');
const rulerSourceSelect = document.getElementById('ruler-source');
const focusDimInput = document.getElementById('focus-dim');
const focusDimValue = document.getElementById('focus-dim-value');
const readingPresets = document.getElementById('reading-presets');
const status = document.getElementById('options-status');
const importFile = document.getElementById('import-file');
const translationSelect = document.getElementById('translation-target');

/**
 * Show a short status message in the page's live region.
 * @param {string} message
 */
function setStatus(message) {
    status.textContent = message;

    if (statusTimer) {
        clearTimeout(statusTimer);
    }

    if (message) {
        statusTimer = setTimeout(() => {
            status.textContent = '';
        }, 5000);
    }
}

/**
 * Persist one or more preferences. Theme and reading preferences sync
 * across the user's Chrome profiles.
 * @param {Record<string, unknown>} values
 * @param {(saved: boolean) => void} [callback]
 */
function savePreferences(values, callback) {
    saveSyncedPreferences(values, (saved) => {
        if (!saved) {
            setStatus(t('optionsSaveFailed', 'Could not save settings. Try again.'));
        }
        if (callback) {
            callback(saved);
        }
    });
}

/**
 * Voices exposed by the browser.
 * @returns {SpeechSynthesisVoice[]}
 */
function getAvailableVoices() {
    if (!('speechSynthesis' in window)) {
        return [];
    }
    return window.speechSynthesis.getVoices() || [];
}

/**
 * Find the voice matching the saved URI or name.
 * @returns {SpeechSynthesisVoice|null}
 */
function findSelectedVoice() {
    if (!state.ttsVoice) {
        return null;
    }

    return voices.find((voice) =>
        voice.voiceURI === state.ttsVoice || voice.name === state.ttsVoice
    ) || null;
}

/**
 * Rebuild the voice list while preserving the current selection.
 */
function populateVoiceSelect() {
    const previous = state.ttsVoice;
    voiceSelect.innerHTML = '';

    const automatic = document.createElement('option');
    automatic.value = '';
    automatic.textContent = t(
        'voiceAutomatic',
        'Automatic (match page language)'
    );
    voiceSelect.appendChild(automatic);

    voices
        .slice()
        .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
        .forEach((voice) => {
            const option = document.createElement('option');
            option.value = voice.voiceURI;
            option.textContent = `${voice.name} (${voice.lang})` +
                (voice.default ? t('voiceDefaultSuffix', ' — default') : '');
            voiceSelect.appendChild(option);
        });

    const hasSavedVoice = voices.some((voice) => voice.voiceURI === previous);
    voiceSelect.value = hasSavedVoice ? previous : '';

    // A saved voice can disappear after an OS voice update. Fall back to
    // automatic once the browser has actually reported its voice list.
    if (previous && voices.length > 0 && !hasSavedVoice) {
        state.ttsVoice = '';
        savePreferences({ ttsVoice: '' });
    }
}

/**
 * Refresh the voice list when the browser finishes loading voices.
 */
function loadVoices() {
    voices = getAvailableVoices();
    populateVoiceSelect();
}

/**
 * Mirror the reading state into the controls.
 */
function syncControls() {
    rateInput.value = String(state.ttsRate);
    rateValue.textContent = state.ttsRate.toFixed(1);
    pitchInput.value = String(state.ttsPitch);
    pitchValue.textContent = state.ttsPitch.toFixed(1);

    const hasSavedVoice = voices.some((voice) => voice.voiceURI === state.ttsVoice);
    voiceSelect.value = hasSavedVoice ? state.ttsVoice : '';

    rulerSourceSelect.value = state.rulerSource;
    focusDimInput.value = String(state.focusDim);
    focusDimValue.textContent = `${state.focusDim}%`;
}

/**
 * Mirror the stored theme into the appearance control.
 */
function syncThemeControl() {
    themeSelect.value = state.darkMode ? 'dark' : 'light';
}

/**
 * Fill the translation target select with the supported languages.
 */
function populateTranslationSelect() {
    translationSelect.textContent = '';

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = t('chooseLanguage', 'Choose a language');
    translationSelect.appendChild(placeholder);

    TRANSLATION_LANGUAGES.forEach(({ code, name }) => {
        const option = document.createElement('option');
        option.value = code;
        option.textContent = name;
        translationSelect.appendChild(option);
    });

    translationSelect.value = state.translationTarget || '';
}

/**
 * Mirror the stored translation target into its select.
 */
function syncTranslationControl() {
    translationSelect.value = state.translationTarget || '';
}

/**
 * Save text defaults, rolling the controls back from storage if the write
 * fails.
 * @param {Object} values
 */
function saveTextDefaults(values) {
    Object.assign(state.textDefaults, values);

    savePreferences(values, (saved) => {
        if (saved) {
            return;
        }

        loadSyncedPreferences().then((result) => {
            state.textDefaults = normalizeTextDefaults(result);
            textControls?.sync();
        }).catch(() => {});
    });
}

/** @type {{sync: (defaults?: Object) => void}|null} */
let textControls = null;

/**
 * Build the shared text-styling controls.
 */
function setupTextControls() {
    textControls = initTextStylingControls({
        root: document,
        getDefaults: () => state.textDefaults,
        save: saveTextDefaults,
        announce: setStatus
    });
}

/** @type {{sync: () => void}|null} */
let shortcutEditor = null;

/**
 * Persist shortcut bindings, rolling the controls back if the write fails.
 * @param {Object} bindings
 * @param {(saved: boolean) => void} callback
 */
function saveShortcuts(bindings, callback) {
    const previous = state.shortcutBindings;
    state.shortcutBindings = normalizeShortcutBindings(bindings);

    savePreferences(
        { shortcutBindings: state.shortcutBindings },
        (saved) => {
            if (!saved) {
                state.shortcutBindings = previous;
                shortcutEditor?.sync();
            }
            callback(saved);
        }
    );
}

/**
 * Build the shared shortcut editor.
 */
function setupShortcutEditor() {
    shortcutEditor = initShortcutEditor({
        root: document,
        getBindings: () => state.shortcutBindings,
        save: saveShortcuts,
        announce: setStatus
    });
}

/** @type {{sync: () => void}|null} */
let siteRulesControls = null;

/**
 * Save a site-rule map, rolling the list back if the write fails.
 * @param {Object<string, 'on'|'off'>} rules
 * @param {string} message
 */
function saveSiteRules(rules, message) {
    const previous = state.siteRules;
    state.siteRules = rules;
    siteRulesControls?.sync();

    savePreferences({ siteRules: rules }, (saved) => {
        if (!saved) {
            state.siteRules = previous;
            siteRulesControls?.sync();
            return;
        }
        setStatus(message);
    });
}

/**
 * Build the shared site-rule list.
 */
function setupSiteRules() {
    siteRulesControls = initSiteRulesControls({
        root: document,
        getRules: () => state.siteRules,
        save: saveSiteRules,
        announce: setStatus
    });
}

/**
 * Speak a short sample with the current settings.
 */
function previewVoice() {
    if (!('speechSynthesis' in window)) {
        setStatus(t('optionsSpeechUnavailable', 'Speech is not available in this browser.'));
        return;
    }

    window.speechSynthesis.cancel();

    const voice = findSelectedVoice();
    const utterance = new SpeechSynthesisUtterance(
        t('voicePreviewSample', 'This is a preview of the reading voice.')
    );

    if (voice) {
        utterance.voice = voice;
    }
    utterance.lang = voice?.lang || navigator.language || 'en';
    utterance.rate = state.ttsRate;
    utterance.pitch = state.ttsPitch;

    utterance.onend = () => {
        setStatus(t('optionsPreviewFinished', 'Preview finished.'));
    };

    utterance.onerror = (event) => {
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
            setStatus(t('optionsPreviewFailed', 'The preview voice could not play.'));
        }
    };

    try {
        window.speechSynthesis.speak(utterance);
        setStatus(t('optionsPreviewPlaying', 'Playing voice preview…'));
    } catch (error) {
        console.warn('Voice preview threw:', error);
        setStatus(t('optionsPreviewFailed', 'The preview voice could not play.'));
    }
}

/**
 * Restore the default reading preferences.
 */
function resetReadingSettings() {
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }

    state.ttsVoice = DEFAULTS.ttsVoice;
    state.ttsRate = DEFAULTS.ttsRate;
    state.ttsPitch = DEFAULTS.ttsPitch;
    state.rulerSource = DEFAULTS.rulerSource;
    state.focusDim = DEFAULTS.focusDim;

    savePreferences({
        ttsVoice: state.ttsVoice,
        ttsRate: state.ttsRate,
        ttsPitch: state.ttsPitch,
        rulerSource: state.rulerSource,
        focusDim: state.focusDim
    });

    syncControls();
    setStatus(t('optionsReadingResetDone', 'Reading settings reset to defaults.'));
}

/**
 * Export the full settings file.
 */
function exportSettings() {
    const settings = buildSettingsFileFromState(
        state,
        chrome.runtime.getManifest().version
    );
    downloadSettingsFile(settings);
    setStatus(t('optionsSettingsExported', 'Settings exported.'));
}

/**
 * Read a chosen settings file and apply it.
 * @param {File} file
 */
function importFileContents(file) {
    const reader = new FileReader();

    reader.onload = (event) => {
        let parsed;

        try {
            parsed = parseSettingsFile(event.target.result);
        } catch (error) {
            console.warn('Import error:', error);
            setStatus(t('optionsInvalidJson', 'That file is not valid settings JSON.'));
            return;
        }

        if (!parsed) {
            setStatus(t('optionsNoSettingsFound', 'No settings found in that file.'));
            return;
        }

        const hasSettings = applyImportedPreferencesToState(
            state,
            parsed.preferences
        );
        const hasRules = parsed.hasRules;

        if (!hasSettings && !hasRules) {
            setStatus(t('optionsNoSettingsFound', 'No settings found in that file.'));
            return;
        }

        const updates = {
            darkMode: state.darkMode,
            ttsVoice: state.ttsVoice,
            ttsRate: state.ttsRate,
            ttsPitch: state.ttsPitch,
            rulerSource: state.rulerSource,
            focusDim: state.focusDim,
            ...state.textDefaults
        };

        if (typeof parsed.preferences.translationTarget === 'string') {
            updates.translationTarget = state.translationTarget;
        }

        if (parsed.preferences.shortcutBindings &&
            typeof parsed.preferences.shortcutBindings === 'object') {
            updates.shortcutBindings = state.shortcutBindings;
        }

        if (hasRules) {
            state.siteRules = parsed.siteRules;
            updates.siteRules = state.siteRules;
        }

        savePreferences(updates, (saved) => {
            if (!saved) {
                return;
            }
            loadVoices();
            syncControls();
            syncThemeControl();
            syncTranslationControl();
            textControls.sync();
            siteRulesControls.sync();
            shortcutEditor.sync();
            setStatus(t('optionsSettingsImported', 'Settings imported.'));
        });
    };

    reader.onerror = () => {
        setStatus(t('optionsReadFailed', 'Could not read that settings file.'));
    };

    reader.readAsText(file);
}

// Load saved preferences.
setupTextControls();
setupSiteRules();
setupShortcutEditor();

initSettingsSearch({
    root: document,
    input: document.getElementById('settings-search'),
    clear: document.getElementById('settings-search-clear'),
    status: document.getElementById('settings-search-status'),
    itemSelector: '.card',
    fieldSelector: '.field',
    headingSelector: 'h2'
});

loadSyncedPreferences().then((result) => {
    state.darkMode = typeof result.darkMode === 'boolean'
        ? result.darkMode
        : DEFAULTS.darkMode;
    state.ttsVoice = typeof result.ttsVoice === 'string' ? result.ttsVoice : '';
    state.ttsRate = clampNumber(
        result.ttsRate,
        LIMITS.minRate,
        LIMITS.maxRate,
        DEFAULTS.ttsRate
    );
    state.ttsPitch = clampNumber(
        result.ttsPitch,
        LIMITS.minPitch,
        LIMITS.maxPitch,
        DEFAULTS.ttsPitch
    );
    state.textDefaults = normalizeTextDefaults(result);
    state.siteRules = normalizeSiteRules(result.siteRules);
    state.translationTarget = normalizeStoredTranslationTarget(
        result.translationTarget
    );
    state.shortcutBindings = normalizeShortcutBindings(
        result.shortcutBindings
    );
    state.rulerSource = normalizeRulerSource(result.rulerSource);
    state.focusDim = clampFocusDim(result.focusDim);

    loadVoices();
    populateTranslationSelect();
    syncControls();
    syncThemeControl();
    syncTranslationControl();
    textControls.sync();
    siteRulesControls.sync();
    shortcutEditor.sync();
}).catch(() => {
    setStatus(t('optionsLoadFailed', 'Could not load settings. Try reopening this page.'));
});

// Keep the page in sync if the same settings are changed from the in-page
// toolbar or another profile while this page is open.
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync') {
        return;
    }

    let changed = false;

    if (changes.darkMode) {
        state.darkMode = changes.darkMode.newValue !== false;
        syncThemeControl();
    }

    if (changes.ttsVoice) {
        state.ttsVoice = typeof changes.ttsVoice.newValue === 'string'
            ? changes.ttsVoice.newValue
            : '';
        changed = true;
    }

    if (changes.ttsRate) {
        state.ttsRate = clampNumber(
            changes.ttsRate.newValue,
            LIMITS.minRate,
            LIMITS.maxRate,
            DEFAULTS.ttsRate
        );
        changed = true;
    }

    if (changes.ttsPitch) {
        state.ttsPitch = clampNumber(
            changes.ttsPitch.newValue,
            LIMITS.minPitch,
            LIMITS.maxPitch,
            DEFAULTS.ttsPitch
        );
        changed = true;
    }

    if (changes.rulerSource) {
        state.rulerSource = normalizeRulerSource(changes.rulerSource.newValue);
        changed = true;
    }

    if (changes.focusDim) {
        state.focusDim = clampFocusDim(changes.focusDim.newValue);
        changed = true;
    }

    if (TEXT_DEFAULT_KEYS.some((key) => changes[key])) {
        const next = { ...state.textDefaults };
        for (const key of TEXT_DEFAULT_KEYS) {
            if (changes[key]) {
                next[key] = changes[key].newValue;
            }
        }
        state.textDefaults = normalizeTextDefaults(next);
        textControls.sync();
    }

    if (changes.siteRules) {
        state.siteRules = normalizeSiteRules(changes.siteRules.newValue);
        siteRulesControls.sync();
    }

    // Keep the target select and the export value fresh when another page
    // changes the language.
    if (changes.translationTarget) {
        state.translationTarget = normalizeStoredTranslationTarget(
            changes.translationTarget.newValue
        );
        syncTranslationControl();
    }

    if (changes.shortcutBindings) {
        state.shortcutBindings = normalizeShortcutBindings(
            changes.shortcutBindings.newValue
        );
        shortcutEditor.sync();
    }

    if (changed) {
        syncControls();
    }
});

// Voices load asynchronously on most platforms.
if ('speechSynthesis' in window) {
    if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    } else {
        window.speechSynthesis.onvoiceschanged = loadVoices;
    }
}

themeSelect.addEventListener('change', () => {
    state.darkMode = themeSelect.value !== 'light';
    savePreferences({ darkMode: state.darkMode });
});

translationSelect.addEventListener('change', () => {
    const value = normalizeStoredTranslationTarget(translationSelect.value);
    state.translationTarget = value;
    savePreferences({ translationTarget: value });
    setStatus(value
        ? t('translationTargetSet', 'Translation target: {language}', {
            language: translationLanguageName(value)
        })
        : t('translationTargetCleared', 'Translation target cleared.'));
});

voiceSelect.addEventListener('change', () => {
    state.ttsVoice = voiceSelect.value;
    savePreferences({ ttsVoice: state.ttsVoice });
});

readingPresets?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-preset]');
    const preset = button ? readingPresetById(button.dataset.preset) : null;
    if (!preset) {
        return;
    }

    state.textDefaults = normalizeTextDefaults(preset.textDefaults);
    saveTextDefaults(state.textDefaults);
    textControls.sync();
    setStatus(t('optionsPresetApplied', 'Reading preset: {preset} (text styling).', {
        preset: t(PRESET_LABEL_KEYS[preset.id] || 'presetComfortable', preset.name)
    }));
});

rulerSourceSelect.addEventListener('change', () => {
    state.rulerSource = normalizeRulerSource(rulerSourceSelect.value);
    savePreferences({ rulerSource: state.rulerSource });
    const label = rulerSourceSelect.selectedOptions[0]?.textContent || '';
    setStatus(t('rulerFollowsSet', 'Ruler follows: {source}', { source: label }));
});

focusDimInput.addEventListener('input', () => {
    state.focusDim = clampFocusDim(focusDimInput.value);
    focusDimValue.textContent = `${state.focusDim}%`;
});

focusDimInput.addEventListener('change', () => {
    savePreferences({ focusDim: state.focusDim });
});

rateInput.addEventListener('input', () => {
    state.ttsRate = clampNumber(
        parseFloat(rateInput.value),
        LIMITS.minRate,
        LIMITS.maxRate,
        DEFAULTS.ttsRate
    );
    rateValue.textContent = state.ttsRate.toFixed(1);
});

rateInput.addEventListener('change', () => {
    savePreferences({ ttsRate: state.ttsRate });
});

pitchInput.addEventListener('input', () => {
    state.ttsPitch = clampNumber(
        parseFloat(pitchInput.value),
        LIMITS.minPitch,
        LIMITS.maxPitch,
        DEFAULTS.ttsPitch
    );
    pitchValue.textContent = state.ttsPitch.toFixed(1);
});

pitchInput.addEventListener('change', () => {
    savePreferences({ ttsPitch: state.ttsPitch });
});

document.getElementById('preview-voice').addEventListener('click', previewVoice);
document.getElementById('reset-reading').addEventListener('click', resetReadingSettings);
document.getElementById('export-settings').addEventListener('click', exportSettings);
document.getElementById('import-settings').addEventListener('click', () => {
    importFile.click();
});

importFile.addEventListener('change', () => {
    const file = importFile.files[0];
    importFile.value = '';
    if (file) {
        importFileContents(file);
    }
});

document.getElementById('version').textContent =
    `v${chrome.runtime.getManifest().version}`;
