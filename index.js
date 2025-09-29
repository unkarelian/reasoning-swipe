import {
    chat,
    eventSource,
    event_types,
    swipe_right,
    saveSettingsDebounced,
    saveChatConditional,
    updateMessageBlock,
    syncMesToSwipe
} from '../../../../script.js';
import { extension_settings } from '../../../extensions.js';
import { power_user } from '../../../power-user.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { ARGUMENT_TYPE, SlashCommandNamedArgument } from '../../../slash-commands/SlashCommandArgument.js';
import { MacrosParser } from '../../../macros.js';
import { isTrueBoolean } from '../../../utils.js';
import { ReasoningType } from '../../../reasoning.js';

const MODULE_NAME = 'reasoning_swipe';
const MACRO_NAME = 'prefillReasoning';

// Initialize extension settings
if (!extension_settings[MODULE_NAME]) {
    extension_settings[MODULE_NAME] = {
        ephemeralReasoning: '',
        savedReasoning: '',  // Store the actual reasoning content
        savedReasoningRaw: '',  // Store the raw reasoning without formatting
        autoFormat: true,
        debug: false
    };
}

/**
 * Logs debug messages if debug mode is enabled
 * @param {string} message - The message to log
 * @param {any} data - Optional data to log
 */
function debugLog(message, data = null) {
    if (extension_settings[MODULE_NAME].debug) {
        console.log(`[Reasoning Swipe] ${message}`, data || '');
    }
}

/**
 * Gets the reasoning content from the last message
 * @returns {string|null} The reasoning content or null if not found
 */
function getLastMessageReasoning() {
    const lastMessage = chat[chat.length - 1];

    if (!lastMessage) {
        debugLog('No messages in chat');
        return null;
    }

    if (lastMessage.is_user) {
        debugLog('Last message is from user, no reasoning available');
        return null;
    }

    const reasoning = lastMessage?.extra?.reasoning;
    debugLog('Retrieved reasoning from last message', reasoning);

    return reasoning || null;
}

/**
 * Formats the reasoning content with prefix and suffix
 * @param {string} reasoning - The raw reasoning content
 * @returns {string} Formatted reasoning content
 */
function formatReasoning(reasoning) {
    if (!reasoning) return '';

    const prefix = power_user.reasoning?.prefix || '';
    const suffix = power_user.reasoning?.suffix || '';

    const formatted = `${prefix}${reasoning}${suffix}`;
    debugLog('Formatted reasoning', { prefix, suffix, formatted });

    return formatted;
}

/**
 * Sets the ephemeral reasoning content
 * @param {string} content - The content to set
 */
function setEphemeralReasoning(content) {
    extension_settings[MODULE_NAME].ephemeralReasoning = content;
    saveSettingsDebounced();
    debugLog('Set ephemeral reasoning', content);
}

/**
 * Clears the ephemeral reasoning content
 */
function clearEphemeralReasoning() {
    extension_settings[MODULE_NAME].ephemeralReasoning = '';
    saveSettingsDebounced();
    debugLog('Cleared ephemeral reasoning');
}

/**
 * Saves the reasoning content for later use
 * @param {string} reasoning - The raw reasoning content
 * @param {string} formatted - The formatted reasoning content
 */
function saveReasoningContent(reasoning, formatted) {
    extension_settings[MODULE_NAME].savedReasoningRaw = reasoning;
    extension_settings[MODULE_NAME].savedReasoning = formatted;
    saveSettingsDebounced();
    debugLog('Saved reasoning content', { raw: reasoning, formatted });
}

/**
 * Adds reasoning to the last message after generation
 */
async function addReasoningToLastMessage() {
    const savedReasoning = extension_settings[MODULE_NAME].savedReasoningRaw;
    if (!savedReasoning) {
        debugLog('No saved reasoning to add');
        return;
    }

    const lastMessage = chat[chat.length - 1];
    if (!lastMessage) {
        debugLog('No last message to add reasoning to');
        return;
    }

    if (lastMessage.is_user) {
        debugLog('Last message is from user, not adding reasoning');
        return;
    }

    // Ensure the message has an extra object
    if (!lastMessage.extra) {
        lastMessage.extra = {};
    }

    // Add the reasoning to the message
    lastMessage.extra.reasoning = savedReasoning;
    lastMessage.extra.reasoning_type = ReasoningType.Manual;

    debugLog('Added reasoning to last message', savedReasoning);

    // Sync to swipes if needed
    syncMesToSwipe();

    // Save the chat
    await saveChatConditional();

    // Update the message block in the UI
    const messageId = chat.length - 1;
    updateMessageBlock(messageId, lastMessage);

    debugLog('Updated message block with reasoning');
}

/**
 * Main callback for the swipe-with-reasoning command
 * @param {Object} args - Named arguments
 * @returns {Promise<string>} Status message
 */
