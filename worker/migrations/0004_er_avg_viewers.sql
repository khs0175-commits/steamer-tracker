-- 월별 기록에 "ER 방송 평균 시청자" 칸 추가.
-- 치지직: 이터널 리턴 카테고리 구간만의 평균 시청자(방송시간 가중 평균). avg_viewers는 채널 전체 기준 그대로.
-- 트위치: 원래부터 모든 지표가 Eternal Return 방송만 집계한 값이라 avg_viewers를 그대로 복사한다.
ALTER TABLE monthly_records ADD COLUMN er_avg_viewers REAL;
UPDATE monthly_records SET er_avg_viewers = avg_viewers
 WHERE streamer_id IN (SELECT id FROM streamers WHERE platform = 'twitch');
