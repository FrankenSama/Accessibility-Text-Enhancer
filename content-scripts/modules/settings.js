// Reading preferences dialog plus settings import and export.

import { CONFIG, STATE } from './core.js';
import { clampNumber } from './text.js';
import { getMountNode } from './dom.js';
import { showToast } from './toast.js';
import { applyTheme, refreshShortcutTooltips, refreshTextCommandLabels } from './toolbar.js';
import { getPageLanguage, pickReadingVoice, populateVoiceSelect } from './reading.js';
import { loadSyncedPreferences, saveSyncedPreferences } from './prefs.js';
import { parseSettingsFile } from './settings-io.js';
import {
    applyImportedPreferencesToState,
    buildSettingsFileFromState,
    downloadSettingsFile
} from './settings-transfer.js';
import { READING_PRESETS, readingPresetById } from './reading-profiles.js';
import {
    DEFAULT_FOCUS_DIM,
    DEFAULT_RULER_SOURCE,
    MAX_FOCUS_DIM,
    MIN_FOCUS_DIM,
    clampFocusDim,
    normalizeRulerSource
} from './reading-aids.js';
import {
    applyReadingAidSettings,
    disableFocusMode,
    disableReadingRuler,
    enableFocusMode,
    enableReadingRuler
} from './reading-aids-ui.js';
import {
    normalizeTextDefaults
} from './style-defaults.js';
import { initTextStylingControls } from './text-styling-ui.js';
import { initSettingsSearch } from './settings-search.js';
import { initShortcutEditor } from './shortcut-editor.js';
import { normalizeShortcutBindings } from './shortcut-defs.js';
import { applyTranslations, t, uiLanguage } from './i18n.js';
import { closeTranslationBubble } from './translation-inline.js';
import {
    normalizeStoredTranslationTarget,
    translationLanguageName,
    TRANSLATION_LANGUAGES
} from './translation.js';
import { hasPageChanges, resetPageChanges } from './history.js';

let settingsReturnFocus = null;
let textStylingControls = null;
let settingsSearch = null;
let shortcutEditor = null;

const PRESET_LABEL_KEYS = {
    comfortable: 'presetComfortable',
    dyslexia: 'presetDyslexia',
    'low-vision': 'presetLowVision',
    focus: 'presetFocus'
};

// ==================== SETTINGS PANEL ====================

/**
 * Show the settings panel.
 */
