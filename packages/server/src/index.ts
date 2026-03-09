import { Command } from 'commander';
import { loadConfig } from './config.js';
import { startServer } from './server.js';
import { startDaemon, stopDaemon, statusDaemon } from './daemon.js';
import { assignPortFromAuthority } from './port-authority.js';

// --- Process-level crash protection ---
// Log fatal errors and exit cleanly so launchd KeepAlive can restart us.
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception — shutting down:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled rejection — shutting down:', reason);
  process.exit(1);
});

const program = new Command();

program.name('winston').description('Local AI-powered development environment').version('0.1.0');

async function runServer() {
  const config = loadConfig();
  const assignedPort = await assignPortFromAuthority(config);
  if (assignedPort) {
    console.log(`[winston] Port authority assigned port ${assignedPort}`);
  }
  await startServer(config);
}

program.command('dev').description('Run Winston in foreground (development mode)').action(runServer);

program
  .command('serve', { hidden: true })
  .description('Run Winston server (used internally by the daemon)')
  .action(runServer);

program
  .command('start')
  .description('Start Winston as a background daemon')
  .action(() => {
    startDaemon();
  });

program
  .command('stop')
  .description('Stop the Winston daemon')
  .action(() => {
    stopDaemon();
  });

program
  .command('status')
  .description('Check if Winston daemon is running')
  .action(() => {
    statusDaemon();
  });

program
  .command('config')
  .description('Print current configuration')
  .action(() => {
    const config = loadConfig();
    console.log(JSON.stringify(config, null, 2));
  });

program.parse();
