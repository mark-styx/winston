import { Command } from 'commander';
import { loadConfig } from './config.js';
import { startServer } from './server.js';
import { startDaemon, stopDaemon, statusDaemon } from './daemon.js';

const program = new Command();

program
  .name('winston')
  .description('Local AI-powered development environment')
  .version('0.1.0');

program
  .command('dev')
  .description('Run Winston in foreground (development mode)')
  .action(async () => {
    const config = loadConfig();
    await startServer(config);
  });

program
  .command('serve', { hidden: true })
  .description('Run Winston server (used internally by the daemon)')
  .action(async () => {
    const config = loadConfig();
    await startServer(config);
  });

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
