import { createDatabase } from './client.js';

async function main() {
  const database = await createDatabase();
  try {
    const applied = await database.migrate();
    const ok = await database.healthCheck();
    console.log(
      `[obscura:db] driver=${database.driver} healthy=${ok} applied=${applied.length > 0 ? applied.join(',') : 'none'}`,
    );
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error('[obscura:db] migration failed:', error);
  process.exit(1);
});
