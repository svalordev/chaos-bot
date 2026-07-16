import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('link')
        .setDescription('Link your ChaosPrep account to Discord.')
        .addStringOption(option => 
            option.setName('code')
                .setDescription('The 6-digit link code from the ChaosPrep app')
                .setRequired(true)),
                
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        
        const code = interaction.options.getString('code').trim();
        const discordId = interaction.user.id;
        
        try {
            // Path: artifacts/CHAOSPREP_APP_ID/discordLinkCodes/{code}
            const linkCodeRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordLinkCodes/${code}`);
            const linkCodeDoc = await linkCodeRef.get();
            
            if (!linkCodeDoc.exists) {
                return interaction.editReply('❌ Invalid or expired linking code. Please generate a new one in the ChaosPrep app.');
            }
            
            const linkData = linkCodeDoc.data();
            
            if (linkData.expiresAt && linkData.expiresAt.toDate() < new Date()) {
                await linkCodeRef.delete();
                return interaction.editReply('❌ Your linking code has expired. Please generate a new one.');
            }
            
            const uid = linkData.uid;
            
            // Save the mapping: discord ID -> ChaosPrep UID
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            await userMapRef.set({
                uid: uid,
                discordId: discordId,
                linkedAt: new Date()
            }, { merge: true });
            
            // Delete the used code
            await linkCodeRef.delete();
            
            // Fetch the user's data from ChaosPrep to welcome them
            const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
            const profileDoc = await profileRef.get();
            const profileData = profileDoc.exists ? profileDoc.data() : { name: 'Student' };
            const displayName = profileData.name || 'Student';
            
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6) // violet-500
                .setTitle('Account Linked Successfully! 🔗')
                .setDescription(`Welcome, **${displayName}**! Your ChaosPrep account is now linked to Discord.`)
                .addFields(
                    { name: 'What you can do now', value: 'Use `/set-tag` to update your profile tags in the app or check the `/leaderboard`.' }
                )
                .setTimestamp();
                
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Error linking account:', error);
            await interaction.editReply('❌ An error occurred while linking your account. Please try again later.');
        }
    },
};
