// 사이트(Worker) 없이 이 PC에서 바로 트위치 파트너 월간 집계를 돌려 CSV로 저장한다.
// 사용: node collect-twitch-local.js [YYYY-MM] [출력.csv]
// 집계 방식은 에이전트와 동일(twitchCrawler.fetchMonthlyGameStats: Eternal Return 카테고리 방송만).
const fs = require('fs');
const path = require('path');
const { ensureBrowser, getWorkingPage } = require('./lib/browser');
const twitchCrawler = require('./lib/twitchCrawler');

const STREAMERS = [
  ['NA/EU', 'FrankieDoodle7', 'frankiedoodle7'],
  ['NA/EU', 'LockneLIVE', 'locknelive'],
  ['NA/EU', 'LunariValkyrie', 'lunarivalkyrie'],
  ['NA/EU', 'Superi0r1', 'superi0r1'],
  ['NA/EU', 'circadia', 'Vyxerias'],
  ['NA/EU', 'ShuviSenpai', 'shuvisenpai'],
  ['NA/EU', 'OurJynx', 'ourjynx'],
  ['NA/EU', 'Leitnessen', 'leitnessen'],
  ['NA/EU', 'SmugDragonER', 'SmugDragonER'],
  ['SA/ASIA', 'lNeroTV', 'lnerotv'],
  ['SA/ASIA', 'Sona', 'Sona'],
  ['SA/ASIA', 'miraibellee', 'miraibellee'],
  ['SA/ASIA', 'SnipyOCE', 'SnipyOCE'],
  ['JP', '松マキサ', 'matu_makisa'],
  ['JP', '局員', 'kyokuinn'],
  ['JP', 'よむ', 'englishnoob46'],
  ['JP', '御庭', 'oniwq_'],
  ['JP', 'あっぷるんるん', 'applerun_run'],
  ['JP', '水無れき', 'mizunashireki'],
  ['JP', 'じぇりぃ', 'jery0205'],
  ['JP', 'れあ_', 'rea_v'],
  ['JP', '菊地うに', 'kikutiu2'],
  ['JP', 'ゆずみ', '10p_10p'],
  ['JP', 'るんばーど', 'roombird5893'],
  ['JP', 'なしたか', 'nasitaka'],
  ['JP', 'Rirolusan', 'rirolusan'],
  ['JP', 'しゃるる', 'syaruru3'],
  ['JP', '星宮ソラ', 'hoshimiyasora77'],
  ['JP', 'わいてぃー無双', 'cynthiaq99'],
  ['JP', 'Uimori', 'uimorin'],
  ['JP', '佐久間りこ', 'ricosakuma'],
  ['JP', 'ハサキング', 'hasahasaking'],
  ['JP', '角煮', 'nokakuni'],
  ['JP', 'あるばいとしまむら', 'ashimamur4'],
];

const yearMonth = process.argv[2] || twitchCrawler.lastMonthYearMonth();
const outFile = process.argv[3] || path.join(__dirname, `twitch-partners-${yearMonth}.csv`);

function csv(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

(async () => {
  const browser = await ensureBrowser();
  const page = await getWorkingPage(browser);
  const header = ['지역', '이름', '트위치ID', '방송시간(h)', '평균시청자', '최고시청자', '팔로워증감', '방송횟수', '실시간조건(30h·평균100)', '오류'];
  const lines = [header.join(',')];

  for (const [i, [region, name, login]] of STREAMERS.entries()) {
    let r = {};
    let err = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        r = await twitchCrawler.fetchMonthlyGameStats(page, login, yearMonth);
        err = '';
        break;
      } catch (e) {
        err = e.message;
        await page.waitForTimeout(5000);
      }
    }
    const pass = !err && r.broadcastHours >= 30 && (r.avgViewers || 0) >= 100 ? 'O' : err ? '' : 'X';
    lines.push(
      [region, name, login, r.broadcastHours, r.avgViewers, r.maxViewers, r.followerGain, r.streamCount, pass, err].map(csv).join(',')
    );
    console.log(`[${i + 1}/${STREAMERS.length}] ${region} ${login}: ${err ? 'ERROR ' + err : `${r.broadcastHours}h avg ${r.avgViewers} max ${r.maxViewers}`}`);
    fs.writeFileSync(outFile, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
    await page.waitForTimeout(1500);
  }
  await page.close().catch(() => {});
  console.log(`DONE -> ${outFile}`);
  process.exit(0);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
