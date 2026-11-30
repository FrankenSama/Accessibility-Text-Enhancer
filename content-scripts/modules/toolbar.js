// Toolbar rendering, positioning, keyboard navigation, and visual state.

import {
    CONFIG,
    SHORTCUT_ARIA,
    SHORTCUT_LABELS,
    STATE,
    TOGGLE_COMMANDS
} from './core.js';
import { getMountNode, closestBlock } from './dom.js';
import {
    FONT_LABELS,
    FONT_LABEL_KEYS,
    HIGHLIGHT_COLORS,
    HIGHLIGHT_LABEL_KEYS,
    HIGHLIGHT_STYLE_LABEL_KEYS,
    SPACING_PRESETS,
    SPACING_LABEL_KEYS
} from './style-defaults.js';
import { isTranslationAvailable } from './translation.js';
import { showToast } from './toast.js';
import { t, uiLanguage } from './i18n.js';

let runCommand = () => {};
let resolveCommandScope = () => null;
let readToggleStates = () => ({});
let repositionTranslationBubble = () => {};
let toolbarRemoved = () => {};
let translationStateChanged = () => {};

/**
 * Supply the command callbacks the toolbar needs. Keeping them injected
 * avoids a circular import between the toolbar and command modules.
 * @param {{runCommand?: Function, getScopeOverride?: Function,
 *     getToggleStates?: Function, positionTranslationBubble?: Function,
 *     onToolbarRemoved?: Function, onTranslationStateChanged?: Function}} handlers
 */
export function configureToolbar(handlers = {}) {
    if (typeof handlers.runCommand === 'function') {
        runCommand = handlers.runCommand;
    }
    if (typeof handlers.getScopeOverride === 'function') {
        resolveCommandScope = handlers.getScopeOverride;
    }
    if (typeof handlers.getToggleStates === 'function') {
        readToggleStates = handlers.getToggleStates;
    }
    if (typeof handlers.positionTranslationBubble === 'function') {
        repositionTranslationBubble = handlers.positionTranslationBubble;
    }
    if (typeof handlers.onToolbarRemoved === 'function') {
        toolbarRemoved = handlers.onToolbarRemoved;
    }
    if (typeof handlers.onTranslationStateChanged === 'function') {
        translationStateChanged = handlers.onTranslationStateChanged;
    }
}

// ==================== TOOLBAR MANAGEMENT ====================

/**
 * Tooltips that name the saved text styling, so the button says what the
 * next press will apply instead of the old generic label.
 * @returns {{fontStyle: string, spacing: string, highlight: string}}
 */
function textCommandTooltips() {
    const defaults = STATE.textDefaults || {};
    const fontValue = defaults.fontFamily in FONT_LABELS
        ? defaults.fontFamily
        : 'sans';
    const presetValue = defaults.spacingPreset in SPACING_PRESETS
        ? defaults.spacingPreset
        : 'comfortable';
    const colorValue = defaults.highlightColor in HIGHLIGHT_COLORS
        ? defaults.highlightColor
        : 'yellow';
    const font = t(FONT_LABEL_KEYS[fontValue], FONT_LABELS[fontValue]);
    const preset = {
        label: t(
            SPACING_LABEL_KEYS[presetValue],
            SPACING_PRESETS[presetValue].label
        )
    };
    const color = HIGHLIGHT_COLORS[colorValue];
    const name = t(HIGHLIGHT_LABEL_KEYS[colorValue], color.label).toLowerCase();
    const style = defaults.highlightStyle === 'force-background'
        ? t('highlightStyleForceBackground', 'forced background')
        : t(
            HIGHLIGHT_STYLE_LABEL_KEYS[defaults.highlightStyle],
            defaults.highlightStyle
        ).toLowerCase();
    const highlight = defaults.highlightStyle === 'auto'
        ? name
        : `${name} ${style}`;

    return {
        bold: t('toolbarBoldTooltip', 'Bold ({shortcut}) · Shift: paragraph', {
            shortcut: SHORTCUT_LABELS.bold
        }),
        fontStyle: t('toolbarFontTooltip', 'Font: {font} · Shift: selection', {
            font
        }),
        spacing: t('toolbarSpacingTooltip',
            'Text spacing: {preset} · Shift: selection', {
                preset: preset.label
            }),
        highlight: t('toolbarHighlightTooltip',
            'Highlight: {highlight} ({shortcut}) · Shift: paragraph', {
                highlight,
                shortcut: SHORTCUT_LABELS.highlight
            })
    };
}

