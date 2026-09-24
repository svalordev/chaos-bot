import {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';
import {
    FORUM_CONFIG,
    STATUS_MAP,
    PRIORITY_MAP,
    CATEGORIES_BY_TYPE,
    isForumAdmin,
    getForumType,
    formatCleanThreadTitle
} from '../utils/forum-config.js';

// In-memory cache for fast access and offline resilience with bounded capacity
const MAX_CACHE_SIZE = 500;
const ticketsCache = new Map();

function cacheTicket(threadId, ticket) {
    if (ticketsCache.size >= MAX_CACHE_SIZE && !ticketsCache.has(threadId)) {
        const oldestKey = ticketsCache.keys().next().value;
        ticketsCache.delete(oldestKey);
    }
    ticketsCache.set(threadId, ticket);
}

/**
 * Get ticket document reference in Firestore
 */
function getTicketRef(threadId) {
    return db.doc(`artifacts/${CHAOSPREP_APP_ID}/forumTickets/${threadId}`);
}

/**
 * Fetch or get ticket from cache/Firestore
 */
export async function getTicket(threadId) {
    if (ticketsCache.has(threadId)) {
        return ticketsCache.get(threadId);
    }

    try {
        const docSnap = await getTicketRef(threadId).get();
        if (docSnap.exists) {
            const data = docSnap.data();
            cacheTicket(threadId, data);
            return data;
        }
    } catch (err) {
        console.error(`[ForumTracker] Error fetching ticket ${threadId} from Firestore:`, err.message);
    }
    return null;
}

/**
 * Save ticket to Firestore and update cache
 */
export async function saveTicket(ticket) {
    ticket.updatedAt = Date.now();
    cacheTicket(ticket.threadId, ticket);

    try {
        await getTicketRef(ticket.threadId).set(ticket, { merge: true });
    } catch (err) {
        console.error(`[ForumTracker] Error saving ticket ${ticket.threadId} to Firestore:`, err.message);
    }
    return ticket;
}

/**
 * Fetch all tickets across all forums (used for /forum-report)
 */
export async function getAllTickets() {
    try {
        const snap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/forumTickets`).get();
        const tickets = [];
        snap.forEach(doc => {
            const data = doc.data();
            tickets.push(data);
            cacheTicket(data.threadId, data);
        });
        return tickets;
    } catch (err) {
        console.error('[ForumTracker] Error fetching all tickets from Firestore:', err.message);
        return Array.from(ticketsCache.values());
    }
}

/**
 * Remove ticket from Firestore and memory cache
 */
export async function deleteTicket(threadId) {
    ticketsCache.delete(threadId);
    try {
        await getTicketRef(threadId).delete();
        console.log(`[ForumTracker] Successfully deleted ticket ${threadId} from database.`);
    } catch (err) {
        console.error(`[ForumTracker] Error deleting ticket ${threadId} from Firestore:`, err.message);
    }
}

/**
 * Sync thread tags with Discord forum available tags
 */
export async function syncForumTags(thread, statusId, priorityId) {
    try {
        if (!thread.parent || !thread.parent.availableTags) return;

        const availableTags = thread.parent.availableTags;
        const currentApplied = new Set(thread.appliedTags || []);

        const statusKeywords = {
            done: ['resolved', 'done', 'fixed', 'closed', 'completed'],
            in_progress: ['in progress', 'wip', 'working'],
            delayed: ['delayed', 'backlog', 'postponed', 'later'],
            needs_info: ['needs info', 'need info', 'waiting'],
            under_review: ['review', 'under review', 'investigating', 'triage'],
            rejected: ['declined', 'wontfix', 'won\'t fix', 'rejected', 'closed']
        };

        for (const [sKey, kws] of Object.entries(statusKeywords)) {
            if (sKey !== statusId) {
                for (const tag of availableTags) {
                    const lowerTagName = tag.name.toLowerCase();
                    if (kws.some(kw => lowerTagName.includes(kw))) {
                        currentApplied.delete(tag.id);
                    }
                }
            }
        }

        if (statusKeywords[statusId]) {
            const targetKws = statusKeywords[statusId];
            const matchingTag = availableTags.find(t =>
                targetKws.some(kw => t.name.toLowerCase().includes(kw))
            );
            if (matchingTag) {
                currentApplied.add(matchingTag.id);
            }
        }

        const priorityKeywords = {
            urgent: ['urgent', 'critical', 'p0'],
            important: ['important', 'high', 'p1']
        };

        for (const [pKey, kws] of Object.entries(priorityKeywords)) {
            if (pKey !== priorityId) {
                for (const tag of availableTags) {
                    const lowerTagName = tag.name.toLowerCase();
                    if (kws.some(kw => lowerTagName.includes(kw))) {
                        currentApplied.delete(tag.id);
                    }
                }
            }
        }

        if (priorityKeywords[priorityId]) {
            const targetKws = priorityKeywords[priorityId];
            const matchingTag = availableTags.find(t =>
                targetKws.some(kw => t.name.toLowerCase().includes(kw))
            );
            if (matchingTag) {
                currentApplied.add(matchingTag.id);
            }
        }

        const tagsToApply = Array.from(currentApplied).slice(0, 5);
        await thread.setAppliedTags(tagsToApply);
    } catch (err) {
        console.warn(`[ForumTracker] Could not update forum tags for thread ${thread.id}:`, err.message);
    }
}

/**
 * Safely update thread title with rate limit protection
 */
export async function updateThreadTitle(thread, statusId, priorityId) {
    try {
        const newTitle = formatCleanThreadTitle(thread.name, statusId, priorityId);
        if (newTitle !== thread.name) {
            await thread.setName(newTitle);
        }
    } catch (err) {
        console.warn(`[ForumTracker] Could not update title for thread ${thread.id}:`, err.message);
    }
}

/**
 * Build clean, subtle Control Panel Embed
 */
export function buildControlPanelEmbed(ticket, thread) {
    const isBug = ticket.type === 'bug';
    const status = STATUS_MAP[ticket.status] || STATUS_MAP.under_review;
    const priority = PRIORITY_MAP[ticket.priority] || PRIORITY_MAP.normal;
    const categories = CATEGORIES_BY_TYPE[ticket.type] || CATEGORIES_BY_TYPE.bug;
    const category = categories[ticket.category] || { label: 'Unassigned' };

    const typeTitle = isBug ? `Bug Report • #${ticket.threadId.slice(-6)}` : `Feature Request • #${ticket.threadId.slice(-6)}`;
    const embedColor = priority.id === 'urgent' ? 0xDC2626 : status.color;

    const embed = new EmbedBuilder()
        .setColor(embedColor)
        .setAuthor({ name: typeTitle })
        .setTitle(ticket.title || thread.name)
        .setURL(`https://discord.com/channels/${thread.guildId}/${thread.id}`)
        .setDescription(`**Status:** \`${status.label}\`  •  *${status.description}*`)
        .addFields(
            {
                name: 'Priority',
                value: priority.label,
                inline: true
            },
            {
                name: 'Category',
                value: category.label,
                inline: true
            },
            {
                name: 'Author',
                value: `<@${ticket.authorId}>`,
                inline: true
            },
            {
                name: 'Assigned',
                value: ticket.assignedTo ? `<@${ticket.assignedTo}>` : 'Unassigned',
                inline: true
            },
            {
                name: 'Submitted',
                value: `<t:${Math.floor((ticket.createdAt || Date.now()) / 1000)}:R>`,
                inline: true
            },
            {
                name: 'Updated',
                value: `<t:${Math.floor((ticket.updatedAt || Date.now()) / 1000)}:R>`,
                inline: true
            }
        );

    if (ticket.devNote) {
        embed.addFields({
            name: 'Developer Note',
            value: `> ${ticket.devNote.replace(/\n/g, '\n> ')}`,
            inline: false
        });
    }

    embed.setFooter({
        text: `Thread ID: ${ticket.threadId} • ChaosPrep Tracker`,
        iconURL: thread.guild?.iconURL() || undefined
    });

    return embed;
}

/**
 * Build clean interactive action buttons for the control panel
 */
export function buildControlPanelComponents(ticket) {
    const isClosed = ticket.status === 'done' || ticket.status === 'rejected';

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`forum_btn_status_${ticket.threadId}`)
            .setLabel('Status')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`forum_btn_priority_${ticket.threadId}`)
            .setLabel('Priority')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`forum_btn_category_${ticket.threadId}`)
            .setLabel('Category')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`forum_btn_note_${ticket.threadId}`)
            .setLabel('Note')
            .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`forum_btn_done_${ticket.threadId}`)
            .setLabel(ticket.status === 'done' ? 'Resolved' : 'Resolve')
            .setStyle(ButtonStyle.Success)
            .setDisabled(ticket.status === 'done'),
        new ButtonBuilder()
            .setCustomId(`forum_btn_delay_${ticket.threadId}`)
            .setLabel('Delay')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(ticket.status === 'delayed'),
        new ButtonBuilder()
            .setCustomId(`forum_btn_close_${ticket.threadId}`)
            .setLabel(isClosed ? 'Closed' : 'Close')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(isClosed),
        new ButtonBuilder()
            .setCustomId(`forum_btn_reopen_${ticket.threadId}`)
            .setLabel('Reopen')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(!isClosed)
    );

    return [row1, row2];
}