export function showSettingsPanel() {
    removeSettingsPanel();
    settingsReturnFocus = document.querySelector(
        `#${CONFIG.toolbarId} [data-command="settings"]`
    ) || document.activeElement;

    const overlay = document.createElement('div');
    overlay.id = CONFIG.settingsOverlayId;
    overlay.setAttribute('aria-hidden', 'true');
    overlay.addEventListener('mousedown', (event) => event.preventDefault());
    overlay.addEventListener('click', removeSettingsPanel);
    getMountNode().appendChild(overlay);

    const panel = document.createElement('div');
    panel.id = CONFIG.settingsPanelId;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('lang', uiLanguage());
    panel.setAttribute('aria-labelledby', 'accessibility-settings-title');

    if (!STATE.isDarkMode) {
        panel.classList.add('light-mode');
    }

    panel.innerHTML = `
        <h3 id="accessibility-settings-title" data-i18n="settingsTitle">Accessibility Settings</h3>

        <div class="settings-search" role="search">
            <label for="atx-settings-search" data-i18n="settingsSearchLabel">Search settings</label>
            <div class="settings-search-row">
                <input type="search" id="atx-settings-search"
                    class="settings-search-input" autocomplete="off"
                    spellcheck="false">
                <button type="button" id="atx-settings-search-clear"
                    class="settings-search-clear" hidden
                    data-i18n="settingsSearchClear">Clear</button>
            </div>
            <p id="atx-settings-search-status" class="settings-search-status"
                role="status" aria-live="polite"></p>
        </div>

        <div class="setting-item text-styling-settings">
            <h4 data-i18n="textStylingHeading">Text styling</h4>
            <p class="setting-help" data-i18n="settingsTextStylingHint">
                These choices apply to the next font, spacing, or highlight
                command.
            </p>

            <div class="setting-field">
                <label for="atx-text-font" data-i18n="fontLabel">Font</label>
                <select id="atx-text-font" class="setting-select"></select>
            </div>

            <div class="setting-field">
                <label for="atx-text-spacing-preset" data-i18n="spacingPresetLabel">Spacing preset</label>
                <select id="atx-text-spacing-preset" class="setting-select"></select>
            </div>

            <div id="atx-custom-spacing" class="custom-spacing" hidden>
                <div class="setting-field">
                    <label for="atx-text-letter-spacing">
                        <span data-i18n="letterSpacingLabel">Letter spacing</span>
                        <output id="atx-text-letter-spacing-value"
                            for="atx-text-letter-spacing">0.125em</output>
                    </label>
                    <input type="range" id="atx-text-letter-spacing">
                </div>

                <div class="setting-field">
                    <label for="atx-text-word-spacing">
                        <span data-i18n="wordSpacingLabel">Word spacing</span>
                        <output id="atx-text-word-spacing-value"
                            for="atx-text-word-spacing">0.25em</output>
                    </label>
                    <input type="range" id="atx-text-word-spacing">
                </div>

                <div class="setting-field">
                    <label for="atx-text-line-height">
                        <span data-i18n="lineHeightLabel">Line height</span>
                        <output id="atx-text-line-height-value"
                            for="atx-text-line-height">1.5</output>
                    </label>
                    <input type="range" id="atx-text-line-height">
                </div>

                <div class="setting-field">
                    <label for="atx-text-paragraph-spacing">
                        <span data-i18n="paragraphSpacingLabel">Paragraph spacing</span>
                        <output id="atx-text-paragraph-spacing-value"
                            for="atx-text-paragraph-spacing">1em</output>
                    </label>
                    <input type="range" id="atx-text-paragraph-spacing">
                </div>
            </div>

            <div class="setting-field">
                <label for="atx-text-highlight-color" data-i18n="highlightColourLabel">Highlight colour</label>
                <div class="color-control">
                    <span id="atx-text-highlight-swatch" class="swatch"
                        aria-hidden="true"></span>
                    <select id="atx-text-highlight-color" class="setting-select"></select>
                </div>
            </div>

            <div class="setting-field">
                <label for="atx-text-highlight-style" data-i18n="highlightStyleLabel">Highlight style</label>
                <select id="atx-text-highlight-style" class="setting-select"></select>
                <p class="setting-help" data-i18n="highlightStyleHint">
                    Auto paints a background when the text stays readable and
                    outlines it otherwise. Background falls back to an
                    underline rather than hiding the text. Force background
                    always paints the fill, even when the text would lose
                    contrast.
                </p>
            </div>

            <div class="preview-field">
                <p class="preview-label" data-i18n="previewLabel">Preview</p>
                <div id="atx-text-preview" class="text-preview" aria-hidden="true">
                    <p data-i18n="previewSentence">The quick brown fox jumps over the lazy dog.</p>
                </div>
            </div>

            <button type="button" id="atx-reset-text-styling"
                class="action-btn reset-btn" data-i18n="resetTextStyling">
                Reset text styling
            </button>
        </div>

        <div class="setting-item reading-settings">
            <h4 data-i18n="readingHeading">Reading aloud</h4>

            <p class="setting-help" data-i18n="settingsReadingPresetHint" data-i18n-html="true">
                <strong>Presets</strong> set the text styling and reading aids
                used next. They do not change the current page on their own.
            </p>
            <div id="atx-reading-presets" class="setting-actions preset-actions">
                ${READING_PRESETS.map((preset) => `
                    <button type="button" class="action-btn preset-btn"
                        data-preset="${preset.id}"
                        title="${t(preset.descriptionKey, preset.description)}">${t(
                            PRESET_LABEL_KEYS[preset.id] || 'presetComfortable',
                            preset.name
                        )}</button>
                `).join('')}
            </div>

            <div class="setting-field">
                <label for="atx-ruler-source" data-i18n="rulerFollowsLabel">Ruler follows</label>
                <select id="atx-ruler-source" class="setting-select">
                    <option value="both" data-i18n="rulerBoth">Pointer and caret</option>
                    <option value="pointer" data-i18n="rulerPointer">Pointer</option>
                    <option value="caret" data-i18n="rulerCaret">Caret</option>
                </select>
            </div>

            <div class="setting-field">
                <label for="atx-focus-dim">
                    <span data-i18n="focusDimLabel">Focus dim</span>
                    <output id="atx-focus-dim-value" for="atx-focus-dim">${STATE.focusDim}%</output>
                </label>
                <input type="range" id="atx-focus-dim"
                    min="${MIN_FOCUS_DIM}" max="${MAX_FOCUS_DIM}"
                    step="5" value="${STATE.focusDim}">
            </div>

            <div class="setting-field">
                <label for="tts-voice" data-i18n="voiceLabel">Voice</label>
                <select id="tts-voice" class="setting-select"></select>
                <p class="setting-help" data-i18n="voiceHint">
                    Automatic chooses a voice that matches the language of the
                    page you are reading.
                </p>
            </div>

            <div class="setting-field">
                <label for="tts-rate">
                    <span data-i18n="speedLabel">Speed</span>
                    <output id="tts-rate-value" for="tts-rate">${STATE.ttsRate.toFixed(1)}</output>
                </label>
                <input type="range" id="tts-rate"
                    min="${CONFIG.minTtsRate}" max="${CONFIG.maxTtsRate}"
                    step="0.1" value="${STATE.ttsRate}">
            </div>

            <div class="setting-field">
                <label for="tts-pitch">
                    <span data-i18n="pitchLabel">Pitch</span>
                    <output id="tts-pitch-value" for="tts-pitch">${STATE.ttsPitch.toFixed(1)}</output>
                </label>
                <input type="range" id="tts-pitch"
                    min="${CONFIG.minTtsPitch}" max="${CONFIG.maxTtsPitch}"
                    step="0.1" value="${STATE.ttsPitch}">
            </div>

            <div class="setting-actions">
                <button type="button" id="preview-voice" class="action-btn preview-btn"
                    data-i18n="previewVoice">
                    Preview voice
                </button>
                <button type="button" id="reset-reading" class="action-btn reset-btn"
                    data-i18n="settingsResetReading">
                    Reset to defaults
                </button>
            </div>
        </div>

        <div class="setting-item translation-settings">
            <h4 data-i18n="translationHeading">Translation</h4>
            <p class="setting-help" data-i18n="settingsTranslationHint">
                The target language for the Translate button. The source is
                detected from the page.
            </p>
            <div class="setting-field">
                <label for="atx-translation-target" data-i18n="targetLanguageLabel">Target language</label>
                <select id="atx-translation-target" class="setting-select"></select>
            </div>
        </div>

        <div class="setting-item shortcut-settings">
            <h4 data-i18n="shortcutsHeading">Keyboard shortcuts</h4>
            <p class="setting-help" data-i18n="shortcutsHint">
                Select a shortcut, then press Alt+Shift (Option+Shift on macOS)
                with a letter or an arrow key. Backspace or Delete resets one
                command; Escape cancels.
            </p>
            <div id="atx-shortcut-list" class="shortcut-list"
                role="group" aria-label="In-page keyboard shortcuts"
                data-i18n-aria-label="shortcutsGroupAria"></div>
            <button type="button" id="atx-reset-shortcuts"
                class="action-btn reset-btn" data-i18n="resetShortcuts">
                Reset all shortcuts
            </button>
            <p class="setting-help" data-i18n="settingsShortcutsManagerHint">
                Focus Toolbar and the global commands are changed at
                chrome://extensions/shortcuts.
            </p>
        </div>

        <div class="setting-item site-rules-settings">
            <h4 data-i18n="siteRulesHeading">Site rules</h4>
            <p class="setting-help" data-i18n="siteRulesOptionsHint">
                Manage every site rule on the extension's settings page.
            </p>
            <button type="button" id="atx-open-options"
                class="action-btn export-btn" data-i18n="openSettingsPage">
                Open settings page
            </button>
        </div>

        <div class="setting-item page-reset">
            <h4 data-i18n="pageHeading">Page</h4>
            <p class="setting-help" data-i18n="pageResetHint">
                Remove every change this extension made to the current page,
                including the undo history.
            </p>
            <button type="button" id="reset-page" class="action-btn reset-btn"
                data-i18n="resetPageChanges">
                Reset page changes
            </button>
        </div>

        <div class="setting-item">
            <button type="button" id="export-settings" class="action-btn export-btn"
                data-i18n="exportSettings">
                Export Settings
            </button>
        </div>

        <div class="setting-item">
            <button type="button" id="import-settings" class="action-btn import-btn"
                data-i18n="importSettings">
                Import Settings
            </button>
        </div>

        <button type="button" class="close-btn" data-i18n="close">Close</button>
    `;

    getMountNode().appendChild(panel);
    applyTranslations(panel);

    settingsSearch = initSettingsSearch({
        root: panel,
        input: panel.querySelector('#atx-settings-search'),
        clear: panel.querySelector('#atx-settings-search-clear'),
        status: panel.querySelector('#atx-settings-search-status'),
        itemSelector: '.setting-item',
        fieldSelector: '.setting-field',
        headingSelector: 'h4'
    });

    shortcutEditor = initShortcutEditor({
        root: panel,
        prefix: 'atx-',
        getBindings: () => STATE.shortcutBindings,
        save: savePanelShortcuts,
        announce: showToast
    });

    textStylingControls = initTextStylingControls({
        root: panel,
        prefix: 'atx-',
        getDefaults: () => STATE.textDefaults,
        save: savePanelTextDefaults,
        announce: showToast
    });

    const closeBtn = panel.querySelector('.close-btn');
    closeBtn.addEventListener('click', removeSettingsPanel);
    panel.querySelector('#atx-open-options').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'open-options' }, () => {
            void chrome.runtime.lastError;
        });
    });
    panel.querySelector('#export-settings').addEventListener('click', exportSettings);
    panel.querySelector('#import-settings').addEventListener('click', importSettings);
    setupReadingSettings(panel);
    setupTranslationSettings(panel);
    setupPageReset(panel);

    // Keep keyboard focus inside the dialog while it is open.
    panel.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') {
            return;
        }

        const focusable = Array.from(
            panel.querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])')
        ).filter((element) => !element.disabled);

        if (focusable.length === 0) {
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    closeBtn.focus();
}