/**
 * Refresh the text-styling labels on an open toolbar after the defaults
 * change in storage.
 */
export function refreshTextCommandLabels() {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    if (!toolbar) {
        return;
    }

    const tooltips = textCommandTooltips();
    Object.entries(tooltips).forEach(([command, label]) => {
        const button = toolbar.querySelector(`[data-command="${command}"]`);
        if (button) {
            button.dataset.tooltip = label;
            button.setAttribute(
                'aria-label',
                command === 'fontStyle' ? `A ${label}` : label
            );
        }
    });
}

/**
 * Refresh the shortcut hints on an open toolbar after a binding changes.
 */
export function refreshShortcutTooltips() {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    if (!toolbar) {
        return;
    }

    refreshTextCommandLabels();

    const updates = {
        readAloud: {
            tooltip: t('toolbarReadTooltip',
                'Read Aloud ({shortcut}) · Shift: read to the end', {
                    shortcut: SHORTCUT_LABELS.read
                }),
            label: t('toolbarReadLabel', 'Read Aloud ({shortcut})', {
                shortcut: SHORTCUT_LABELS.read
            }),
            keyshortcuts: `${SHORTCUT_ARIA.read} ${SHORTCUT_ARIA.continueReading}`
        },
        focusMode: {
            tooltip: t('toolbarFocusTooltip', 'Focus mode ({shortcut})', {
                shortcut: SHORTCUT_LABELS.focusMode
            }),
            label: t('toolbarFocusLabel', 'Focus mode'),
            keyshortcuts: SHORTCUT_ARIA.focusMode
        },
        readingRuler: {
            tooltip: t('toolbarRulerTooltip', 'Reading ruler ({shortcut})', {
                shortcut: SHORTCUT_LABELS.readingRuler
            }),
            label: t('toolbarRulerLabel', 'Reading ruler'),
            keyshortcuts: SHORTCUT_ARIA.readingRuler
        }
    };

    for (const [command, update] of Object.entries(updates)) {
        const button = toolbar.querySelector(`[data-command="${command}"]`);
        if (!button) {
            continue;
        }
        button.dataset.tooltip = update.tooltip;
        button.setAttribute('aria-label', update.label);
        button.setAttribute('aria-keyshortcuts', update.keyshortcuts);
    }
}

/**
 * Creates and returns the enhanced toolbar element.
 * @returns {HTMLElement|null} The created toolbar element
 */
