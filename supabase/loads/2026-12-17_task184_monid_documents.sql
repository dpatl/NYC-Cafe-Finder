-- Task 184 (attempt 2): Monid TikTok documents, rendered by python -m pipeline.harvest.prepare --kind tiktok; run in order.
insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7388613542179654942:220b20c76ed3eef2', 'monid', '/free/tiktok/search', '{"handle":"ehs.nyc","post_id":"7388613542179654942","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7388613542179654942:e228aa92a7f20507', 'monid', '/free/tiktok/transcript', '{"post_id":"7388613542179654942"}'::jsonb, '01MA3FV359M013KCHX6HVG3N5E', '2026-12-18T02:31:37.667Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7388613542179654942:61b73e5bf8686f09', 'monid', '/free/tiktok/comments', '{"post_id":"7388613542179654942"}'::jsonb, '01MA3FV7ZTHYYNNVSBCH4Q0V6M', '2026-12-18T02:31:42.511Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7518392034923760927:2e753add1c5446ee', 'monid', '/free/tiktok/search', '{"handle":"otcaresse","post_id":"7518392034923760927","query":"laptop cafe bushwick"}'::jsonb, '01MA3FQX7P8R7ZKDGMRWG2KZC5', '2026-12-18T02:29:55.126Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7518392034923760927:c50a8eab8ddc434e', 'monid', '/free/tiktok/transcript', '{"post_id":"7518392034923760927"}'::jsonb, '01MA3FW5JAS5S99BD583Q2TPEV', '2026-12-18T02:32:11.937Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7518392034923760927:0163ead2191f5333', 'monid', '/free/tiktok/comments', '{"post_id":"7518392034923760927"}'::jsonb, '01MA3FW9C8E6CN6Q6KK3JS0YAM', '2026-12-18T02:32:15.313Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7575319649118653710:6513991c65c8ec7c', 'monid', '/free/tiktok/search', '{"handle":"sarahdoodadoo","post_id":"7575319649118653710","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7575319649118653710:e9dd0b1fa0270ccc', 'monid', '/free/tiktok/comments', '{"post_id":"7575319649118653710"}'::jsonb, '01MA3FSWJWRTT38PTXTB61MCHF', '2026-12-18T02:30:57.205Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7580031038550756638:c312d93eb8eb2ae8', 'monid', '/free/tiktok/search', '{"handle":"otcaresse","post_id":"7580031038550756638","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7580031038550756638:79ea7cd28e230b12', 'monid', '/free/tiktok/transcript', '{"post_id":"7580031038550756638"}'::jsonb, '01MA3FWK2KBRN8CFQGPTDXRH8A', '2026-12-18T02:32:25.889Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7580031038550756638:54aaa44c70e4dd39', 'monid', '/free/tiktok/comments', '{"post_id":"7580031038550756638"}'::jsonb, '01MA3FWQ0DH27G4EYX26AXWZ70', '2026-12-18T02:32:29.139Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@ehs.nyc/video/7388613542179654942', null::bigint, 'Discover these top 4 WFH/study cafes in Brooklyn Heights! @Joe Coffee Company @Vineapple @Poppy''s Brooklyn They are perfect spots for productivity and great vibes. 📚☕  #nycbucketlist #internlife #nycs', 'Discover these top 4 WFH/study cafes in Brooklyn Heights! @Joe Coffee Company @Vineapple @Poppy''s Brooklyn They are perfect spots for productivity and great vibes. 📚☕  #nycbucketlist #internlife #nycstudenthousing #foryoupage #StudyCafes #BrooklynHeights #WFH

Transcript:
Here are the top four work from home cafes in Brooklyn Heights.
First is A maiba,
where you can enjoy various flavors of ice cream and drinks.
It''s always quiet here, making it a perfect spot to study or work.
Next is vineapple,
offering both indoor and outdoor seating options for your preference.
It''s usually quiet and relaxed.
The third spot is Joe Coffee Company,
known for its delicious bacon and cheese wraps
and ample seating choices.
Lastly, Poppy''s Cafe
is renowned for its beautiful interior decoration and outdoor seating.
Ideal for enjoying the sunshine.
Definitely check this place out.
These four cafes are all within a fiveminute walk from EHS
Saint George. If you''re a resident here,
make sure to use the discount coupon available at Ameba,
Vine Apple, and Joe Coffee Company.

Comments:
🙂🙂🙂
🤔🤔🤔', '2024-07-06T19:54:31.000Z'::timestamptz, 'video', '{"aweme_id":"7388613542179654942","comments":[{"id":"7478699429689279263","likes":0},{"id":"7389089021073179435","likes":1}],"duration_ms":57000,"handle":"ehs.nyc","has_transcript":true,"platform":"tiktok","posted_at":"2024-07-06T19:54:31.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7388613542179654942:220b20c76ed3eef2","comment":"monid:/free/tiktok/comments:7388613542179654942:61b73e5bf8686f09","transcript":"monid:/free/tiktok/transcript:7388613542179654942:e228aa92a7f20507"},"statistics":{"comments":4,"likes":31,"shares":11,"views":4228}}'::jsonb, '73b6deb4f487fdd5cf78d560cae8180c746ec404968a6eecb99e5d4e7becd498', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7388613542179654942:220b20c76ed3eef2'), 'missing harvest_request monid:/free/tiktok/search:7388613542179654942:220b20c76ed3eef2')::bigint, 'ehs.nyc', 'https://www.tiktok.com/@ehs.nyc'),
('video', 'tiktok', 'https://www.tiktok.com/@otcaresse/video/7518392034923760927', null::bigint, 'Lazy Suzy Cafe | Bushwick, Brooklyn  ✔️ WiFi ✔️ Outlets  ✔️ Bathroom  #nyc #wfh #cafe #study #bushwick #brooklyn #studytok #remotework #caferecommendation', 'Lazy Suzy Cafe | Bushwick, Brooklyn  ✔️ WiFi ✔️ Outlets  ✔️ Bathroom  #nyc #wfh #cafe #study #bushwick #brooklyn #studytok #remotework #caferecommendation

Transcript:
As someone who can''t get any work done unless I''m at a nice cafe,
I''m sharing my favorites in New York City.
Today we''re at Lazy Susie in Bushwick.
This cafe is super open, bright,
and I''ve never had a hard time finding a seat,
making it an optimal place to get some work done.
For drinks, my favorite is a lazy Susie Latte.
And of course, they have my cafe Holy Trinity,
Wi-Fi outlets and bathroom. Bye!

Comments:
I love how it''s so spacious!! Perfect work cafe!!
How zen! Loving the recommendation 🥰', '2025-06-21T13:21:40.000Z'::timestamptz, 'video', '{"aweme_id":"7518392034923760927","comments":[{"id":"7518396389895750431","likes":1},{"id":"7518413861847319309","likes":1}],"duration_ms":25000,"handle":"otcaresse","has_transcript":true,"platform":"tiktok","posted_at":"2025-06-21T13:21:40.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7518392034923760927:2e753add1c5446ee","comment":"monid:/free/tiktok/comments:7518392034923760927:0163ead2191f5333","transcript":"monid:/free/tiktok/transcript:7518392034923760927:c50a8eab8ddc434e"},"statistics":{"comments":3,"likes":188,"shares":33,"views":8154}}'::jsonb, 'bd5e43462cfa44afd91ca11e145ebfd1ecf0694393d19f991f4b480f6e14bf26', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7518392034923760927:2e753add1c5446ee'), 'missing harvest_request monid:/free/tiktok/search:7518392034923760927:2e753add1c5446ee')::bigint, 'otcaresse', 'https://www.tiktok.com/@otcaresse'),
('video', 'tiktok', 'https://www.tiktok.com/@sarahdoodadoo/video/7575319649118653710', null::bigint, '📍variety coffee roasters in Chelsea! saw a bunch of people working so it''s laptop friendly #workfromhome #cafe #nyc', '📍variety coffee roasters in Chelsea! saw a bunch of people working so it''s laptop friendly #workfromhome #cafe #nyc

Comments:
🥰🥰🥰', '2025-11-21T23:09:31.000Z'::timestamptz, 'video', '{"aweme_id":"7575319649118653710","comments":[{"id":"7575322933682635551","likes":1}],"duration_ms":8000,"handle":"sarahdoodadoo","has_transcript":false,"platform":"tiktok","posted_at":"2025-11-21T23:09:31.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7575319649118653710:6513991c65c8ec7c","comment":"monid:/free/tiktok/comments:7575319649118653710:e9dd0b1fa0270ccc"},"statistics":{"comments":1,"likes":27,"shares":2,"views":1887}}'::jsonb, '8545309525143169de70328aa583482ef173de3c89b68a46ea3143d8f7d53afd', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7575319649118653710:6513991c65c8ec7c'), 'missing harvest_request monid:/free/tiktok/search:7575319649118653710:6513991c65c8ec7c')::bigint, 'sarahdoodadoo', 'https://www.tiktok.com/@sarahdoodadoo'),
('video', 'tiktok', 'https://www.tiktok.com/@otcaresse/video/7580031038550756638', null::bigint, 'the duo📍Flushing, Queens  ✔️ wifi  ✔️ outlets (limited) ✔️ bathroom the close proximity to all the food in Chinatown is a huge plus 🤭  #nyc #wfh #caferec #studycafe #workcafe', 'the duo📍Flushing, Queens  ✔️ wifi  ✔️ outlets (limited) ✔️ bathroom the close proximity to all the food in Chinatown is a huge plus 🤭  #nyc #wfh #caferec #studycafe #workcafe

Transcript:
I stumbled across this cafe after eating in Flushing Chinatown,
and it was too good not to share.
The cafe itself
felt more spacious than what we would typically see in Manhattan,
with ample seating for both working and lounging,
and amazing natural lighting from the huge windows.
I was surprised to see it so busy on the weekend,
but it wasn''t hard to find a spot.
The pistachio latte was a perfect mix of nutty and creamy.
And of course, they had my cafe Holy Trinity Wi-Fi outlets and bathroom.

Comments:
What is flushing, China town!???😳
Loved this spot but gets busyyyyy - this spot is yum🔥🔥🔥
Omg i must go
Wait wait wait that body bag really took me out. Had me do a double take.
Woah', '2025-12-04T15:52:00.000Z'::timestamptz, 'video', '{"aweme_id":"7580031038550756638","comments":[{"id":"7585033522063573791","likes":16},{"id":"7580052750537802551","likes":1},{"id":"7580061087162614558","likes":1},{"id":"7585360109984498463","likes":1},{"id":"7580056744652899086","likes":1}],"duration_ms":29000,"handle":"otcaresse","has_transcript":true,"platform":"tiktok","posted_at":"2025-12-04T15:52:00.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7580031038550756638:c312d93eb8eb2ae8","comment":"monid:/free/tiktok/comments:7580031038550756638:54aaa44c70e4dd39","transcript":"monid:/free/tiktok/transcript:7580031038550756638:79ea7cd28e230b12"},"statistics":{"comments":8,"likes":675,"shares":253,"views":17034}}'::jsonb, 'c6dc3197db0e134e800aef9d11018c7812573ed305763d68b81c93bb5c4a02f9', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7580031038550756638:c312d93eb8eb2ae8'), 'missing harvest_request monid:/free/tiktok/search:7580031038550756638:c312d93eb8eb2ae8')::bigint, 'otcaresse', 'https://www.tiktok.com/@otcaresse')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7616945815277325598:74988f8d125176c0', 'monid', '/free/tiktok/search', '{"handle":"ashley_in_nyc","post_id":"7616945815277325598","query":"study cafe long island city"}'::jsonb, '01MA3FQGPEYEXPYB3AM3AH42XG', '2026-12-18T02:29:41.385Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7616945815277325598:6e6ee4f542f9f886', 'monid', '/free/tiktok/transcript', '{"post_id":"7616945815277325598"}'::jsonb, '01MA3FTJRXNM55SQZR0B2ZA6KJ', '2026-12-18T02:31:21.093Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7617103926172699934:a0e93af25971617c', 'monid', '/free/tiktok/search', '{"handle":"otcaresse","post_id":"7617103926172699934","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7617103926172699934:9cbf1ab6fab97fe7', 'monid', '/free/tiktok/transcript', '{"post_id":"7617103926172699934"}'::jsonb, '01MA3FT8ZTE1XNTSTBXRZ7G07F', '2026-12-18T02:31:12.992Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7617103926172699934:baab15be469d51a7', 'monid', '/free/tiktok/comments', '{"post_id":"7617103926172699934"}'::jsonb, '01MA3FTG04SDNVZP7M997RPYEW', '2026-12-18T02:31:15.926Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7631950636849859853:a6f92c03ed3f5efb', 'monid', '/free/tiktok/search', '{"handle":"michellesnyc","post_id":"7631950636849859853","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7631950636849859853:2ede194fadeb8e63', 'monid', '/free/tiktok/transcript', '{"post_id":"7631950636849859853"}'::jsonb, '01MA3FTTYQZVTETM1ET070PZXQ', '2026-12-18T02:31:28.374Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7631950636849859853:6914e818b9e9d9e3', 'monid', '/free/tiktok/comments', '{"post_id":"7631950636849859853"}'::jsonb, '01MA3FTYY1NTF3N8W6KFAKYWJ8', '2026-12-18T02:31:32.822Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7641639984193211661:c8b62087ef209050', 'monid', '/free/tiktok/search', '{"handle":"byflorr","post_id":"7641639984193211661","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7641639984193211661:5f12dc64f7ef4596', 'monid', '/free/tiktok/comments', '{"post_id":"7641639984193211661"}'::jsonb, '01MA3FT4DE8GM6A4HVV2N47G3Z', '2026-12-18T02:31:05.971Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@ashley_in_nyc/video/7616945815277325598', null::bigint, '纽约LIC|适合学习的咖啡店🍵📚 纽约长岛市有一家很适合学习的咖啡店。 空间宽敞明亮,每张桌子旁边都有插座。 我点了菠菜鸡蛋饼,竟然还送了牛油果吐司。 这家店环境很好,食物也好吃,推荐大家来这里学习或者吃饭。 ☕️ Artpresso Cafe 📍 29-09 39th Ave, Queens, NY 11101 #纽约咖啡店 #纽约探店 #LIC咖啡店 #我的探店vlog #纽约咖啡店推荐', '纽约LIC|适合学习的咖啡店🍵📚 纽约长岛市有一家很适合学习的咖啡店。 空间宽敞明亮,每张桌子旁边都有插座。 我点了菠菜鸡蛋饼,竟然还送了牛油果吐司。 这家店环境很好,食物也好吃,推荐大家来这里学习或者吃饭。 ☕️ Artpresso Cafe 📍 29-09 39th Ave, Queens, NY 11101 #纽约咖啡店 #纽约探店 #LIC咖啡店 #我的探店vlog #纽约咖啡店推荐

Transcript:
纽约长岛市
有一家很适合学习的咖啡店
空间宽敞明亮
每张桌子旁边都有插座
我点了菠菜鸡蛋饼
竟然还送了牛油果吐司
这家店环境很好
食物也好吃
推荐大家来这里学习或者吃饭', '2026-03-14T03:20:16.000Z'::timestamptz, 'video', '{"aweme_id":"7616945815277325598","comments":[],"duration_ms":51000,"handle":"ashley_in_nyc","has_transcript":true,"platform":"tiktok","posted_at":"2026-03-14T03:20:16.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7616945815277325598:74988f8d125176c0","transcript":"monid:/free/tiktok/transcript:7616945815277325598:6e6ee4f542f9f886"},"statistics":{"comments":0,"likes":14,"shares":1,"views":707}}'::jsonb, 'b59562d9467299a75219d30da76a7212e5bead6a9f3ec0cec1c24e145f42e215', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7616945815277325598:74988f8d125176c0'), 'missing harvest_request monid:/free/tiktok/search:7616945815277325598:74988f8d125176c0')::bigint, 'ashley_in_nyc', 'https://www.tiktok.com/@ashley_in_nyc'),
('video', 'tiktok', 'https://www.tiktok.com/@otcaresse/video/7617103926172699934', null::bigint, 'cafe ambrosia📍chelsea  ✔️ wifi  ✔️ outlets  ✔️ bathroom as a certified specialty latteholic, the tiramisu latte was sooo good and I will definitely be back to try the croffle next time 😋 @Cafe Ambrosi', 'cafe ambrosia📍chelsea  ✔️ wifi  ✔️ outlets  ✔️ bathroom as a certified specialty latteholic, the tiramisu latte was sooo good and I will definitely be back to try the croffle next time 😋 @Cafe Ambrosia New York  #nyc #wfh #caferec #studycafe #workcafe

Transcript:
The work from home/study cafe that I wanna put you guys on today
is Cafe Ambrosia in Chelsea.
While it''s not the biggest cafe I''ve been to,
it definitely packs a punch with ample seating and an overall cozy environment.
It was pretty busy on the weekend,
so be prepared for that. They offer a wide variety of drinks,
including different specialty lattes
and have croffles as well.
And of course, they have my cafe Holy Trinity,
Wi Fi, outlets, and bathroom.

Comments:
Ooh I''ve walked past this so many times but I''ve never been. Should check it out!
Oooo printer
Omg love', '2026-03-14T13:34:03.000Z'::timestamptz, 'video', '{"aweme_id":"7617103926172699934","comments":[{"id":"7617116918164620062","likes":1},{"id":"7700720283619394317","likes":0},{"id":"7617144592899048223","likes":1}],"duration_ms":26000,"handle":"otcaresse","has_transcript":true,"platform":"tiktok","posted_at":"2026-03-14T13:34:03.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7617103926172699934:a0e93af25971617c","comment":"monid:/free/tiktok/comments:7617103926172699934:baab15be469d51a7","transcript":"monid:/free/tiktok/transcript:7617103926172699934:9cbf1ab6fab97fe7"},"statistics":{"comments":4,"likes":259,"shares":64,"views":11230}}'::jsonb, '57d5aa544ff75c89210ffa1c682feddc8ea31980d00fb4a7be5e0df51cf97336', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7617103926172699934:a0e93af25971617c'), 'missing harvest_request monid:/free/tiktok/search:7617103926172699934:a0e93af25971617c')::bigint, 'otcaresse', 'https://www.tiktok.com/@otcaresse'),
('video', 'tiktok', 'https://www.tiktok.com/@michellesnyc/video/7631950636849859853', null::bigint, '📍Dilly Dally (prospect heights, Brooklyn) Rating nyc cafe WFH/ study spots real-time #nyc #cafe #brooklyn #wfh #studyspots', '📍Dilly Dally (prospect heights, Brooklyn) Rating nyc cafe WFH/ study spots real-time #nyc #cafe #brooklyn #wfh #studyspots

Transcript:
Okay, so if you''re like me
and you''re always looking for a cafe to work from home or study at,
let''s go to Dilly Dally in Prospect Heights, Brooklyn.
Song

Comments:
Censor people''s faces 😩😩😩😩
👍', '2026-04-23T13:46:33.000Z'::timestamptz, 'video', '{"aweme_id":"7631950636849859853","comments":[{"id":"7631957200173024031","likes":0},{"id":"7632446525789242143","likes":0}],"duration_ms":60000,"handle":"michellesnyc","has_transcript":true,"platform":"tiktok","posted_at":"2026-04-23T13:46:33.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7631950636849859853:a6f92c03ed3f5efb","comment":"monid:/free/tiktok/comments:7631950636849859853:6914e818b9e9d9e3","transcript":"monid:/free/tiktok/transcript:7631950636849859853:2ede194fadeb8e63"},"statistics":{"comments":2,"likes":102,"shares":35,"views":4915}}'::jsonb, '68d463d1849fdbe071c03354299ce224f35bdfdde1eecb8867fae1969f5c6b2b', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7631950636849859853:a6f92c03ed3f5efb'), 'missing harvest_request monid:/free/tiktok/search:7631950636849859853:a6f92c03ed3f5efb')::bigint, 'michellesnyc', 'https://www.tiktok.com/@michellesnyc'),
('video', 'tiktok', 'https://www.tiktok.com/@byflorr/video/7641639984193211661', null::bigint, 'Should coffee shops have a time  limit for laptop workers? ⏰💻 Guys — I found this hidden café  called Bluestone Lane right at  Chelsea Piers, just a block  from the High Line ☕🌊 Free WiFi, outlets, no', 'Should coffee shops have a time  limit for laptop workers? ⏰💻 Guys — I found this hidden café  called Bluestone Lane right at  Chelsea Piers, just a block  from the High Line ☕🌊 Free WiFi, outlets, no time limits and stunning Hudson River views Some NYC coffee shops set a  1 hour limit for laptop workers — but is that really fair? 📍 Bluestone Lane Chelsea Piers @bluestonelane 62 Chelsea Piers Pier 62 New York, NY 10011 Should coffee shops have a time  limit for laptop workers? Drop your answer below 👇 🔗 Full guide → link in bio ☕ Follow us more!@byflorr  #BluestoneLane #BluestoneLaneNYC #ChelseaPiersNYC #HighLineNYC #NYCCoffee #CoffeeShopsNYC #CoffeeShopsToWorkFrom #CoffeeShopsWithFreeWifi #LaptopFriendlyCafesNYC #WorkFromCafeNYC #NYCCafeGuide #HiddenCafesNYC #CuteCoffeeShopsNYC #BestCoffeeNearHighLine #ChelseaCoffeeShops  Bluestone Lane NYC Bluestone Lane Chelsea Piers Chelsea Piers NYC High Line NYC NYC Coffee Coffee Shops To Work From Coffee Shops With Free Wifi Laptop Friendl...

Comments:
Should coffee shops have a time limit for laptop workers? ☕💻 I personally think Bluestone Lane near the High Line gets it right — no limits, just great coffee and good energy 🌊 Full guide → link in bio ☕
👏👏', '2026-05-20T00:00:00.000Z'::timestamptz, 'video', '{"aweme_id":"7641639984193211661","comments":[{"id":"7641821598647026446","likes":0},{"id":"7641779801859228423","likes":1}],"duration_ms":33000,"handle":"byflorr","has_transcript":false,"platform":"tiktok","posted_at":"2026-05-20T00:00:00.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7641639984193211661:c8b62087ef209050","comment":"monid:/free/tiktok/comments:7641639984193211661:5f12dc64f7ef4596"},"statistics":{"comments":2,"likes":2,"shares":1,"views":213}}'::jsonb, '906f7145e55fb4461dd2ae8b33526861d5d323a02cf5dd34823848e13f121e8c', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7641639984193211661:c8b62087ef209050'), 'missing harvest_request monid:/free/tiktok/search:7641639984193211661:c8b62087ef209050')::bigint, 'byflorr', 'https://www.tiktok.com/@byflorr')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7641953376074288414:60922804a9c60121', 'monid', '/free/tiktok/search', '{"handle":"paipaimill","post_id":"7641953376074288414","query":"laptop cafe bushwick"}'::jsonb, '01MA3FQX7P8R7ZKDGMRWG2KZC5', '2026-12-18T02:29:55.126Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7641953376074288414:4ebb05be72fc05a3', 'monid', '/free/tiktok/transcript', '{"post_id":"7641953376074288414"}'::jsonb, '01MA3FVX2H9H5X6S2R2752D940', '2026-12-18T02:32:05.180Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7641953376074288414:f126132691ef7c6b', 'monid', '/free/tiktok/comments', '{"post_id":"7641953376074288414"}'::jsonb, '01MA3FW2SA6CXCMSE0S7GE7YG3', '2026-12-18T02:32:08.029Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7647219369344322846:23f43a1e89d9a9ef', 'monid', '/free/tiktok/search', '{"handle":"paipaimill","post_id":"7647219369344322846","query":"laptop cafe bushwick"}'::jsonb, '01MA3FQX7P8R7ZKDGMRWG2KZC5', '2026-12-18T02:29:55.126Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7647219369344322846:414bf21e1ea971d3', 'monid', '/free/tiktok/transcript', '{"post_id":"7647219369344322846"}'::jsonb, '01MA3FVMM0F2R977H6DPJFCT8B', '2026-12-18T02:31:55.049Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7647219369344322846:699f68e477430914', 'monid', '/free/tiktok/comments', '{"post_id":"7647219369344322846"}'::jsonb, '01MA3FVRXTGX5270M9SMNFCT7T', '2026-12-18T02:31:59.101Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7649607417881201951:97380865785addf8', 'monid', '/free/tiktok/search', '{"handle":"danimorri77","post_id":"7649607417881201951","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7662146201826888974:03ee0b929b071e90', 'monid', '/free/tiktok/search', '{"handle":"michellesnyc","post_id":"7662146201826888974","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@paipaimill/video/7641953376074288414', null::bigint, 'Where to study in Bushwick  📍 La Cabra Free WiFi  Laptop Friendly (in the back) Lyric free music ideal for studying  Note: minimal outlets', 'Where to study in Bushwick  📍 La Cabra Free WiFi  Laptop Friendly (in the back) Lyric free music ideal for studying  Note: minimal outlets

Transcript:
Today''s study spot. We''re going to LA Cabra in Bushwick.
Let''s see if you can actually study there.
When it''s, like,
so vibey and stuff. I''m, like,
worried I''ll actually be able to get a spot,
but it''s 8 a M, so I think we should be good.
It is the perfect place for studying early morning on a Saturday.
There were already people there in the dining room,
and that is laptop free anyways,
but I was able to get a spot in the back.
They have these little pods that are good for studying.
To have a little individual space.
Is there was free Wi Fi, but I didn''t really see any outlets.
So charge your devices before.
It''s a great spot to go early in the morning.
Pastries and the coffee is,
of course, delicious.
And a really calm environment.
It was really, like,
serene music. Love you. Bye.

Comments:
Adding this to my list ✍️
I love this spot
So cute omg!!!
Love La cabra!', '2026-05-20T12:42:18.000Z'::timestamptz, 'video', '{"aweme_id":"7641953376074288414","comments":[{"id":"7652554738093949709","likes":1},{"id":"7648596809870574367","likes":0},{"id":"7641974928228647710","likes":0},{"id":"7642422475569152799","likes":0}],"duration_ms":40000,"handle":"paipaimill","has_transcript":true,"platform":"tiktok","posted_at":"2026-05-20T12:42:18.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7641953376074288414:60922804a9c60121","comment":"monid:/free/tiktok/comments:7641953376074288414:f126132691ef7c6b","transcript":"monid:/free/tiktok/transcript:7641953376074288414:4ebb05be72fc05a3"},"statistics":{"comments":5,"likes":152,"shares":22,"views":3082}}'::jsonb, '25ed3ac67fcdfaa2e45c56d5484fbc8b56e63acc047979005d7c3c4ebfd75545', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7641953376074288414:60922804a9c60121'), 'missing harvest_request monid:/free/tiktok/search:7641953376074288414:60922804a9c60121')::bigint, 'paipaimill', 'https://www.tiktok.com/@paipaimill'),
('video', 'tiktok', 'https://www.tiktok.com/@paipaimill/video/7647219369344322846', null::bigint, 'Day 68 of finding the best places to study in New York! Today I went to Variety in Bushwick  Plenty of outlets + tables, free WiFi, and natural light. Get there before noon on the weekends!', 'Day 68 of finding the best places to study in New York! Today I went to Variety in Bushwick  Plenty of outlets + tables, free WiFi, and natural light. Get there before noon on the weekends!

Transcript:
For today''s study spot, I went to Variety Coffee Roasters in Bushwick.
Was the perfect place to get work done
because it''s very laptop friendly.
Everyone there was doing work.
They had free Wi-Fi, and it was super fast and lots of outlets.
The other thing that was nice was that had lots of natural light,
which I feel like I always really like it.
That''s my favorite part about Brooklyn for study spots.
Music was just, like,
a little loud, very lyric based,
which was fine because I was making flashcards,
but if I was doing serious studying,
then that wouldn''t work. Was pretty empty at 9.
There''s so many seats there,
so many seats available. But then when I left at 12,
it was packed, but there are still seats available, so great place.

Comments:
LOVEEE Variety!!! The one in Fidi is great too
Aww I managed this store years ago. ✨
love this spot', '2026-06-03T17:17:12.000Z'::timestamptz, 'video', '{"aweme_id":"7647219369344322846","comments":[{"id":"7647289248874119967","likes":2},{"id":"7647238265922241293","likes":1},{"id":"7647268773721211662","likes":0}],"duration_ms":43000,"handle":"paipaimill","has_transcript":true,"platform":"tiktok","posted_at":"2026-06-03T17:17:12.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7647219369344322846:23f43a1e89d9a9ef","comment":"monid:/free/tiktok/comments:7647219369344322846:699f68e477430914","transcript":"monid:/free/tiktok/transcript:7647219369344322846:414bf21e1ea971d3"},"statistics":{"comments":6,"likes":122,"shares":7,"views":3374}}'::jsonb, 'e0d417b2099f64407e4486dba64aca0f8de3ad7000deb5597a3c7bc03e68dbd1', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7647219369344322846:23f43a1e89d9a9ef'), 'missing harvest_request monid:/free/tiktok/search:7647219369344322846:23f43a1e89d9a9ef')::bigint, 'paipaimill', 'https://www.tiktok.com/@paipaimill'),
('video', 'tiktok', 'https://www.tiktok.com/@danimorri77/video/7649607417881201951', null::bigint, 'Today''s cafe☕️  📍Dark Necessity in Prospect Heights coffee 8/10 vibes 8/10 seating 6/10 (has outdoor!)  service 8/10 WFH 3/10 biodegradable cups 10/10 #coffeeshop #nyccoffeeshop #brooklyncoffee #wfhca', 'Today''s cafe☕️  📍Dark Necessity in Prospect Heights coffee 8/10 vibes 8/10 seating 6/10 (has outdoor!)  service 8/10 WFH 3/10 biodegradable cups 10/10 #coffeeshop #nyccoffeeshop #brooklyncoffee #wfhcafe #prospectheights', '2026-06-10T03:43:56.000Z'::timestamptz, 'video', '{"aweme_id":"7649607417881201951","comments":[],"duration_ms":16000,"handle":"danimorri77","has_transcript":false,"platform":"tiktok","posted_at":"2026-06-10T03:43:56.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7649607417881201951:97380865785addf8"},"statistics":{"comments":0,"likes":43,"shares":3,"views":1345}}'::jsonb, '26484ffafd0cdc9e62663f2c7e3c778c533dd2b554485fac3126caec381cf4d6', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7649607417881201951:97380865785addf8'), 'missing harvest_request monid:/free/tiktok/search:7649607417881201951:97380865785addf8')::bigint, 'danimorri77', 'https://www.tiktok.com/@danimorri77'),
('video', 'tiktok', 'https://www.tiktok.com/@michellesnyc/video/7662146201826888974', null::bigint, '📍18.5 gram coffee (flushing, queens) rating nyc cafe wfh/study spots #nyc #queens #cafe #wfh #studyspots', '📍18.5 gram coffee (flushing, queens) rating nyc cafe wfh/study spots #nyc #queens #cafe #wfh #studyspots', '2026-07-13T22:40:59.000Z'::timestamptz, 'video', '{"aweme_id":"7662146201826888974","comments":[],"duration_ms":12000,"handle":"michellesnyc","has_transcript":false,"platform":"tiktok","posted_at":"2026-07-13T22:40:59.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7662146201826888974:03ee0b929b071e90"},"statistics":{"comments":0,"likes":62,"shares":21,"views":3583}}'::jsonb, 'a1f5b84e600490c91a279f1afb8391dbf2c91055877da7a3e3c08227299709fd', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7662146201826888974:03ee0b929b071e90'), 'missing harvest_request monid:/free/tiktok/search:7662146201826888974:03ee0b929b071e90')::bigint, 'michellesnyc', 'https://www.tiktok.com/@michellesnyc')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7665346647467052302:5739db6a4553a86b', 'monid', '/free/tiktok/search', '{"handle":"zoekathryn12","post_id":"7665346647467052302","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7665346647467052302:f10e4b5c33a64d66', 'monid', '/free/tiktok/transcript', '{"post_id":"7665346647467052302"}'::jsonb, '01MA3FSCXXM3QGA1W429DEJNFY', '2026-12-18T02:30:42.625Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7665346647467052302:d1d033bcc00bbbcf', 'monid', '/free/tiktok/comments', '{"post_id":"7665346647467052302"}'::jsonb, '01MA3FSJ7CZJ1QXVPD5F01HBQN', '2026-12-18T02:30:47.332Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7685475132495760653:19e6dc8109d4ab3d', 'monid', '/free/tiktok/search', '{"handle":"michellesnyc","post_id":"7685475132495760653","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7685475132495760653:ebd2a1932cf53c90', 'monid', '/free/tiktok/comments', '{"post_id":"7685475132495760653"}'::jsonb, '01MA3FRW6YRFCKXPQD9GYDN3S9', '2026-12-18T02:30:25.531Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7698860363843898655:24d2039de45e90ee', 'monid', '/free/tiktok/search', '{"handle":"eatsandexpenses","post_id":"7698860363843898655","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7698860363843898655:271f688235ab2fb7', 'monid', '/free/tiktok/comments', '{"post_id":"7698860363843898655"}'::jsonb, '01MA3FWXVVC8QCVNYVVMWXWPZD', '2026-12-18T02:32:36.606Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7718123830060829966:46e43e846659b2c7', 'monid', '/free/tiktok/search', '{"handle":"kevin.the.founder","post_id":"7718123830060829966","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7718123830060829966:557c0f8c9c3b6e3e', 'monid', '/free/tiktok/transcript', '{"post_id":"7718123830060829966"}'::jsonb, '01MA3FS1MP52SW4NNQZ05SJW53', '2026-12-18T02:30:32.962Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7718123830060829966:9ab111242b64e5db', 'monid', '/free/tiktok/comments', '{"post_id":"7718123830060829966"}'::jsonb, '01MA3FS8T205DX0W7HZG517P6J', '2026-12-18T02:30:37.212Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@zoekathryn12/video/7665346647467052302', null::bigint, 'ep 01 ⭐️ sharing the BEST coffee shops / remote work spots in NYC ☕️✨👩🏻‍💻 📍coffee project, chelsea @Coffee Project New York  #coffeeshopsnyc #remotework #nyccafe #wfhcafe #workfromcafe', 'ep 01 ⭐️ sharing the BEST coffee shops / remote work spots in NYC ☕️✨👩🏻‍💻 📍coffee project, chelsea @Coffee Project New York  #coffeeshopsnyc #remotework #nyccafe #wfhcafe #workfromcafe

Transcript:
I work fully remote,
and I''m on the hunt for the best coffee shops to work at in New York.
The perfect coffee shop consists of three things good coffee,
ambiance, and workspace.
So that''s how I''ll be rating them starting episode 1.
Strong with The Coffee Project in Chelsea.
I got a vanilla latte with regular milk.
Great flavor, great ratio.
I actually did something very exciting while I was here.
Filed for my LLC. I officially have my freelance business.
The ambience was pretty bright,
clean and simple. Big windows and open space,
which is rare for New York.
I was tired in here long enough that I got a second coffee.
This time I got a cold brew.
I did a splash of half and half and simple syrup,
and this was also really good.
Honestly, no complaints.
I''m gonna give coffee Project a 4 out of 5 stars.
Let''s see where I go next.

Comments:
hey i think youd love findstoa.com, its a cafe list along with a live occupancy tracker!
we need a co working day for the remote girls
Love this!! I just moved here and need good coffee recs for wfh days
The way this was presented made the message really accessible.
Do they have WiFi?
Love this
Can''t wait to try this one!
ooo!! CONGRATS ON THE LLC BTW!
Yummm
Adding to my list!
☕️☕️☕️
@IndiCo Coffee Co. has all 3!!', '2026-07-22T13:40:54.000Z'::timestamptz, 'video', '{"aweme_id":"7665346647467052302","comments":[{"id":"7678090906188989197","likes":1},{"id":"7665463023239512862","likes":5},{"id":"7686139004170126111","likes":0},{"id":"7688776273522492212","likes":0},{"id":"7690780336779952927","likes":0},{"id":"7687648254862934798","likes":2},{"id":"7665417279601607455","likes":2},{"id":"7665416704197772045","likes":1},{"id":"7709687355380187918","likes":0},{"id":"7667163400715354893","likes":0},{"id":"7678834957943014157","likes":0},{"id":"7681715791772107550","likes":0}],"duration_ms":36000,"handle":"zoekathryn12","has_transcript":true,"platform":"tiktok","posted_at":"2026-07-22T13:40:54.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7665346647467052302:5739db6a4553a86b","comment":"monid:/free/tiktok/comments:7665346647467052302:d1d033bcc00bbbcf","transcript":"monid:/free/tiktok/transcript:7665346647467052302:f10e4b5c33a64d66"},"statistics":{"comments":15,"likes":407,"shares":107,"views":20263}}'::jsonb, '2650f57755fefbef0c2de17d8bbf40dbe1fa8738d0781bc695e27f782120042f', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7665346647467052302:5739db6a4553a86b'), 'missing harvest_request monid:/free/tiktok/search:7665346647467052302:5739db6a4553a86b')::bigint, 'zoekathryn12', 'https://www.tiktok.com/@zoekathryn12'),
('video', 'tiktok', 'https://www.tiktok.com/@michellesnyc/video/7685475132495760653', null::bigint, '📍books n'' cup cafe (chelsea)  rating nyc cafe WFH/study spots #nyc #cafe #study #wfh #studyspots', '📍books n'' cup cafe (chelsea)  rating nyc cafe WFH/study spots #nyc #cafe #study #wfh #studyspots

Comments:
I''ve been here before it''s super cute buttt it was 10 dollars for a regular coffee and you have to buy something every hour or two to stay there :(
this looks so cute omg i have to try
Can u post more pls
sooo cute there too', '2026-09-14T19:29:13.000Z'::timestamptz, 'video', '{"aweme_id":"7685475132495760653","comments":[{"id":"7716695540025803550","likes":1},{"id":"7699652771473015582","likes":0},{"id":"7696140849243194143","likes":0},{"id":"7685517390994359070","likes":1}],"duration_ms":14000,"handle":"michellesnyc","has_transcript":false,"platform":"tiktok","posted_at":"2026-09-14T19:29:13.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7685475132495760653:19e6dc8109d4ab3d","comment":"monid:/free/tiktok/comments:7685475132495760653:ebd2a1932cf53c90"},"statistics":{"comments":4,"likes":1189,"shares":350,"views":21324}}'::jsonb, '0baede77e540855519deb4be185332d767d6189da4f14726f5b43427afe53314', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7685475132495760653:19e6dc8109d4ab3d'), 'missing harvest_request monid:/free/tiktok/search:7685475132495760653:19e6dc8109d4ab3d')::bigint, 'michellesnyc', 'https://www.tiktok.com/@michellesnyc'),
('video', 'tiktok', 'https://www.tiktok.com/@eatsandexpenses/video/7698860363843898655', null::bigint, '📍Cafe Grey in Bayside, Queens has been one of my go-to for yearsss. Can stay for as long as you need, lots of outlets, lofi beats, super laptop friendly and solid coffee menu #cafe #greycafe #studying', '📍Cafe Grey in Bayside, Queens has been one of my go-to for yearsss. Can stay for as long as you need, lots of outlets, lofi beats, super laptop friendly and solid coffee menu #cafe #greycafe #studying

Comments:
Good coffee. I like it outdoor seating when Northern Blvd is quiet.
Love this spot', '2026-10-20T21:10:29.000Z'::timestamptz, 'video', '{"aweme_id":"7698860363843898655","comments":[{"id":"7699854967502291726","likes":0},{"id":"7698932180832502542","likes":0}],"duration_ms":23000,"handle":"eatsandexpenses","has_transcript":false,"platform":"tiktok","posted_at":"2026-10-20T21:10:29.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7698860363843898655:24d2039de45e90ee","comment":"monid:/free/tiktok/comments:7698860363843898655:271f688235ab2fb7"},"statistics":{"comments":2,"likes":83,"shares":10,"views":1838}}'::jsonb, 'de437a090e5453be70b31e1808370bf8881000543e923effee59827354d5bfe4', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7698860363843898655:24d2039de45e90ee'), 'missing harvest_request monid:/free/tiktok/search:7698860363843898655:24d2039de45e90ee')::bigint, 'eatsandexpenses', 'https://www.tiktok.com/@eatsandexpenses'),
('video', 'tiktok', 'https://www.tiktok.com/@kevin.the.founder/video/7718123830060829966', null::bigint, 'Can you actually work at Café Flor? 🌿 📍 218 8th Ave, Chelsea #nyccafes #workfromcafe #remotework', 'Can you actually work at Café Flor? 🌿 📍 218 8th Ave, Chelsea #nyccafes #workfromcafe #remotework

Transcript:
I''m looking for the best cafes to work remote at in New York City
so you don''t have to. This is cafe floor in Chelsea.
An espresso bar by day and a cocktail and wine lounge at night.
The space was created by the floral designer behind the Met Gala,
and the vibe really shows it.
With plants everywhere,
it felt like an escape from the city while I worked.
The lighting was very chill,
never too bright, but not too dark either.
There were a lot of seating options depending on your vibe.
A couch, small tables for two,
big round tables, and even high tops.
It''s not too loud, just people talking.
There are a lot more outlets here than most places,
with every table by the door covered with an outlet.
I paid $6 for a green tea just to get the Wi-Fi code,
which is pretty expensive.
But for somewhere to sit all afternoon and work,
it seems like it was worth it.
If you want a place to work that doesn''t feel like an office,
this is definitely the cafe for you.

Comments:
Do UES', '2026-12-11T19:02:33.000Z'::timestamptz, 'video', '{"aweme_id":"7718123830060829966","comments":[{"id":"7718290698076504846","likes":1}],"duration_ms":48000,"handle":"kevin.the.founder","has_transcript":true,"platform":"tiktok","posted_at":"2026-12-11T19:02:33.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7718123830060829966:46e43e846659b2c7","comment":"monid:/free/tiktok/comments:7718123830060829966:9ab111242b64e5db","transcript":"monid:/free/tiktok/transcript:7718123830060829966:557c0f8c9c3b6e3e"},"statistics":{"comments":3,"likes":33,"shares":1,"views":615}}'::jsonb, '1fc70bb5be32ce878d6aaffbddafdb2596b9368f2549db1662929cd5eca3e60e', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7718123830060829966:46e43e846659b2c7'), 'missing harvest_request monid:/free/tiktok/search:7718123830060829966:46e43e846659b2c7')::bigint, 'kevin.the.founder', 'https://www.tiktok.com/@kevin.the.founder')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7636242311822822686:72086da1dda4d9be', 'monid', '/free/tiktok/search', '{"handle":"bklynmavens","post_id":"7636242311822822686","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7636242311822822686:af9a17395dfcc674', 'monid', '/free/tiktok/transcript', '{"post_id":"7636242311822822686"}'::jsonb, '01MA3GGJ5QS8KBNXTVJXMR8Q8K', '2026-12-18T02:43:21.475Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7636242311822822686:77fa1c347a3aee7e', 'monid', '/free/tiktok/comments', '{"post_id":"7636242311822822686"}'::jsonb, '01MA3GGQT024XKEVYDEQRGJDM2', '2026-12-18T02:43:24.948Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7649613190275370253:b0e6f32eb03e33d6', 'monid', '/free/tiktok/search', '{"handle":"romanticaaaaa","post_id":"7649613190275370253","query":"laptop cafe bushwick"}'::jsonb, '01MA3FQX7P8R7ZKDGMRWG2KZC5', '2026-12-18T02:29:55.126Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7649613190275370253:b14091f5a2046333', 'monid', '/free/tiktok/transcript', '{"post_id":"7649613190275370253"}'::jsonb, '01MA3GGTKEJYNDD9H1VWJPHD7D', '2026-12-18T02:43:28.686Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7649613190275370253:2450b6382e9bb1cb', 'monid', '/free/tiktok/comments', '{"post_id":"7649613190275370253"}'::jsonb, '01MA3GGY93TB6VHG11E01XZC9P', '2026-12-18T02:43:31.872Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7657223154883972382:8f578a2ff8f67015', 'monid', '/free/tiktok/search', '{"handle":"yolieashley","post_id":"7657223154883972382","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7657223154883972382:8a623a1ac62d2792', 'monid', '/free/tiktok/transcript', '{"post_id":"7657223154883972382"}'::jsonb, '01MA3GH1DZ6FPJKXV92P4X0020', '2026-12-18T02:43:35.364Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7657223154883972382:80541e954d6472ef', 'monid', '/free/tiktok/comments', '{"post_id":"7657223154883972382"}'::jsonb, '01MA3GH4Y3SV4TN06PGWBN62EE', '2026-12-18T02:43:38.066Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@bklynmavens/video/7636242311822822686', null::bigint, 'This might be your new favorite neighborhood spot in prospect heights.  dilly Dally is a coworking cafe, community hub, and giving “i''m definitely staying longer than i planned” energy.  They have wif', 'This might be your new favorite neighborhood spot in prospect heights.  dilly Dally is a coworking cafe, community hub, and giving “i''m definitely staying longer than i planned” energy.  They have wifi, outlets, genuinely good food, and a super friendly staff? say less! whether you''re working, studying, or just vibing with a friend (or your mom, apparently)—this is it. If you are in the neighborhood or looking for a new place to check out. Definitely stop by Dilly Dally  #Brooklyn #coworkspace #cafe #nyc #prospectheights

Transcript:
So I found the best place to co work and study in Prospect Heights.
It''s called Dilly Dally, and honestly,
it feels less like a cafe
and more like your favorite neighborhood spot
that just happens to have really good food,
really good coffee, and good drinks.
So obviously the food is incredible,
but what really got me is the vibe.
Wi-Fi outlets, music,
and a great outdoor space.
It''s literally designed for people who want to stay a while.
The staff are super friendly,
and you can run into some cool people.
My mom even stopped by to say hello,
and I invited a friend to co work with me.
Is that neighborhood home base everyone''s actually looking for?
My mom and I both ordered a salad and shared a chicken sandwich,
which were both amazing. They serve coffee,
cocktails, and a homemade lemonade that''s literally perfect.
So if you''re in Prospect Heights looking for a cool place to co work,
definitely check out Dilly Dally.

Comments:
Okay their tuna salad sandwich with a touch of anchovy is so good 😊 loved tha they went from restaurant to counter service!
Pls delete this, coworking spaces are so hard to find these days 😭😭😭😭
I love this place sm 🥰
Yesss, I need more places with food! I hate leaving when I''m in flow
Just moved to the neighborhood! Have to try!?
Wait I love the name!
Thanks this is right by me!
love this spot!
Thanks, will add to my list to visit soon🌹
How fun
This is my dream!!! A place I can work and EATTTT
This looks so cozy and cool
Yesss
Black owned?', '2026-05-05T03:20:32.000Z'::timestamptz, 'video', '{"aweme_id":"7636242311822822686","comments":[{"id":"7636364334063420191","likes":5},{"id":"7638281637386748703","likes":7},{"id":"7636874229857796877","likes":0},{"id":"7636555669562360606","likes":0},{"id":"7637705497047991070","likes":0},{"id":"7636766696745616158","likes":0},{"id":"7637493461768389390","likes":0},{"id":"7636812329174598430","likes":0},{"id":"7636549914479395597","likes":0},{"id":"7637494260728447758","likes":0},{"id":"7637082347870880526","likes":1},{"id":"7636322112482968351","likes":0},{"id":"7636439985877353247","likes":0},{"id":"7636250392946983693","likes":1}],"duration_ms":58000,"handle":"bklynmavens","has_transcript":true,"platform":"tiktok","posted_at":"2026-05-05T03:20:32.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7636242311822822686:72086da1dda4d9be","comment":"monid:/free/tiktok/comments:7636242311822822686:77fa1c347a3aee7e","transcript":"monid:/free/tiktok/transcript:7636242311822822686:af9a17395dfcc674"},"statistics":{"comments":20,"likes":1516,"shares":339,"views":24799}}'::jsonb, '0e2df7e91a2a5f37ed7076fc9524cc8abe503c8d988f5d4815e55847f25bdc83', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7636242311822822686:72086da1dda4d9be'), 'missing harvest_request monid:/free/tiktok/search:7636242311822822686:72086da1dda4d9be')::bigint, 'bklynmavens', 'https://www.tiktok.com/@bklynmavens'),
('video', 'tiktok', 'https://www.tiktok.com/@romanticaaaaa/video/7649613190275370253', null::bigint, 'so much seating and so many outlets! The perfect work from home cafe in Woodside, Queens #wfh #nyccafe #laptopfriendly #queens #nyc', 'so much seating and so many outlets! The perfect work from home cafe in Woodside, Queens #wfh #nyccafe #laptopfriendly #queens #nyc

Transcript:
There''s so much
seating
and so many outlets.
They''re also attached
laundromat
that''s super cute,
by the way
And they also have
a shelf
for book exchanges.
But the best part
is that it is huge.
We walked
to the back
and there''s a wine cellar
cozier seating area
and an outdoor space
which was
actually enclosed,
had AC
and also outlets (!!)
And not to forget
their food
so
good.
We got
the double pork buns
double empanadas.
10 out of 10.
will be back.

Comments:
Is this study friendly zone?
going to give it a try
Weird to just say “Queens” like it''s not bigger than most cities
FYP too local now lol I love this place!!
Literally just went here Tuesday.
Name of this cafe in QUEENS ?
I go here all the time for content planning days and I recommend the tiramisu latte 😍♥️
my local spot💗
It''s so good.
Whhaaatttt - is this in Woodside?
And the drinks at every good
My favvvvvv
need to visit! 🤩
10/10 take me
Omg so cute - definitely need to visit
omggggg gotta go
Omggg how cute. And I love so close
we need more of this!
Lol I was just there today
where in Queens 🤔', '2026-06-10T04:06:12.000Z'::timestamptz, 'video', '{"aweme_id":"7649613190275370253","comments":[{"id":"7650686137774752525","likes":4},{"id":"7675579800022483742","likes":5},{"id":"7650111081386640142","likes":38},{"id":"7649981988548903694","likes":3},{"id":"7650023786365272846","likes":2},{"id":"7649910151256621855","likes":1},{"id":"7662436888116445982","likes":0},{"id":"7675560522225795871","likes":2},{"id":"7650727621571314445","likes":0},{"id":"7649776563315163934","likes":0},{"id":"7650001202575868685","likes":2},{"id":"7650737409445511949","likes":0},{"id":"7655007328530301709","likes":0},{"id":"7649615024311239454","likes":5},{"id":"7649620731894579998","likes":2},{"id":"7650290598481658637","likes":1},{"id":"7655833050341720845","likes":0},{"id":"7649937436366537486","likes":0},{"id":"7673930004766311199","likes":0},{"id":"7650630675801064222","likes":0}],"duration_ms":29000,"handle":"romanticaaaaa","has_transcript":true,"platform":"tiktok","posted_at":"2026-06-10T04:06:12.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7649613190275370253:b0e6f32eb03e33d6","comment":"monid:/free/tiktok/comments:7649613190275370253:2450b6382e9bb1cb","transcript":"monid:/free/tiktok/transcript:7649613190275370253:b14091f5a2046333"},"statistics":{"comments":43,"likes":3573,"shares":949,"views":54587}}'::jsonb, '2ac493a6207a3a67d7f785096762925448316578bef6e3984ac707792c2b73ce', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7649613190275370253:b0e6f32eb03e33d6'), 'missing harvest_request monid:/free/tiktok/search:7649613190275370253:b0e6f32eb03e33d6')::bigint, 'romanticaaaaa', 'https://www.tiktok.com/@romanticaaaaa'),
('video', 'tiktok', 'https://www.tiktok.com/@yolieashley/video/7657223154883972382', null::bigint, 'I found the cutest wfh space in Brooklyn @Island Java Bk 💚 #wfh #nyccafes #cafe #nyc', 'I found the cutest wfh space in Brooklyn @Island Java Bk 💚 #wfh #nyccafes #cafe #nyc

Transcript:
If you''re anything like me,
sometimes you need a space where you can collect your thoughts
and run your business. So I''m heading to Island Java B K.
Because the life of a boss is hard,
and I need a space where I can work and clear my thoughts
while answering my emails and signing these deals.
Island Java is located 4 3 0 1 church Avenue,
around the corner on 43rd.
And they have such a delectable menu.
So if you''re ever looking for a place to work from home
and you just need to get out,
get a little sweet treat, and,
of course, run a business to become a multi millionaire like yours truly,
stop at Island B K. Tell Celine I said hi.
Of course. And you better tell them your cousin Yolie sent you. Period.
But anyways, cousins,
I love you. We talk later.

Comments:
Definitely needed to see this 😍
Yepppp saving this!
Ouu you thick 😍', '2026-06-30T16:16:47.000Z'::timestamptz, 'video', '{"aweme_id":"7657223154883972382","comments":[{"id":"7657233774338949919","likes":1},{"id":"7657230196563690270","likes":1},{"id":"7657321259198497549","likes":1}],"duration_ms":45000,"handle":"yolieashley","has_transcript":true,"platform":"tiktok","posted_at":"2026-06-30T16:16:47.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7657223154883972382:8f578a2ff8f67015","comment":"monid:/free/tiktok/comments:7657223154883972382:80541e954d6472ef","transcript":"monid:/free/tiktok/transcript:7657223154883972382:8a623a1ac62d2792"},"statistics":{"comments":6,"likes":174,"shares":14,"views":3069}}'::jsonb, '140b910dbffaf632656c81a8f052baa164da36b1b77bcaff00bdaa70def22880', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7657223154883972382:8f578a2ff8f67015'), 'missing harvest_request monid:/free/tiktok/search:7657223154883972382:8f578a2ff8f67015')::bigint, 'yolieashley', 'https://www.tiktok.com/@yolieashley')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7658053142172421389:8a7fdca88be87fed', 'monid', '/free/tiktok/search', '{"handle":"jasjoliee","post_id":"7658053142172421389","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7658053142172421389:c86eab499fa999d2', 'monid', '/free/tiktok/transcript', '{"post_id":"7658053142172421389"}'::jsonb, '01MA3GG4BT5D033167HWWJQBMV', '2026-12-18T02:43:05.190Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7658053142172421389:9f0bb8de1413f2d1', 'monid', '/free/tiktok/comments', '{"post_id":"7658053142172421389"}'::jsonb, '01MA3GG7ATTBVE4365SB2Q5Y09', '2026-12-18T02:43:08.009Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7672578516210240798:09f813687e05e5be', 'monid', '/free/tiktok/search', '{"handle":"pamelaxrojas","post_id":"7672578516210240798","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7672578516210240798:ee803ef6878f6242', 'monid', '/free/tiktok/transcript', '{"post_id":"7672578516210240798"}'::jsonb, '01MA3GGA2752CG8CGXB9D5X24X', '2026-12-18T02:43:11.810Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7672578516210240798:58aac4819f69d840', 'monid', '/free/tiktok/comments', '{"post_id":"7672578516210240798"}'::jsonb, '01MA3GGDWNS33C2QNB3SQKSFAF', '2026-12-18T02:43:16.182Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7704816907316104479:0aa3c7d69f114791', 'monid', '/free/tiktok/search', '{"handle":"thedivinejournaphobe","post_id":"7704816907316104479","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7704816907316104479:54458c8237c4c269', 'monid', '/free/tiktok/transcript', '{"post_id":"7704816907316104479"}'::jsonb, '01MA3GH7EP4FDKDEB11Y49TQ9P', '2026-12-18T02:43:41.319Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7704816907316104479:263b9d7d2e2ff68d', 'monid', '/free/tiktok/comments', '{"post_id":"7704816907316104479"}'::jsonb, '01MA3GHAKCVM9VHT9WFNX29T4D', '2026-12-18T02:43:44.200Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@jasjoliee/video/7658053142172421389', null::bigint, 'Found one of the cutest cafés in Flushing, Queens ☕️🤍 If you''re looking for a unique café experience, @Caphe Den NYC is definitely worth adding to your list. They can print any photo you want onto you', 'Found one of the cutest cafés in Flushing, Queens ☕️🤍 If you''re looking for a unique café experience, @Caphe Den NYC is definitely worth adding to your list. They can print any photo you want onto your coffee or matcha (yes, I chose multiple pictures of myself 😂), and the space is so cozy and aesthetic. My favorite drink was the coconut water with egg cream—it sounded unexpected, but it ended up being so refreshing and easily my favorite thing I tried. Definitely adding this one to my list of NYC gems. Would you get your face printed on your drink? 👀 #NYCCafes #CafeTok #QueensNYC #HiddenGemsNYC #nycfood

Transcript:
If you''re a little full yourself like me,
this cafe is literally perfect for you.
So I visited Cafe Den, a cute and intimate Vietnamese cafe
and Flushing that also prints any picture you want on your coffee.
They have a wide range of coffee,
matcha, and even coconut water drinks that you can choose from.
So I put in my order, sent my pictures to the QR code,
and now it''s time to try them.
Giving very much my world,
my rules, my face. Yeah.
First drink we''re trying is the banana cream matcha latte
with oat milk. The banana cream was tea.
It was literally so good. Now the matcha.
The matcha was real matcha.
It really had me second guessing whether I like matcha or not.
But the girls that like matcha.
This is for you. And drink is the coconut water with egg cream.
And I know it sounds strange,
but it was so good, and it may be my fave out of the three.
Like, I don''t even know how to explain it.
This combo eats. And it was also very refreshing.
10 out of 10, recommend.
Third drink I tried was the strawberry oat milk latte
with sea salt cream. At this one I can get with.
I could tell the strawberries were fresh and not just the syrup.
This one was my second fave for sure.
This is the drink you get when you need to pick me up
when you got business. To that.
Vietnamese coffee is strong, child.
One thing I''ll say is all of the cream flavors were bomb.
But if I had to choose a drink,
it''ll definitely be the coconut water.
This is the perfect spot for a girls day,
solo day or even remote work.
Please check them out. Yet another great experience collected. Thank you.

Comments:
thank you for coming!!
Ouuuu I''m there 😍😍😍
So cute 🥰💐
Slayyy
😍😍😍
How much?
Too cute! Also where is your set from? It''s adorable!', '2026-07-02T21:57:37.000Z'::timestamptz, 'video', '{"aweme_id":"7658053142172421389","comments":[{"id":"7664814711858381598","likes":2},{"id":"7659862302514316062","likes":3},{"id":"7658204347259929375","likes":1},{"id":"7665556872116192031","likes":1},{"id":"7658104186752844575","likes":1},{"id":"7660362282577232653","likes":2},{"id":"7658114049254933278","likes":4}],"duration_ms":71000,"handle":"jasjoliee","has_transcript":true,"platform":"tiktok","posted_at":"2026-07-02T21:57:37.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7658053142172421389:8a7fdca88be87fed","comment":"monid:/free/tiktok/comments:7658053142172421389:9f0bb8de1413f2d1","transcript":"monid:/free/tiktok/transcript:7658053142172421389:c86eab499fa999d2"},"statistics":{"comments":13,"likes":486,"shares":426,"views":14007}}'::jsonb, 'c5108a388da9f132c8e86183d851e4f9cd99e63b2ec2d1204ef03de9434264ab', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7658053142172421389:8a7fdca88be87fed'), 'missing harvest_request monid:/free/tiktok/search:7658053142172421389:8a7fdca88be87fed')::bigint, 'jasjoliee', 'https://www.tiktok.com/@jasjoliee'),
('video', 'tiktok', 'https://www.tiktok.com/@pamelaxrojas/video/7672578516210240798', null::bigint, 'Cafe: The Wells Coffee in Flushing 📍 Person coffee preference: strong but sweet | not super milky or light  I also like coconut anything lol #nyccafe #icedlatte', 'Cafe: The Wells Coffee in Flushing 📍 Person coffee preference: strong but sweet | not super milky or light  I also like coconut anything lol #nyccafe #icedlatte

Transcript:
It is a million degrees in New York today,
and I haven''t had my coffee yet.
I''m probably dehydrated from yesterday''s activities.
One of my favorite coffees I''ve been getting
when I have to come get work done,
which is what I''m gonna go do today,
is this coconut latte from the Well.
Coffee isn''t flushing. I''ve been so obsessed.
I literally live on, like,
the other side of Queens, which is, like,
maybe, like,
18 minutes, 20 minutes.
And I find myself constantly, like,
you know what? I''m about to just drive out there,
like, even when I don''t have anything to do over here.
Luckily, today,
I do have some stuff to get done on this side of town,
so I''m definitely gonna get myself a little latte

Comments:
Girlll, as someone who loves coconut latte as well try the one from Micco Cafe in Bayside! I think about it all the time. Lol
please go try the toasted coconut caramel latte at Juns Gelato! SO GOOD
Girl you have to try 787 coconut coffee, coquito coffee... I also love anything coconut & its TDF. First had it in PR not realizing they have locations in NYC. It is a bit of a hike from Queens but if you''re ever in the city def check them out! Also, what camera are you using to record this?!!!
I really love the coconut matcha from Caphe Den! Highly recommend if you haven''t tried it yet
Try the black sesame cream latte or banana milk latte at Cafe W about 12 blocks from there
These cafes are sleeeeeeeeeping on coconut lattes and I need them to get on the fuckin bandwagon. We won''t want banana we want COCONUT
omg stop that place is my favorite right next door is a salvadoran place it''s so yummy
Looks so good!! Do you know if the place is laptop friendly?
good silly dwink! 🔥
Yum! I love Flushing it''s so nostalgic for me. I want to try this. ☕️
Omfg I came here for matcha!! So delicious
I live in Astoria I will take a drive I love coconut is it good
Ooof need one, once I''m of bed rest I''m out there love anything coconut !
As you should!! Is parking good?
I need to tryyyyyy
🥰🥰🥰', '2026-08-11T01:23:41.000Z'::timestamptz, 'video', '{"aweme_id":"7672578516210240798","comments":[{"id":"7672857783661921054","likes":25},{"id":"7672911142075122445","likes":4},{"id":"7717305040160424717","likes":0},{"id":"7673493159601537806","likes":4},{"id":"7672970080027722526","likes":3},{"id":"7672931453835215646","likes":7},{"id":"7681050899686556430","likes":0},{"id":"7673171030639199007","likes":2},{"id":"7680958603004805919","likes":0},{"id":"7672970843144373023","likes":4},{"id":"7674672853968012062","likes":0},{"id":"7672954999370351374","likes":0},{"id":"7672825935691383582","likes":0},{"id":"7672951998367925005","likes":1},{"id":"7672867874297856799","likes":1},{"id":"7673213019854308126","likes":0}],"duration_ms":48000,"handle":"pamelaxrojas","has_transcript":true,"platform":"tiktok","posted_at":"2026-08-11T01:23:41.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7672578516210240798:09f813687e05e5be","comment":"monid:/free/tiktok/comments:7672578516210240798:58aac4819f69d840","transcript":"monid:/free/tiktok/transcript:7672578516210240798:ee803ef6878f6242"},"statistics":{"comments":31,"likes":1310,"shares":181,"views":17949}}'::jsonb, 'd4cb4394d4ead357f5bb55448f8005b3702a529ecf34f3edcce4988c865074d0', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7672578516210240798:09f813687e05e5be'), 'missing harvest_request monid:/free/tiktok/search:7672578516210240798:09f813687e05e5be')::bigint, 'pamelaxrojas', 'https://www.tiktok.com/@pamelaxrojas'),
('video', 'tiktok', 'https://www.tiktok.com/@thedivinejournaphobe/video/7704816907316104479', null::bigint, 'My first two study spots where I was able to get work done and explore. Off Grids Commons and The Oasis Cafe, both located in Flushing, NYC. #Queens #studywithme #graduatestudent #nyc #nycfood', 'My first two study spots where I was able to get work done and explore. Off Grids Commons and The Oasis Cafe, both located in Flushing, NYC. #Queens #studywithme #graduatestudent #nyc #nycfood

Transcript:
Welcome to my New York City study series
where I show you the places that I''m studying at
as a graduate student pursuing her MSW.
This is off grades.
It was a very small cafe where I ordered a Uber ube matcha latte
and I was able to get some work done here.
But it was so small
and I was so happy to go to the Oasis that you see here,
which was a much better choice.
It was very spacious and a nice experience overall.
When I entered,
they were able to seat me somewhere that was private and secluded,
which is what I usually will prefer when I''m alone.
I ordered a white peach sangria,
which I finished. It was really good
and I was able to get some more assignments done
while waiting for my food.
This is what the space look like
and I was also able to connect to Wi-Fi,
which was very helpful.
I ordered pizza to keep it simple.
First a Margarita. I did not like it so I ordered another pizza,
which is a mushroom truffle butter pizza with arugula.
Much better choice.
After that, I packed it up and went back to my Airbnb.

Comments:
Oasis is not for food but drinks and desserts, YW
Oasis has a very long history and has been around FOREVERRR. Amazing spot
In my neighborhood 🔥🔥🔥', '2026-11-05T22:24:46.000Z'::timestamptz, 'video', '{"aweme_id":"7704816907316104479","comments":[{"id":"7705037735719486239","likes":1},{"id":"7710859854924202766","likes":0},{"id":"7711461036810306334","likes":0}],"duration_ms":77000,"handle":"thedivinejournaphobe","has_transcript":true,"platform":"tiktok","posted_at":"2026-11-05T22:24:46.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7704816907316104479:0aa3c7d69f114791","comment":"monid:/free/tiktok/comments:7704816907316104479:263b9d7d2e2ff68d","transcript":"monid:/free/tiktok/transcript:7704816907316104479:54458c8237c4c269"},"statistics":{"comments":5,"likes":123,"shares":11,"views":2481}}'::jsonb, 'bd5deb4b5d45279c9d03e276839213d4a40211e106de7e2af4229a2b579af9d9', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7704816907316104479:0aa3c7d69f114791'), 'missing harvest_request monid:/free/tiktok/search:7704816907316104479:0aa3c7d69f114791')::bigint, 'thedivinejournaphobe', 'https://www.tiktok.com/@thedivinejournaphobe')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7611282219021159694:762dda80d97268b3', 'monid', '/free/tiktok/search', '{"handle":"eathaochows","post_id":"7611282219021159694","query":"study cafe flushing queens"}'::jsonb, '01MA3FR44X2TZBRY5E82T0R1GM', '2026-12-18T02:30:01.753Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7611282219021159694:c3f71d0dcc87c2be', 'monid', '/free/tiktok/transcript', '{"post_id":"7611282219021159694"}'::jsonb, '01MA3KD08YMYVRSJ0X6CNMVKA5', '2026-12-18T03:33:49.705Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7611282219021159694:5604acd53d7a9e4f', 'monid', '/free/tiktok/comments', '{"post_id":"7611282219021159694"}'::jsonb, '01MA3KD4FY0D706EB9YTZCC7EB', '2026-12-18T03:33:53.072Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7620768938871328013:f366fb64ed661741', 'monid', '/free/tiktok/search', '{"handle":"nycviews.__","post_id":"7620768938871328013","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7620768938871328013:8ffc77f668b2eddf', 'monid', '/free/tiktok/transcript', '{"post_id":"7620768938871328013"}'::jsonb, '01MA3KC7PAMQWJZGCW7KVEEPP7', '2026-12-18T03:33:24.584Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7620768938871328013:38258e11102b9ed1', 'monid', '/free/tiktok/comments', '{"post_id":"7620768938871328013"}'::jsonb, '01MA3KCC674M64ZX71FKKH07ZP', '2026-12-18T03:33:27.719Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7629086535522012446:0924d15c73a1eae5', 'monid', '/free/tiktok/search', '{"handle":"lolik_m","post_id":"7629086535522012446","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7629086535522012446:f90ea0ffc4fa3dee', 'monid', '/free/tiktok/comments', '{"post_id":"7629086535522012446"}'::jsonb, '01MA3KCWAYEGKGZHZXA8SVFGP4', '2026-12-18T03:33:45.261Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7651740701419523341:b1f530c366c7cbee', 'monid', '/free/tiktok/search', '{"handle":"lickthatplateclean","post_id":"7651740701419523341","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7651740701419523341:6f528f92910d9f47', 'monid', '/free/tiktok/transcript', '{"post_id":"7651740701419523341"}'::jsonb, '01MA3KE03CFPGFK7BXJGQRCF6J', '2026-12-18T03:34:21.125Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7651740701419523341:ab3ee76265107f90', 'monid', '/free/tiktok/comments', '{"post_id":"7651740701419523341"}'::jsonb, '01MA3KE36333XH0SH65V56QJQJ', '2026-12-18T03:34:25.430Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@eathaochows/video/7611282219021159694', null::bigint, 'Come with me to this new café in Flushing called café W. It is a huge space with a large selection of pastries desserts, sandwiches, and coffee. The café has a cute orange hat theme going on. The shop', 'Come with me to this new café in Flushing called café W. It is a huge space with a large selection of pastries desserts, sandwiches, and coffee. The café has a cute orange hat theme going on. The shop is two floors and there is plenty of space to have meetings to do work, or to study. My friends and I stayed here for a whole day and we had plenty to eat plenty of space good Wi-Fi and super cold air conditioning. I would definitely come again! CAFE W 📍35-29 154th St, Queens, NY 11354 Follow along for more Flushing foods! #flushing #flushingny #flushingfood #flushingeats

Transcript:
Come with me to Cafe W, a new cafe in Flushing.
You walk in and you''re greeted to an enormous space
decorated with gray tones and bright oranges.
I looked around and saw tons of different pastries,
both savory and sweet,
and really cute desserts like this weird long face. Just.
They also have tons of drinks on the menu,
but I wasn''t in the mood for anything special.
So instead I just got a simple bread and an iced latte,
which actually tasted really good.
I went up the stairs
and I found another huge and beautifully decorated space
with tons of tea cables,
daylight outlets and good Wi-Fi.
I actually stayed there for a few hours and got a lot of work done.
I''d actually really recommend this place to do work,
to study and to catch up with friends. The end.

Comments:
It''s been here for 2 years', '2026-02-26T21:02:23.000Z'::timestamptz, 'video', '{"aweme_id":"7611282219021159694","comments":[{"id":"7611472264399340319","likes":4}],"duration_ms":36000,"handle":"eathaochows","has_transcript":true,"platform":"tiktok","posted_at":"2026-02-26T21:02:23.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7611282219021159694:762dda80d97268b3","comment":"monid:/free/tiktok/comments:7611282219021159694:5604acd53d7a9e4f","transcript":"monid:/free/tiktok/transcript:7611282219021159694:c3f71d0dcc87c2be"},"statistics":{"comments":2,"likes":68,"shares":25,"views":3671}}'::jsonb, '105c01dfbefdfc2607cfebcc07b36eee193b218c82bec2040e95c042b1a87221', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7611282219021159694:762dda80d97268b3'), 'missing harvest_request monid:/free/tiktok/search:7611282219021159694:762dda80d97268b3')::bigint, 'eathaochows', 'https://www.tiktok.com/@eathaochows'),
('video', 'tiktok', 'https://www.tiktok.com/@nycviews.__/video/7620768938871328013', null::bigint, 'With incredible outdoor space this cafe is perfect for your next WFH day with beautiful weather.  Intelligentsia is a cafe located in the High Line Hotel in Chelsea New York City. Offering sweet treat', 'With incredible outdoor space this cafe is perfect for your next WFH day with beautiful weather.  Intelligentsia is a cafe located in the High Line Hotel in Chelsea New York City. Offering sweet treats and current seasonal options like thier hōjicha latte. — [ #nychiddencafe #nycwfh #laptopfriendlycafe #wfhcafe #nyccafe ]

Transcript:
With coffee shops all over New York City,
I''m always looking for a new one to try,
and this one actually caught my attention just by walking by.
The Highland Hotel in Midtown is hiding away Intelligentsia,
a little cafe with some great eats and great drink options.
They of course do seasonals
and right now they have a hōjicha latte that was very,
very good. And then as a sweet treat,
I tried their pumpkin bread and blueberry muffin.
Out of the two, the blueberry muffin was my favourite.
Either way, super cute
and a lot of outdoor space if you wanna come here,
work on your laptop
and just have somewhere to sit outside in this beautiful weather.

Comments:
This is on my summer list!!
Omg u love this spot, I didn''t get coffee I get wine😅
This looks so good 😍', '2026-03-24T10:37:19.000Z'::timestamptz, 'video', '{"aweme_id":"7620768938871328013","comments":[{"id":"7620784071345554189","likes":1},{"id":"7621995436257903391","likes":1},{"id":"7620907257710428950","likes":1}],"duration_ms":29000,"handle":"nycviews.__","has_transcript":true,"platform":"tiktok","posted_at":"2026-03-24T10:37:19.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7620768938871328013:f366fb64ed661741","comment":"monid:/free/tiktok/comments:7620768938871328013:38258e11102b9ed1","transcript":"monid:/free/tiktok/transcript:7620768938871328013:8ffc77f668b2eddf"},"statistics":{"comments":5,"likes":80,"shares":10,"views":2041}}'::jsonb, 'b5db7a66126f09d2bc5305cc72017f46d9fa214e02a1f603169296f8562c2873', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7620768938871328013:f366fb64ed661741'), 'missing harvest_request monid:/free/tiktok/search:7620768938871328013:f366fb64ed661741')::bigint, 'nycviews.__', 'https://www.tiktok.com/@nycviews.__'),
('video', 'tiktok', 'https://www.tiktok.com/@lolik_m/video/7629086535522012446', null::bigint, 'POV: you just found the prettiest WFH café in Brooklyn ☕️✨ and suddenly you''re productive again Cozy and good food 💛 Milk & Homey 🐝🍯 #wfh #brooklyn #aestheticcafe #nycwfh #workfromhome', 'POV: you just found the prettiest WFH café in Brooklyn ☕️✨ and suddenly you''re productive again Cozy and good food 💛 Milk & Homey 🐝🍯 #wfh #brooklyn #aestheticcafe #nycwfh #workfromhome

Comments:
Update on my experience: While I initially enjoyed the space, recent visits were disappointing. I faced long service delays, and today everybody was asked to leave earlier than the posted hours. Additionally, they enforce a no-laptop policy even when the space is empty. Overall, the staff could benefit from training.
And food there is not good unfortunately, I like other locations of milk and honey more
I waited for 35 min for my food to come and only mine was brought to the table my bf waited even longer. And the floor was dirty you could clearly see hair and dust on the floor and at the bathroom the shoes would stick to the floor it was disgusting
I''m not even being dramatic but my jaw DROPPED 🥹
OMG🫶😍
They don''t want people working here', '2026-04-15T20:32:30.000Z'::timestamptz, 'video', '{"aweme_id":"7629086535522012446","comments":[{"id":"7631372111857550111","likes":22},{"id":"7632537572724392717","likes":6},{"id":"7633897808928752414","likes":4},{"id":"7630331940190012191","likes":1},{"id":"7646196958851760910","likes":1},{"id":"7698784695165535007","likes":0}],"duration_ms":27000,"handle":"lolik_m","has_transcript":false,"platform":"tiktok","posted_at":"2026-04-15T20:32:30.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7629086535522012446:0924d15c73a1eae5","comment":"monid:/free/tiktok/comments:7629086535522012446:f90ea0ffc4fa3dee"},"statistics":{"comments":9,"likes":1151,"shares":284,"views":34221}}'::jsonb, '38dd6a43de6decf452d833cbe1fde4e5b633adfe9c494e39abbfd75ae96c3470', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7629086535522012446:0924d15c73a1eae5'), 'missing harvest_request monid:/free/tiktok/search:7629086535522012446:0924d15c73a1eae5')::bigint, 'lolik_m', 'https://www.tiktok.com/@lolik_m'),
('video', 'tiktok', 'https://www.tiktok.com/@lickthatplateclean/video/7651740701419523341', 13::bigint, 'WORK FRIENDLY CAFES IN NYC: EPISODE 1 4 late night cafes that I love! 👩🏻‍💻 follow @lickthatplateclean for episode 2 😎🤞 #wfh #workfriendly #laptopfriendly #nyccafe', 'WORK FRIENDLY CAFES IN NYC: EPISODE 1 4 late night cafes that I love! 👩🏻‍💻 follow @lickthatplateclean for episode 2 😎🤞 #wfh #workfriendly #laptopfriendly #nyccafe

Transcript:
Let me save your time
and reveal all my favorite work friendly cafes in New York City.
For episode 1 we are talking about late night work friendly cafes.
Starting simple, Georgie''s Cafe and bar
is a staple work friendly spot on the Lower East Side.
They have Wi-Fi charging at every seat,
a restroom, they''re laptop friendly,
and it''s actually above a climbing gym.
They are open until eight PM every day except six 30 PM on Sundays.
Next is one of my favorites,
Mo Cafe, which is in Hell''s Kitchen Times Square area.
This is open every day until 12:00am.
It''s laptop friendly, Wi Fi charging,
and there''s a restroom. There''s tons of seating and tables.
Another one of my favorite cafes
right around the corner is Kamara Yemen Coffee.
They are also laptop friendly,
have charging, Wi Fi and restroom,
and they are open until eleven PM every day and 1:00am on weekends.
And lastly is Indigo Coffee which is in Midtown East.
They have Wi Fi, they''re laptop friendly,
have restroom and charging,
and tons of seating and tables as well.
For more work friendly cafes in New York City,
follow along for Episode 2.

Comments:
Is @MOKAFÉ laptop friendly during the weekend?
Any in midtown or ues ?
Are these all laptop friendly on weekends?
Dude, I thought you said late night??
best recs 💪💪
Ty for thisss
Ty!!!
Def gonna check these out! Thank youuu', '2026-06-15T21:42:31.000Z'::timestamptz, 'video', '{"aweme_id":"7651740701419523341","comments":[{"id":"7666289924614177550","likes":1},{"id":"7656658134803170079","likes":3},{"id":"7718430302780474125","likes":0},{"id":"7699628544682722078","likes":6},{"id":"7651743348466647822","likes":1},{"id":"7703972497024746271","likes":0},{"id":"7710994919527727885","likes":0},{"id":"7654620872947712781","likes":3}],"duration_ms":53000,"handle":"lickthatplateclean","has_transcript":true,"platform":"tiktok","posted_at":"2026-06-15T21:42:31.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7651740701419523341:b1f530c366c7cbee","comment":"monid:/free/tiktok/comments:7651740701419523341:ab3ee76265107f90","transcript":"monid:/free/tiktok/transcript:7651740701419523341:6f528f92910d9f47"},"statistics":{"comments":12,"likes":1308,"shares":262,"views":39930}}'::jsonb, '319a5e2c8cf1a6f59d4312f14cc39b76c25ad213142912fb3fa98bf6e0585aaf', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7651740701419523341:b1f530c366c7cbee'), 'missing harvest_request monid:/free/tiktok/search:7651740701419523341:b1f530c366c7cbee')::bigint, 'lickthatplateclean', 'https://www.tiktok.com/@lickthatplateclean')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

