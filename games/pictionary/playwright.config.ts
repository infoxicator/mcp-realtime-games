import {defineConfig} from '@playwright/test';

/** Each worker has its own server, so that the files run side by side and do not see each other's rooms. */
const WORKERS=4,FIRST_PORT=18861;
export default defineConfig({
 testDir:'./e2e',timeout:30_000,workers:WORKERS,reporter:'list',outputDir:'test-results',
 use:{baseURL:`http://localhost:${FIRST_PORT+Number(process.env.TEST_PARALLEL_INDEX??0)}`,headless:true,channel:'chromium',viewport:{width:1280,height:860},trace:'retain-on-failure',
  launchOptions:{args:['--autoplay-policy=no-user-gesture-required','--disable-features=WebRtcHideLocalIpsWithMdns']}},
 webServer:Array.from({length:WORKERS},(_,i)=>({
  command:`npx wrangler dev --port ${FIRST_PORT+i} --inspector-port ${19247+i} --persist-to .wrangler/e2e-${i} --show-interactive-dev-session=false`,
  url:`http://localhost:${FIRST_PORT+i}/health`,timeout:60_000,reuseExistingServer:false,stdout:'ignore' as const,stderr:'ignore' as const,
  env:{WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'},
 })),
});
