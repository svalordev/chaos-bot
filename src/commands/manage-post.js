import {
    SlashCommandBuilder,
    ChannelType,
    EmbedBuilder
} from 'discord.js';
import {
    getTicket,
    saveTicket,
    initializeThreadTicket,
    buildControlPanelEmbed,
    buildControlPanelComponents,
    syncForumTags,
    updateThreadTitle,
    refreshControlPanelMessage
} from '../features/forum-tracker.js';
import {
    FORUM_CONFIG,
    STATUS_MAP,
    PRIORITY_MAP,
    CATEGORIES_BY_TYPE,
    isForumAdmin,
    getForumType
} from '../utils/forum-config.js';

export default {
    data: new SlashCommandBuilder()
        .setName('manage-post')
        .setDescription('Admin command to manage, close, prioritize, or control forum tickets.')
        .addStringOption(option =>
            option.setName('action')
                .setDescription('The action to perform')
                .setRequired(true)
                .addChoices(
                    { name: 'Control Panel', value: 'panel' },
                    { name: 'Set Status', value: 'status' },
                    { name: 'Set Priority', value: 'priority' },
                    { name: 'Set Category', value: 'category' },
                    { name: 'Add Developer Note', value: 'note' },
                    { name: 'Mark as Resolved', value: 'done' },
                    { name: 'Mark as Delayed', value: 'delay' },
                    { name: 'Close Post', value: 'close' },
                    { name: 'Reopen Post', value: 'reopen' }
                )
        )
        .addChannelOption(option =>
            option.setName('thread')
                .setDescription('The forum thread to manage (defaults to current thread)')
                .addChannelTypes(
                    ChannelType.PublicThread,
                    ChannelType.PrivateThread,
                    ChannelType.AnnouncementThread
                )
                .setRequired(false)
        )
        .addStringOption(option =>
            option.setName('value')
                .setDescription('Value for status, priority, category, note, or closing reason')
                .setRequired(false)
        ),

    async execute(interaction) {
        if (!isForumAdmin(interaction.member || interaction.user)) {
            return interaction.reply({
                content: 'Access denied: Only ChaosPrep Admins can manage forum posts.',
                ephemeral: true
            });
        }

        const targetThread = interaction.options.getChannel('thread') || interaction.channel;

        if (!targetThread || !targetThread.isThread()) {
            return interaction.reply({
                content: 'Please run this command inside a forum thread or select a valid thread with the `thread` option.',
                ephemeral: true
            });
        }

        const forumType = getForumType(targetThread.parentId);
        if (!forumType) {
            return interaction.reply({
                content: `The selected thread is not in Bug Reports (<#${FORUM_CONFIG.BUG_CHANNEL_ID}>) or Feature Requests (<#${FORUM_CONFIG.FEATURE_CHANNEL_ID}>).`,
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let ticket = await getTicket(targetThread.id);
        if (!ticket) {
            let starterMessage = null;
            try {
                starterMessage = await targetThread.fetchStarterMessage();
            } catch (e) { }
            ticket = await initializeThreadTicket(targetThread, starterMessage);
        }

        const action = interaction.options.getString('action');
        const value = interaction.options.getString('value');

        // Action: Panel
        if (action === 'panel') {
            const embed = buildControlPanelEmbed(ticket, targetThread);
            const components = buildControlPanelComponents(ticket);

            const panelMessage = await targetThread.send({
                embeds: [embed],
                components: components
            });

            try {
                await panelMessage.pin();
            } catch (e) { }

            ticket.panelMessageId = panelMessage.id;
            await saveTicket(ticket);

            return interaction.editReply({
                content: `Control panel generated and pinned in <#${targetThread.id}>.`
            });
        }

        // Action: Status
        if (action === 'status') {
            if (!value || !STATUS_MAP[value.toLowerCase()]) {
                const validList = Object.keys(STATUS_MAP).map(k => `\`${k}\``).join(', ');
                return interaction.editReply({
                    content: `Please specify a valid status in the \`value\` option: ${validList}`
                });
            }

            const newStatus = value.toLowerCase();
            ticket.status = newStatus;
            ticket.closedAt = (newStatus === 'done' || newStatus === 'rejected') ? Date.now() : null;
            await saveTicket(ticket);

            await syncForumTags(targetThread, newStatus, ticket.priority);
            await updateThreadTitle(targetThread, newStatus, ticket.priority);
            await refreshControlPanelMessage(targetThread, ticket);

            const statusObj = STATUS_MAP[newStatus];
            await targetThread.send({
                content: `Status updated to **${statusObj.label}** by ${interaction.user}.`
            });

            return interaction.editReply({
                content: `Status updated to **${statusObj.label}**.`
            });
        }

        // Action: Priority
        if (action === 'priority') {
            if (!value || !PRIORITY_MAP[value.toLowerCase()]) {
                const validList = Object.keys(PRIORITY_MAP).map(k => `\`${k}\``).join(', ');
                return interaction.editReply({
                    content: `Please specify a valid priority in the \`value\` option: ${validList}`
                });
            }

            const newPriority = value.toLowerCase();
            ticket.priority = newPriority;
            await saveTicket(ticket);

            await syncForumTags(targetThread, ticket.status, newPriority);
            await updateThreadTitle(targetThread, ticket.status, newPriority);
            await refreshControlPanelMessage(targetThread, ticket);

            const priorityObj = PRIORITY_MAP[newPriority];
            await targetThread.send({
                content: `Priority set to **${priorityObj.label}** by ${interaction.user}.`
            });

            return interaction.editReply({
                content: `Priority updated to **${priorityObj.label}**.`
            });
        }

        // Action: Category
        if (action === 'category') {
            const categories = CATEGORIES_BY_TYPE[ticket.type] || CATEGORIES_BY_TYPE.bug;
            const catKey = (value || '').toLowerCase();
            if (!catKey || !categories[catKey]) {
                const validList = Object.keys(categories).map(k => `\`${k}\``).join(', ');
                return interaction.editReply({
                    content: `Please specify a valid category in the \`value\` option: ${validList}`
                });
            }

            ticket.category = catKey;
            await saveTicket(ticket);
            await refreshControlPanelMessage(targetThread, ticket);

            const catObj = categories[catKey];
            return interaction.editReply({
                content: `Category updated to **${catObj.label}**.`
            });
        }

        // Action: Note
        if (action === 'note') {
            if (!value) {
                return interaction.editReply({
                    content: 'Please provide note contents in the `value` option.'
                });
            }

            ticket.devNote = value.trim();
            ticket.assignedTo = interaction.user.id;
            await saveTicket(ticket);
            await refreshControlPanelMessage(targetThread, ticket);

            await targetThread.send({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x475569)
                        .setTitle('Developer Note')
                        .setDescription(`> ${value.trim().replace(/\n/g, '\n> ')}`)
                        .setFooter({ text: `Note by ${interaction.user.tag}` })
                        .setTimestamp()
                ]
            });

            return interaction.editReply({
                content: 'Developer note saved.'
            });
        }

        // Action: Mark Done
        if (action === 'done') {
            ticket.status = 'done';
            ticket.closedAt = Date.now();
            if (value) ticket.devNote = `[Resolved]: ${value.trim()}`;
            await saveTicket(ticket);

            await syncForumTags(targetThread, 'done', ticket.priority);
            await updateThreadTitle(targetThread, 'done', ticket.priority);
            await refreshControlPanelMessage(targetThread, ticket);

            await targetThread.send({
                content: `Post marked as **Resolved** by ${interaction.user}.${value ? `\n> Resolution: ${value}` : ''}`
            });

            try {
                await targetThread.setArchived(true);
            } catch (e) { }

            return interaction.editReply({
                content: 'Post marked as Resolved and thread archived.'
            });
        }

        // Action: Delay
        if (action === 'delay') {
            ticket.status = 'delayed';
            if (value) ticket.devNote = `[Delayed]: ${value.trim()}`;
            await saveTicket(ticket);

            await syncForumTags(targetThread, 'delayed', ticket.priority);
            await updateThreadTitle(targetThread, 'delayed', ticket.priority);
            await refreshControlPanelMessage(targetThread, ticket);

            await targetThread.send({
                content: `Post marked as **Delayed** by ${interaction.user}.${value ? `\n> ${value}` : ''}`
            });

            return interaction.editReply({
                content: 'Post marked as Delayed.'
            });
        }

        // Action: Close
        if (action === 'close') {
            ticket.status = 'rejected';
            ticket.closedAt = Date.now();
            if (value) ticket.devNote = `[Closed]: ${value.trim()}`;
            await saveTicket(ticket);

            await syncForumTags(targetThread, 'rejected', ticket.priority);
            await updateThreadTitle(targetThread, 'rejected', ticket.priority);
            await refreshControlPanelMessage(targetThread, ticket);

            await targetThread.send({
                content: `Post closed by ${interaction.user}.${value ? `\n> ${value}` : ''}`
            });

            try {
                await targetThread.setLocked(true);
                await targetThread.setArchived(true);
            } catch (e) { }

            return interaction.editReply({
                content: 'Post closed and archived.'
            });
        }

        // Action: Reopen
        if (action === 'reopen') {
            ticket.status = 'under_review';
            ticket.closedAt = null;
            await saveTicket(ticket);

            try {
                await targetThread.setArchived(false);
                await targetThread.setLocked(false);
            } catch (e) { }

            await syncForumTags(targetThread, ticket.status, ticket.priority);
            await updateThreadTitle(targetThread, ticket.status, ticket.priority);
            await refreshControlPanelMessage(targetThread, ticket);

            await targetThread.send({
                content: `Post reopened and restored to **Under Review** by ${interaction.user}.`
            });

            return interaction.editReply({
                content: 'Post reopened.'
            });
        }

        return interaction.editReply({ content: 'Unknown action.' });
    }
};
