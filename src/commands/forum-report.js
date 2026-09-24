import {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} from 'discord.js';
import { getAllTickets } from '../features/forum-tracker.js';
import {
    STATUS_MAP,
    PRIORITY_MAP,
    FORUM_CONFIG
} from '../utils/forum-config.js';

export default {
    data: new SlashCommandBuilder()
        .setName('forum-report')
        .setDescription('Generate a status report for Bugs and Feature Requests.')
        .addStringOption(option =>
            option.setName('type')
                .setDescription('Filter by type')
                .setRequired(false)
                .addChoices(
                    { name: 'All', value: 'all' },
                    { name: 'Bugs', value: 'bug' },
                    { name: 'Features', value: 'feature' }
                )
        )
        .addStringOption(option =>
            option.setName('status')
                .setDescription('Filter by status')
                .setRequired(false)
                .addChoices(
                    { name: 'All Statuses', value: 'all' },
                    { name: 'Open (Unresolved)', value: 'open' },
                    { name: 'Urgent', value: 'urgent' },
                    { name: 'In Progress', value: 'in_progress' },
                    { name: 'Delayed', value: 'delayed' },
                    { name: 'Resolved', value: 'done' }
                )
        ),

    async execute(interaction) {
        await interaction.deferReply();

        const typeFilter = interaction.options.getString('type') || 'all';
        const statusFilter = interaction.options.getString('status') || 'all';

        const { embed, components } = await buildReportEmbed(interaction.guild, typeFilter, statusFilter);
        await interaction.editReply({ embeds: [embed], components });
    },

    async handleButton(interaction) {
        const customId = interaction.customId;
        if (!customId.startsWith('report_')) return;

        const parts = customId.split('_');
        const typeFilter = parts[2] || 'all';
        const statusFilter = parts[3] || 'all';

        await interaction.deferUpdate();
        const { embed, components } = await buildReportEmbed(interaction.guild, typeFilter, statusFilter);
        await interaction.editReply({ embeds: [embed], components });
    }
};

/**
 * Generate clean, subtle Report Embed & Components
 */
