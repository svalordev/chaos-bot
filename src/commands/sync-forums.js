import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import {
    getTicket,
    saveTicket,
    deleteTicket,
    getAllTickets,
    initializeThreadTicket,
    syncForumTags,
    updateThreadTitle
} from '../features/forum-tracker.js';
import {
    FORUM_CONFIG,
    isForumAdmin
} from '../utils/forum-config.js';

export default {
    data: new SlashCommandBuilder()
        .setName('sync-forums')
        .setDescription('Admin command: Scans forum channels and synchronizes all threads into the database.')
        .addBooleanOption(option =>
            option.setName('include_archived')
                .setDescription('Include archived threads')
                .setRequired(false)
        ),

    async execute(interaction) {
        if (!isForumAdmin(interaction.member || interaction.user)) {
            return interaction.reply({
                content: 'Access denied: Only ChaosPrep Admins can sync forum posts.',
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        const includeArchived = interaction.options.getBoolean('include_archived') ?? true;
        const guild = interaction.guild;

        let syncedBugs = 0;
        let syncedFeatures = 0;
        let newlyIndexed = 0;
        let prunedDeleted = 0;

        const liveThreadIds = new Set();

        const forumConfigs = [
            { id: FORUM_CONFIG.BUG_CHANNEL_ID, type: 'bug', name: 'Bug Reports' },
            { id: FORUM_CONFIG.FEATURE_CHANNEL_ID, type: 'feature', name: 'Feature Requests' }
        ];

        for (const cfg of forumConfigs) {
            try {
                const forumChannel = await guild.channels.fetch(cfg.id);
                if (!forumChannel) continue;

                // 1. Fetch active threads
                const activeThreads = await forumChannel.threads.fetchActive();
                for (const thread of activeThreads.threads.values()) {
                    liveThreadIds.add(thread.id);

                    const existing = await getTicket(thread.id);
                    if (!existing) newlyIndexed++;

                    let starterMessage = null;
                    try {
                        starterMessage = await thread.fetchStarterMessage();
                    } catch (e) { }

                    const ticket = await initializeThreadTicket(thread, starterMessage);

                    await syncForumTags(thread, ticket.status, ticket.priority);
                    await updateThreadTitle(thread, ticket.status, ticket.priority);

                    if (cfg.type === 'bug') syncedBugs++;
                    else syncedFeatures++;
                }

                // 2. Fetch archived threads if requested
                if (includeArchived) {
                    let hasMore = true;
                    let before = undefined;

                    while (hasMore) {
                        const archived = await forumChannel.threads.fetchArchived({ before, limit: 100 });
                        for (const thread of archived.threads.values()) {
                            liveThreadIds.add(thread.id);

                            const existing = await getTicket(thread.id);
                            if (!existing) newlyIndexed++;

                            let starterMessage = null;
                            try {
                                starterMessage = await thread.fetchStarterMessage();
                            } catch (e) { }

                            const ticket = await initializeThreadTicket(thread, starterMessage);
                            if (!ticket.closedAt) {
                                ticket.status = 'done';
                                ticket.closedAt = thread.archiveTimestamp || Date.now();
                                await saveTicket(ticket);
                            }

                            if (cfg.type === 'bug') syncedBugs++;
                            else syncedFeatures++;
                        }

                        if (!archived.hasMore || archived.threads.size === 0) {
                            hasMore = false;
                        } else {
                            before = archived.threads.last().id;
                        }
                    }
                }
            } catch (err) {
                console.error(`[SyncForums] Error scanning forum channel ${cfg.id}:`, err);
            }
        }

        // Prune any stored tickets whose threads were deleted from Discord
        if (includeArchived) {
            const allStoredTickets = await getAllTickets();
            const trackedChannelIds = new Set([FORUM_CONFIG.BUG_CHANNEL_ID, FORUM_CONFIG.FEATURE_CHANNEL_ID]);

            for (const ticket of allStoredTickets) {
                if (trackedChannelIds.has(ticket.channelId) && !liveThreadIds.has(ticket.threadId)) {
                    console.log(`[SyncForums] Pruning deleted thread ticket: ${ticket.title} (${ticket.threadId})`);
                    await deleteTicket(ticket.threadId);
                    prunedDeleted++;
                }
            }
        }

        const embed = new EmbedBuilder()
            .setColor(0x059669)
            .setTitle('Forum Synchronization Complete')
            .setDescription(
                `Forum posts from designated channels have been indexed.\n\n` +
                `• Bugs Processed: \`${syncedBugs}\`\n` +
                `• Features Processed: \`${syncedFeatures}\`\n` +
                `• New Records Created: \`${newlyIndexed}\`\n` +
                (prunedDeleted > 0 ? `• Deleted Posts Pruned: \`${prunedDeleted}\`\n` : '') +
                `• Archived Included: \`${includeArchived ? 'Yes' : 'No'}\`\n\n` +
                `Run \`/forum-report\` to view the updated status report.`
            )
            .setTimestamp();

        await interaction.editReply({ embeds: [embed] });
    }
};
