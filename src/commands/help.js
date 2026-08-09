import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';

export default {
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Shows all available ChaosPrep bot commands.'),
                
    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setColor(0x8B5CF6)
            .setTitle('ChaosPrep Bot Commands 📚')
            .setDescription('Here are the commands you can use to interact with ChaosPrep from Discord:')
            .addFields(
                { name: '🔗 `/link <code>`', value: 'Link your Discord account to your ChaosPrep profile using a 6-digit code from the web app.' },
                { name: 'ℹ️ `/link-status`', value: 'Check if your Discord account is currently linked to ChaosPrep.' },
                { name: '🔌 `/unlink`', value: 'Unlink your Discord account from ChaosPrep.' },
                { name: '🏷️ `/set-tag [tag]`', value: 'Update your profile tag shown in the ChaosPrep app (leave tag blank to remove).' },
                { name: '🏆 `/leaderboard`', value: 'View the top active public study groups of the day.' },
                { name: '🥇 `/top-students`', value: 'View top studying members in this Discord server today.' },
                { name: '📢 `/daily-recap`', value: 'Manually trigger or preview the Daily Server Recap embed.' },
                { name: '📊 `/stats`', value: 'View your personal study statistics, streak, and live status.' },
                { name: '🤝 `/peer-invite @user`', value: 'Get a direct invite link and Peer Code for the mentioned user.' },
                { name: '❓ `/help`', value: 'Show this help message.' }
            )
            .setFooter({ text: 'ChaosPrep - Master the chaos of preparation.' })
            .setTimestamp();
            
        await interaction.reply({ embeds: [embed], ephemeral: true });
    },
};
