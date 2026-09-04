import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';
import { getUserStreak } from '../utils/streak.js';
import { getLiveUserStatus, computeIsStudying } from '../features/auto-roles.js';

export default {
    data: new SlashCommandBuilder()
        .setName('top-students')
        .setDescription('View the top studying students in this server today.'),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            // Get all linked discord users
            const discordUsersSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/discordUsers`).get();
            if (discordUsersSnap.empty) {
                return interaction.editReply('No linked ChaosPrep accounts found on this server yet.');
            }

            const uidToDiscordId = new Map();
            discordUsersSnap.forEach(doc => {
                const data = doc.data();
                if (data.uid && data.discordId) {
                    uidToDiscordId.set(data.uid, data.discordId);
                }
            });

            // Fetch profiles with focus today
            const profilesSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles`)
                .where('focusedToday', '>', 0)
                .get();

            if (profilesSnap.empty) {
                return interaction.editReply('No study activity logged today yet in this server!');
            }

            const rankings = [];

            // Filter users present in this guild
            for (const doc of profilesSnap.docs) {
                const profile = doc.data();
                const uid = doc.id;
                const discordId = uidToDiscordId.get(uid);

                if (discordId) {
                    const member = await interaction.guild.members.fetch(discordId).catch(() => null);
                    if (member) {
                        const streak = await getUserStreak(uid);
                        const liveStatus = getLiveUserStatus(uid);
                        const isStudying = liveStatus ? computeIsStudying(liveStatus) : (profile.isStudying === true);

                        rankings.push({
                            displayName: profile.name || member.user.username,
                            discordUser: member.user,
                            todayMins: profile.focusedToday || 0,
                            streak: streak,
                            isStudying: isStudying
                        });
                    }
                }
            }


            rankings.sort((a, b) => b.todayMins - a.todayMins);
            const topRankings = rankings.slice(0, 10);

            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle(`🏆 Server Top Students Today (${interaction.guild.name})`)
                .setDescription('Leaderboard of top active students on ChaosPrep in this Discord server.')
                .setThumbnail(interaction.guild.iconURL() || interaction.user.displayAvatarURL())
                .setFooter({ text: 'Stay disciplined • ChaosPrep' })
                .setTimestamp();

            if (topRankings.length === 0) {
                embed.addFields({ name: 'Rankings', value: '*No linked server members have logged focus time today yet.*' });
            } else {
                let text = '';
                let rank = 1;
                topRankings.forEach(item => {
                    const hours = Math.floor(item.todayMins / 60);
                    const mins = item.todayMins % 60;
                    
                    let medal = '🔸';
                    if (rank === 1) medal = '🥇';
                    else if (rank === 2) medal = '🥈';
                    else if (rank === 3) medal = '🥉';

                    const status = item.isStudying ? '🟢 Studying' : '💤 Idle';
                    text += `${medal} **${item.displayName}** (<@${item.discordUser.id}>)\n└ ⏱️ **${hours}h ${mins}m** | 🔥 **${item.streak}d streak** | ${status}\n\n`;
                    rank++;
                });

                embed.addFields({ name: 'Today\'s Server Champions', value: text });
            }

            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('Error fetching top students:', error);
            await interaction.editReply('❌ An error occurred while fetching the top students.');
        }
    }
};
