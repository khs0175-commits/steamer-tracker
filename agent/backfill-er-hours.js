// 사용: node backfill-er-hours.js <agentDir> <todo.json> <outFile>
// todo.json: wrangler d1 --json 결과([{results:[{id, href, ym, th}]}]).
// 치지직 기록마다 그 달 이터널 리턴 방송시간을 방송 목록에서 구해 outFile(JSON)에 계속 덧붙여 저장한다.
// DB는 건드리지 않는다 — 결과로 UPDATE SQL을 따로 만든다.
const path = require('path');
const fs = require('fs');
const agentDir = process.argv[2];
const { ensureBrowser, getWorkingPage } = require(path.join(agentDir, 'lib', 'browser'));
const crawler = require('./lib/crawler');
(async () => {
  const todo = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'))[0].results;
  const outFile = process.argv[4];
  const done = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
  const doneKeys = new Set(done.filter((d) => !d.error).map((d) => `${d.id}|${d.ym}`));
  let page = await getWorkingPage(await ensureBrowser());
  await crawler.fetchMonthlyStats(page, todo[0].href, 'lastmonth'); // 체크포인트 통과용
  for (const t of todo) {
    if (doneKeys.has(`${t.id}|${t.ym}`)) continue;
    let rec;
    try {
      const er = await crawler.fetchMonthlyErHours(page, t.href, t.ym);
      rec = { id: t.id, ym: t.ym, total: t.th, ...er };
    } catch (e) {
      rec = { id: t.id, ym: t.ym, total: t.th, error: e.message };
    }
    const i = done.findIndex((d) => d.id === t.id && d.ym === t.ym);
    if (i >= 0) done[i] = rec; else done.push(rec);
    fs.writeFileSync(outFile, JSON.stringify(done, null, 1), 'utf8');
    console.log(JSON.stringify(rec));
  }
  await page.close().catch(() => {});
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
