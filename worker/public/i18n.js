// 한국어/English 화면 전환.
// 화면 코드는 한국어 그대로 두고, English를 고르면 화면에 그려지는 글자(텍스트·placeholder·title·팝업)를
// 아래 사전으로 바꿔 보여준다. 나중에 그려지는 부분은 MutationObserver가 따라가며 바꾼다.
// 새 문구를 추가했는데 영어 화면에서 한국어로 남으면 PHRASES(고정 문구)나 TEMPLATES(숫자·이름이 섞인 문구)에 넣으면 된다.
(function () {
  const LANG_KEY = 'lang';
  const lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ko';
  window.LANG = lang;
  const HANGUL = /[가-힣]/;

  // 1) 숫자·이름이 섞인 문구. 위에서부터 순서대로 적용한다.
  const TEMPLATES = [
    [/별도 검토 \(가입 후 (\d+)개월 중 (\d+)번 충족(?:, 미집계 (\d+))?\)/g, (m, a, b, c) => `Review separately (met ${b} of ${a} months since joining${c ? `, ${c} not collected` : ''})`],
    [/기존 (\d+)명: /g, 'Existing $1: '],
    [/^탈퇴 (\d+)$/g, 'Remove $1'],
    [/^강등 (\d+)$/g, 'Demote $1'],
    [/^결과 대기 (\d+)$/g, 'Waiting $1'],
    [/^유지 (\d+)$/g, 'Keep $1'],
    [/ \/ 신규 (\d+)명/g, ' / New $1'],
    [/(\d+)\/(\d+) \(미집계 (\d+)\)/g, '$1/$2 ($3 not collected)'],
    [/ER ([\d.-]+)시간 · ER 평균 ([\d.-]+)명/g, 'ER $1 h · ER avg $2'],
    [/롱폼 ([\d-]+)개 · 상위 4개 평균 ([\d,-]+)회 · 쇼츠 ([\d-]+)개/g, '$1 long-form · top-4 avg $2 · $3 Shorts'],
    [/롱폼 ([\d-]+)개 · 상위 4개 평균 ([\d,-]+)회/g, '$1 long-form · top-4 avg $2'],
    [/유튜브 \[([^\]]+)\] (\d{4}-\d{2}) 집계 실행/g, 'Run YouTube [$1] $2 collect'],
    [/Twitch \[([^\]]+)\] 집계 실행/g, 'Run Twitch [$1] collect'],
    [/유튜브 (\d{4}-\d{2}) 집계/g, 'Collect YouTube $1'],
    [/ 완료: 성공 (\d+)건 \/ 실패 (\d+)건/g, ' done: $1 OK / $2 failed'],
    [/집계 PC (\d+)대 연결됨/g, 'Collector PCs online: $1'],
    [/ \(작업 중 (\d+)\)/g, ' (busy: $1)'],
    [/ — 작업 #(\d+) 처리 중/g, ' — processing job #$1'],
    [/앞에 처리 중인 작업이 (\d+)개 있어 순서를 기다리는 중입니다…/g, 'Waiting in queue: $1 job(s) ahead…'],
    [/추가일이 최근 3개월 평가 기간\(([\d-]+)~\) 안에 있습니다\. 추가일 이후 달만 평가하세요\./g,
      'Added within the 3-month review window ($1~). Only evaluate months after the added date.'],
    [/ \(성공 (\d+)/g, ' ($1 OK'],
    [/실패 (\d+)(?![\d건])/g, '$1 failed'],
    [/선택 삭제 \((\d+)명\)/g, 'Delete selected ($1)'],
    [/검색 결과 (\d+)명 전체 선택/g, 'Select all $1 results'],
    [/전체 (\d+)명 선택/g, 'Select all $1'],
    [/선택한 (\d+)명을 삭제하시겠습니까\?/g, 'Delete $1 selected streamer(s)?'],
    [/ 외 (\d+)명/g, ' and $1 more'],
    [/(\d+)명 삭제되었습니다\./g, '$1 deleted.'],
    [/(\d+)명: /g, '$1: '],
    [/유튜브 집계 완료: (\S+) 영상 (\d+)개 \/ /g, 'YouTube collected: $1, $2 videos / '],
    [/유튜브 집계 완료: (\S+) 롱폼 (\d+)개 \/ /g, 'YouTube collected: $1, $2 long-form / '],
    [/ · 쇼츠 (\d+)개 \/ /g, ' · $1 Shorts / '],
    [/전체 평균 조회수 ([\d,]+)회/g, 'avg views $1'],
    [/상위 4개 평균 조회수 ([\d,]+)회/g, 'top-4 avg views $1'],
    [/ \(ER 방송 (\d+)회\)/g, ' ($1 ER streams)'],
    [/ER 방송 ([\d.]+)시간/g, 'ER $1 h'],
    [/ER 평균 ([\d.]+)명/g, 'ER avg $1'],
    [/\(총 ([\d.]+)시간\)/g, '(total $1 h)'],
    [/평균 ([\d.]+)명/g, 'avg $1'],
    [/최대 ([\d.]+)명/g, 'peak $1'],
    [/집계 완료: 통과 (\d+)건 \/ 기준 미달 (\d+)건/g, 'Collected: $1 passed / $2 below criteria'],
    [/집계 완료: /g, 'Collected: '],
    [/집계 중\.\.\. \((\d+)\/(\d+)\)/g, 'Collecting... ($1/$2)'],
    [/PC에서 검색 중\.\.\. \((\d+)\/(\d+)\)/g, 'Searching on PC... ($1/$2)'],
    [/검색 완료: 총 (\d+)건/g, 'Search done: $1 total'],
    [/일괄 추가 완료: 성공 (\d+)건/g, 'Bulk add done: $1 OK'],
    [/ \/ 중복 제외 (\d+)건/g, ' / $1 duplicates skipped'],
    [/ \/ 실패 (\d+)건/g, ' / $1 failed'],
    [/\(실패: /g, '(failed: '],
    [/스트리머가 (\S+) 탭에 추가되었습니다\. "지난달 집계 실행"으로 핸들이 맞는지 확인해보세요\./g,
      'Streamer added to the $1 tab. Check the handle with "Collect last month".'],
    [/스트리머가 (\S+) 탭에 추가되었습니다\. "유튜브 지난달 집계"로 링크가 맞는지 확인해보세요\./g,
      'Streamer added to the $1 tab. Check the link with "Collect YouTube last month".'],
    [/(\d{4}-\d{2}) 전체 현황/g, '$1 overview'],
    [/(\d+)명 \/ 전체 (\d+)명/g, '$1 / $2 total'],
    [/전체 (\d+)명/g, '$1 total'],
    [/저장되었습니다\. (\S+) 지역으로 옮겼습니다\./g, 'Saved. Moved to region $1.'],
    [/선택한 (\d+)건을 심사 명단에서 삭제하시겠습니까\?/g, 'Remove $1 selected from the screening list?'],
    [/(\d+)건 삭제되었습니다\./g, '$1 deleted.'],
    [/※ 이 중 (\d+)명은 '통과'가 아닙니다: /g, '※ $1 of them did not pass: '],
    [/선택한 (\d+)명을 치지직 스트리머 목록에 크리에이터로 추가하고 심사 명단에서 뺄까요\?/g,
      'Add $1 selected to the CHZZK streamer list as Creator and remove them from the screening list?'],
    [/ \(이미 등록돼 있어 명단에서만 뺀 (\d+)명: /g, ' (already registered, only removed from the list — $1: '],
    [/(\d+)명을 스트리머 목록에 추가했습니다\./g, 'Added $1 to the streamer list.'],
    [/ \(이미 등록\/심사 중이라 제외된 (\d+)건 포함\)/g, ' (including $1 skipped as already registered/in screening)'],
    [/(\d+)건 심사 명단에 추가되었습니다\./g, '$1 added to the screening list.'],
    // 변경 기록: "시각 · 수정 이름 (상태: A → B)"
    [/· 심사 후 추가 /g, '· Added from screening '],
    [/· 추가 /g, '· Added '],
    [/· 수정 /g, '· Edited '],
    [/이미 다른 스트리머\((.+?)\)에 등록된 채널입니다\./g, 'This channel is already registered to another streamer ($1).'],
    [/· 삭제 /g, '· Deleted '],
    [/(^|\s)(추가|수정|삭제|심사 후 추가) · /g, (m, a, b) => a + { 추가: 'Added', 수정: 'Edited', 삭제: 'Deleted', '심사 후 추가': 'Added from screening' }[b] + ' · '],
  ];

  // 2) 고정 문구. 긴 것부터 바꾼다. 4글자 미만은 글 전체가 그 낱말일 때만 바꾼다(닉네임 보호).
  const PHRASES = {
    // 머리말·탭
    '스트리머 활동 관리': 'Streamer Activity Tracker',
    '사용 안내': 'User guide',
    '집계 PC 상태': 'Collector PC status',
    '집계 PC 확인 중…': 'Checking collector PC…',
    '이 PC에서도 치지직/트위치 집계를 처리하도록 에이전트를 설치합니다 (Windows)': 'Install the agent so this PC also handles CHZZK/Twitch collection (Windows)',
    '내 PC에 에이전트 설치': 'Install agent on my PC',
    '유튜브 집계할 달': 'Month to collect for YouTube',
    '치지직 전체 집계 실행': 'Run CHZZK collect (all)',
    '스트리머 관리': 'Manage streamers',
    '지난달 전체 현황': 'Last month overview',
    '정리 대상': 'Cleanup list',
    '2027년 1월 정리 대상 (2026년 10~12월 활동)': 'January 2027 cleanup (activity Oct–Dec 2026)',
    '3개월 중 기준을 충족한 달이 1번 이하면 크리에이터는 탈퇴, 파트너는 강등(크리에이터 기준도 1번 이하면 탈퇴)입니다. 판정만 보여 주며, 강등·삭제는 직접 처리해야 합니다.': 'If criteria were met in 1 or fewer of the 3 months: creators are removed; partners are demoted (removed if they also met creator criteria 1 or fewer times). This only shows verdicts; demote/remove by hand.',
    '✅ 기준 충족 · 🟡 (파트너) 크리에이터 기준만 충족 · ❌ 미충족 · ⏳ 미집계(값 없음). 칸에 마우스를 올리면 수치가 보입니다.': '✅ met · 🟡 (partner) met creator criteria only · ❌ not met · ⏳ not collected (no data). Hover a cell to see the numbers.',
    '기존 멤버': 'Existing members',
    '신규 가입자 (2026년 10월 이후 추가, 가입한 달부터 판단)': 'New members (added Oct 2026 or later, judged from their join month)',
    '10월': 'Oct',
    '11월': 'Nov',
    '12월': 'Dec',
    '충족': 'Met',
    '판정': 'Verdict',
    '유지': 'Keep',
    '탈퇴': 'Remove',
    '강등 (→ 크리에이터)': 'Demote (→ creator)',
    '강등 확정 · 탈퇴 여부는 미집계 달 결과 대기': 'Demote confirmed · removal depends on uncollected months',
    '미집계 달 결과 대기': 'Waiting on uncollected months',
    '판정 대상 아님': 'Not subject to review',
    '가입 전': 'Before joining',
    '집계 안 됨': 'Not collected',
    '대상이 없습니다.': 'No one here.',
    '불러오는 중...': 'Loading...',
    '스트리머 심사': 'Streamer screening',
    '집계 PC 상태 알 수 없음': 'Collector PC status unknown',
    '켜진 집계 PC 없음': 'No collector PC online',
    ' — 작업 중': ' — busy',
    '연결된 집계 PC 없음': 'No collector PC connected',
    ' — 대기 중': ' — idle',
    '마지막 전체 집계: 기록 없음': 'Last full collect: none',
    '마지막 전체 집계: ': 'Last full collect: ',
    '마지막 수정: 아직 기록 없음 (추가·수정·삭제하면 여기에 시각이 표시됩니다)': 'Last change: none yet (adding, editing or deleting shows the time here)',
    '마지막 수정: ': 'Last change: ',
    '기록 닫기': 'Hide log',
    '기록 보기': 'Show log',

    // 스트리머 추가
    '스트리머 추가': 'Add streamer',
    '1명씩 추가': 'Add one',
    '여러 명 한번에': 'Add many',
    '스트리머 이름 검색': 'Search streamer name',
    '메모 (선택)': 'Memo (optional)',
    '이 채널로 추가': 'Add this channel',
    '스트리머 이름을 한 줄에 하나씩 입력하세요.': 'Enter one streamer name per line.',
    '일괄 검색': 'Bulk search',
    '선택한 항목 모두 추가': 'Add all selected',
    '이름마다 검색 결과가 여러 개 나올 수 있어, 추가하기 전에 각 항목의 채널이 맞는지 확인해주세요.': 'A name can return several results — check that each channel is correct before adding.',
    '이름 (표시용)': 'Name (display)',
    '트위치 핸들 (twitch.tv/핸들)': 'Twitch handle (twitch.tv/handle)',
    '한 줄에 "이름,핸들" 형식으로 입력하세요.\n예) 홍길동,honggildong': 'One per line as "name,handle".\ne.g. John,johndoe',
    '쉼표(,)로 이름과 핸들을 구분해 한 줄에 한 명씩 입력하세요. 아래 지역/상태/메모가 전체에 동일하게 적용됩니다.': 'Separate name and handle with a comma, one streamer per line. The region/status/memo below apply to all.',
    '유튜브 채널 링크 (또는 @핸들, 영상 링크)': 'YouTube channel link (or @handle, video link)',
    '한 줄에 "이름,유튜브 링크" 형식으로 입력하세요.\n예) 홍길동,https://www.youtube.com/@honggildong': 'One per line as "name,YouTube link".\ne.g. John,https://www.youtube.com/@johndoe',
    '쉼표(,)로 이름과 링크를 구분해 한 줄에 한 명씩 입력하세요. 아래 지역/상태/메모가 전체에 동일하게 적용됩니다.': 'Separate name and link with a comma, one streamer per line. The region/status/memo below apply to all.',
    '치지직/Twitch 등록 없이 유튜브 채널만 등록합니다. 치지직/Twitch 집계에는 포함되지 않고, "유튜브 전체 집계 실행"에서만 집계됩니다.': 'Registers only a YouTube channel, without CHZZK/Twitch. It is collected only by the YouTube collect button, not by CHZZK/Twitch collection.',
    '스트리머 목록': 'Streamers',
    '목록에서 이름 검색': 'Search list by name',
    '선택 삭제': 'Delete selected',
    '보이는 항목 전체 선택': 'Select all visible',
    '왼쪽에서 스트리머를 선택하세요.': 'Select a streamer on the left.',
    '등록된 스트리머가 없습니다.': 'No streamers yet.',
    '검색 결과가 없습니다.': 'No results.',
    '일괄 추가': 'Bulk add',
    '추가 중...': 'Adding...',
    '대기 중...': 'Waiting...',
    '추가할 항목이 없습니다.': 'Nothing to add.',
    '이름을 한 줄에 하나씩 입력해주세요.': 'Enter one name per line.',
    '"이름,핸들" 형식으로 한 줄에 하나씩 입력해주세요.': 'Enter one per line as "name,handle".',
    '"이름,유튜브 링크" 형식으로 한 줄에 하나씩 입력해주세요.': 'Enter one per line as "name,YouTube link".',
    '이름과 트위치 핸들을 입력해주세요.': 'Enter a name and Twitch handle.',
    '이름과 유튜브 링크를 입력해주세요.': 'Enter a name and YouTube link.',
    '이미 등록된 채널입니다. (중복 추가되지 않았습니다)': 'This channel is already registered (not added again).',
    '스트리머가 추가되었습니다. "지난달 집계 실행"으로 핸들이 맞는지 확인해보세요.': 'Streamer added. Check the handle with "Collect last month".',
    '스트리머가 추가되었습니다. "유튜브 지난달 집계"로 링크가 맞는지 확인해보세요.': 'Streamer added. Check the link with "Collect YouTube last month".',
    '스트리머가 추가되었습니다.': 'Streamer added.',
    'PC에서 검색 중... (최대 1분)': 'Searching on PC... (up to 1 min)',
    '검색 실패: ': 'Search failed: ',

    // 상세·편집
    '아래 지표는 Eternal Return 카테고리 방송만 집계한 값입니다.': 'These figures count only Eternal Return category broadcasts.',
    'ER 방송 시간 = 이터널 리턴 카테고리 방송시간(분류 기준), ER 평균 시청자 = 그 시간 동안의 평균 시청자(심사 기준과 같음). 총 방송 시간·평균·최대 시청자는 모든 카테고리를 합친 채널 전체 기준입니다.':
      'ER hours = hours streamed in the Eternal Return category (used for tiers); ER avg viewers = average viewers during those hours (same as the screening criterion). Total hours, avg and peak viewers cover the whole channel across all categories.',
    '아직 수집된 기록이 없습니다.': 'No records collected yet.',
    '지난달 집계 실행': 'Collect last month',
    '유튜브 지난달 집계': 'Collect YouTube last month',
    '추가일 (계약 시작일)': 'Added (contract start)',
    '계약 상태': 'Contract status',
    '유튜브 링크 (선택 — 채널 링크, @핸들, 영상 링크 모두 가능)': 'YouTube link (optional — channel link, @handle or video link)',
    '유튜브 링크': 'YouTube link',
    '스트리머 삭제': 'Delete streamer',
    '삭제할 스트리머를 선택해주세요.': 'Select streamers to delete.',
    '삭제 실패: ': 'Delete failed: ',
    '순서 저장 실패: ': 'Failed to save order: ',
    '닉네임을 입력해주세요.': 'Enter a nickname.',
    '저장되었습니다.': 'Saved.',
    '정말 삭제하시겠습니까?': 'Delete this streamer?',
    '저장하지 않은 변경 사항이 있습니다. 닫을까요?': 'You have unsaved changes. Close anyway?',
    '저장하지 않은 변경 사항이 있습니다.': 'You have unsaved changes.',
    '저장 실패: ': 'Save failed: ',
    '불러오는 중...': 'Loading...',
    '불러오기 실패: ': 'Load failed: ',
    '새로고침 실패: ': 'Refresh failed: ',
    '클릭하면 월별 기록을 봅니다': 'Click to see monthly records',
    '집계 안 됨': 'Not collected',
    '추가일: ': 'Added: ',
    '3개월 미만': '< 3 months',
    ' (지난달)': ' (last month)',
    '(크리에이터로 추가)': '(added as Creator)',
    '메모 변경': 'memo changed',
    '유튜브 링크 변경': 'YouTube link changed',
    '채널 링크: ': 'channel link: ',
    '이름: ': 'name: ',
    '상태: ': 'status: ',
    '지역: ': 'region: ',

    // 집계
    '집계 요청 중...': 'Requesting...',
    'PC에서 처리 중... (최대 1분)': 'Processing on PC... (up to 1 min)',
    'PC에서 처리 중... (인원 수에 따라 최대 60분 소요)': 'Processing on PC... (up to 60 min depending on count)',
    '집계 중...': 'Collecting...',
    '유튜브 집계 실패: ': 'YouTube collect failed: ',
    '조회수 정보 없음': 'no view data',
    '집계 실패: ': 'Collect failed: ',
    '추가 실패: ': 'Add failed: ',
    ' 실패: ': ' failed: ',
    '지금 켜져 있는 집계 PC가 없어 요청을 취소했습니다. 상단의 "집계 PC" 안내를 참고해 본인 PC에 에이전트를 설치하거나, 설치된 PC를 켠 뒤 다시 시도해주세요.':
      'No collector PC is online, so the request was cancelled. Install the agent on your PC (see "Collector PC" at the top) or turn on a PC that has it, then try again.',
    '켜진 집계 PC가 없어 집계를 실행할 수 없습니다. 집계 PC를 켠 뒤 다시 시도해주세요.': 'No collector PC is online, so collection can\'t run. Turn on a collector PC and try again.',
    '지금 연결된 집계 PC가 없습니다. 이 상태에서는 치지직/트위치 집계·검색이 실행되지 않습니다 (유튜브 집계는 PC 없이 동작).':
      'No collector PC is connected. CHZZK/Twitch collection and search won\'t run until one is (YouTube works without a PC).',
    ' — 치지직/트위치 데이터는 에이전트가 설치돼 켜져 있는 PC 중 한 대가 가져옵니다.': ' — CHZZK/Twitch data is fetched by one of the PCs that has the agent installed and running.',
    '자세한 설치 안내': 'Detailed install guide',
    '설치 파일을 내려받았습니다. 아래 안내대로 실행해주세요.': 'Installer downloaded. Run it as described below.',
    '작업 처리 중 오류가 발생했습니다.': 'An error occurred while processing the job.',
    '시간 초과: 집계 PC가 작업을 가져가지 않아 요청을 취소했습니다. 잠시 후 다시 시도해주세요.': 'Timed out: no collector PC picked up the job, so the request was cancelled. Try again shortly.',
    '집계 PC가 작업 중이지만 예상보다 오래 걸리고 있습니다. 잠시 후 새로고침해 결과를 확인해주세요.': 'The collector PC is working but it is taking longer than expected. Refresh in a while to see the result.',

    // 전체 현황
    '헤더를 클릭하면 정렬됩니다': 'Click a header to sort',
    'CSV로 내보내기': 'Export CSV',
    '크리에이터 추가일(계약 시작일). 최근 3개월 평가 기간 안에 추가됐으면 3개월 미만으로 표시': 'Date the creator was added (contract start). Marked "< 3 months" if added within the last-3-month review window',
    '이터널 리턴 카테고리 방송시간 (분류 기준)': 'Hours streamed in the Eternal Return category (used for tiers)',
    '모든 카테고리를 합친 채널 전체 방송시간 (치지직)': 'Total hours across all categories (CHZZK)',
    '이터널 리턴 카테고리 방송 중 평균 시청자 (계약 기준)': 'Average viewers during Eternal Return streams (contract criterion)',
    'ER 방송 시간': 'ER hours',
    '총 방송 시간': 'Total hours',
    'ER 평균 시청자': 'ER avg viewers',
    '총 평균 시청자': 'Total avg viewers',
    'ER 최대 시청자': 'ER peak viewers',
    '평균 시청자': 'Avg viewers',
    '최대 시청자': 'Peak viewers',
    '팔로워 증감': 'Follower change',
    'ER 방송 횟수': 'ER streams',
    '유튜브 영상 수': 'YouTube videos',
    '유튜브 평균 조회수(상위 4개)': 'YouTube avg views (top 4)',
    '유튜브 롱폼 수': 'YouTube long-form videos',
    '롱폼 평균 조회수(상위 4개)': 'Long-form avg views (top 4)',
    '쇼츠 수': 'Shorts',
    '쇼츠 평균 조회수(전체)': 'Shorts avg views (all)',
    '해당 월에 올린 쇼츠 전체의 평균 조회수': 'Average views across all Shorts uploaded that month',
    '해당 월에 올린 일반(롱폼) 영상 수 — 쇼츠·라이브 다시보기 제외': 'Long-form videos uploaded that month (excludes Shorts and live replays)',
    '해당 월에 올린 쇼츠 수': 'Shorts uploaded that month',
    '수집 시각': 'Collected at',
    '집계 시각': 'Collected at',
    '닫기 ✕': 'Close ✕',
    '월별 기록': 'Monthly records',
    '계약 기준 (월간)': 'Contract criteria (monthly)',
    '· ER 방송 30시간 이상, ER 방송 평균 시청자 30명 이상': '· 30+ ER hours, 30+ ER avg viewers',
    '· ER 방송 30시간 이상, ER 방송 평균 시청자 100명 이상': '· 30+ ER hours, 100+ ER avg viewers',
    '· ER 영상 4개 이상 업로드, 상위 4개 영상 평균 조회수 1,000회 이상': '· 4+ ER videos uploaded, top-4 avg views 1,000+',
    '· ER 영상 4개 이상 업로드, 상위 4개 영상 평균 조회수 5,000회 이상': '· 4+ ER videos uploaded, top-4 avg views 5,000+',
    '롱폼은 최소 2개, 4개에 모자란 롱폼 1개당 쇼츠 3개로 대체 가능': 'At least 2 long-form; each long-form short of 4 can be replaced by 3 Shorts',

    // 심사
    '심사 대상 추가': 'Add candidates',
    '스트리머 이름 또는 치지직 링크를 한 줄에 하나씩 입력하세요.': 'Enter one streamer name or CHZZK link per line.',
    '심사 명단에 추가': 'Add to screening list',
    '심사 명단': 'Screening list',
    '지난달 활동 집계': 'Collect last month',
    '선택 스트리머로 추가': 'Add selected as streamers',
    '심사 대상이 없습니다. 왼쪽에서 이름을 입력해 추가해주세요.': 'No candidates. Add names on the left.',
    '기준 미달': 'Below criteria',
    '집계 실패': 'Collect failed',
    '삭제할 항목을 선택해주세요.': 'Select items to delete.',
    '스트리머로 추가할 사람을 선택해주세요.': 'Select people to add as streamers.',
    '심사 명단이 비어 있습니다.': 'The screening list is empty.',
    ' — 통과자는 관리 → "선택 스트리머로 추가"로 옮겨주세요.': ' — move passed ones via Manage → "Add selected as streamers".',
    '이름이나 치지직 링크를 한 줄에 하나씩 입력해주세요.': 'Enter one name or CHZZK link per line.',
    ' (치지직 링크)': ' (CHZZK link)',

    // 서버 오류
    '집계 PC가 작업 도중 응답이 끊겨 중단되었습니다. 다시 실행해주세요.': 'The collector PC stopped responding mid-job. Please run it again.',
    '추가일은 YYYY-MM-DD 형식이어야 합니다.': 'Added date must be YYYY-MM-DD.',
    '닉네임을 비워둘 수 없습니다.': 'Nickname can\'t be empty.',
    '이 스트리머에 유튜브 링크가 등록되어 있지 않습니다.': 'This streamer has no YouTube link.',
    'YOUTUBE_API_KEY가 설정되어 있지 않습니다.': 'YOUTUBE_API_KEY is not set.',
    '집계할 달이 올바르지 않습니다(지난달까지 고를 수 있습니다).': 'Invalid month (you can pick up to last month).',
    '치지직 채널을 찾을 수 없습니다. 링크를 확인해주세요.': 'CHZZK channel not found. Check the link.',
    '치지직 링크만 넣을 수 있습니다(chzzk.naver.com/채널ID).': 'Only CHZZK links are allowed (chzzk.naver.com/channelID).',
    '유튜브 링크 칸에는 youtube.com 또는 youtu.be 주소만 넣을 수 있습니다.': 'The YouTube link must be a youtube.com or youtu.be address.',
    '트위치 링크는 https://www.twitch.tv/아이디 형식(또는 아이디만)으로 넣어주세요.': 'Enter the Twitch link as https://www.twitch.tv/username (or just the username).',
    '치지직 링크는 https://chzzk.naver.com/채널ID(32자리) 형식으로 넣어주세요.': 'Enter the CHZZK link as https://chzzk.naver.com/channelID (32 characters).',
    '채널 링크를 비워둘 수 없습니다.': 'The channel link can\'t be empty.',
    '트위치 링크 (아이디만 넣어도 됨)': 'Twitch link (username alone is fine)',
    '치지직 링크': 'CHZZK link',
    'https://www.twitch.tv/아이디': 'https://www.twitch.tv/username',
    'https://chzzk.naver.com/채널ID': 'https://chzzk.naver.com/channelID',
    '기존 에이전트': 'Existing agent',
    '취소됨': 'Cancelled',

    // CSV 머리글·파일 이름
    'ER방송시간': 'ER hours',
    'ER평균시청자': 'ER avg viewers',
    '총방송시간': 'Total hours',
    '총평균시청자': 'Total avg viewers',
    '평균시청자': 'Avg viewers',
    '최대시청자': 'Peak viewers',
    'ER방송횟수': 'ER streams',
    '유튜브영상수': 'YouTube videos',
    '유튜브평균조회수(상위4개)': 'YouTube avg views (top 4)',
    '유튜브롱폼수': 'YouTube long-form videos',
    '롱폼평균조회수(상위4개)': 'Long-form avg views (top 4)',
    '쇼츠수': 'Shorts',
    '쇼츠평균조회수(전체)': 'Shorts avg views (all)',
    '수집시각': 'Collected at',
    '팔로워증감': 'Follower change',
    '_월별기록': '_monthly_records',
    '스트리머_전체현황': 'streamer_overview',

    // 짧은 낱말(글 전체가 이 낱말일 때만)
    '치지직': 'CHZZK',
    '유튜브': 'YouTube',
    '트위치': 'Twitch',
    '크리에이터': 'Creator',
    '파트너': 'Partner',
    '검색': 'Search',
    '추가': 'Add',
    '수정': 'Edited',
    '삭제': 'Deleted',
    '관리': 'Manage',
    '완료': 'Done',
    '저장': 'Save',
    '이름': 'Name',
    '상태': 'Status',
    '추가일': 'Added',
    '지역': 'Region',
    '메모': 'Memo',
    '닉네임': 'Nickname',
    '닫기': 'Close',
    '결과': 'Result',
    '월': 'Month',
    '통과': 'Passed',
    '대기중': 'Pending',
    '실패': 'failed',
    '미입력': 'not set',
    '심사 후 추가': 'Added from screening',
  };
  // 짧아도 글 중간에서 바꿔도 되는 낱말(닉네임과 겹칠 일이 거의 없는 것)
  const ALWAYS_SUBSTRING = new Set(['치지직', '유튜브', '파트너', '크리에이터', '미입력', ' 외)', ' 등']);
  PHRASES[' 외)'] = ' and more)';
  PHRASES[' 등'] = ' etc.';

  const phraseList = Object.keys(PHRASES).sort((a, b) => b.length - a.length);

  // 3) 단위
  const UNITS = [
    [/(\d) ?시간/g, '$1 h'],
    [/(\d) ?명/g, '$1'],
    [/(\d) ?건/g, '$1'],
    [/(\d) ?회/g, '$1 views'],
    [/(\d)개/g, '$1'],
  ];

  function t(text) {
    if (lang !== 'en' || text == null) return text;
    let s = String(text);
    if (!HANGUL.test(s)) return s;
    const trimmed = s.trim();
    if (Object.prototype.hasOwnProperty.call(PHRASES, trimmed)) {
      return s.replace(trimmed, PHRASES[trimmed]);
    }
    for (const [re, rep] of TEMPLATES) s = s.replace(re, rep);
    for (const k of phraseList) {
      if ((k.length >= 4 || ALWAYS_SUBSTRING.has(k)) && s.includes(k)) s = s.split(k).join(PHRASES[k]);
    }
    const tr = s.trim();
    if (Object.prototype.hasOwnProperty.call(PHRASES, tr)) s = s.replace(tr, PHRASES[tr]);
    for (const [re, rep] of UNITS) s = s.replace(re, rep);
    return s;
  }
  window.t = t;

  // 여러 줄 안내문은 통째로 바꾼다 (id → 영어 HTML)
  const HTML_BLOCKS = {
    twitchNote:
      'Based on twitchtracker.com, <strong>only broadcasts in the Eternal Return category</strong> are counted (follower change is channel-wide). Check that the handle is right with "Collect last month".',
    screeningNote:
      'Criteria: Eternal Return hours <strong>30+</strong> &amp; avg viewers <strong>30+</strong>.<br>When you run "Collect last month", candidates who meet them are only marked <strong>Passed</strong> (green) — they are not added automatically. To add them, use <strong>Manage → Add selected as streamers</strong>.<br>Candidates below the criteria show in red; check them and delete them with the checkboxes.',
  };

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  function skipped(el) {
    return el && el.closest && el.closest('[data-i18n-skip]');
  }

  function translateTextNode(node) {
    const p = node.parentElement;
    if (!p || SKIP_TAGS.has(p.tagName) || skipped(p)) return;
    if (!HANGUL.test(node.data)) return;
    const out = t(node.data);
    if (out !== node.data) node.data = out;
  }

  function translateAttrs(el) {
    if (skipped(el)) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && HANGUL.test(v)) {
        const out = t(v);
        if (out !== v) el.setAttribute(a, out);
      }
    }
  }

  function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) return translateTextNode(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.id && HTML_BLOCKS[root.id]) {
      root.innerHTML = HTML_BLOCKS[root.id];
      return;
    }
    translateAttrs(root);
    for (const el of root.querySelectorAll('*')) {
      if (el.id && HTML_BLOCKS[el.id]) el.innerHTML = HTML_BLOCKS[el.id];
      else translateAttrs(el);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(translateTextNode);
  }

  function setupToggle() {
    const btn = document.getElementById('langToggle');
    if (!btn) return;
    btn.textContent = lang === 'en' ? '한국어' : 'English';
    btn.title = lang === 'en' ? '한국어로 보기' : 'View in English';
    btn.addEventListener('click', () => {
      localStorage.setItem(LANG_KEY, lang === 'en' ? 'ko' : 'en');
      location.reload();
    });
  }

  function start() {
    setupToggle();
    if (lang !== 'en') return;
    document.documentElement.lang = 'en';
    document.title = t(document.title);
    document.querySelectorAll('a[href="/guide.html"], a[href^="/guide.html#"]').forEach((a) => {
      a.setAttribute('href', a.getAttribute('href').replace('/guide.html', '/guide-en.html'));
    });
    translateTree(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') translateTextNode(m.target);
        else if (m.type === 'attributes') translateAttrs(m.target);
        else m.addedNodes.forEach(translateTree);
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  if (lang === 'en') {
    const origAlert = window.alert.bind(window);
    const origConfirm = window.confirm.bind(window);
    window.alert = (m) => origAlert(t(m));
    window.confirm = (m) => origConfirm(t(m));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
