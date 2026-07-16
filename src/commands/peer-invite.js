import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('peer-invite')
        .setDescription('Get the ChaosPrep peer invite code for a mentioned user.')
        .addUserOption(option => 
            option.setName('user')
                .setDescription('The user to get the peer code for.')
                .setRequired(true)),

    async execute(interaction) {
        const targetUser = interaction.options.getUser('user');
    
    if (targetUser.bot) {
        return interaction.reply({ content: 'Bots do not have ChaosPrep accounts.', ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
        // Find their uid from discordUsers
        const discordUserSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/discordUsers`)
            .where('discordId', '==', targetUser.id)
            .get();

        if (discordUserSnap.empty) {
            return interaction.editReply({ 
                content: `**${targetUser.username}** has not linked their ChaosPrep account to Discord yet!` 
            });
        }

        const uid = discordUserSnap.docs[0].data().uid;

        // Fetch their social profile
        const profileSnap = await db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`).get();
        
        if (!profileSnap.exists) {
            return interaction.editReply({ 
                content: `Account is linked, but I couldn't find their ChaosPrep profile. They might need to log into the web app once.` 
            });
        }

        const profileData = profileSnap.data();
        const peerCode = profileData.code;
        
        if (!peerCode) {
            return interaction.editReply({
                content: `**${targetUser.username}** does not have a Peer Code generated yet. They need to open the Peer Dashboard in the app first.`
            });
        }

        const embed = new EmbedBuilder()
            .setColor('#8B5CF6') // Violet brand color
            .setTitle(`Peer Invite: ${profileData.name || targetUser.username}`)
            .setDescription(`Add **${profileData.name || targetUser.username}** to your ChaosPrep Peer Dashboard to track their progress and stay accountable.`)
            .addFields(
                { name: 'Peer Code', value: `\`${peerCode}\``, inline: true },
                { name: 'Direct Invite Link', value: `[Click Here to Add](https://chaosprep.in/?invite=${uid})`, inline: true }
            )
            .setThumbnail(profileData.avatar || targetUser.displayAvatarURL())
            .setFooter({ text: 'ChaosPrep Accountability' });

        return interaction.editReply({ embeds: [embed] });

    } catch (error) {
        console.error('Error in peer-invite command:', error);
        return interaction.editReply({ content: 'There was an error fetching their profile.' });
    }
}
};
