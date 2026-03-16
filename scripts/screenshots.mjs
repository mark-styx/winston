import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { parse as parseYaml } from 'yaml';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, '..', 'docs', 'screenshots');

const BASE = process.env.WINSTON_URL || 'http://localhost:3000';

// Read auth token from user config
function getAuthToken() {
  try {
    const configPath = path.join(os.homedir(), '.winston', 'config.yaml');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const config = parseYaml(raw);
    return config?.server?.authToken || '';
  } catch {
    return '';
  }
}

async function run() {
  const token = getAuthToken();
  const authQuery = token ? `?token=${token}` : '';

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
  });

  // Desktop: full IDE view
  const page = await context.newPage();
  console.log('Loading Winston...');
  await page.goto(`${BASE}/${authQuery}`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(3000);

  console.log('Capturing editor...');
  await page.screenshot({
    path: path.join(outDir, 'editor.png'),
    fullPage: false,
  });
  console.log('  -> editor.png');

  // Mobile viewport
  console.log('Capturing mobile view...');
  const mobilePage = await context.newPage();
  await mobilePage.setViewportSize({ width: 390, height: 844 });
  await mobilePage.goto(`${BASE}/${authQuery}`, { waitUntil: 'networkidle', timeout: 30000 });
  await mobilePage.waitForTimeout(3000);
  await mobilePage.screenshot({
    path: path.join(outDir, 'mobile.png'),
    fullPage: false,
  });
  console.log('  -> mobile.png');

  await mobilePage.close();
  await page.close();
  await browser.close();
  console.log('Done!');
}

run();
