// 수집용 Chrome에서 twitchtracker 게임별 페이지가 로그인 상태로 열리는지, 10월 ER 집계가 나오는지 확인
const { ensureBrowser, getWorkingPage } = require('./lib/browser');
const twitchCrawler = require('./lib/twitchCrawler');
(async () => {
  const browser = await ensureBrowser();
  const page = await getWorkingPage(browser);
  for (const login of ['matu_makisa', 'kyokuinn']) {
    try {
      const r = await twitchCrawler.fetchMonthlyGameStats(page, login, '2026-10');
      console.log(login, JSON.stringify({ h: r.broadcastHours, avg: r.avgViewers, max: r.maxViewers, n: r.streamCount }));
    } catch (e) {
      console.log(login, 'ERROR', e.message);
    }
  }
  const restricted = (await page.title()).includes('Access restricted');
  console.log('access restricted on last page:', restricted);
  await page.close().catch(() => {});
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