/**
 * Persist a text-styling change from the in-page dialog. The app's storage
 * listener refreshes the shared STATE and the toolbar labels.
 * @param {Object} values
 */
function savePanelTextDefaults(values) {
    Object.assign(STATE.textDefaults, values);
    STATE.textDefaults = normalizeTextDefaults(STATE.textDefaults);

    saveSyncedPreferences(values, (saved) => {
        if (saved) {
            return;
        }

        loadSyncedPreferences().then((result) => {
            STATE.textDefaults = normalizeTextDefaults(result);
            syncTextStylingControls();
        }).catch(() => {});

        showToast(t('textStylingSaveFailed', 'Could not save text styling'), { error: true });
    });
}

/**
 * Persist shortcut bindings from the in-page dialog, rolling back on failure.
 * The controller announces success; the storage listener refreshes tooltips.
 * @param {Object} bindings
 * @param {(saved: boolean) => void} callback
 */
function savePanelShortcuts(bindings, callback) {
    const previous = STATE.shortcutBindings;
    STATE.shortcutBindings = normalizeShortcutBindings(bindings);

    saveSyncedPreferences(
        { shortcutBindings: STATE.shortcutBindings },
        (saved) => {
            if (!saved) {
                STATE.shortcutBindings = previous;
                shortcutEditor?.sync();
            }
            callback(saved);
        }
    );
}

