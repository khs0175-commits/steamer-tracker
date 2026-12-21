-- 유튜브도 트위치처럼 지역(NA/EU·SA/ASIA·JP·TW·KR)으로 나눠 본다.
-- 기존 유튜브 스트리머는 모두 한국(KR)으로 둔다. 다른 지역은 화면에서 옮기면 된다.
UPDATE streamers SET region = 'KR' WHERE platform = 'youtube' AND region IS NULL;
UPDATE change_log SET region = 'KR' WHERE platform = 'youtube' AND region IS NULL;
UPDATE jobs SET payload = '{"platform":"youtube","region":"KR"}' WHERE type = 'youtube_collect_all';
