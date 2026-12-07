import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);

export async function createDiscordClient() {
  const { Client, GatewayIntentBits, Partials } = process.resourcesPath && !process.defaultApp
    ? require(join(process.resourcesPath, 'study-discord', 'client.cjs'))
    : require('discord.js');
  return new Client({
    intents: [GatewayIntentBits.DirectMessages],
    // DM channels can be uncached when their first message arrives.
    partials: [Partials.Channel],
  });
}
