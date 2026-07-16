import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('View the top public study groups in ChaosPrep.'),
                
    async execute(interaction) {
        await interaction.deferReply();
        
        try {
            // Fetch public groups
            const groupsSnapshot = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/groups`)
                .where('isPublic', '==', true)
                .get();
                
            // To get "today's" stats for groups efficiently, fetch all users active today
            const profilesSnapshot = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles`)
                .where('focusedToday', '>', 0)
                .get();
                
            const todayStats = {};
            profilesSnapshot.forEach(doc => {
                todayStats[doc.id] = doc.data().focusedToday || 0;
            });
                
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle('🏆 Daily Top Groups')
                .setDescription('The most active public study groups today.')
                .setThumbnail('https://i.imgur.com/8Q9ZQ9R.png') // Optional: ChaosPrep or trophy icon
                .setFooter({ text: 'Keep grinding! • ChaosPrep Accountability' })
                .setTimestamp();
                
            if (groupsSnapshot.empty) {
                embed.setDescription('No public groups found.');
            } else {
                let groups = [];
                groupsSnapshot.forEach(doc => {
                    const data = doc.data();
                    const members = data.members || [];
                    let groupTodayMins = 0;
                    
                    members.forEach(uid => {
                        if (todayStats[uid]) {
                            groupTodayMins += todayStats[uid];
                        }
                    });
                    
                    groups.push({ 
                        name: data.name || 'Unnamed Group', 
                        todayMins: groupTodayMins,
                        memberCount: members.length
                    });
                });
                
                // Sort by today's study minutes in descending order
                groups.sort((a, b) => b.todayMins - a.todayMins);
                groups = groups.slice(0, 10); // Top 10
                
                let leaderboardText = '';
                let rank = 1;
                
                groups.forEach(g => {
                    if (g.todayMins > 0) {
                        const hours = Math.floor(g.todayMins / 60);
                        const mins = g.todayMins % 60;
                        
                        // Add medals for top 3
                        let rankIcon = '🔸';
                        if (rank === 1) rankIcon = '🥇';
                        else if (rank === 2) rankIcon = '🥈';
                        else if (rank === 3) rankIcon = '🥉';
                        
                        leaderboardText += `${rankIcon} **${g.name}**\n└ ⏱️ **${hours}h ${mins}m** \`(${g.memberCount} members)\`\n\n`;
                        rank++;
                    }
                });
                
                if (leaderboardText === '') {
                    embed.addFields({ name: 'Leaderboard', value: '*No group activity logged today yet. Be the first!*' });
                } else {
                    embed.addFields({ name: 'Today\'s Rankings', value: leaderboardText });
                }
            }
            
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('[Leaderboard Command] Error fetching leaderboard:', error);
            await interaction.editReply({ content: '❌ An error occurred while fetching the leaderboard. Please try again later.', ephemeral: true });
        }
    },
};
