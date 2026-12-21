-- 유튜브 쇼츠를 롱폼과 따로 집계한다: 해당 월(KST)에 올린 쇼츠 수와 쇼츠 전체 평균 조회수.
ALTER TABLE monthly_records ADD COLUMN yt_shorts_count INTEGER;
ALTER TABLE monthly_records ADD COLUMN yt_shorts_avg_views INTEGER;