export function createToolbar() {
    if (!STATE.isExtensionEnabled || !STATE.isTopFrame) {
        return null;
    }
    removeToolbar({ restoreFocus: false });

    const tooltips = textCommandTooltips();
    const translateButton = isTranslationAvailable()
        ? `<button type="button" data-command="translate" class="icon-btn" data-tooltip="${t('toolbarTranslateTooltip', 'Translate selection ({shortcut}) · Shift-click: paragraph', { shortcut: SHORTCUT_LABELS.translate })}" data-aria-label="${t('toolbarTranslateLabel', 'Translate')}" aria-keyshortcuts="${SHORTCUT_ARIA.translate}" aria-haspopup="dialog" aria-expanded="false" aria-pressed="false">文A</button>`
        : '';
    const toolbar = document.createElement('div');
    toolbar.id = CONFIG.toolbarId;
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('lang', uiLanguage());
    toolbar.setAttribute('aria-label', t('toolbarAriaLabel', 'Accessibility text enhancement'));
    toolbar.setAttribute('aria-orientation', 'horizontal');
    if (STATE.focusToolbarAriaShortcut) {
        toolbar.setAttribute('aria-keyshortcuts', STATE.focusToolbarAriaShortcut);
    }

    if (!STATE.isDarkMode) {
        toolbar.classList.add('light-mode');
    }

    toolbar.innerHTML = `
        <div class="button-group">
            <button type="button" data-command="undo" class="history-btn" data-tooltip="${t('toolbarUndoTooltip', 'Undo ({shortcut})', { shortcut: SHORTCUT_LABELS.undo })}" ${STATE.historyIndex < 0 ? 'disabled' : ''}>↶</button>
            <button type="button" data-command="redo" class="history-btn" data-tooltip="${t('toolbarRedoTooltip', 'Redo ({shortcut})', { shortcut: SHORTCUT_LABELS.redo })}" ${STATE.historyIndex >= STATE.history.length - 1 ? 'disabled' : ''}>↷</button>
        </div>

        <div class="button-group">
            <button type="button" data-command="bold" data-tooltip="${tooltips.bold}">${t('toolbarBoldButton', 'Bold')}</button>
            <button type="button" data-command="highlight" data-tooltip="${tooltips.highlight}">${t('toolbarHighlightButton', 'Highlight')}</button>
        </div>

        <div class="button-group">
            <button type="button" data-command="sizeDown" class="size-btn" data-tooltip="${t('toolbarSizeDownTooltip', 'Decrease Size · Shift: selection')}" data-aria-label="A- ${t('toolbarSizeDownTooltip', 'Decrease Size · Shift: selection')}">A-</button>
            <button type="button" data-command="sizeUp" class="size-btn" data-tooltip="${t('toolbarSizeUpTooltip', 'Increase Size · Shift: selection')}" data-aria-label="A+ ${t('toolbarSizeUpTooltip', 'Increase Size · Shift: selection')}">A+</button>
        </div>

        <div class="button-group reading-group">
            <button type="button" data-command="fontStyle" class="icon-btn" data-tooltip="${tooltips.fontStyle}" data-aria-label="A ${tooltips.fontStyle}">A</button>
            <button type="button" data-command="spacing" class="icon-btn" data-tooltip="${tooltips.spacing}">↔️</button>
            <button type="button" data-command="contrast" class="icon-btn" data-tooltip="${t('toolbarContrastTooltip', 'Fix Contrast · Shift: selection')}">🎨</button>
            <button type="button" data-command="focusMode" class="icon-btn aids-btn" data-tooltip="${t('toolbarFocusTooltip', 'Focus mode ({shortcut})', { shortcut: SHORTCUT_LABELS.focusMode })}" data-aria-label="${t('toolbarFocusLabel', 'Focus mode')}" aria-keyshortcuts="${SHORTCUT_ARIA.focusMode}" aria-pressed="false">🎯</button>
            <button type="button" data-command="readingRuler" class="icon-btn aids-btn" data-tooltip="${t('toolbarRulerTooltip', 'Reading ruler ({shortcut})', { shortcut: SHORTCUT_LABELS.readingRuler })}" data-aria-label="${t('toolbarRulerLabel', 'Reading ruler')}" aria-keyshortcuts="${SHORTCUT_ARIA.readingRuler}" aria-pressed="false">📏</button>
            ${translateButton}
            <button type="button" data-command="readAloud" class="icon-btn" data-tooltip="${t('toolbarReadTooltip', 'Read Aloud ({shortcut}) · Shift: read to the end', { shortcut: SHORTCUT_LABELS.read })}" data-aria-label="${t('toolbarReadLabel', 'Read Aloud ({shortcut})', { shortcut: SHORTCUT_LABELS.read })}" aria-keyshortcuts="${SHORTCUT_ARIA.read} ${SHORTCUT_ARIA.continueReading}">🔊</button>
            <button type="button" data-command="stopReading" class="icon-btn" data-tooltip="${t('toolbarStopTooltip', 'Stop Reading')}" tabindex="-1" hidden>⏹️</button>
        </div>

        <div class="button-group">
            <button type="button" data-command="settings" class="settings-btn" data-tooltip="${t('toolbarSettingsTooltip', 'Settings')}">⚙️</button>
            <button type="button" data-command="toggleTheme" class="settings-btn" data-tooltip="${t('toolbarThemeTooltip', 'Toggle Theme')}">${STATE.isDarkMode ? '☀️' : '🌙'}</button>
            <button type="button" data-command="close" class="settings-btn" data-tooltip="${t('toolbarDismissTooltip', 'Dismiss toolbar (Esc)')}">✕</button>
        </div>
    `;

    // Add accessible names and event listeners to all buttons.
    toolbar.querySelectorAll('button').forEach((btn) => {
        const label = btn.dataset.ariaLabel || btn.dataset.tooltip;
        if (label) {
            btn.setAttribute('aria-label', label);
        }

        // Prevent the page selection from being cleared when a button is
        // pressed, and stop page-level click handlers from seeing the click.
        btn.addEventListener('mousedown', (event) => {
            event.preventDefault();
            event.stopPropagation();
        });

        btn.addEventListener('click', (event) => {
            event.stopPropagation();
            runCommand(btn.dataset.command, {
                scope: resolveCommandScope(btn.dataset.command, event.shiftKey),
                continuous: btn.dataset.command === 'readAloud' && event.shiftKey
            });
        });
    });

    // Add the animation class before insertion so the toolbar does not
    // flash at full opacity for one frame before sliding in.
    toolbar.classList.add('show');
    getMountNode().appendChild(toolbar);
    applyTheme();
    setupToolbarKeyboardNavigation(toolbar);
    updateToolbarState();

    return toolbar;
}