/**
 * Initialize new post or get existing ticket
 */
export async function initializeThreadTicket(thread, starterMessage = null) {
    const forumType = getForumType(thread.parentId);
    if (!forumType) return null;

    let ticket = await getTicket(thread.id);
    if (!ticket) {
        ticket = {
            threadId: thread.id,
            channelId: thread.parentId,
            guildId: thread.guildId,
            type: forumType,
            title: thread.name,
            authorId: thread.ownerId || starterMessage?.author?.id || 'Unknown',
            authorTag: starterMessage?.author?.tag || 'Unknown',
            status: 'under_review',
            priority: 'normal',
            category: 'other',
            devNote: '',
            assignedTo: null,
            createdAt: thread.createdTimestamp || Date.now(),
            updatedAt: Date.now(),
            closedAt: null,
            panelMessageId: null
        };
        await saveTicket(ticket);
    }
    return ticket;
}

/**
 * Handle thread creation in forum channels
 */
export async function handleThreadCreate(thread) {
    const forumType = getForumType(thread.parentId);
    if (!forumType) return;

    try {
        await new Promise(res => setTimeout(res, 1500));

        let starterMessage = null;
        try {
            starterMessage = await thread.fetchStarterMessage();
        } catch (fetchErr) { }

        const ticket = await initializeThreadTicket(thread, starterMessage);

        const embed = buildControlPanelEmbed(ticket, thread);
        const components = buildControlPanelComponents(ticket);

        const panelMessage = await thread.send({
            embeds: [embed],
            components: components
        });

        try {
            await panelMessage.pin();
        } catch (pinErr) { }

        ticket.panelMessageId = panelMessage.id;
        await saveTicket(ticket);

        await syncForumTags(thread, ticket.status, ticket.priority);
        await updateThreadTitle(thread, ticket.status, ticket.priority);

    } catch (err) {
        console.error(`[ForumTracker] Error processing threadCreate for ${thread.id}:`, err);
    }
}

