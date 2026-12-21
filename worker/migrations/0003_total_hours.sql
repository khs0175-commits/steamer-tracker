-- 치지직: broadcast_hours를 "이터널 리턴 카테고리 방송시간"(분류 기준)으로 쓰고,
-- 채널 전체 방송시간은 새 칸 total_hours에 둔다.
-- 지금까지 치지직 broadcast_hours에 들어 있던 값은 전체 방송시간이므로 total_hours로 옮기고,
-- ER 방송시간은 다시 수집해서 채운다.
ALTER TABLE monthly_records ADD COLUMN total_hours REAL;
UPDATE monthly_records
   SET total_hours = broadcast_hours, broadcast_hours = NULL
 WHERE streamer_id IN (SELECT id FROM streamers WHERE platform = 'naverchzzk');