insert into harvest_requests (request_key, provider, capability, query_or_params, external_request_id, fetched_at, credits, factory_task_id, factory_run_id)
values
('monid:/free/tiktok/search:7692481875494915358:2d2178c60002b003', 'monid', '/free/tiktok/search', '{"handle":"mariehilbertt","post_id":"7692481875494915358","query":"laptop friendly cafe chelsea nyc"}'::jsonb, '01MA3FQAFE4W5SXDBPS1SW6NRB', '2026-12-18T02:29:35.569Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7692481875494915358:f72ce1a5ba6d0c2c', 'monid', '/free/tiktok/transcript', '{"post_id":"7692481875494915358"}'::jsonb, '01MA3KDS6VG07XT20ZC4CEQA49', '2026-12-18T03:34:14.503Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7692481875494915358:4315315f20f32d12', 'monid', '/free/tiktok/comments', '{"post_id":"7692481875494915358"}'::jsonb, '01MA3KDWNNCY28X51PDK3YT2PT', '2026-12-18T03:34:17.853Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7695630454971583757:4c989234694f3042', 'monid', '/free/tiktok/search', '{"handle":"aminakhamm","post_id":"7695630454971583757","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7695630454971583757:b0f525a07f197462', 'monid', '/free/tiktok/comments', '{"post_id":"7695630454971583757"}'::jsonb, '01MA3KDNHHCEDXJRZ9V5012W9W', '2026-12-18T03:34:10.914Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7703995347755912479:52d8a2b683550434', 'monid', '/free/tiktok/search', '{"handle":"paipaimill","post_id":"7703995347755912479","query":"laptop cafe bushwick"}'::jsonb, '01MA3FQX7P8R7ZKDGMRWG2KZC5', '2026-12-18T02:29:55.126Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7703995347755912479:eac8b6a27c6deba5', 'monid', '/free/tiktok/transcript', '{"post_id":"7703995347755912479"}'::jsonb, '01MA3KCF5679XQ8PY3W3WYYQ22', '2026-12-18T03:33:35.089Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7703995347755912479:5efc65d6167aa7e3', 'monid', '/free/tiktok/comments', '{"post_id":"7703995347755912479"}'::jsonb, '01MA3KCP6NP5BB3H1S306TS8YK', '2026-12-18T03:33:37.712Z'::timestamptz, null, null, null),
('monid:/free/tiktok/search:7714798161016999199:9d4823026ec8731a', 'monid', '/free/tiktok/search', '{"handle":"elizabeth_bittner","post_id":"7714798161016999199","query":"work from cafe brooklyn heights"}'::jsonb, '01MA3FQPB30QK1D67KS9RWWYGF', '2026-12-18T02:29:48.388Z'::timestamptz, null, null, null),
('monid:/free/tiktok/transcript:7714798161016999199:ac2b1a274b12b908', 'monid', '/free/tiktok/transcript', '{"post_id":"7714798161016999199"}'::jsonb, '01MA3KD80DX1WC1M9QTNDYC7EF', '2026-12-18T03:33:58.608Z'::timestamptz, null, null, null),
('monid:/free/tiktok/comments:7714798161016999199:bd19b8f79f79d885', 'monid', '/free/tiktok/comments', '{"post_id":"7714798161016999199"}'::jsonb, '01MA3KDD7HKM0AW0QQE3GCEDZZ', '2026-12-18T03:34:03.406Z'::timestamptz, null, null, null)
on conflict (request_key) do nothing;

