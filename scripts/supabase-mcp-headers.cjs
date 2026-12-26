const { join } = require('node:path');

const variable = 'SUPABASE_ROOM_BOOKING_MCP_TOKEN';
delete process.env[variable];
process.loadEnvFile(join(__dirname, '..', '.env'));

const token = process.env[variable]?.trim();
if (!token) {
  process.stderr.write(`Set ${variable} in the room-booking .env file.\n`);
  process.exit(1);
}

process.stdout.write(JSON.stringify({ Authorization: `Bearer ${token}` }));