/**
 * Buttons in a toolbar that can currently receive focus.
 * @param {HTMLElement} toolbar
 * @param {boolean} [includeDisabled]
 * @returns {HTMLButtonElement[]}
 */
function getToolbarButtons(toolbar, includeDisabled = false) {
    return Array.from(toolbar.querySelectorAll('button'))
        .filter((button) => !button.hidden && (includeDisabled || !button.disabled));
}

/**
 * Make one button the toolbar's single tab stop.
 * @param {HTMLButtonElement} button
 * @param {HTMLElement} toolbar
 */
function setToolbarTabStop(button, toolbar) {
    // Reset hidden buttons too. Otherwise a hidden reading control can
    // keep a stale tabindex="0" after it leaves the toolbar.
    Array.from(toolbar.querySelectorAll('button')).forEach((item) => {
        item.setAttribute('tabindex', item === button ? '0' : '-1');
    });
}

/**
 * Keep exactly one enabled button in the tab order, and move focus off a
 * button that just became disabled.
 * @param {HTMLElement} toolbar
 */
function syncToolbarTabStops(toolbar) {
    const enabled = getToolbarButtons(toolbar);

    if (enabled.length === 0) {
        getToolbarButtons(toolbar, true).forEach((button) => {
            button.setAttribute('tabindex', '-1');
        });
        return;
    }

    const active = document.activeElement;
    let target = enabled.find((button) => button.getAttribute('tabindex') === '0');

    // Only keep focus on the current button if it is still usable. A stop
    // button becomes hidden when reading ends, and an undo button can
    // become disabled; neither can own the toolbar's tab stop.
    if (active && enabled.includes(active)) {
        target = active;
    }

    if (!target) {
        target = enabled[0];
    }

    setToolbarTabStop(target, toolbar);

    // A keyboard user can disable undo/redo with the button they are on.
    // A reading control can also become hidden when reading stops.
    if (active && toolbar.contains(active) && (active.disabled || active.hidden)) {
        target.focus({ preventScroll: true });
    }
}

/**
 * Arrow-key navigation for the toolbar's single tab stop.
 * @param {HTMLElement} toolbar
 */
function setupToolbarKeyboardNavigation(toolbar) {
    toolbar.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            return;
        }

        const buttons = getToolbarButtons(toolbar);
        if (buttons.length === 0) {
            return;
        }

        const currentIndex = buttons.indexOf(document.activeElement);
        let nextIndex;

        if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = buttons.length - 1;
        } else if (currentIndex === -1) {
            nextIndex = 0;
        } else {
            const step = event.key === 'ArrowRight' ? 1 : -1;
            nextIndex = (currentIndex + step + buttons.length) % buttons.length;
        }

        event.preventDefault();
        event.stopPropagation();

        const next = buttons[nextIndex];
        setToolbarTabStop(next, toolbar);
        next.focus({ preventScroll: true });
    });
}

/**
 * Focus the toolbar for the current selection, creating it immediately if
 * the selection delay has not fired yet.
 */