insert into documents (source_type, source_name, url, creator_id, title, body, published_at, media_kind, raw_meta, content_hash, harvest_request_id, account_handle, account_url)
values
('video', 'tiktok', 'https://www.tiktok.com/@mariehilbertt/video/7692481875494915358', null::bigint, 'My new favorite wfh spot in Chelsea!!💻🌟💞 #wfhnyc #nyccoffeeshop #chelseacoffeeshop #coffeevlog #nyccoffee', 'My new favorite wfh spot in Chelsea!!💻🌟💞 #wfhnyc #nyccoffeeshop #chelseacoffeeshop #coffeevlog #nyccoffee

Transcript:
I''m on a mission
to find the best work from home spots in New York City,
and today we''re going to Cafe Ambrosia in Chelsea.
This was a random find for me.
Like, literally found her on Google Maps and stumbled in,
and it ended up being one of my favorite coffee shops
I went to this week. There was a super cool vibe in there.
They''re playing great music.
There were tables and spaces for sitting.
There were desks. They also had a lot of fun coffees.
I got the tiramisu latte, which was $10,
but it came with a little lady finger on top,
so I kind of felt like I was getting a snack, too.
They had free and fast Wi-Fi,
a nice, clean bathroom,
and lots of places to sit. Overall.
I definitely will come back here next time I''m in Chelsea.

Comments:
Wait I thought u quit ur job
i just moved here & have been needing some wfh spots !!!! here for this series yay !!
You find the BEST places
looks so cool <33
omg soooo cute
Nice
love it
@sophie 🪽
🥰🥰
Wait this place looks cool
Omg your shirt!! From where?', '2026-10-03T16:38:47.000Z'::timestamptz, 'video', '{"aweme_id":"7692481875494915358","comments":[{"id":"7692511717452153618","likes":1},{"id":"7692495112987722509","likes":2},{"id":"7692896732916826894","likes":0},{"id":"7692724355768173334","likes":0},{"id":"7692850213215814430","likes":0},{"id":"7700783664489366303","likes":0},{"id":"7692903623634748190","likes":0},{"id":"7708959362328445710","likes":0},{"id":"7692712085397979924","likes":0},{"id":"7692823472901145374","likes":1},{"id":"7692644096700433165","likes":3}],"duration_ms":32000,"handle":"mariehilbertt","has_transcript":true,"platform":"tiktok","posted_at":"2026-10-03T16:38:47.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7692481875494915358:2d2178c60002b003","comment":"monid:/free/tiktok/comments:7692481875494915358:4315315f20f32d12","transcript":"monid:/free/tiktok/transcript:7692481875494915358:f72ce1a5ba6d0c2c"},"statistics":{"comments":16,"likes":488,"shares":14,"views":5134}}'::jsonb, 'e805aa56cb2ba55f15f2fb3dee3c269092c0c5ba19dfebef2be359f3fc6ce5cf', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7692481875494915358:2d2178c60002b003'), 'missing harvest_request monid:/free/tiktok/search:7692481875494915358:2d2178c60002b003')::bigint, 'mariehilbertt', 'https://www.tiktok.com/@mariehilbertt'),
('video', 'tiktok', 'https://www.tiktok.com/@aminakhamm/video/7695630454971583757', null::bigint, '📍 dilly dally located in prospect heights. and I think it is the best work from home cafe that encourages you to stay awhile! (breakfast burrito + latte were a 10/10)  #brooklyncafe #brooklynrestauran', '📍 dilly dally located in prospect heights. and I think it is the best work from home cafe that encourages you to stay awhile! (breakfast burrito + latte were a 10/10)  #brooklyncafe #brooklynrestaurants #nycworkfromcafe #nycbrunch

Comments:
Gentrification final boss
It closed permanently
plantasia 🥰
I just want to work from home café with very dim, lighting and Lil to no sunlight, where can I find that?
Unrelated but this was one of my favorite songs in 2023
why is the name so cute
Your content really stood out to us!
On my way! 🥰
Yum
Loveeee
If u want to keep fantastic neighborhood spots accessible and functional to people that live in the neighborhood please consider not dedicating videos abt it to live on tiktok. We want to be able to walk into our spots and get a seat :)', '2026-10-12T04:16:59.000Z'::timestamptz, 'video', '{"aweme_id":"7695630454971583757","comments":[{"id":"7695861970738447134","likes":19},{"id":"7714095191050027789","likes":2},{"id":"7695902534137578271","likes":1},{"id":"7696317402698531615","likes":1},{"id":"7695807001028412191","likes":4},{"id":"7695884197919998734","likes":2},{"id":"7695803456291881780","likes":0},{"id":"7696029640024867615","likes":0},{"id":"7696102661239079711","likes":0},{"id":"7695726913466401566","likes":1},{"id":"7695937898714497806","likes":27}],"duration_ms":13000,"handle":"aminakhamm","has_transcript":false,"platform":"tiktok","posted_at":"2026-10-12T04:16:59.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7695630454971583757:4c989234694f3042","comment":"monid:/free/tiktok/comments:7695630454971583757:b0f525a07f197462"},"statistics":{"comments":20,"likes":3953,"shares":549,"views":30544}}'::jsonb, 'ae4c014009281f36094c2b53da406f42b8c8ef69b6874e6bf3e800f9b2bc44dd', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7695630454971583757:4c989234694f3042'), 'missing harvest_request monid:/free/tiktok/search:7695630454971583757:4c989234694f3042')::bigint, 'aminakhamm', 'https://www.tiktok.com/@aminakhamm'),
('video', 'tiktok', 'https://www.tiktok.com/@paipaimill/video/7703995347755912479', null::bigint, 'Today''s study spot came as a recommendation from @Ariel Lee  📍 Lalin''s Coffee & Wine in Bushwick #CapCut', 'Today''s study spot came as a recommendation from @Ariel Lee  📍 Lalin''s Coffee & Wine in Bushwick #CapCut

Transcript:
Today we''re trying a new study spot,
which I normally don''t do before midterms,
but it''s a really pretty day and they have an outside area,
so we''re gonna risk it all today.
We''re going to lawlins, which is at the border of Bushwick and bedstuy,
which was a recommendation from Ariel.
Ciao for now.
So it''s ideal place for locking in a very laptop friend late.
There were so many other people there doing work,
and they allow laptops on the weekend.
You can stay put because they have a lovely food menu as well.
I really liked the breakfast burrito that I got.
There''s a good amount of seating,
outlets and a spacious outdoor area,
so hurry up and go before it gets too cold to enjoy the outside area.

Comments:
anytime to sit outside in the falll i''m taking it!
seems like a vibe
I love this content !', '2026-11-03T17:16:55.000Z'::timestamptz, 'video', '{"aweme_id":"7703995347755912479","comments":[{"id":"7703999725284983582","likes":0},{"id":"7703999888976151326","likes":0},{"id":"7704051795165201165","likes":1}],"duration_ms":34000,"handle":"paipaimill","has_transcript":true,"platform":"tiktok","posted_at":"2026-11-03T17:16:55.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7703995347755912479:52d8a2b683550434","comment":"monid:/free/tiktok/comments:7703995347755912479:5efc65d6167aa7e3","transcript":"monid:/free/tiktok/transcript:7703995347755912479:eac8b6a27c6deba5"},"statistics":{"comments":5,"likes":49,"shares":6,"views":826}}'::jsonb, '3b0ad2228a20b12dcea92c9175d71bdfb3dce8a87e8d65792726506857bdeeb8', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7703995347755912479:52d8a2b683550434'), 'missing harvest_request monid:/free/tiktok/search:7703995347755912479:52d8a2b683550434')::bigint, 'paipaimill', 'https://www.tiktok.com/@paipaimill'),
('video', 'tiktok', 'https://www.tiktok.com/@elizabeth_bittner/video/7714798161016999199', null::bigint, 'cappuccino at @canyoncoffee in Prospect Heights ☕ A specialty organic roaster that landed in NYC from LA. Bright, homey, and perfect for a cold day 👏 #nyccafes #prospectheights #brooklyncoffee #nyccof', 'cappuccino at @canyoncoffee in Prospect Heights ☕ A specialty organic roaster that landed in NYC from LA. Bright, homey, and perfect for a cold day 👏 #nyccafes #prospectheights #brooklyncoffee #nyccoffee

Transcript:
It feels like the official first day of winter in New York,
so we''re heading to treat ourselves to a coffee from Canyon Coffee. Let''s go.
I got a cappuccino with whole milk.
Cheers.
I''ve had Canyon Coffee''s beans before at other coffee shops,
and it was so nice to go into their own store and get a fresh coffee.
The beans always hit

Comments:
Love!', '2026-12-02T19:57:25.000Z'::timestamptz, 'video', '{"aweme_id":"7714798161016999199","comments":[{"id":"7714881015655990030","likes":0}],"duration_ms":26000,"handle":"elizabeth_bittner","has_transcript":true,"platform":"tiktok","posted_at":"2026-12-02T19:57:25.000Z","section_requests":{"caption":"monid:/free/tiktok/search:7714798161016999199:9d4823026ec8731a","comment":"monid:/free/tiktok/comments:7714798161016999199:bd19b8f79f79d885","transcript":"monid:/free/tiktok/transcript:7714798161016999199:ac2b1a274b12b908"},"statistics":{"comments":2,"likes":37,"shares":0,"views":744}}'::jsonb, '28998c8c4f61df7d1438268aca1c9baede914e9c3d973134294c5dd4bf04b228', coalesce((select r.id::text from harvest_requests r where r.request_key = 'monid:/free/tiktok/search:7714798161016999199:9d4823026ec8731a'), 'missing harvest_request monid:/free/tiktok/search:7714798161016999199:9d4823026ec8731a')::bigint, 'elizabeth_bittner', 'https://www.tiktok.com/@elizabeth_bittner')
on conflict (url) do update set source_type = excluded.source_type, source_name = excluded.source_name, creator_id = coalesce(excluded.creator_id, documents.creator_id), title = excluded.title, body = excluded.body, published_at = coalesce(excluded.published_at, documents.published_at), media_kind = excluded.media_kind, raw_meta = excluded.raw_meta, content_hash = excluded.content_hash, harvest_request_id = excluded.harvest_request_id, account_handle = case when documents.account_handle is null and documents.account_url is null then excluded.account_handle else documents.account_handle end, account_url = case when documents.account_handle is null and documents.account_url is null then excluded.account_url else documents.account_url end, processed_at = null
where documents.content_hash is distinct from excluded.content_hash
  and not coalesce(jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number' and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number' and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'), false) and not ((documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb);

-- factory_task_id/factory_run_id on this run's monid requests (the monid prepare path leaves them null).
update harvest_requests set factory_task_id = 184, factory_run_id = 1029 where provider = 'monid' and factory_task_id is null and fetched_at >= '2026-12-18' and split_part(request_key, ':', 3) in ('7388613542179654942','7518392034923760927','7575319649118653710','7580031038550756638','7616945815277325598','7617103926172699934','7631950636849859853','7641639984193211661','7641953376074288414','7647219369344322846','7649607417881201951','7662146201826888974','7665346647467052302','7685475132495760653','7698860363843898655','7718123830060829966','7636242311822822686','7649613190275370253','7657223154883972382','7658053142172421389','7672578516210240798','7704816907316104479','7611282219021159694','7620768938871328013','7629086535522012446','7651740701419523341','7692481875494915358','7695630454971583757','7703995347755912479','7714798161016999199');