export async function buildReportEmbed(guild, typeFilter = 'all', statusFilter = 'all') {
    let tickets = await getAllTickets();

    if (typeFilter !== 'all') {
        tickets = tickets.filter(t => t.type === typeFilter);
    }

    const totalCount = tickets.length;
    const bugCount = tickets.filter(t => t.type === 'bug').length;
    const featureCount = tickets.filter(t => t.type === 'feature').length;

    const urgentTickets = tickets.filter(t => t.priority === 'urgent' && t.status !== 'done' && t.status !== 'rejected');
    const importantTickets = tickets.filter(t => t.priority === 'important' && t.status !== 'done' && t.status !== 'rejected');
    const inProgressTickets = tickets.filter(t => t.status === 'in_progress');
    const delayedTickets = tickets.filter(t => t.status === 'delayed');
    const reviewTickets = tickets.filter(t => t.status === 'under_review');
    const doneTickets = tickets.filter(t => t.status === 'done');
    const rejectedTickets = tickets.filter(t => t.status === 'rejected');

    const openCount = totalCount - doneTickets.length - rejectedTickets.length;
    const resolutionRate = totalCount > 0 ? Math.round((doneTickets.length / totalCount) * 100) : 0;

    let displayTickets = [...tickets];
    if (statusFilter === 'open') {
        displayTickets = displayTickets.filter(t => t.status !== 'done' && t.status !== 'rejected');
    } else if (statusFilter === 'urgent') {
        displayTickets = displayTickets.filter(t => t.priority === 'urgent' && t.status !== 'done' && t.status !== 'rejected');
    } else if (statusFilter === 'in_progress') {
        displayTickets = inProgressTickets;
    } else if (statusFilter === 'delayed') {
        displayTickets = delayedTickets;
    } else if (statusFilter === 'done') {
        displayTickets = doneTickets;
    }

    const priorityWeight = { urgent: 4, important: 3, normal: 2, low: 1 };
    displayTickets.sort((a, b) => {
        const pDiff = (priorityWeight[b.priority] || 2) - (priorityWeight[a.priority] || 2);
        if (pDiff !== 0) return pDiff;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    const embed = new EmbedBuilder()
        .setColor(urgentTickets.length > 0 ? 0xDC2626 : 0x334155)
        .setTitle('Issue Tracker — Status Report')
        .setDescription(
            `**Overview**\n` +
            `• Total Tracked: \`${totalCount}\` (${bugCount} bugs, ${featureCount} features)\n` +
            `• Open: \`${openCount}\`  •  Resolved: \`${doneTickets.length}\` (${resolutionRate}%)\n\n` +
            `**Status Breakdown**\n` +
            `Urgent: \`${urgentTickets.length}\`  |  High: \`${importantTickets.length}\`  |  In Progress: \`${inProgressTickets.length}\`\n` +
            `Delayed: \`${delayedTickets.length}\`  |  Review: \`${reviewTickets.length}\`  |  Closed: \`${rejectedTickets.length}\``
        );

    // Urgent Items
    if (urgentTickets.length > 0 && (statusFilter === 'all' || statusFilter === 'open' || statusFilter === 'urgent')) {
        const lines = urgentTickets.slice(0, 5).map(t => {
            const ageDays = Math.floor((Date.now() - (t.createdAt || Date.now())) / (1000 * 60 * 60 * 24));
            const typeLabel = t.type === 'bug' ? 'Bug' : 'Feature';
            return `• **[${t.title}](https://discord.com/channels/${t.guildId}/${t.threadId})** (${typeLabel})\n` +
                `  Author: <@${t.authorId}> • Age: ${ageDays}d • Status: \`${STATUS_MAP[t.status]?.label || t.status}\``;
        });

        embed.addFields({
            name: `Urgent Priority (${urgentTickets.length})`,
            value: lines.join('\n') + (urgentTickets.length > 5 ? `\n*+${urgentTickets.length - 5} more urgent items*` : ''),
            inline: false
        });
    }

    // In Progress Items
    if (inProgressTickets.length > 0 && (statusFilter === 'all' || statusFilter === 'open' || statusFilter === 'in_progress')) {
        const lines = inProgressTickets.slice(0, 5).map(t => {
            const dev = t.assignedTo ? `<@${t.assignedTo}>` : 'Unassigned';
            return `• **[${t.title}](https://discord.com/channels/${t.guildId}/${t.threadId})** (Dev: ${dev})`;
        });

        embed.addFields({
            name: `In Progress (${inProgressTickets.length})`,
            value: lines.join('\n') + (inProgressTickets.length > 5 ? `\n*+${inProgressTickets.length - 5} more*` : ''),
            inline: false
        });
    }

    // Delayed Items
    if (delayedTickets.length > 0 && (statusFilter === 'all' || statusFilter === 'open' || statusFilter === 'delayed')) {
        const lines = delayedTickets.slice(0, 5).map(t => {
            const note = t.devNote ? ` — *${t.devNote.slice(0, 50)}*` : '';
            return `• **[${t.title}](https://discord.com/channels/${t.guildId}/${t.threadId})**${note}`;
        });

        embed.addFields({
            name: `Delayed / Backlog (${delayedTickets.length})`,
            value: lines.join('\n') + (delayedTickets.length > 5 ? `\n*+${delayedTickets.length - 5} more*` : ''),
            inline: false
        });
    }

    // Recently Resolved
    if (doneTickets.length > 0 && (statusFilter === 'all' || statusFilter === 'done')) {
        const lines = doneTickets.slice(0, 4).map(t => {
            return `• ~~[${t.title}](https://discord.com/channels/${t.guildId}/${t.threadId})~~`;
        });

        embed.addFields({
            name: `Recently Resolved (${doneTickets.length})`,
            value: lines.join('\n') + (doneTickets.length > 4 ? `\n*+${doneTickets.length - 4} more*` : ''),
            inline: false
        });
    }

    embed.addFields({
        name: 'Channels',
        value: `Bugs: <#${FORUM_CONFIG.BUG_CHANNEL_ID}>  •  Features: <#${FORUM_CONFIG.FEATURE_CHANNEL_ID}>`,
        inline: false
    });

    embed.setFooter({
        text: `Filter: ${typeFilter.toUpperCase()} | ${statusFilter.toUpperCase()}`,
        iconURL: guild?.iconURL() || undefined
    }).setTimestamp();

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`report_refresh_${typeFilter}_${statusFilter}`)
            .setLabel('Refresh')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`report_filter_${typeFilter}_open`)
            .setLabel('Open')
            .setStyle(statusFilter === 'open' ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`report_filter_${typeFilter}_urgent`)
            .setLabel('Urgent')
            .setStyle(statusFilter === 'urgent' ? ButtonStyle.Danger : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`report_filter_${typeFilter}_delayed`)
            .setLabel('Delayed')
            .setStyle(statusFilter === 'delayed' ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`report_filter_${typeFilter}_all`)
            .setLabel('All')
            .setStyle(statusFilter === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );

    return { embed, components: [row] };
}