export function focusToolbarForSelection() {
    const isPending = Boolean(STATE.toolbarTimeout);
    if (STATE.toolbarTimeout) {
        clearTimeout(STATE.toolbarTimeout);
        STATE.toolbarTimeout = null;
    }

    const existing = document.getElementById(CONFIG.toolbarId);
    if (existing && !isPending) {
        // Already focused inside the toolbar: keep the current button.
        if (existing.contains(document.activeElement)) {
            return;
        }

        const buttons = getToolbarButtons(existing);
        if (buttons.length > 0) {
            setToolbarTabStop(buttons[0], existing);
            buttons[0].focus({ preventScroll: true });
        }
        return;
    }

    if (!STATE.savedRange ||
        !STATE.savedRange.commonAncestorContainer.isConnected) {
        // Dismissing the toolbar (Escape or the close button) clears the
        // saved range but leaves the page selection alone. Adopt a live
        // selection so Focus Toolbar can bring the toolbar back for text
        // that is still highlighted on the page. A page re-render can also
        // detach a saved range, which is no longer worth restoring.
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
            const live = selection.getRangeAt(0);
            if (live.toString().trim()) {
                STATE.savedRange = live.cloneRange();
            }
        }
    }

    if (!STATE.savedRange) {
        const hint = STATE.focusToolbarShortcut
            ? t(
                'toolbarFocusShortcutHint',
                'press {shortcut}',
                { shortcut: STATE.focusToolbarShortcut }
            )
            : t(
                'toolbarFocusShortcutFallback',
                'use the Focus Toolbar shortcut'
            );
        showToast(t(
            'toolbarSelectTextFirst',
            'Select text first, then {hint}',
            { hint }
        ));
        return;
    }

    // createToolbar() replaces any stale toolbar left over from the
    // previous selection.
    const toolbar = createToolbar();
    if (!toolbar) {
        return;
    }

    positionToolbar(toolbar, STATE.savedRange);

    const buttons = getToolbarButtons(toolbar);
    if (buttons.length > 0) {
        setToolbarTabStop(buttons[0], toolbar);
        buttons[0].focus({ preventScroll: true });
    }

    showToast(t(
        'toolbarFocused',
        'Toolbar focused — use arrow keys'
    ));
}

/**
 * Positions the toolbar next to the selection: above it when there is room,
 * flipped below when there is not, and clamped to the viewport edges. When
 * neither side has room, the toolbar docks near the top of the viewport.
 * @param {HTMLElement} toolbar - The toolbar element
 * @param {Range} range - The selection range
 */
export function positionToolbar(toolbar, range) {
    if (!toolbar || !range) {
        return;
    }

    // Keep the toolbar off the very edge of the viewport, and leave a small
    // gap so it does not touch the selected text.
    const margin = 15;
    const gap = 10;

    const rect = range.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const toolbarWidth = Math.min(
        toolbar.offsetWidth || CONFIG.toolbarMaxWidth,
        viewportWidth - margin * 2
    );
    const toolbarHeight = toolbar.offsetHeight || 0;

    // The CSS translates the toolbar by -50% on the X axis, so `left` is the
    // centre of the toolbar. Centre it on the selection, then clamp it so it
    // never leaves the viewport.
    const center = rect.width > 0 ? rect.left + (rect.width / 2) : viewportWidth / 2;
    const left = Math.max(
        toolbarWidth / 2 + margin,
        Math.min(center, viewportWidth - toolbarWidth / 2 - margin)
    );

    const spaceAbove = rect.top - gap - margin;
    const spaceBelow = viewportHeight - rect.bottom - gap - margin;

    let above = false;
    let top;

    if (spaceAbove >= toolbarHeight) {
        above = true;
        top = rect.top - gap - toolbarHeight;
    } else if (spaceBelow >= toolbarHeight) {
        top = rect.bottom + gap;
    } else {
        // Neither side fits a multi-row toolbar, so dock it where the old
        // behaviour put it: out of the way at the top of the viewport.
        top = margin;
    }

    top = Math.max(margin, Math.min(top, viewportHeight - toolbarHeight - margin));

    // Tooltips open downwards by default. Above the toolbar they would cover
    // the selected text, and below a toolbar near the bottom of the viewport
    // they would be clipped, so flip them when either applies.
    const tooltipsAbove = above ||
        viewportHeight - (top + toolbarHeight) < 40;
    toolbar.classList.toggle('toolbar-above', tooltipsAbove);
    toolbar.style.top = `${Math.round(top)}px`;
    toolbar.style.left = `${Math.round(left)}px`;
}

