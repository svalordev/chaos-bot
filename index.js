import { Client, GatewayIntentBits, Collection, REST, Routes } from 'discord.js';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { LINK_MODAL_ID } from './src/commands/link.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const GUILD_ID = process.env.DISCORD_GUILD_ID;

if (!TOKEN || !CLIENT_ID) {
    console.error('CRITICAL: DISCORD_TOKEN or DISCORD_CLIENT_ID is missing from .env');
    process.exit(1);
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
    ],
});

client.commands = new Collection();
const commandsArray = [];

const commandsPath = path.join(__dirname, 'src', 'commands');
if (fs.existsSync(commandsPath)) {
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);
        const commandModule = await import(`file://${filePath}`);
        const command = commandModule.default;

        if ('data' in command && 'execute' in command) {
            client.commands.set(command.data.name, command);
            commandsArray.push(command.data.toJSON());
        } else {
            console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
        }
    }
}

// Deploy commands
const rest = new REST().setToken(TOKEN);

(async () => {
    try {
        console.log(`Started refreshing ${commandsArray.length} global application (/) commands.`);

        const data = await rest.put(
            Routes.applicationCommands(CLIENT_ID),
            { body: commandsArray },
        );
        console.log(`Successfully reloaded ${data.length} global (/) commands.`);

        // Clear any leftover guild-specific commands so servers don't show duplicates
        if (GUILD_ID) {
            try {
                await rest.put(
                    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
                    { body: [] },
                );
                console.log(`Cleared guild-specific (/) commands for guild ${GUILD_ID}.`);
            } catch (guildErr) {
                console.warn(`[Command Deploy] Could not clear guild commands for ${GUILD_ID} (${guildErr.message}).`);
            }
        }
    } catch (error) {
        console.error('Error deploying commands:', error.message || error);
    }
})();


client.once('clientReady', () => {
    console.log(`Ready! Logged in as ${client.user.tag}`);
    client.user.setActivity("official chaosprep.in femboy", { type: 3 }); // "Watching y'all study"
});

client.on('interactionCreate', async interaction => {
    if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }

        try {
            await command.execute(interaction);
        } catch (error) {
            console.error(`[Error executing ${interaction.commandName}]:`, error);
            const content = '❌ There was an error while executing this command!';
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content, ephemeral: true });
            } else {
                await interaction.reply({ content, ephemeral: true });
            }
        }
    } else if (interaction.isModalSubmit()) {
        if (interaction.customId === LINK_MODAL_ID) {
            const linkCommand = client.commands.get('link');
            if (linkCommand?.handleModal) {
                try {
                    await linkCommand.handleModal(interaction);
                } catch (error) {
                    console.error('[Error handling link modal]:', error);
                    const content = '❌ There was an error while linking your account!';
                    if (interaction.replied || interaction.deferred) {
                        await interaction.followUp({ content, ephemeral: true });
                    } else {
                        await interaction.reply({ content, ephemeral: true });
                    }
                }
            }
        }
    }
});



// Process-level error handling to prevent bot crashes
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception thrown:', error);
});

client.login(TOKEN);

