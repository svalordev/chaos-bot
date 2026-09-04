import { Client, GatewayIntentBits, Collection, REST, Routes } from 'discord.js';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initAutoRoles } from './src/features/auto-roles.js';
import { initDailyRecap } from './src/features/daily-recap.js';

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
        GatewayIntentBits.GuildMessages,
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
        console.log(`Started refreshing ${commandsArray.length} application (/) commands.`);

        if (GUILD_ID) {
            try {
                const data = await rest.put(
                    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
                    { body: commandsArray },
                );
                console.log(`Successfully reloaded ${data.length} guild (/) commands.`);
            } catch (guildErr) {
                console.warn(`[Command Deploy] Could not deploy to guild ${GUILD_ID} (${guildErr.message}). Registering globally instead...`);
                const data = await rest.put(
                    Routes.applicationCommands(CLIENT_ID),
                    { body: commandsArray },
                );
                console.log(`Successfully reloaded ${data.length} global (/) commands.`);
            }
        } else {
            const data = await rest.put(
                Routes.applicationCommands(CLIENT_ID),
                { body: commandsArray },
            );
            console.log(`Successfully reloaded ${data.length} global (/) commands.`);
        }
    } catch (error) {
        console.error('Error deploying commands:', error.message || error);
    }
})();


client.once('clientReady', () => {
    console.log(`Ready! Logged in as ${client.user.tag}`);
    client.user.setActivity("official chaosprep.in femboy", { type: 3 }); // "Watching y'all study"

    // Initialize realtime Discord roles sync
    initAutoRoles(client);

    // Initialize automated 10:00 PM IST daily server recap
    initDailyRecap(client);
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
    } else if (interaction.isButton()) {
        // Handle button interactions (e.g., stats_refresh)
        const customId = interaction.customId;
        if (customId.startsWith('stats_refresh_')) {
            const statsCommand = client.commands.get('stats');
            if (statsCommand && statsCommand.handleButton) {
                await statsCommand.handleButton(interaction);
            }
        }
    }
});

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    const content = message.content.trim().toLowerCase();
    const botMentioned = client.user && message.mentions.has(client.user);

    // Trigger 1: "slime them all"
    const isSlimeTrigger = (botMentioned && content.includes('slime them all')) ||
        content.includes('@kio slime them all') ||
        content.includes('kio slime them all') ||
        content === 'slime them all';

    if (isSlimeTrigger) {
        try {
            await message.reply('fuck yall im out');
        } catch (err) {
            console.error('Error sending slime reply:', err);
        }
        return;
    }

    // Trigger 2: "hi @kio"
    const isHiTrigger = (botMentioned && (/\b(hi|hello|hey)\b/i.test(content))) ||
        content.includes('hi @kio') ||
        content.includes('hello @kio') ||
        content.includes('hey @kio') ||
        content.includes('hi kio') ||
        content.includes('hello kio');

    if (isHiTrigger) {
        try {
            await message.reply('fuck you nga');
        } catch (err) {
            console.error('Error sending hi reply:', err);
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