/**
 * Handle interactive buttons, select menus, and modals for forum management
 */
export async function handleForumInteraction(interaction) {
    const customId = interaction.customId;
    if (!customId.startsWith('forum_')) return false;

    if (!isForumAdmin(interaction.member || interaction.user)) {
        await interaction.reply({
            content: 'Access denied: You do not have permission to manage forum posts.',
            ephemeral: true
        });
        return true;
    }

    const threadId = customId.split('_').pop();
    let thread = interaction.guild?.channels?.cache?.get(threadId) || interaction.channel;

    if (!thread || (thread.id !== threadId && interaction.channelId !== threadId)) {
        try {
            thread = await interaction.guild.channels.fetch(threadId);
        } catch (e) {
            await interaction.reply({
                content: 'Could not find the associated forum thread.',
                ephemeral: true
            });
            return true;
        }
    }

    let ticket = await getTicket(threadId);
    if (!ticket) {
        ticket = await initializeThreadTicket(thread);
    }

    // 1. BUTTON: Status
    if (customId === `forum_btn_status_${threadId}`) {
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`forum_select_status_${threadId}`)
            .setPlaceholder('Select status...')
            .addOptions(
                Object.values(STATUS_MAP).map(st =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(st.label)
                        .setValue(st.id)
                        .setDescription(st.description)
                        .setDefault(st.id === ticket.status)
                )
            );

        const row = new ActionRowBuilder().addComponents(selectMenu);
        await interaction.reply({
            content: `Update status for **${ticket.title}**:`,
            components: [row],
            ephemeral: true
        });
        return true;
    }

    // 2. BUTTON: Priority
    if (customId === `forum_btn_priority_${threadId}`) {
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`forum_select_priority_${threadId}`)
            .setPlaceholder('Select priority...')
            .addOptions(
                Object.values(PRIORITY_MAP).map(pr =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(pr.label)
                        .setValue(pr.id)
                        .setDefault(pr.id === ticket.priority)
                )
            );

        const row = new ActionRowBuilder().addComponents(selectMenu);
        await interaction.reply({
            content: `Set priority for **${ticket.title}**:`,
            components: [row],
            ephemeral: true
        });
        return true;
    }

    // 3. BUTTON: Category
    if (customId === `forum_btn_category_${threadId}`) {
        const categories = CATEGORIES_BY_TYPE[ticket.type] || CATEGORIES_BY_TYPE.bug;
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`forum_select_category_${threadId}`)
            .setPlaceholder('Select category...')
            .addOptions(
                Object.values(categories).map(cat =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(cat.label)
                        .setValue(cat.id)
                        .setDefault(cat.id === ticket.category)
                )
            );

        const row = new ActionRowBuilder().addComponents(selectMenu);
        await interaction.reply({
            content: `Select category for **${ticket.title}**:`,
            components: [row],
            ephemeral: true
        });
        return true;
    }

    // 4. BUTTON: Dev Note
    if (customId === `forum_btn_note_${threadId}`) {
        const modal = new ModalBuilder()
            .setCustomId(`forum_modal_note_${threadId}`)
            .setTitle('Developer Note');

        const noteInput = new TextInputBuilder()
            .setCustomId('dev_note_text')
            .setLabel('Note / Update / ETA')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Add resolution details or progress update...')
            .setValue(ticket.devNote || '')
            .setRequired(true)
            .setMaxLength(1000);

        modal.addComponents(new ActionRowBuilder().addComponents(noteInput));
        await interaction.showModal(modal);
        return true;
    }

    // 5. BUTTON: Mark Done / Resolve
    if (customId === `forum_btn_done_${threadId}`) {
        ticket.status = 'done';
        ticket.closedAt = Date.now();
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, 'done', ticket.priority);
        await updateThreadTitle(thread, 'done', ticket.priority);

        await interaction.reply({
            content: `Post marked as **Resolved** by ${interaction.user}.`,
            ephemeral: false
        });

        try {
            await thread.setArchived(true);
        } catch (arcErr) { }
        return true;
    }

    // 6. BUTTON: Delay
    if (customId === `forum_btn_delay_${threadId}`) {
        const modal = new ModalBuilder()
            .setCustomId(`forum_modal_delay_${threadId}`)
            .setTitle('Postpone / Mark as Delayed');

        const reasonInput = new TextInputBuilder()
            .setCustomId('delay_reason_text')
            .setLabel('Reason / Backlog Timeline')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Enter reason or planned milestone...')
            .setRequired(false)
            .setMaxLength(500);

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
        return true;
    }

    // 7. BUTTON: Close Post
    if (customId === `forum_btn_close_${threadId}`) {
        const modal = new ModalBuilder()
            .setCustomId(`forum_modal_close_${threadId}`)
            .setTitle('Close Post');

        const reasonInput = new TextInputBuilder()
            .setCustomId('close_reason_text')
            .setLabel('Reason for Closing')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Enter closing reason...')
            .setRequired(false)
            .setMaxLength(500);

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
        return true;
    }

    // 8. BUTTON: Reopen
    if (customId === `forum_btn_reopen_${threadId}`) {
        ticket.status = 'under_review';
        ticket.closedAt = null;
        await saveTicket(ticket);

        try {
            await thread.setArchived(false);
            await thread.setLocked(false);
        } catch (unarcErr) { }

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, ticket.status, ticket.priority);
        await updateThreadTitle(thread, ticket.status, ticket.priority);

        await interaction.reply({
            content: `Post reopened and restored to **Under Review** by ${interaction.user}.`,
            ephemeral: false
        });
        return true;
    }

    // 9. SELECT MENU: Status
    if (customId === `forum_select_status_${threadId}`) {
        const selectedStatus = interaction.values[0];
        ticket.status = selectedStatus;
        ticket.closedAt = (selectedStatus === 'done' || selectedStatus === 'rejected') ? Date.now() : null;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, ticket.status, ticket.priority);
        await updateThreadTitle(thread, ticket.status, ticket.priority);

        const statusObj = STATUS_MAP[selectedStatus];
        await interaction.update({
            content: `Status updated to **${statusObj.label}**.`,
            components: []
        });

        await thread.send({
            content: `Status updated to **${statusObj.label}** by ${interaction.user}.`
        });
        return true;
    }

    // 10. SELECT MENU: Priority
    if (customId === `forum_select_priority_${threadId}`) {
        const selectedPriority = interaction.values[0];
        ticket.priority = selectedPriority;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, ticket.status, ticket.priority);
        await updateThreadTitle(thread, ticket.status, ticket.priority);

        const priorityObj = PRIORITY_MAP[selectedPriority];
        await interaction.update({
            content: `Priority set to **${priorityObj.label}**.`,
            components: []
        });

        await thread.send({
            content: `Priority set to **${priorityObj.label}** by ${interaction.user}.`
        });
        return true;
    }

    // 11. SELECT MENU: Category
    if (customId === `forum_select_category_${threadId}`) {
        const selectedCategory = interaction.values[0];
        ticket.category = selectedCategory;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);

        const categories = CATEGORIES_BY_TYPE[ticket.type] || CATEGORIES_BY_TYPE.bug;
        const categoryObj = categories[selectedCategory] || { label: selectedCategory };

        await interaction.update({
            content: `Category updated to **${categoryObj.label}**.`,
            components: []
        });
        return true;
    }

    // 12. MODAL: Dev Note
    if (customId === `forum_modal_note_${threadId}`) {
        const note = interaction.fields.getTextInputValue('dev_note_text');
        ticket.devNote = note.trim();
        ticket.assignedTo = interaction.user.id;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);

        await interaction.reply({
            content: 'Developer note saved.',
            ephemeral: true
        });

        await thread.send({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x475569)
                    .setTitle('Developer Note')
                    .setDescription(`> ${note.replace(/\n/g, '\n> ')}`)
                    .setFooter({ text: `Note by ${interaction.user.tag}` })
                    .setTimestamp()
            ]
        });
        return true;
    }

    // 13. MODAL: Delay
    if (customId === `forum_modal_delay_${threadId}`) {
        const reason = interaction.fields.getTextInputValue('delay_reason_text');
        ticket.status = 'delayed';
        if (reason) ticket.devNote = `[Delayed]: ${reason.trim()}`;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, 'delayed', ticket.priority);
        await updateThreadTitle(thread, 'delayed', ticket.priority);

        await interaction.reply({
            content: 'Post moved to **Delayed**.',
            ephemeral: true
        });

        await thread.send({
            content: `Post marked as **Delayed** by ${interaction.user}.${reason ? `\n> ${reason}` : ''}`
        });
        return true;
    }

    // 14. MODAL: Close
    if (customId === `forum_modal_close_${threadId}`) {
        const reason = interaction.fields.getTextInputValue('close_reason_text');
        ticket.status = 'rejected';
        ticket.closedAt = Date.now();
        if (reason) ticket.devNote = `[Closed]: ${reason.trim()}`;
        await saveTicket(ticket);

        await refreshControlPanelMessage(thread, ticket);
        await syncForumTags(thread, 'rejected', ticket.priority);
        await updateThreadTitle(thread, 'rejected', ticket.priority);

        await interaction.reply({
            content: 'Post closed.',
            ephemeral: true
        });

        await thread.send({
            content: `Post closed by ${interaction.user}.${reason ? `\n> Reason: ${reason}` : ''}`
        });

        try {
            await thread.setLocked(true);
            await thread.setArchived(true);
        } catch (lockErr) { }
        return true;
    }

    return false;
}

