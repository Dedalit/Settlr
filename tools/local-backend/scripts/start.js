// pnpm start: starts Postgres, PostgREST, the fake Supabase Auth and the Worker in the background.
import { EMAIL_CODE, PASSWORD, paths, urls } from "./lib/config.js";
import { startAll } from "./lib/processes.js";

try {
  await startAll();
} catch (error) {
  console.error(`\n${error.message}\n`);
  process.exit(1);
}

console.log(`
Local backend running.
  App:      EXPO_PUBLIC_SUPABASE_URL=${urls.auth}  EXPO_PUBLIC_API_URL=${urls.worker}
  Website:  ${urls.worker}
  Accounts: u1@example.test … u12@example.test, password ${PASSWORD}; email codes are ${EMAIL_CODE}
  Logs:     ${paths.logs}
Stop it with \`pnpm stop\`.`);