async function swipeWithReasoningCallback(args) {
    try {
        // Check if we're currently generating
        if ($('#send_textarea').prop('disabled')) {
            toastr.warning('Cannot swipe while generating. Please wait for the current generation to complete.');
            return 'Generation in progress';
        }

        // Get the reasoning from the last message
        const reasoning = getLastMessageReasoning();

        if (!reasoning) {
            toastr.warning('No reasoning found in the last message. Cannot perform reasoning swipe.');
            return 'No reasoning found';
        }

        // Format the reasoning if auto-format is enabled
        const useFormatting = args.raw ? false : extension_settings[MODULE_NAME].autoFormat;
        const formattedReasoning = useFormatting ? formatReasoning(reasoning) : reasoning;

        // Save the reasoning for later use
        saveReasoningContent(reasoning, formattedReasoning);

        // Set the ephemeral reasoning
        setEphemeralReasoning(formattedReasoning);

        // Set up event listener to handle generation end
        const clearHandler = async () => {
            debugLog('Generation ended, clearing ephemeral reasoning and adding to message');
            clearEphemeralReasoning();

            // Add the reasoning back to the message
            await addReasoningToLastMessage();

            // Remove all listeners
            eventSource.removeListener(event_types.GENERATION_ENDED, clearHandler);
            eventSource.removeListener(event_types.GENERATION_STOPPED, stoppedHandler);
        };

        // Separate handler for stopped generation (don't add reasoning if stopped)
        const stoppedHandler = () => {
            debugLog('Generation stopped, clearing ephemeral reasoning');
            clearEphemeralReasoning();
            // Clear saved reasoning if generation was stopped
            extension_settings[MODULE_NAME].savedReasoningRaw = '';
            extension_settings[MODULE_NAME].savedReasoning = '';
            saveSettingsDebounced();
            // Remove all listeners
            eventSource.removeListener(event_types.GENERATION_ENDED, clearHandler);
            eventSource.removeListener(event_types.GENERATION_STOPPED, stoppedHandler);
        };

        // Listen for both generation ended and stopped events
        eventSource.on(event_types.GENERATION_ENDED, clearHandler);
        eventSource.on(event_types.GENERATION_STOPPED, stoppedHandler);

        // Show notification
        const notifyUser = !isTrueBoolean(args.quiet);
        if (notifyUser) {
            toastr.info('Triggering swipe with reasoning prefill...', 'Reasoning Swipe');
        }

        // Trigger the swipe
        debugLog('Triggering swipe_right with reasoning prefill');
        swipe_right();

        return 'Swipe triggered with reasoning';

    } catch (error) {
        console.error('[Reasoning Swipe] Error:', error);
        toastr.error(`Failed to trigger reasoning swipe: ${error.message}`);
        clearEphemeralReasoning(); // Make sure to clear on error
        return `Error: ${error.message}`;
    }
}

/**
 * Toggles debug mode
 * @param {Object} args - Named arguments
 * @returns {string} Current debug state
 */
function toggleDebugCallback(args) {
    extension_settings[MODULE_NAME].debug = !extension_settings[MODULE_NAME].debug;
    saveSettingsDebounced();
    const status = extension_settings[MODULE_NAME].debug ? 'enabled' : 'disabled';
    toastr.info(`Debug mode ${status}`, 'Reasoning Swipe');
    return status;
}

/**
 * Registers the ephemeral reasoning macro
 */
function registerMacro() {
    MacrosParser.registerMacro(MACRO_NAME, () => {
        const content = extension_settings[MODULE_NAME].ephemeralReasoning || '';
        debugLog('Macro called, returning:', content);
        return content;
    });
    console.log(`[Reasoning Swipe] Registered macro: {{${MACRO_NAME}}}`);
}

/**
 * Registers the slash commands
 */
function registerSlashCommands() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'swipe-with-reasoning',
        callback: swipeWithReasoningCallback,
        aliases: ['reasoning-swipe', 'rswipe'],
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'raw',
                description: 'Use raw reasoning without formatting (skip prefix/suffix)',
                typeList: [ARGUMENT_TYPE.BOOLEAN],
                defaultValue: 'false',
                isRequired: false,
            }),
            SlashCommandNamedArgument.fromProps({
                name: 'quiet',
                description: 'Suppress the notification toast',
                typeList: [ARGUMENT_TYPE.BOOLEAN],
                defaultValue: 'false',
                isRequired: false,
            }),
        ],
        helpString: `
            <div>
                Triggers a new swipe with the reasoning from the last message prefilled.
                <br><br>
                This command extracts the reasoning/thinking content from the last AI message
                and uses it as a prefill for generating a new swipe. This allows the AI to
                generate alternative responses using the same reasoning process, reducing
                latency for models that support reasoning.
                <br><br>
                <strong>Setup:</strong>
                <br>Add <code>{{prefillReasoning}}</code> to your Assistant Prefill field in Chat Completion settings.
                <br><br>
                <strong>Usage:</strong>
                <br><code>/swipe-with-reasoning</code> - Swipe with formatted reasoning
                <br><code>/rswipe raw=true</code> - Use raw reasoning without prefix/suffix
                <br><code>/reasoning-swipe quiet=true</code> - Suppress notification
                <br><br>
                <strong>Note:</strong> The reasoning content is ephemeral and will only be used
                for the single swipe triggered by this command.
            </div>
        `,
        returns: 'Status message',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'reasoning-swipe-debug',
        callback: toggleDebugCallback,
        aliases: ['rswipe-debug'],
        helpString: 'Toggle debug mode for the Reasoning Swipe extension',
        returns: 'Debug mode status',
    }));

    console.log('[Reasoning Swipe] Registered slash commands');
}

/**
 * Initializes the extension
 */
jQuery(async function() {
    // Register the macro first
    registerMacro();

    // Register slash commands
    registerSlashCommands();

    // Clear any leftover ephemeral reasoning on startup
    clearEphemeralReasoning();
    extension_settings[MODULE_NAME].savedReasoningRaw = '';
    extension_settings[MODULE_NAME].savedReasoning = '';
    saveSettingsDebounced();

    // Set up event listeners for cleanup
    eventSource.on(event_types.CHAT_CHANGED, () => {
        debugLog('Chat changed, clearing all reasoning data');
        clearEphemeralReasoning();
        extension_settings[MODULE_NAME].savedReasoningRaw = '';
        extension_settings[MODULE_NAME].savedReasoning = '';
        saveSettingsDebounced();
    });

    console.log('[Reasoning Swipe] Extension loaded successfully');
    console.log('[Reasoning Swipe] Add {{prefillReasoning}} to your Assistant Prefill field to use this extension');
});
