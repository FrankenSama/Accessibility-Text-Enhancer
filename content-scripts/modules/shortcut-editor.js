// Shared shortcut editor for the in-page Settings dialog and the options page.

import {
    DEFAULT_SHORTCUT_BINDINGS,
    SHORTCUT_COMMANDS,
    bindingFromEvent,
    formatShortcutBinding,
    normalizeShortcutBindings,
    shortcutCommandLabel,
    validateShortcut
} from './shortcut-defs.js';
import { t } from './i18n.js';

/**
 * Build one row per configurable command.
 * @param {HTMLElement} list
 * @param {string} prefix
 * @param {(command: string) => void} startRecording
 * @returns {Map<string, HTMLButtonElement>}
 */
function buildRows(list, prefix, startRecording) {
    list.textContent = '';
    const buttons = new Map();

    for (const item of SHORTCUT_COMMANDS) {
        const row = document.createElement('div');
        row.className = 'shortcut-row';

        const label = document.createElement('span');
        label.className = 'shortcut-name';
        label.id = `${prefix}shortcut-name-${item.id}`;
        label.textContent = shortcutCommandLabel(item);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'shortcut-button';
        button.dataset.shortcutCommand = item.id;
        button.id = `${prefix}shortcut-${item.id}`;
        button.addEventListener('click', () => startRecording(item.id));

        row.appendChild(label);
        row.appendChild(button);
        list.appendChild(row);
        buttons.set(item.id, button);
    }

    return buttons;
}

/**
 * @param {{root: ParentNode, prefix?: string,
 *     getBindings: () => Object, save: (bindings: Object,
 *         callback: (saved: boolean) => void) => void,
 *     announce: (message: string) => void}} options
 * @returns {{sync: () => void, destroy: () => void}}
 */
export function initShortcutEditor(options) {
    const {
        root,
        prefix = '',
        getBindings,
        save,
        announce
    } = options;
    const list = root.querySelector(`#${prefix}shortcut-list`);
    const reset = root.querySelector(`#${prefix}reset-shortcuts`);

    if (!list) {
        return { sync: () => {}, destroy: () => {} };
    }

    let bindings = normalizeShortcutBindings(getBindings());
    let recording = null;
    let buttons = new Map();

    const render = () => {
        bindings = normalizeShortcutBindings(getBindings());
        for (const item of SHORTCUT_COMMANDS) {
            const button = buttons.get(item.id);
            if (!button) {
                continue;
            }
            const label = formatShortcutBinding(bindings[item.id]);
            const recordingThis = recording === item.id;
            const name = shortcutCommandLabel(item);
            button.textContent = recordingThis
                ? t('shortcutPressKeys', 'Press keys…')
                : label;
            button.classList.toggle('recording', recordingThis);
            button.setAttribute(
                'aria-label',
                recordingThis
                    ? t(
                        'shortcutRecordingLabel',
                        'Recording shortcut for {command}',
                        { command: name }
                    )
                    : t(
                        'shortcutChangeLabel',
                        'Change shortcut for {command}, currently {shortcut}',
                        { command: name, shortcut: label }
                    )
            );
        }
    };

    const cancelRecording = () => {
        if (!recording) {
            return;
        }
        const id = recording;
        recording = null;
        render();
        buttons.get(id)?.focus();
    };

    const commit = (command, binding) => {
        const item = SHORTCUT_COMMANDS.find((entry) => entry.id === command);
        const next = { ...bindings, [command]: binding };
        const label = formatShortcutBinding(binding);

        recording = null;
        save(next, (saved) => {
            if (!saved) {
                bindings = normalizeShortcutBindings(getBindings());
                render();
                announce(t(
                    'shortcutSaveFailed',
                    'Could not save the shortcut.'
                ));
                buttons.get(command)?.focus();
                return;
            }

            bindings = normalizeShortcutBindings(getBindings());
            render();
            announce(`${shortcutCommandLabel(item)}: ${label}`);
            buttons.get(command)?.focus();
        });
    };

    const startRecording = (command) => {
        if (recording && recording !== command) {
            render();
        }
        recording = command;
        const button = buttons.get(command);
        button?.focus();
        render();
    };

    const onButtonKeyDown = (event) => {
        const button = event.currentTarget;
        const command = button.dataset.shortcutCommand;
        if (!recording || recording !== command) {
            return;
        }

        if (event.key === 'Tab') {
            cancelRecording();
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (event.key === 'Escape') {
            cancelRecording();
            return;
        }

        if (event.key === 'Backspace' || event.key === 'Delete') {
            commit(command, DEFAULT_SHORTCUT_BINDINGS[command]);
            return;
        }

        if (['Alt', 'Shift', 'Control', 'Meta'].includes(event.key)) {
            return;
        }

        const binding = bindingFromEvent(event);
        if (!binding) {
            announce(t(
                'shortcutUseModifiers',
                'Use Alt+Shift with a letter or an arrow key.'
            ));
            return;
        }

        const result = validateShortcut(bindings, command, binding);
        if (!result.ok) {
            announce(result.reason);
            return;
        }

        commit(command, binding);
    };

    buttons = buildRows(list, prefix, startRecording);
    for (const button of buttons.values()) {
        button.addEventListener('keydown', onButtonKeyDown);
    }

    reset?.addEventListener('click', () => {
        recording = null;
        save({ ...DEFAULT_SHORTCUT_BINDINGS }, (saved) => {
            bindings = normalizeShortcutBindings(getBindings());
            render();
            announce(saved
                ? t('shortcutsResetDone', 'All shortcuts reset to defaults.')
                : t('shortcutsResetFailed', 'Could not reset the shortcuts.'));
        });
    });

    render();

    return {
        sync: () => {
            if (recording) {
                recording = null;
            }
            render();
        },
        destroy: () => {
            recording = null;
        }
    };
}