/**
 * Refresh the shortcut editor if the settings dialog is open.
 */
export function syncShortcutEditor() {
    shortcutEditor?.sync();
}

/**
 * Refresh the text-styling controls if the settings dialog is open.
 */
export function syncTextStylingControls() {
    if (textStylingControls) {
        textStylingControls.sync();
    }
}

/**
 * Wire the reading controls in the settings dialog to storage.
 * @param {HTMLElement} panel
 */
function setupReadingSettings(panel) {
    populateVoiceSelect();
    syncReadingSettingsControls();

    panel.querySelectorAll('[data-preset]').forEach((button) => {
        button.addEventListener('click', () => {
            applyReadingPreset(button.dataset.preset);
        });
    });

    const rulerSelect = panel.querySelector('#atx-ruler-source');
    if (rulerSelect) {
        rulerSelect.addEventListener('change', () => {
            STATE.rulerSource = normalizeRulerSource(rulerSelect.value);
            saveSyncedPreferences({ rulerSource: STATE.rulerSource });
            applyReadingAidSettings();
            const label = rulerSelect.selectedOptions[0]?.textContent || '';
            showToast(t('rulerFollowsSet', 'Ruler follows: {source}', { source: label }));
        });
    }

    const dimInput = panel.querySelector('#atx-focus-dim');
    const dimOutput = panel.querySelector('#atx-focus-dim-value');
    if (dimInput) {
        const updateDim = (save) => {
            STATE.focusDim = clampFocusDim(dimInput.value);
            dimInput.value = String(STATE.focusDim);
            if (dimOutput) {
                dimOutput.textContent = `${STATE.focusDim}%`;
            }
            applyReadingAidSettings();
            if (save) {
                saveSyncedPreferences({ focusDim: STATE.focusDim });
            }
        };
        dimInput.addEventListener('input', () => updateDim(false));
        dimInput.addEventListener('change', () => updateDim(true));
    }

    const voiceSelect = panel.querySelector('#tts-voice');
    const rateInput = panel.querySelector('#tts-rate');
    const pitchInput = panel.querySelector('#tts-pitch');

    voiceSelect.addEventListener('change', () => {
        STATE.ttsVoice = voiceSelect.value;
        saveSyncedPreferences({ ttsVoice: STATE.ttsVoice });

        // Apply the new voice to sentences that are not queued yet.
        if (STATE.speech) {
            STATE.speech.voice = pickReadingVoice();
        }
    });

    const bindRange = (input, outputId, stateKey) => {
        const output = panel.querySelector(`#${outputId}`);
        const defaultKey = stateKey === 'ttsRate' ? 'defaultTtsRate' : 'defaultTtsPitch';

        input.addEventListener('input', () => {
            STATE[stateKey] = clampNumber(
                parseFloat(input.value),
                parseFloat(input.min),
                parseFloat(input.max),
                CONFIG[defaultKey]
            );
            output.textContent = STATE[stateKey].toFixed(1);
        });

        input.addEventListener('change', () => {
            saveSyncedPreferences({ [stateKey]: STATE[stateKey] });
        });
    };

    bindRange(rateInput, 'tts-rate-value', 'ttsRate');
    bindRange(pitchInput, 'tts-pitch-value', 'ttsPitch');

    panel.querySelector('#preview-voice').addEventListener('click', previewReadingVoice);
    panel.querySelector('#reset-reading').addEventListener('click', resetReadingSettings);
}

