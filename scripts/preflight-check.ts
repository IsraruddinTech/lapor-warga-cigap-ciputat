#!/usr/bin/env tsx
/**
 * CiGap — Production Preflight Checker CLI
 * Prints the 13-item readiness matrix without ever exposing secrets.
 */
import 'dotenv/config';
import { runProductionPreflightCheck } from '../server/preflightChecker.ts';

async function main() {
  const report = await runProductionPreflightCheck({ forceRefreshMeta: true });
  console.log('==============================================================');
  console.log(`CIGAP PRODUCTION PREFLIGHT CHECK (${report.checkedAt})`);
  console.log(
    `Lingkungan: ${report.environment.toUpperCase()} | Vercel: ${report.isVercel ? 'YES' : 'NO'} | Hardening: ${report.runtimeHardening.label}`
  );
  if (
    report.deploymentInfo.vercelEnv ||
    report.deploymentInfo.gitBranch ||
    report.deploymentInfo.nodeEnv
  ) {
    console.log(
      `Vercel Env: ${report.deploymentInfo.vercelEnv || '-'} | Branch: ${report.deploymentInfo.gitBranch || '-'} | NODE_ENV: ${report.deploymentInfo.nodeEnv || '-'}`
    );
  }
  console.log('==============================================================');
  for (const item of report.items) {
    console.log(
      `${String(item.order).padStart(2, '0')}. [${item.status.padEnd(14)}] ${item.label}: ${item.summary}`
    );
  }
  console.log('--------------------------------------------------------------');
  console.log(`Database Ready            : ${report.overall.databaseReady ? 'YES' : 'NO'}`);
  console.log(`Private Media Ready       : ${report.overall.mediaReady ? 'YES' : 'NO'}`);
  console.log(`WhatsApp OTP Prod Ready   : ${report.overall.whatsappOtpProductionReady ? 'YES' : 'NO'}`);
  console.log(`Ready for Prod Cutover    : ${report.overall.canCutoverProduction ? 'YES' : 'NO'}`);
  console.log(`Score                     : ${report.overall.readyCount}/${report.overall.totalCount} READY`);
}

main().catch((err) => {
  console.error('[PREFLIGHT ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
