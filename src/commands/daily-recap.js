import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { triggerGuildRecap } from '../features/daily-recap.js';

export default {
    data: new SlashCommandBuilder()
        .setName('daily-recap')
        .setDescription('Trigger or preview the Daily ChaosPrep Server Recap embed.')
        .addChannelOption(option => 
            option.setName('channel')
                .setDescription('The channel to post the recap in (optional)')
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const targetChannel = interaction.options.getChannel('channel') || interaction.channel;

        try {
            const sent = await triggerGuildRecap(interaction.client, interaction.guild, targetChannel);

            if (sent) {
                await interaction.editReply(`✅ Daily Server Recap successfully posted in <#${targetChannel.id}>!`);
            } else {
                await interaction.editReply(`❌ Could not post Daily Server Recap. Ensure there are linked members or check bot permissions.`);
            }
        } catch (error) {
            console.error('Error executing daily-recap command:', error);
            await interaction.editReply('❌ An error occurred while generating the daily recap.');
        }
    }
};