/**
 * Apply a built-in reading preset. It writes the same defaults the text
 * commands use and sets the two reading aids; it does not restyle the current
 * selection by itself.
 * @param {string} id
 */
function applyReadingPreset(id) {
    const preset = readingPresetById(id);
    if (!preset) {
        return;
    }

    savePanelTextDefaults(preset.textDefaults);

    if (preset.focusMode) {
        enableFocusMode();
    } else {
        disableFocusMode({ silent: true });
    }

    if (preset.ruler) {
        enableReadingRuler();
    } else {
        disableReadingRuler({ silent: true });
    }

    refreshTextCommandLabels();
    syncTextStylingControls();
    showToast(t('readingPresetApplied', 'Reading preset: {preset}', { preset: t(PRESET_LABEL_KEYS[preset.id] || 'presetComfortable', preset.name) }));
}

/**
 * Wire the Reset page control. The first press arms the button so a stray
 * click cannot wipe a page of work; the second press performs the reset.
 * @param {HTMLElement} panel
 */
function setupPageReset(panel) {
    const button = panel.querySelector('#reset-page');
    let armed = false;
    let timer = null;

    const disarm = () => {
        armed = false;
        button.textContent = t('resetPageChanges', 'Reset page changes');
        button.classList.remove('armed');
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
    };

    button.addEventListener('click', () => {
        if (!hasPageChanges()) {
            showToast(t('nothingToReset', 'Nothing to reset'));
            return;
        }

        if (!armed) {
            armed = true;
            button.textContent = t('pageResetConfirm', 'Confirm reset');
            button.classList.add('armed');
            showToast(t('pageResetPrompt', 'Press Reset page changes again to confirm'));
            timer = setTimeout(disarm, 5000);
            return;
        }

        disarm();

        if (resetPageChanges()) {
            closeTranslationBubble({ restoreFocus: false });
            removeSettingsPanel();
        }
    });
}