/**
 * Reposition the toolbar on the next animation frame.
 */
export function scheduleToolbarPosition() {
    if (STATE.positionFrame !== null) {
        return;
    }

    STATE.positionFrame = requestAnimationFrame(() => {
        STATE.positionFrame = null;
        const toolbar = document.getElementById(CONFIG.toolbarId);
        if (toolbar && STATE.savedRange) {
            positionToolbar(toolbar, STATE.savedRange);
        }
        repositionTranslationBubble();
    });
}

/**
 * Removes the toolbar, closes the translation bubble, and cancels any pending
 * placement work.
 */
export function removeToolbar({ restoreFocus = true } = {}) {
    if (STATE.positionFrame !== null) {
        cancelAnimationFrame(STATE.positionFrame);
        STATE.positionFrame = null;
    }

    if (STATE.toolbarTimeout) {
        clearTimeout(STATE.toolbarTimeout);
        STATE.toolbarTimeout = null;
    }

    const existingToolbar = document.getElementById(CONFIG.toolbarId);
    const activeElement = document.activeElement;
    const hadToolbarFocus = Boolean(
        existingToolbar && activeElement && existingToolbar.contains(activeElement)
    );
    const selection = window.getSelection();
    const selectionRange = selection && selection.rangeCount > 0
        ? selection.getRangeAt(0)
        : STATE.savedRange;

    if (existingToolbar) {
        existingToolbar.remove();
    }

    // The panel is a sibling of the toolbar, so removing the toolbar must
    // tear it down too. It closes without restoring focus because the button
    // it would return to is going away.
    toolbarRemoved();

    if (!restoreFocus || !hadToolbarFocus) {
        return;
    }

    // Focus was inside the toolbar and that element is now gone. Move focus
    // to the selected block instead of dropping the keyboard user on body.
    const node = selectionRange?.startContainer;
    const block = node && node.isConnected ? closestBlock(node) : null;
    if (!block || block === document.body || block === document.documentElement) {
        return;
    }

    const hadTabIndex = block.hasAttribute('tabindex');
    if (!hadTabIndex) {
        block.setAttribute('tabindex', '-1');
    }
    block.focus({ preventScroll: true });
    if (!hadTabIndex) {
        block.addEventListener('blur', () => {
            block.removeAttribute('tabindex');
        }, { once: true });
    }
}

/**
 * Checks if a click is outside the toolbar, settings panel, translation
 * panel, and overlay.
 * @param {Event} event - The mouse event
 * @returns {boolean} True if outside the extension UI
 */
export function isClickOutsideExtensionUi(event) {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    const panel = document.getElementById(CONFIG.settingsPanelId);
    const overlay = document.getElementById(CONFIG.settingsOverlayId);
    const translation = document.getElementById(CONFIG.translationBubbleId);

    return !(toolbar && toolbar.contains(event.target)) &&
           !(panel && panel.contains(event.target)) &&
           !(overlay && overlay.contains(event.target)) &&
           !(translation && translation.contains(event.target));
}

// ==================== READING STATE ====================

/**
 * Mirror the current reading state into the toolbar: the read button
 * becomes play/pause, and a stop button appears while reading.
 */
