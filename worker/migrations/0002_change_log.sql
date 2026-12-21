-- 스트리머 목록 변경 기록. 여러 사람이 같은 계정으로 쓰기 때문에 "누가"는 알 수 없지만,
-- 언제 무엇이 추가/수정/삭제됐는지를 남겨서 목록 위에 "마지막 수정"으로 보여준다.
CREATE TABLE IF NOT EXISTS change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),  -- UTC, 화면에서 KST로 바꿔 보여준다
  platform TEXT,                               -- 'naverchzzk' | 'twitch' | 'youtube'
  region TEXT,                                 -- twitch 전용
  action TEXT NOT NULL,                        -- '추가' | '수정' | '삭제' | '심사 통과'
  summary TEXT NOT NULL                        -- 예: "홍길동 (상태: 크리에이터 → 파트너)"
);
CREATE INDEX IF NOT EXISTS idx_change_log_platform_at ON change_log(platform, region, at);