/**
 * Wire the translation target select in the settings dialog to storage.
 * @param {HTMLElement} panel
 */
function setupTranslationSettings(panel) {
    const select = panel.querySelector('#atx-translation-target');
    if (!select) {
        return;
    }

    select.textContent = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = t('chooseLanguage', 'Choose a language');
    select.appendChild(placeholder);

    TRANSLATION_LANGUAGES.forEach(({ code, name }) => {
        const option = document.createElement('option');
        option.value = code;
        option.textContent = name;
        select.appendChild(option);
    });

    select.value = STATE.translationTarget || '';
    select.addEventListener('change', () => {
        const value = normalizeStoredTranslationTarget(select.value);
        STATE.translationTarget = value;
        saveSyncedPreferences({ translationTarget: value });
        showToast(value
            ? t('translationTargetSet', 'Translation target: {language}', {
                language: translationLanguageName(value)
            })
            : t('translationTargetCleared', 'Translation target cleared'));
    });
}

/**
 * Refresh the translation target select if the settings dialog is open.
 */
export function syncTranslationSettingsControls() {
    const panel = document.getElementById(CONFIG.settingsPanelId);
    const select = panel?.querySelector('#atx-translation-target');
    if (select) {
        select.value = STATE.translationTarget || '';
    }
}

/**
 * Refresh the reading controls if the settings dialog is open.
 */
export function syncReadingSettingsControls() {
    const panel = document.getElementById(CONFIG.settingsPanelId);
    if (!panel) {
        return;
    }

    const rateInput = panel.querySelector('#tts-rate');
    if (rateInput) {
        rateInput.value = String(STATE.ttsRate);
    }
    const rateValue = panel.querySelector('#tts-rate-value');
    if (rateValue) {
        rateValue.textContent = STATE.ttsRate.toFixed(1);
    }

    const pitchInput = panel.querySelector('#tts-pitch');
    if (pitchInput) {
        pitchInput.value = String(STATE.ttsPitch);
    }
    const pitchValue = panel.querySelector('#tts-pitch-value');
    if (pitchValue) {
        pitchValue.textContent = STATE.ttsPitch.toFixed(1);
    }

    const rulerSelect = panel.querySelector('#atx-ruler-source');
    if (rulerSelect) {
        rulerSelect.value = STATE.rulerSource;
    }

    const dimInput = panel.querySelector('#atx-focus-dim');
    if (dimInput) {
        dimInput.value = String(STATE.focusDim);
    }
    const dimValue = panel.querySelector('#atx-focus-dim-value');
    if (dimValue) {
        dimValue.textContent = `${STATE.focusDim}%`;
    }
}

