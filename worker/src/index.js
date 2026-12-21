import { fetchMonthlyAvgViews } from './youtube.js';

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function checkBasicAuth(request, password) {
  const header = request.headers.get('authorization') || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme !== 'Basic' || !encoded) return false;
  const decoded = atob(encoded);
  const pass = decoded.slice(decoded.indexOf(':') + 1);
  return timingSafeEqual(pass, password);
}

function unauthorized() {
  return new Response('인증이 필요합니다.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="streamer-tracker"' },
  });
}

function json(data, init) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(init && init.headers) },
  });
}

// Worker 서버 시계는 UTC라, 한국 시간(UTC+9) 기준으로 "지난달"을 계산한다.
function lastMonthYearMonth() {
  const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const d = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function upsertYoutubeRecord(db, streamerId, yearMonth, stats) {
  await db
    .prepare(
      `INSERT INTO monthly_records (streamer_id, year_month, yt_video_count, yt_avg_views, yt_shorts_count, yt_shorts_avg_views)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(streamer_id, year_month) DO UPDATE SET
         yt_video_count = excluded.yt_video_count,
         yt_avg_views = excluded.yt_avg_views,
         yt_shorts_count = excluded.yt_shorts_count,
         yt_shorts_avg_views = excluded.yt_shorts_avg_views,
         collected_at = datetime('now')`
    )
    .bind(streamerId, yearMonth, stats.videoCount ?? null, stats.avgViews ?? null, stats.shortsCount ?? null, stats.shortsAvgViews ?? null)
    .run();
}

// 치지직 스트리머 심사 기준: 지난달 이터널 리턴 카테고리 방송시간/평균시청자가 모두
// 이 값 이상이면 통과 — 통과 즉시 스트리머 관리 목록에 크리에이터로 승격된다.
const SCREENING_MIN_BROADCAST_HOURS = 30;
const SCREENING_MIN_AVG_VIEWERS = 30;

// 유튜브 링크 칸에 트위치/치지직 주소를 넣으면 유튜브 집계가 매번 실패하므로 저장할 때 막는다.
// (빈 값은 "링크 없음"이라 허용)
const YOUTUBE_LINK_ERROR = '유튜브 링크 칸에는 youtube.com 또는 youtu.be 주소만 넣을 수 있습니다.';
function isYoutubeLink(v) {
  if (v === undefined || v === null || String(v).trim() === '') return true;
  return /(^|\/\/|\.)(youtube\.com|youtu\.be)(\/|$)/i.test(String(v).trim()) || /^@[\w.-]+$/.test(String(v).trim());
}

// 트위치/치지직 채널 링크 수정용: 사용자가 넣은 링크(또는 핸들/채널 ID)에서 채널 ID를 뽑는다.
// 플랫폼은 바꿀 수 없으므로 스트리머의 기존 플랫폼 형식만 받는다. 형식이 안 맞으면 null.
function parseChannelLink(platform, input) {
  const v = String(input || '').trim();
  if (!v) return null;
  if (platform === 'twitch') {
    if (/chzzk\.naver\.com|youtube\.com|youtu\.be/i.test(v)) return null;
    const m = v.match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/([A-Za-z0-9_]{1,25})(?:[/?#].*)?$/i) || v.match(/^@?([A-Za-z0-9_]{1,25})$/);
    if (!m) return null;
    const id = m[1].toLowerCase();
    return { channelId: id, href: `/channel/twitch/${id}` };
  }
  if (platform === 'naverchzzk') {
    const m = v.match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?chzzk\.naver\.com\/(?:live\/)?([0-9a-f]{32})(?:[/?#].*)?$/i) || v.match(/^([0-9a-f]{32})$/i);
    if (!m) return null;
    const id = m[1].toLowerCase();
    return { channelId: id, href: `/channel/naverchzzk/${id}` };
  }
  return null;
}
const CHANNEL_LINK_ERROR = {
  twitch: '트위치 링크는 https://www.twitch.tv/아이디 형식(또는 아이디만)으로 넣어주세요.',
  naverchzzk: '치지직 링크는 https://chzzk.naver.com/채널ID(32자리) 형식으로 넣어주세요.',
};

async function upsertRecord(db, streamerId, yearMonth, stats) {
  let broadcastHours = stats.broadcastHours ?? null;
  let totalHours = stats.totalHours ?? null;
  // 치지직은 broadcast_hours = 이터널 리턴 방송시간, total_hours = 채널 전체 방송시간.
  // 예전 버전 에이전트는 totalHours 없이 전체 시간을 broadcastHours로 보내므로, 그 값은
  // 총 방송시간 칸으로만 넣는다(ER 방송시간으로 잘못 들어가지 않게).
  if (stats.totalHours === undefined) {
    const s = await db.prepare('SELECT platform FROM streamers WHERE id = ?').bind(streamerId).first();
    if (s && s.platform === 'naverchzzk') {
      totalHours = broadcastHours;
      broadcastHours = null;
    }
  }
  await db
    .prepare(
      `INSERT INTO monthly_records (streamer_id, year_month, broadcast_hours, total_hours, er_avg_viewers, avg_viewers, max_viewers, follower_gain, stream_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(streamer_id, year_month) DO UPDATE SET
         broadcast_hours = excluded.broadcast_hours,
         total_hours = excluded.total_hours,
         er_avg_viewers = excluded.er_avg_viewers,
         avg_viewers = excluded.avg_viewers,
         max_viewers = excluded.max_viewers,
         follower_gain = excluded.follower_gain,
         stream_count = excluded.stream_count,
         collected_at = datetime('now')`
    )
    .bind(
      streamerId,
      yearMonth,
      broadcastHours,
      totalHours,
      stats.erAvgViewers ?? null,
      stats.avgViewers ?? null,
      stats.maxViewers ?? null,
      stats.followerGain ?? null,
      stats.streamCount ?? null
    )
    .run();
}

// 지역(NA/EU·SA/ASIA·JP·TW·KR)으로 나눠 보는 플랫폼.
const isRegional = (p) => p === 'twitch' || p === 'youtube';

// ---- 스트리머 목록 변경 기록 ----
// change_log 테이블은 마이그레이션(migrations/0002_change_log.sql)으로 추가된다. 기록이 실패해도
// 원래 작업(추가/수정/삭제)은 성공해야 하므로 오류는 삼킨다.
async function logChanges(db, entries) {
  if (!entries.length) return;
  try {
    await db.batch(
      entries.map((e) =>
        db
          .prepare('INSERT INTO change_log (platform, region, action, summary) VALUES (?, ?, ?, ?)')
          .bind(e.platform || null, isRegional(e.platform) ? e.region || null : null, e.action, e.summary)
      )
    );
  } catch (e) {}
}

// 같은 플랫폼(트위치는 같은 지역)끼리 묶어서 "삭제: A, B, C" 한 줄로 남긴다.
function groupedDeleteLogs(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.platform}|${isRegional(r.platform) ? r.region || '' : ''}`;
    if (!groups.has(key)) groups.set(key, { platform: r.platform, region: r.region, names: [] });
    groups.get(key).names.push(r.name);
  }
  return [...groups.values()].map((g) => ({
    platform: g.platform,
    region: g.region,
    action: '삭제',
    summary: g.names.length > 1 ? `${g.names.length}명: ${g.names.join(', ')}` : g.names[0],
  }));
}

// ---- 집계 PC(에이전트) 접속 상태 ----
// 에이전트는 대기 중엔 3초마다 next-job을, 작업 중엔 15초마다 ping을 보낸다.
// 그래서 마지막 신호가 이 시간 안에 있으면 "켜져 있음"으로 본다.
const AGENT_ONLINE_SECONDS = 45;
// 가장 긴 작업(collect_all) 제한이 60분이라, 이보다 오래 running인 job은 에이전트가
// 도중에 꺼진 것으로 보고 실패 처리한다(안 그러면 영원히 '진행 중'으로 남는다).
const STALE_RUNNING_MINUTES = 70;

function agentNameFrom(request) {
  const raw = request.headers.get('x-agent-name');
  if (!raw) return '기존 에이전트';
  try {
    return decodeURIComponent(raw).slice(0, 60);
  } catch (e) {
    return raw.slice(0, 60);
  }
}

// agents 테이블은 마이그레이션(migrations/0001_agents.sql)으로 추가된다. 적용 전이어도
// 기존 집계 흐름은 그대로 돌아가야 하므로, 이 부분의 오류는 삼킨다.
async function touchAgent(db, name, platforms, currentJobId) {
  try {
    await db
      .prepare(
        `INSERT INTO agents (name, platforms, current_job_id, last_seen) VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(name) DO UPDATE SET platforms = excluded.platforms,
           current_job_id = excluded.current_job_id, last_seen = excluded.last_seen`
      )
      .bind(name, platforms || '', currentJobId ?? null)
      .run();
  } catch (e) {}
}

// 반환: 켜져 있는 에이전트 목록. 상태를 알 수 없으면(테이블 없음) null.
async function onlineAgents(db) {
  try {
    const { results } = await db
      .prepare(
        `SELECT name, platforms, current_job_id, last_seen FROM agents
         WHERE last_seen >= datetime('now', ?) ORDER BY name`
      )
      .bind(`-${AGENT_ONLINE_SECONDS} seconds`)
      .all();
    return results;
  } catch (e) {
    return null;
  }
}

function agentHandles(agent, platform) {
  if (!agent.platforms || !platform) return true;
  return agent.platforms.split(',').map((p) => p.trim()).includes(platform);
}

async function reapStaleJobs(db) {
  await db
    .prepare(
      `UPDATE jobs SET status = 'error', result = ?, updated_at = datetime('now')
       WHERE status = 'running' AND updated_at < datetime('now', ?)`
    )
    .bind(
      JSON.stringify({ error: '집계 PC가 작업 도중 응답이 끊겨 중단되었습니다. 다시 실행해주세요.' }),
      `-${STALE_RUNNING_MINUTES} minutes`
    )
    .run();
}

// ---- 에이전트 설치 파일 ----
// 받은 .cmd를 실행하면: GitHub에서 최신 agent 폴더를 내려받아 %LOCALAPPDATA%\StreamerTrackerAgent 에
// 풀고(.env·로그·node_modules는 유지), setup.ps1을 접속 키와 함께 실행한다.
// cmd는 따옴표/특수문자 해석이 까다로워 접속 키가 깨질 수 있으므로, PowerShell 스크립트 전체를
// -EncodedCommand(UTF-16LE base64)로 넘긴다. 이 스크립트는 ASCII만 쓴다(한글 안내는 setup.ps1이 출력).
const AGENT_ZIP_URL = 'https://github.com/chaehr-debug/streamer-tracker/archive/refs/heads/main.zip';

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function toUtf16LeBase64(str) {
  let bin = '';
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    bin += String.fromCharCode(c & 0xff, c >> 8);
  }
  return btoa(bin);
}

function agentInstaller(workerUrl, secret) {
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    "$ProgressPreference = 'SilentlyContinue'",
    "$dest = Join-Path $env:LOCALAPPDATA 'StreamerTrackerAgent'",
    "$zip = Join-Path $env:TEMP 'streamer-tracker-agent.zip'",
    "$tmp = Join-Path $env:TEMP 'streamer-tracker-agent-src'",
    'try {',
    "  Write-Host '[1/2] Downloading agent...' -ForegroundColor Cyan",
    `  Invoke-WebRequest -UseBasicParsing -Uri ${psQuote(AGENT_ZIP_URL)} -OutFile $zip`,
    '  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }',
    '  Expand-Archive -Path $zip -DestinationPath $tmp -Force',
    "  $src = Join-Path (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName 'agent'",
    '  New-Item -ItemType Directory -Force -Path $dest | Out-Null',
    "  Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force",
    '  Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue',
    "  Write-Host ('      -> ' + $dest)",
    "  Write-Host '[2/2] Running setup...' -ForegroundColor Cyan",
    `  & (Join-Path $dest 'setup.ps1') -WorkerUrl ${psQuote(workerUrl)} -Secret ${psQuote(secret)}`,
    '} catch {',
    "  Write-Host ('Install failed: ' + $_.Exception.Message) -ForegroundColor Red",
    '}',
  ].join('\r\n');

  const cmd = [
    '@echo off',
    'title Streamer Tracker Agent Setup',
    'echo Streamer Tracker - collection agent installer',
    'echo.',
    `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${toUtf16LeBase64(ps)}`,
    'echo.',
    'pause',
    '',
  ].join('\r\n');

  return new Response(cmd, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="StreamerTracker-Agent-Setup.cmd"',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const db = env.DB;

    // ---- agent-facing routes (bearer auth) ----
    if (path.startsWith('/agent/')) {
      const auth = request.headers.get('authorization') || '';
      if (auth !== `Bearer ${env.AGENT_SECRET}`) {
        return json({ error: 'unauthorized' }, { status: 401 });
      }
      const agentName = agentNameFrom(request);

      // 작업 중인 에이전트의 생존 신호 (설치 스크립트의 접속 키 확인에도 쓰인다).
      if (path === '/agent/ping') {
        const jobId = Number(url.searchParams.get('job')) || null;
        if (url.searchParams.has('platform') || jobId) {
          await touchAgent(db, agentName, url.searchParams.get('platform') || '', jobId);
          if (jobId) {
            // 오래 걸리는 작업이 "멈춘 작업"으로 오인돼 정리되지 않도록 갱신 시각을 늘려준다.
            await db
              .prepare("UPDATE jobs SET updated_at = datetime('now') WHERE id = ? AND status = 'running'")
              .bind(jobId)
              .run();
          }
        }
        return json({ ok: true });
      }

      if (path === '/agent/next-job' && request.method === 'GET') {
        // 이 에이전트가 처리할 수 있는 플랫폼 목록 (예: ?platform=twitch). 안 주면 전부 처리(기존 동작).
        const platforms = (url.searchParams.get('platform') || '')
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);

        await reapStaleJobs(db);

        let job;
        if (platforms.length > 0) {
          const placeholders = platforms.map(() => '?').join(',');
          job = await db
            .prepare(
              `UPDATE jobs SET status = 'running', updated_at = datetime('now')
               WHERE id = (
                 SELECT id FROM jobs
                 WHERE status = 'pending' AND (platform IN (${placeholders}) OR platform IS NULL)
                 ORDER BY id LIMIT 1
               )
               RETURNING *`
            )
            .bind(...platforms)
            .first();
        } else {
          job = await db
            .prepare(
              `UPDATE jobs SET status = 'running', updated_at = datetime('now')
               WHERE id = (SELECT id FROM jobs WHERE status = 'pending' ORDER BY id LIMIT 1)
               RETURNING *`
            )
            .first();
        }
        await touchAgent(db, agentName, platforms.join(','), job ? job.id : null);
        if (!job) return json({ job: null });

        const payload = JSON.parse(job.payload);
        if (job.type === 'collect') {
          const streamer = await db.prepare('SELECT * FROM streamers WHERE id = ?').bind(payload.streamerId).first();
          payload.streamer = streamer;
        } else if (job.type === 'collect_all') {
          let streamers;
          if (payload.platform && payload.region) {
            ({ results: streamers } = await db
              .prepare('SELECT * FROM streamers WHERE platform = ? AND region = ?')
              .bind(payload.platform, payload.region)
              .all());
          } else if (payload.platform) {
            ({ results: streamers } = await db
              .prepare('SELECT * FROM streamers WHERE platform = ?')
              .bind(payload.platform)
              .all());
          } else {
            ({ results: streamers } = await db.prepare('SELECT * FROM streamers').all());
          }
          payload.streamers = streamers;
        } else if (job.type === 'screening_collect_all') {
          const { results: candidates } = await db.prepare('SELECT * FROM screening_candidates').all();
          payload.candidates = candidates;
        }
        return json({ job: { ...job, payload } });
      }

      const completeMatch = path.match(/^\/agent\/jobs\/(\d+)\/complete$/);
      if (completeMatch && request.method === 'POST') {
        const jobId = Number(completeMatch[1]);
        const body = await request.json();
        const job = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first();
        if (!job) return json({ error: 'job not found' }, { status: 404 });

        if (body.status === 'done') {
          if (job.type === 'collect') {
            const payload = JSON.parse(job.payload);
            await upsertRecord(db, payload.streamerId, body.result.yearMonth, body.result);
          } else if (job.type === 'collect_all') {
            for (const r of body.result) {
              if (r.ok) await upsertRecord(db, r.streamerId, r.yearMonth, r);
            }
          } else if (job.type === 'screening_collect_all') {
            for (const r of body.result) {
              if (!r.ok) {
                await db
                  .prepare("UPDATE screening_candidates SET result = 'error', collected_at = datetime('now') WHERE id = ?")
                  .bind(r.candidateId)
                  .run();
                continue;
              }
              const passed = r.broadcastHours >= SCREENING_MIN_BROADCAST_HOURS && r.avgViewers >= SCREENING_MIN_AVG_VIEWERS;
              // 기준을 넘어도 자동으로 스트리머 목록에 넣지 않는다. 결과만 '통과'로 남기고,
              // 실제 추가는 심사 탭의 관리 → "선택 스트리머로 추가"로 사람이 직접 한다.
              await db
                .prepare(
                  "UPDATE screening_candidates SET broadcast_hours = ?, avg_viewers = ?, max_viewers = ?, year_month = ?, result = ?, collected_at = datetime('now') WHERE id = ?"
                )
                .bind(r.broadcastHours, r.avgViewers, r.maxViewers, r.yearMonth, passed ? 'pass' : 'fail', r.candidateId)
                .run();
            }
          }
        }

        await db
          .prepare("UPDATE jobs SET status = ?, result = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(body.status, JSON.stringify(body.result ?? null), jobId)
          .run();
        return json({ ok: true });
      }

      return json({ error: 'not found' }, { status: 404 });
    }

    // ---- human-facing routes (basic auth) ----
    if (!checkBasicAuth(request, env.ADMIN_PASSWORD)) {
      return unauthorized();
    }

    if (path === '/api/streamers' && request.method === 'GET') {
      const platform = url.searchParams.get('platform');
      const region = url.searchParams.get('region');
      let results;
      if (platform && region) {
        ({ results } = await db
          .prepare('SELECT * FROM streamers WHERE platform = ? AND region = ? ORDER BY sort_order ASC, id ASC')
          .bind(platform, region)
          .all());
      } else if (platform) {
        ({ results } = await db
          .prepare('SELECT * FROM streamers WHERE platform = ? ORDER BY sort_order ASC, id ASC')
          .bind(platform)
          .all());
      } else {
        ({ results } = await db.prepare('SELECT * FROM streamers ORDER BY sort_order ASC, id ASC').all());
      }
      return json(results);
    }

    if (path === '/api/streamers/reorder' && request.method === 'PUT') {
      const { ids } = await request.json();
      if (!Array.isArray(ids)) return json({ error: 'ids array required' }, { status: 400 });
      const stmts = ids.map((id, i) =>
        db.prepare('UPDATE streamers SET sort_order = ? WHERE id = ?').bind(i, id)
      );
      await db.batch(stmts);
      return json({ ok: true });
    }

    if (path === '/api/overview' && request.method === 'GET') {
      const yearMonth = url.searchParams.get('yearMonth') || lastMonthYearMonth();
      const platform = url.searchParams.get('platform');
      const region = url.searchParams.get('region');
      const baseSql = `SELECT s.id as streamer_id, s.name, s.status, s.platform, s.region, s.youtube_href, s.memo, s.joined_at,
                  r.year_month, r.broadcast_hours, r.total_hours, r.er_avg_viewers, r.avg_viewers, r.max_viewers, r.follower_gain, r.stream_count,
                  r.yt_video_count, r.yt_avg_views, r.yt_shorts_count, r.yt_shorts_avg_views, r.collected_at
           FROM streamers s
           LEFT JOIN monthly_records r ON r.streamer_id = s.id AND r.year_month = ?`;
      let results;
      if (platform && region) {
        ({ results } = await db
          .prepare(`${baseSql} WHERE s.platform = ? AND s.region = ? ORDER BY s.sort_order ASC, s.id ASC`)
          .bind(yearMonth, platform, region)
          .all());
      } else if (platform) {
        ({ results } = await db
          .prepare(`${baseSql} WHERE s.platform = ? ORDER BY s.sort_order ASC, s.id ASC`)
          .bind(yearMonth, platform)
          .all());
      } else {
        ({ results } = await db.prepare(`${baseSql} ORDER BY s.sort_order ASC, s.id ASC`).bind(yearMonth).all());
      }
      return json({ yearMonth, rows: results });
    }

    if (path === '/api/streamers' && request.method === 'POST') {
      const { name, platform, region, channelId, href, status, memo, youtubeHref } = await request.json();
      if (!name) return json({ error: 'name required' }, { status: 400 });
      if (!isYoutubeLink(youtubeHref)) return json({ error: YOUTUBE_LINK_ERROR }, { status: 400 });
      // platform='youtube'는 치지직/Twitch 채널 없이 유튜브 채널만 등록하는 경우 — 이 경우
      // channel_href 대신 유튜브 링크 자체를 고유 식별자로 쓴다(중복 체크/삭제 등 기존 로직 재사용).
      let finalHref = href;
      let finalYoutubeHref = youtubeHref || null;
      if (platform === 'youtube') {
        if (!youtubeHref) return json({ error: 'youtubeHref required for platform=youtube' }, { status: 400 });
        finalHref = youtubeHref;
        finalYoutubeHref = youtubeHref;
      } else if (!href) {
        return json({ error: 'name, href required' }, { status: 400 });
      }
      // 같은 채널(channel_href)이 이미 등록되어 있으면 중복으로 추가하지 않고 기존 항목을 그대로 반환한다 —
      // 여러 명 한번에 추가/스트리머 심사 승격 등 여러 경로에서 같은 채널이 겹쳐 들어올 수 있다.
      const existing = await db.prepare('SELECT * FROM streamers WHERE channel_href = ?').bind(finalHref).first();
      if (existing) return json({ ...existing, duplicate: true });
      const { max } = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) as max FROM streamers').first();
      const info = await db
        .prepare(
          "INSERT INTO streamers (name, platform, region, channel_id, channel_href, status, memo, youtube_href, sort_order, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, date('now', '+9 hours')) RETURNING *"
        )
        .bind(
          name,
          platform || null,
          region || null,
          channelId || null,
          finalHref,
          status || '크리에이터',
          memo || '',
          finalYoutubeHref,
          max + 1
        )
        .first();
      await logChanges(db, [{ platform: info.platform, region: info.region, action: '추가', summary: info.name }]);
      return json(info);
    }

    const idMatch = path.match(/^\/api\/streamers\/(\d+)$/);
    if (idMatch && request.method === 'PUT') {
      const id = Number(idMatch[1]);
      const existing = await db.prepare('SELECT * FROM streamers WHERE id = ?').bind(id).first();
      if (!existing) return json({ error: 'not found' }, { status: 404 });
      const { name, status, memo, region, youtubeHref, joinedAt, channelLink } = await request.json();
      // 트위치/치지직 채널 링크: 보내지 않으면 그대로 둔다. 같은 채널이면 아무것도 안 바뀐다.
      let channelId = existing.channel_id;
      let channelHref = existing.channel_href;
      if (channelLink !== undefined && channelLink !== null && (existing.platform === 'twitch' || existing.platform === 'naverchzzk')) {
        const parsed = parseChannelLink(existing.platform, channelLink);
        if (!parsed) return json({ error: CHANNEL_LINK_ERROR[existing.platform] }, { status: 400 });
        // 예전에 대문자 섞어 등록한 트위치 아이디도 있어서 대소문자는 무시하고 비교한다.
        if (parsed.href.toLowerCase() !== String(existing.channel_href || '').toLowerCase()) {
          const dup = await db.prepare('SELECT name FROM streamers WHERE LOWER(channel_href) = ? AND id != ?').bind(parsed.href, id).first();
          if (dup) return json({ error: `이미 다른 스트리머(${dup.name})에 등록된 채널입니다.` }, { status: 409 });
          channelId = parsed.channelId;
          channelHref = parsed.href;
        }
      }
      // 추가일: 'YYYY-MM-DD' 또는 빈 값(모름). 보내지 않으면 그대로 둔다.
      if (joinedAt !== undefined && joinedAt !== null && joinedAt !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(joinedAt)) {
        return json({ error: '추가일은 YYYY-MM-DD 형식이어야 합니다.' }, { status: 400 });
      }
      if (name !== undefined && !String(name).trim()) return json({ error: '닉네임을 비워둘 수 없습니다.' }, { status: 400 });
      if (!isYoutubeLink(youtubeHref)) return json({ error: YOUTUBE_LINK_ERROR }, { status: 400 });
      // 유튜브 링크가 바뀌면 캐싱해둔 채널 ID는 더 이상 맞지 않을 수 있어 같이 지운다(다음 집계 때 재해석).
      const youtubeHrefChanged = youtubeHref !== undefined && youtubeHref !== existing.youtube_href;
      const updated = await db
        .prepare(
          'UPDATE streamers SET name = ?, status = ?, memo = ?, region = ?, youtube_href = ?, youtube_channel_id = ?, joined_at = ?, channel_id = ?, channel_href = ? WHERE id = ? RETURNING *'
        )
        .bind(
          name !== undefined ? String(name).trim() : existing.name,
          status ?? existing.status,
          memo ?? existing.memo,
          region ?? existing.region,
          youtubeHref !== undefined ? youtubeHref || null : existing.youtube_href,
          youtubeHrefChanged ? null : existing.youtube_channel_id,
          joinedAt !== undefined ? joinedAt || null : existing.joined_at,
          channelId,
          channelHref,
          id
        )
        .first();
      // 실제로 바뀐 항목만 골라서 기록한다(저장 버튼만 누르고 아무것도 안 바꾼 경우는 기록 안 함).
      const fieldLabels = [
        ['name', '이름'],
        ['status', '상태'],
        ['region', '지역'],
        ['joined_at', '추가일'],
        ['channel_href', '채널 링크'],
        ['youtube_href', '유튜브 링크'],
        ['memo', '메모'],
      ];
      const diffs = fieldLabels
        .filter(([key]) => (existing[key] ?? '') !== (updated[key] ?? ''))
        .map(([key, label]) =>
          key === 'status' || key === 'region' || key === 'name' || key === 'joined_at' || key === 'channel_href'
            ? `${label}: ${existing[key] ?? '-'} → ${updated[key] ?? '-'}`
            : `${label} 변경`
        );
      if (diffs.length) {
        await logChanges(db, [
          { platform: updated.platform, region: updated.region, action: '수정', summary: `${updated.name} (${diffs.join(', ')})` },
        ]);
      }
      return json(updated);
    }

    if (idMatch && request.method === 'DELETE') {
      const id = Number(idMatch[1]);
      const target = await db.prepare('SELECT name, platform, region FROM streamers WHERE id = ?').bind(id).first();
      await db.prepare('DELETE FROM streamers WHERE id = ?').bind(id).run();
      if (target) await logChanges(db, groupedDeleteLogs([target]));
      return json({ ok: true });
    }

    if (path === '/api/streamers/bulk-delete' && request.method === 'POST') {
      const { ids } = await request.json();
      if (!Array.isArray(ids) || ids.length === 0) return json({ error: 'ids array required' }, { status: 400 });
      const numIds = ids.map(Number);
      const { results: targets } = await db
        .prepare(`SELECT name, platform, region FROM streamers WHERE id IN (${numIds.map(() => '?').join(',')}) ORDER BY sort_order ASC, id ASC`)
        .bind(...numIds)
        .all();
      await db.batch(numIds.map((id) => db.prepare('DELETE FROM streamers WHERE id = ?').bind(id)));
      await logChanges(db, groupedDeleteLogs(targets));
      return json({ ok: true });
    }

    // 스트리머 목록 변경 기록(최근 것부터). 트위치는 지역별로 따로 본다.
    if (path === '/api/changes' && request.method === 'GET') {
      const platform = url.searchParams.get('platform');
      const region = url.searchParams.get('region');
      const limit = Math.min(Number(url.searchParams.get('limit')) || 30, 200);
      try {
        const { results } = await db
          .prepare(
            `SELECT at, action, summary FROM change_log
             WHERE platform = ? AND (? IS NULL OR region = ?)
             ORDER BY id DESC LIMIT ?`
          )
          .bind(platform, isRegional(platform) ? region : null, isRegional(platform) ? region : null, limit)
          .all();
        return json({ known: true, changes: results });
      } catch (e) {
        return json({ known: false, changes: [] });
      }
    }

    const recordsMatch = path.match(/^\/api\/streamers\/(\d+)\/records$/);
    if (recordsMatch && request.method === 'GET') {
      const { results } = await db
        .prepare('SELECT * FROM monthly_records WHERE streamer_id = ? ORDER BY year_month DESC')
        .bind(Number(recordsMatch[1]))
        .all();
      return json(results);
    }

    if (path === '/api/search-jobs' && request.method === 'POST') {
      const { name } = await request.json();
      if (!name) return json({ error: 'name required' }, { status: 400 });
      // 채널 검색은 치지직(softc.one) 전용 플로우.
      const job = await db
        .prepare("INSERT INTO jobs (type, platform, payload) VALUES ('search', 'naverchzzk', ?) RETURNING *")
        .bind(JSON.stringify({ name }))
        .first();
      return json({ jobId: job.id });
    }

    const collectMatch = path.match(/^\/api\/streamers\/(\d+)\/collect$/);
    if (collectMatch && request.method === 'POST') {
      const streamerId = Number(collectMatch[1]);
      const streamer = await db.prepare('SELECT platform FROM streamers WHERE id = ?').bind(streamerId).first();
      if (!streamer) return json({ error: 'not found' }, { status: 404 });
      const body = await request.json().catch(() => ({}));
      const job = await db
        .prepare("INSERT INTO jobs (type, platform, payload) VALUES ('collect', ?, ?) RETURNING *")
        .bind(streamer.platform, JSON.stringify({ streamerId, dateParam: body.dateParam || 'lastmonth' }))
        .first();
      return json({ jobId: job.id });
    }

    // 유튜브는 공개 API로 서버(Worker)에서 바로 조회 가능해서, PC 에이전트/브라우저를 거치는
    // job 큐를 안 쓰고 즉시 처리해서 결과를 바로 돌려준다.
    const collectYoutubeMatch = path.match(/^\/api\/streamers\/(\d+)\/collect-youtube$/);
    if (collectYoutubeMatch && request.method === 'POST') {
      const streamerId = Number(collectYoutubeMatch[1]);
      const streamer = await db.prepare('SELECT * FROM streamers WHERE id = ?').bind(streamerId).first();
      if (!streamer) return json({ error: 'not found' }, { status: 404 });
      if (!streamer.youtube_href) return json({ error: '이 스트리머에 유튜브 링크가 등록되어 있지 않습니다.' }, { status: 400 });
      if (!env.YOUTUBE_API_KEY) return json({ error: 'YOUTUBE_API_KEY가 설정되어 있지 않습니다.' }, { status: 500 });

      const body = await request.json().catch(() => ({}));
      // 화면에서 집계할 달을 고를 수 있다(기본: 지난달). 이번 달·미래 달은 받지 않는다.
      const yearMonth = body.yearMonth || lastMonthYearMonth();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth) || yearMonth > lastMonthYearMonth()) {
        return json({ error: '집계할 달이 올바르지 않습니다(지난달까지 고를 수 있습니다).' }, { status: 400 });
      }

      try {
        const stats = await fetchMonthlyAvgViews(env.YOUTUBE_API_KEY, streamer.youtube_href, streamer.youtube_channel_id, yearMonth);
        if (stats.channelId && stats.channelId !== streamer.youtube_channel_id) {
          await db.prepare('UPDATE streamers SET youtube_channel_id = ? WHERE id = ?').bind(stats.channelId, streamerId).run();
        }
        await upsertYoutubeRecord(db, streamerId, yearMonth, stats);
        return json({ yearMonth, videoCount: stats.videoCount, avgViews: stats.avgViews, shortsCount: stats.shortsCount, shortsAvgViews: stats.shortsAvgViews });
      } catch (err) {
        return json({ error: err.message }, { status: 502 });
      }
    }

    if (path === '/api/collect-all' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const platform = body.platform || null;
      const region = isRegional(platform) ? body.region || null : null;
      const job = await db
        .prepare("INSERT INTO jobs (type, platform, payload) VALUES ('collect_all', ?, ?) RETURNING *")
        .bind(platform, JSON.stringify({ platform, region }))
        .first();
      return json({ jobId: job.id });
    }

    // "내 PC에 설치" 버튼: 사이트에 로그인한 사람에게 접속 키가 들어간 설치 파일(.cmd)을 내려준다.
    if (path === '/api/agent-installer' && request.method === 'GET') {
      return agentInstaller(url.origin, env.AGENT_SECRET);
    }

    // 마지막 전체 집계(끝난 것) — 화면 오른쪽 위에 표시. 트위치는 지역별로 따로 본다.
    // 유튜브 전체 집계는 브라우저에서 직접 돌아서 job이 없으므로, 끝날 때 화면이
    // POST /api/last-collect-all 로 'youtube_collect_all' 완료 기록을 남긴다.
    if (path === '/api/last-collect-all' && request.method === 'GET') {
      const platform = url.searchParams.get('platform');
      const region = isRegional(platform) ? url.searchParams.get('region') : null;
      const type = platform === 'youtube' ? 'youtube_collect_all' : 'collect_all';
      const job = await db
        .prepare(
          `SELECT status, result, updated_at FROM jobs
            WHERE type = ? AND status IN ('done', 'error') AND platform = ?
              AND (? IS NULL OR json_extract(payload, '$.region') = ?)
            ORDER BY id DESC LIMIT 1`
        )
        .bind(type, platform, region, region)
        .first();
      if (!job) return json({ last: null });
      let ok = null;
      let fail = null;
      try {
        const r = JSON.parse(job.result);
        if (Array.isArray(r)) {
          ok = r.filter((x) => x.ok).length;
          fail = r.length - ok;
        } else if (r && typeof r.ok === 'number') {
          ({ ok, fail } = r);
        }
      } catch (e) {}
      return json({ last: { at: job.updated_at, status: job.status, ok, fail } });
    }

    if (path === '/api/last-collect-all' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const ok = Number(body.ok) || 0;
      const fail = Number(body.fail) || 0;
      await db
        .prepare("INSERT INTO jobs (type, platform, payload, status, result) VALUES ('youtube_collect_all', 'youtube', ?, 'done', ?)")
        .bind(JSON.stringify({ platform: 'youtube', region: body.region || null, yearMonth: body.yearMonth || null }), JSON.stringify({ ok, fail }))
        .run();
      return json({ ok: true });
    }

    if (path === '/api/agents' && request.method === 'GET') {
      const agents = await onlineAgents(db);
      return json({ known: agents !== null, agents: agents || [] });
    }

    const jobMatch = path.match(/^\/api\/jobs\/(\d+)$/);
    if (jobMatch && request.method === 'GET') {
      const job = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(Number(jobMatch[1])).first();
      if (!job) return json({ error: 'not found' }, { status: 404 });
      const extra = {};
      if (job.status === 'pending') {
        // 화면에서 "켜진 집계 PC가 없다" / "앞에 n개 작업 대기 중"을 보여주기 위한 정보.
        const agents = await onlineAgents(db);
        extra.agentsOnline = agents === null ? null : agents.filter((a) => agentHandles(a, job.platform)).length;
        const { n } = await db
          .prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('pending', 'running') AND id < ?")
          .bind(job.id)
          .first();
        extra.queueAhead = n;
      }
      return json({ ...job, ...extra, result: job.result ? JSON.parse(job.result) : null });
    }

    // 아직 아무 PC도 가져가지 않은 작업만 취소할 수 있다 — 켜진 PC가 없을 때 작업이 쌓여 있다가
    // 며칠 뒤 누군가 PC를 켰을 때 뒤늦게 실행되는 것을 막는다.
    const cancelMatch = path.match(/^\/api\/jobs\/(\d+)\/cancel$/);
    if (cancelMatch && request.method === 'POST') {
      const res = await db
        .prepare(
          "UPDATE jobs SET status = 'error', result = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending'"
        )
        .bind(JSON.stringify({ error: '취소됨' }), Number(cancelMatch[1]))
        .run();
      return json({ ok: true, cancelled: res.meta.changes > 0 });
    }

    // ---- 치지직 스트리머 심사 명단 ----
    if (path === '/api/screening' && request.method === 'GET') {
      const { results } = await db.prepare('SELECT * FROM screening_candidates ORDER BY sort_order ASC, id ASC').all();
      return json(results);
    }

    if (path === '/api/screening' && request.method === 'POST') {
      const { candidates } = await request.json();
      if (!Array.isArray(candidates) || candidates.length === 0) {
        return json({ error: 'candidates array required' }, { status: 400 });
      }
      // 이미 심사 명단에 있거나 이미 정식 스트리머로 등록된 채널은 중복 추가하지 않는다.
      const hrefs = candidates.map((c) => c.href);
      const placeholders = hrefs.map(() => '?').join(',');
      const [{ results: dupScreening }, { results: dupStreamers }] = await Promise.all([
        db.prepare(`SELECT channel_href FROM screening_candidates WHERE channel_href IN (${placeholders})`).bind(...hrefs).all(),
        db.prepare(`SELECT channel_href FROM streamers WHERE channel_href IN (${placeholders})`).bind(...hrefs).all(),
      ]);
      const existingHrefs = new Set([...dupScreening, ...dupStreamers].map((r) => r.channel_href));
      const toInsert = candidates.filter((c) => !existingHrefs.has(c.href));
      const skipped = candidates.length - toInsert.length;

      if (toInsert.length === 0) return json({ ok: true, count: 0, skipped });

      const { max } = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) as max FROM screening_candidates').first();
      const stmts = toInsert.map((c, i) =>
        db
          .prepare(
            'INSERT INTO screening_candidates (name, platform, channel_id, channel_href, sort_order) VALUES (?, ?, ?, ?, ?)'
          )
          .bind(c.name, c.platform || 'naverchzzk', c.channelId || null, c.href, max + 1 + i)
      );
      await db.batch(stmts);
      return json({ ok: true, count: toInsert.length, skipped });
    }

    // 심사 대상 추가 칸에 닉네임 대신 치지직/유튜브 링크를 넣은 경우, 링크에서 바로 채널을 찾는다.
    if (path === '/api/screening/resolve-link' && request.method === 'POST') {
      const { link } = await request.json();
      const text = String(link || '').trim();
      const chzzk = text.match(/chzzk\.naver\.com\/(?:live\/)?([0-9a-f]{32})/i);
      if (chzzk) {
        const channelId = chzzk[1].toLowerCase();
        let name = '';
        try {
          const res = await fetch(`https://api.chzzk.naver.com/service/v1/channels/${channelId}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
          });
          const data = await res.json();
          // 없는 채널도 200으로 "(알 수 없음)"을 돌려주므로 channelId가 실제로 있는지 같이 본다.
          if (data?.content?.channelId) name = data.content.channelName || '';
        } catch (e) {}
        if (!name) return json({ error: '치지직 채널을 찾을 수 없습니다. 링크를 확인해주세요.' }, { status: 400 });
        return json({ name, platform: 'naverchzzk', channelId, href: `/channel/naverchzzk/${channelId}` });
      }
      // 심사는 치지직 ER 방송 기준이라 치지직 링크만 받는다.
      return json({ error: '치지직 링크만 넣을 수 있습니다(chzzk.naver.com/채널ID).' }, { status: 400 });
    }

    // 심사 통과자 등을 사람이 골라 정식 스트리머(치지직, 크리에이터)로 옮긴다.
    if (path === '/api/screening/promote' && request.method === 'POST') {
      const { ids } = await request.json();
      if (!Array.isArray(ids) || ids.length === 0) return json({ error: 'ids array required' }, { status: 400 });
      let added = 0;
      const skipped = [];
      const logs = [];
      for (const id of ids) {
        const cand = await db.prepare('SELECT * FROM screening_candidates WHERE id = ?').bind(Number(id)).first();
        if (!cand) continue;
        const already = await db.prepare('SELECT id FROM streamers WHERE channel_href = ?').bind(cand.channel_href).first();
        if (already) {
          skipped.push(cand.name);
        } else {
          const { max } = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) as max FROM streamers').first();
          await db
            .prepare(
              "INSERT INTO streamers (name, platform, region, channel_id, channel_href, status, memo, sort_order, joined_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, date('now', '+9 hours'))"
            )
            .bind(cand.name, cand.platform || 'naverchzzk', cand.channel_id, cand.channel_href, '크리에이터', '', max + 1)
            .run();
          logs.push({ platform: cand.platform || 'naverchzzk', action: '심사 후 추가', summary: `${cand.name} (크리에이터로 추가)` });
          added++;
        }
        await db.prepare('DELETE FROM screening_candidates WHERE id = ?').bind(cand.id).run();
      }
      if (logs.length) await logChanges(db, logs);
      return json({ ok: true, added, skipped });
    }

    if (path === '/api/screening/bulk-delete' && request.method === 'POST') {
      const { ids } = await request.json();
      if (!Array.isArray(ids) || ids.length === 0) return json({ error: 'ids array required' }, { status: 400 });
      await db.batch(ids.map((id) => db.prepare('DELETE FROM screening_candidates WHERE id = ?').bind(Number(id))));
      return json({ ok: true });
    }

    const screeningIdMatch = path.match(/^\/api\/screening\/(\d+)$/);
    if (screeningIdMatch && request.method === 'DELETE') {
      await db.prepare('DELETE FROM screening_candidates WHERE id = ?').bind(Number(screeningIdMatch[1])).run();
      return json({ ok: true });
    }

    if (path === '/api/screening/collect-all' && request.method === 'POST') {
      const job = await db
        .prepare("INSERT INTO jobs (type, platform, payload) VALUES ('screening_collect_all', 'naverchzzk', '{}') RETURNING *")
        .first();
      return json({ jobId: job.id });
    }

    return env.ASSETS.fetch(request);
  },
};