/**
 * Refresh the control panel message embed & buttons in the thread
 */
export async function refreshControlPanelMessage(thread, ticket) {
    if (!ticket.panelMessageId) return;

    try {
        const panelMessage = await thread.messages.fetch(ticket.panelMessageId);
        if (panelMessage) {
            const embed = buildControlPanelEmbed(ticket, thread);
            const components = buildControlPanelComponents(ticket);
            await panelMessage.edit({
                embeds: [embed],
                components: components
            });
        }
    } catch (err) {
        console.warn(`[ForumTracker] Could not edit panel message for thread ${thread.id}:`, err.message);
    }
}

/**
 * Handle post / thread deletion from Discord
 */
export async function handleThreadDelete(thread) {
    const forumType = getForumType(thread.parentId);
    const existing = await getTicket(thread.id);

    if (forumType || existing) {
        console.log(`[ForumTracker] Thread deleted in Discord: "${thread.name || thread.id}" (${thread.id}). Removing from consideration.`);
        await deleteTicket(thread.id);
    }
}

/**
 * Initialize forum tracking event listeners
 */
export function initForumTracker(client) {
    client.on('threadCreate', async (thread) => {
        await handleThreadCreate(thread);
    });

    client.on('threadDelete', async (thread) => {
        await handleThreadDelete(thread);
    });
}