/**
 * Speak a short sample with the current reading settings.
 */
function previewReadingVoice() {
    if (!('speechSynthesis' in window)) {
        showToast(t('speechUnavailable', 'Speech is not available in this browser'), { error: true });
        return;
    }

    if (STATE.speech) {
        showToast(t('stopReadingBeforePreview', 'Stop reading before previewing a voice'));
        return;
    }

    window.speechSynthesis.cancel();

    const voice = pickReadingVoice();
    const utterance = new SpeechSynthesisUtterance(
        t('voicePreviewSample', 'This is a preview of the reading voice.')
    );

    if (voice) {
        utterance.voice = voice;
    }
    utterance.lang = voice?.lang || getPageLanguage();
    utterance.rate = STATE.ttsRate;
    utterance.pitch = STATE.ttsPitch;

    utterance.onerror = (event) => {
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
            showToast(t('voicePreviewFailed', 'Voice preview could not play'), { error: true });
        }
    };

    try {
        window.speechSynthesis.speak(utterance);
    } catch (error) {
        console.warn('Voice preview threw:', error);
        showToast(t('voicePreviewFailed', 'Voice preview could not play'), { error: true });
    }
}

/**
 * Restore the default reading preferences.
 */
function resetReadingSettings() {
    STATE.ttsVoice = '';
    STATE.ttsRate = CONFIG.defaultTtsRate;
    STATE.ttsPitch = CONFIG.defaultTtsPitch;
    STATE.rulerSource = DEFAULT_RULER_SOURCE;
    STATE.focusDim = DEFAULT_FOCUS_DIM;

    saveSyncedPreferences({
        ttsVoice: STATE.ttsVoice,
        ttsRate: STATE.ttsRate,
        ttsPitch: STATE.ttsPitch,
        rulerSource: STATE.rulerSource,
        focusDim: STATE.focusDim
    });
    applyReadingAidSettings();

    if (STATE.speech) {
        STATE.speech.voice = pickReadingVoice(
            STATE.speech.language,
            STATE.speech.preferLanguage
        );
    }

    populateVoiceSelect();
    syncReadingSettingsControls();
    showToast(t('readingResetDone', 'Reading settings reset to defaults'));
}

/**
 * Remove the settings panel and restore focus.
 */
export function removeSettingsPanel() {
    const panel = document.getElementById(CONFIG.settingsPanelId);
    const overlay = document.getElementById(CONFIG.settingsOverlayId);
    const hadPanel = Boolean(panel || overlay);

    if (panel) {
        panel.remove();
    }
    if (overlay) {
        overlay.remove();
    }

    textStylingControls = null;
    settingsSearch?.destroy();
    settingsSearch = null;
    shortcutEditor?.destroy();
    shortcutEditor = null;

    // Only move focus back when a dialog was actually open. This keeps a
    // storage-triggered cleanup from stealing focus on an unrelated page.
    if (hadPanel && settingsReturnFocus && settingsReturnFocus.isConnected) {
        settingsReturnFocus.focus();
    }
    settingsReturnFocus = null;
}

/**
 * Export settings to a JSON file.
 */