export function updateToolbarReadingState() {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    if (!toolbar) {
        return;
    }

    const readButton = toolbar.querySelector('[data-command="readAloud"]');
    const stopButton = toolbar.querySelector('[data-command="stopReading"]');
    const reading = STATE.speech;
    const paused = Boolean(reading && reading.paused);

    if (readButton) {
        const readLabel = t('toolbarReadLabel', 'Read Aloud ({shortcut})', {
            shortcut: SHORTCUT_LABELS.read
        });
        const label = reading
            ? (paused
                ? t('toolbarResumeReading', 'Resume Reading')
                : t('toolbarPauseReading', 'Pause Reading'))
            : readLabel;

        readButton.textContent = reading ? (paused ? '▶️' : '⏸️') : '🔊';
        readButton.dataset.tooltip = reading
            ? label
            : t('toolbarReadTooltip',
                'Read Aloud ({shortcut}) · Shift: read to the end', {
                    shortcut: SHORTCUT_LABELS.read
                });
        readButton.setAttribute('aria-label', label);
        readButton.setAttribute('aria-pressed', reading ? 'true' : 'false');
    }

    // Hiding a focused button moves focus to the document body before the
    // tab-stop sync can observe it. Remember the lost focus so it can be
    // handed to the toolbar's new tab stop afterwards.
    const stopHadFocus = Boolean(
        stopButton && !stopButton.hidden && document.activeElement === stopButton
    );

    if (stopButton) {
        stopButton.hidden = !reading;
    }

    syncToolbarTabStops(toolbar);

    if (stopHadFocus) {
        const next = getToolbarButtons(toolbar)
            .find((button) => button.getAttribute('tabindex') === '0');
        if (next) {
            next.focus({ preventScroll: true });
        }
    }
}

/**
 * Update toolbar button states, the roving tab stop, and the announced
 * toggle state of every toggle command.
 */
export function updateToolbarState() {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    if (!toolbar) {
        return;
    }

    const undoBtn = toolbar.querySelector('[data-command="undo"]');
    const redoBtn = toolbar.querySelector('[data-command="redo"]');
    const active = document.activeElement;
    const hadToolbarFocus = Boolean(active && toolbar.contains(active));

    if (undoBtn) {
        undoBtn.disabled = STATE.historyIndex < 0;
    }
    if (redoBtn) {
        redoBtn.disabled = STATE.historyIndex >= STATE.history.length - 1;
    }

    const states = readToggleStates();

    TOGGLE_COMMANDS.forEach((command) => {
        const button = toolbar.querySelector(`[data-command="${command}"]`);
        if (!button) {
            return;
        }

        const state = states[command];
        if (state === undefined) {
            button.removeAttribute('aria-pressed');
        } else {
            button.setAttribute('aria-pressed', String(state));
        }
    });

    // Reading aids are session state, not page commands, so they are not in
    // TOGGLE_COMMANDS. Mirror their state the same way.
    [['focusMode', STATE.focusMode], ['readingRuler', STATE.readingRuler]]
        .forEach(([command, on]) => {
            const button = toolbar.querySelector(`[data-command="${command}"]`);
            if (button) {
                button.setAttribute('aria-pressed', String(Boolean(on)));
            }
        });

    updateToolbarReadingState();

    // Disabling the focused button can drop focus to the page. Put it back
    // on a usable button so the keyboard user does not lose their place.
    if (hadToolbarFocus && !toolbar.contains(document.activeElement)) {
        const fallback = getToolbarButtons(toolbar)[0];
        if (fallback) {
            fallback.focus({ preventScroll: true });
        }
    }

    translationStateChanged();
}

/**
 * Apply the current theme to the toolbar and settings panel.
 */
export function applyTheme() {
    const toolbar = document.getElementById(CONFIG.toolbarId);
    if (toolbar) {
        toolbar.classList.toggle('light-mode', !STATE.isDarkMode);

        const themeBtn = toolbar.querySelector('[data-command="toggleTheme"]');
        if (themeBtn) {
            const label = t(
                STATE.isDarkMode
                    ? 'themeSwitchToLight'
                    : 'themeSwitchToDark',
                STATE.isDarkMode
                    ? 'Switch to light theme'
                    : 'Switch to dark theme'
            );
            themeBtn.textContent = STATE.isDarkMode ? '☀️' : '🌙';
            themeBtn.dataset.tooltip = label;
            themeBtn.setAttribute('aria-label', label);
        }
    }

    const panel = document.getElementById(CONFIG.settingsPanelId);
    if (panel) {
        panel.classList.toggle('light-mode', !STATE.isDarkMode);
    }

    const translation = document.getElementById(CONFIG.translationBubbleId);
    if (translation) {
        translation.classList.toggle('light-mode', !STATE.isDarkMode);
    }
}
