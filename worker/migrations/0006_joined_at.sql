-- 크리에이터 추가일(계약 시작일). 3개월 활동으로 계약 해지를 검토할 때, 추가된 지 얼마 안 된
-- 크리에이터를 구분하려고 둔다. 화면에서 고칠 수 있다(YYYY-MM-DD, 한국 날짜).
ALTER TABLE streamers ADD COLUMN joined_at TEXT;
-- 2026-11-25까지는 기존 명단을 한꺼번에 옮겨 넣은 날이라 실제 추가일이 아니다 → 비워 둔다.
-- 그 뒤에 등록된 스트리머만 사이트 등록일(한국 날짜)을 추가일로 채운다.
UPDATE streamers SET joined_at = date(created_at, '+9 hours')
 WHERE date(created_at, '+9 hours') > '2026-11-25';