function exportSettings() {
    const settings = buildSettingsFileFromState(
        STATE,
        chrome.runtime.getManifest().version
    );
    try {
        downloadSettingsFile(settings);
        showToast(t('settingsExported', 'Settings exported'));
    } catch (error) {
        console.error('Export error:', error);
        showToast(t('settingsExportFailed', 'Could not export settings'), { error: true });
    }
}

/**
 * Import settings from a JSON file.
 */
function importSettings() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';

    input.addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (!file) {
            return;
        }

        const reader = new FileReader();
        reader.onload = (loadEvent) => {
            try {
                const parsed = parseSettingsFile(loadEvent.target.result);

                if (!parsed) {
                    showToast(t('settingsImportEmpty', 'No settings found in file'), { error: true });
                    return;
                }

                const previousState = {
                    isDarkMode: STATE.isDarkMode,
                    ttsVoice: STATE.ttsVoice,
                    ttsRate: STATE.ttsRate,
                    ttsPitch: STATE.ttsPitch,
                    rulerSource: STATE.rulerSource,
                    focusDim: STATE.focusDim,
                    translationTarget: STATE.translationTarget,
                    textDefaults: { ...STATE.textDefaults },
                    shortcutBindings: { ...STATE.shortcutBindings },
                    siteRules: { ...STATE.siteRules }
                };

                const hasSettings = applyImportedPreferencesToState(
                    STATE,
                    parsed.preferences
                );
                const hasRules = parsed.hasRules;

                if (!hasSettings && !hasRules) {
                    showToast(t('settingsImportEmpty', 'No settings found in file'), { error: true });
                    return;
                }

                const updates = {
                    darkMode: STATE.isDarkMode,
                    ttsVoice: STATE.ttsVoice,
                    ttsRate: STATE.ttsRate,
                    ttsPitch: STATE.ttsPitch,
                    rulerSource: STATE.rulerSource,
                    focusDim: STATE.focusDim,
                    ...STATE.textDefaults
                };

                if (typeof parsed.preferences.translationTarget === 'string') {
                    updates.translationTarget = STATE.translationTarget;
                }

                if (parsed.preferences.shortcutBindings &&
                    typeof parsed.preferences.shortcutBindings === 'object') {
                    updates.shortcutBindings = STATE.shortcutBindings;
                }

                if (hasRules) {
                    STATE.siteRules = parsed.siteRules;
                    updates.siteRules = STATE.siteRules;
                }

                saveSyncedPreferences(updates, (saved) => {
                    if (!saved) {
                        Object.assign(STATE, previousState);
                        applyTheme();
                        applyReadingAidSettings();
                        syncReadingSettingsControls();
                        syncTextStylingControls();
                        syncTranslationSettingsControls();
                        syncShortcutEditor();
                        refreshShortcutTooltips();
                        showToast(t(
                            'settingsImportSaveFailed',
                            'Could not save the imported settings'
                        ), { error: true });
                        return;
                    }

                    applyTheme();
                    applyReadingAidSettings();
                    syncReadingSettingsControls();
                    syncShortcutEditor();
                    refreshShortcutTooltips();
                    showToast(t('settingsImportSuccess', 'Settings imported successfully'));
                    removeSettingsPanel();
                });
            } catch (error) {
                showToast(t('settingsImportError', 'Error importing settings'), { error: true });
                console.error('Import error:', error);
            }
        };
        reader.onerror = () => {
            showToast(t('settingsImportReadError', 'Error reading settings file'), { error: true });
        };
        reader.readAsText(file);
    });

    input.click();
}

/**
 * Toggle toolbar theme.
 */
export function toggleToolbarTheme() {
    STATE.isDarkMode = !STATE.isDarkMode;
    saveSyncedPreferences({ darkMode: STATE.isDarkMode });
    applyTheme();
    // The preview's contrast fallback depends on the panel's text colour.
    syncTextStylingControls();
    showToast(t(
        STATE.isDarkMode ? 'darkModeActivated' : 'lightModeActivated',
        STATE.isDarkMode ? 'Dark mode activated' : 'Light mode activated'
    ));
}
