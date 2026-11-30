// Toast wording shared by commands that report their scope.

import { showToast } from './toast.js';
import { t } from './i18n.js';

/**
 * Describe the applied scope in a toast message.
 * @param {{scope?: string}} options
 * @returns {string}
 */
function scopeSuffix(options) {
    if (options.scope === 'block') {
        return t('feedbackParagraphSuffix', ' (paragraph)');
    }
    if (options.scope === 'selection') {
        return t('feedbackSelectionSuffix', ' (selection)');
    }
    return '';
}

/**
 * Show a toast unless the command is being applied to several targets.
 * @param {{silent?: boolean, scope?: string}} options
 * @param {string} message
 */
export function notify(options, message) {
    if (!options.silent) {
        showToast(message + scopeSuffix(options));
    }
}
