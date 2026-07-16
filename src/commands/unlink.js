import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('unlink')
        .setDescription('Unlink your ChaosPrep account from Discord.'),
                
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        
        const discordId = interaction.user.id;
        
        try {
            // Check if the user is linked
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            const userMapDoc = await userMapRef.get();
            
            if (!userMapDoc.exists) {
                return interaction.editReply('❌ Your Discord account is not linked to ChaosPrep.');
            }
            
            // Delete the mapping
            await userMapRef.delete();
            
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle('Account Unlinked 🔗')
                .setDescription(`Your Discord account is no longer linked to ChaosPrep.`)
                .setTimestamp();
                
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Error unlinking account:', error);
            await interaction.editReply('❌ An error occurred while unlinking your account. Please try again later.');
        }
    },
};
