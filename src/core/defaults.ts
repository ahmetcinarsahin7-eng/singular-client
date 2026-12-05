/**
 * Build-time defaults.
 *
 * DEFAULT_MS_CLIENT_ID: once Mojang approves your Azure application for the
 * Minecraft API, put its client ID here and rebuild — every user can then sign
 * in without entering an ID. Users can still override it in Settings.
 */
export const DEFAULT_MS_CLIENT_ID = '89096346-66e6-46e4-a597-4ff563d8ac4d';

/**
 * DEFAULT_DISCORD_APP_ID: the Application ID from discord.com/developers/applications.
 * The name of that Discord application is what friends see after "Playing" (e.g. "SINGULAR CLIENT"),
 * and an art asset named "logo" uploaded under Rich Presence → Art Assets becomes the large image.
 */
export const DEFAULT_DISCORD_APP_ID = '1577743439297253587';

/** Second line of the Discord status. */
export const DISCORD_TAGLINE = 'Singular Client, Uzaya Çıkıyor!';

/** GitHub repo (owner/name) the in-app updater checks for new releases. */
export const DEFAULT_UPDATE_REPO = 'ahmetcinarsahin7-eng/singular-client';

/**
 * GitHub repo of the first-party in-game mod ("Singular HUD"). The launcher installs
 * the newest .jar from this repo's releases straight into a Fabric/Quilt profile's
 * mods folder, so users don't build or copy anything by hand. A GitHub Action in that
 * repo compiles the jar and publishes the release automatically.
 */
export const DEFAULT_INGAME_MOD_REPO = 'ahmetcinarsahin7-eng/singular-ingame-mod';
