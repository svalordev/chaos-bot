# ChaosPrep Official Discord Bot 🤖

This is the official Discord bot for ChaosPrep, designed to integrate seamlessly with the main web application's Firebase database.

## Features

- **Account Linking**: Securely link Discord accounts to ChaosPrep UIDs via a temporary 6-digit code.
- **Set Tags**: Update your profile tags in the web app directly from Discord (`/set-tag`).
- **Leaderboards**: View top public groups and top studying students (`/leaderboard`).
- **Personal Stats**: Check your total study time, sessions, and streaks (`/stats`).

## Prerequisites

1. **Node.js** (v18 or higher)
2. **Firebase Admin SDK Service Account Key**
3. **Discord Bot Token** from the [Discord Developer Portal](https://discord.com/developers/applications)

## Setup Guide

### 1. Discord Developer Portal Configuration

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and create a New Application.
2. Under the **Bot** tab:
   - Click "Add Bot".
   - Copy the **Bot Token**.
   - Note: You may want to disable "Public Bot" if this is intended only for your server.
3. Under the **OAuth2 > URL Generator** tab:
   - Check `bot` and `applications.commands`.
   - Check standard permissions like `Send Messages`, `Read Messages`, and `Embed Links`.
   - Use the generated URL to invite the bot to your Discord server.
4. Under the **General Information** tab, copy the **Application ID** (this is your Client ID).

### 2. Firebase Service Account Key

1. Go to your [Firebase Console](https://console.firebase.google.com/).
2. Select your project (`studydashboard-2a3eb`).
3. Click the gear icon next to Project Overview -> **Project Settings**.
4. Go to the **Service Accounts** tab.
5. Click **Generate new private key** and download the JSON file.
6. Rename this file to `serviceAccountKey.json` and place it in the root folder of this bot (`chaos-bot/`). **DO NOT commit this file to version control (e.g., GitHub).**

### 3. Environment Variables

1. Copy the `.env.example` file to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in the details:
   - `DISCORD_TOKEN`: The bot token from Step 1.
   - `DISCORD_CLIENT_ID`: The application ID from Step 1.
   - `DISCORD_GUILD_ID`: (Optional) The ID of your Discord server. If provided, slash commands will deploy instantly to that server. If omitted, they deploy globally (which can take up to an hour).

### 4. Running the Bot

Install the dependencies:
```bash
npm install
```

Start the bot:
```bash
npm start
```

*Note: For production deployment, consider using a process manager like [PM2](https://pm2.keymetrics.io/).*
```bash
npm install -g pm2
pm2 start src/index.js --name chaos-bot
```

## ChaosPrep Web App Integration Notes

For the `/link` command to work, you will need to add logic to the main ChaosPrep web application to generate a 6-digit code.

**Example Logic for Web App:**
1. Generate a random 6-digit code (e.g., `834912`).
2. Save it to Firestore at `artifacts/{appId}/discordLinkCodes/{code}`.
3. Document structure should be:
   ```json
   {
       "uid": "USER_FIREBASE_UID",
       "expiresAt": Timestamp // e.g., current time + 10 minutes
   }
   ```
4. Display the code to the user, instructing them to type `/link 834912` in Discord.

## Troubleshooting

- **Commands not appearing?** Make sure you filled in `DISCORD_GUILD_ID` for testing, and ensure the bot has `applications.commands` scope when invited.
- **Firebase Permission Denied?** Double-check that your `serviceAccountKey.json` is correct and belongs to the right project.
