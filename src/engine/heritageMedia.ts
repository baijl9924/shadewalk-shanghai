export interface HeritageMediaMeta {
  artUrl: string;
  voiceId: string;
  spokenZh: string;
  spokenEn: string;
  vibeTagZh: string;
  vibeTagEn: string;
}

const ART_BY_ID: Record<string, HeritageMediaMeta> = {
  dianchi_canyon: {
    artUrl: '/art/dianchi_canyon.webp',
    voiceId: 'dianchi_canyon',
    spokenZh:
      '拐进滇池路，外滩江边的热浪和喧闹一下就被隔在身后了。左边是和平饭店北楼，右边是中国银行老大楼，两堵四十米高的花岗岩墙把太阳严严实实挡在头顶，穿堂风吹过来，体感能凉上好几度。',
    spokenEn:
      'Step off the Bund into Dianchi Road and the riverfront roar drops away in seconds. Wedged between the Peace Hotel and the old Bank of China, forty meters of carved granite hold the afternoon sun at bay like a natural cool canyon.',
    vibeTagZh: '40米花岗岩凉荫峡谷',
    vibeTagEn: '40m Granite Cool Canyon',
  },
  rockbund_lyceum: {
    artUrl: '/art/rockbund_lyceum.webp',
    voiceId: 'rockbund_lyceum',
    spokenZh:
      '这里是圆明园路，离外滩就隔一个街区，却安静得像露天美术馆。眼前这栋暗褐面砖的兰心大楼建于一九三一年，站在西侧树荫下抬头看，斜阳会把砖缝里的竖向线条拉得格外立体。',
    spokenEn:
      'You are on Yuanmingyuan Road, one block west of the crowds yet hushed like an open-air gallery. Built in 1931, the dark-brick Lyceum Building catches slanting afternoon light along its crisp Art Deco piers.',
    vibeTagZh: '1931 褐砖装饰艺术静街',
    vibeTagEn: '1931 Brick Art Deco Lane',
  },
  holy_trinity: {
    artUrl: '/art/holy_trinity.webp',
    voiceId: 'holy_trinity',
    spokenZh:
      '沿着九江路慢走，转角就会撞见这座一八六九年的红砖大教堂——圣三一堂。它是上海现存最老的基督教教堂，隔着铁艺栅栏望过去，下午的阳光正好落在清水红砖钟楼上，院子里安静得很。',
    spokenEn:
      'Turn down Jiujiang Road and this 1869 red-brick Gothic bell tower appears quietly behind wrought iron and plane trees. Holy Trinity is Shanghai’s oldest surviving Protestant church, glowing warm and serene away from the shopping strips.',
    vibeTagZh: '1869 清水红砖钟楼',
    vibeTagEn: '1869 Crimson Brick Spire',
  },
  metropole_corner: {
    artUrl: '/art/metropole_corner.webp',
    voiceId: 'metropole_corner',
    spokenZh:
      '站到江西中路和福州路的西南角，记得把头抬高。新城饭店、汉弥尔登大楼和建设大楼三座三十年代的弧形老摩天楼把路口围成一个对称的石材峡谷，风从四面穿过来，几乎不用躲太阳。',
    spokenEn:
      'Pause at the southwest corner of Jiangxi and Fuzhou Road and tilt your gaze upward. Three matching 1930s concave Art Deco towers frame a dramatic curved stone canyon where the sidewalks stay wide, calm, and shaded.',
    vibeTagZh: '1934 对称弧形石材转角',
    vibeTagEn: '1934 Curved Stone Canyon',
  },
  hankou_shunpao: {
    artUrl: '/art/hankou_shunpao.webp',
    voiceId: 'hankou_shunpao',
    spokenZh:
      '汉口路三百零九号，百年前这里曾是《申报》报馆的心脏，整条街都是油墨和新闻的味道。现在老建筑的一层保留了木质雕花和穹顶，走累了不用预约，推门进去就能吹会儿空调喝杯咖啡。',
    spokenEn:
      'Number 309 Hankou Road was once the 1918 headquarters of Shun Pao, the heartbeat of Shanghai’s historic Newspaper Row. Step straight through the corner doorway—no booking needed—for restored timber ceilings and a cool coffee break.',
    vibeTagZh: '1918 老报馆穹顶咖啡',
    vibeTagEn: '1918 Historic Newsroom Cafe',
  },
  fuzhou_guji: {
    artUrl: '/art/fuzhou_guji.webp',
    voiceId: 'fuzhou_guji',
    spokenZh:
      '顺着北侧骑楼的阴凉一路过来，就到了老上海最有书卷气的福州路。古籍书店、外文书店和百年笔墨庄挨着排开，老木头橱窗里摆着宣纸和折扇，比南京东路的霓虹耐看得多。',
    spokenEn:
      'Follow the shaded north colonnade onto Fuzhou Road, Shanghai’s literary spine since the late Qing era. Antiquarian bookshops, foreign art monographs, and century-old brush makers line the calm street in cool shadow.',
    vibeTagZh: '百年骑楼古籍书街',
    vibeTagEn: 'Shaded Literary Book Street',
  },
  union_church: {
    artUrl: '/art/union_church.webp',
    voiceId: 'union_church',
    spokenZh:
      '圆明园路最北头藏着一片带石椅的小广场，一八八六年的新天安堂红砖尖塔就在眼前。傍晚斜阳照在红砖山墙上，旁边就是苏州河的风，特别适合歇脚发会儿呆。',
    spokenEn:
      'At the quiet northern tip of Yuanmingyuan Road sits the 1886 red-brick Union Church beside a breezy cobblestone pocket plaza. Low golden light brushes the Gothic gable just steps from Suzhou Creek.',
    vibeTagZh: '1886 苏州河畔红砖广场',
    vibeTagEn: '1886 Suzhou Creek Plaza',
  },
  guangdong_roastery: {
    artUrl: '/art/guangdong_roastery.webp',
    voiceId: 'guangdong_roastery',
    spokenZh:
      '别去网红店排四十分钟队了，广东路老洋行厚重的石墙影子底下，藏着本地建筑师常去的社区手冲咖啡。下午三点石阶全在阴凉里，买杯冰美式，看阳光慢慢移过对面的老窗棂。',
    spokenEn:
      'Skip the forty-minute viral coffee queues. Beneath the shaded granite steps of 1920s trade houses on Guangdong Road sit neighborhood pour-over counters where local architects pause with an iced americano.',
    vibeTagZh: '石阶树影手冲咖啡角',
    vibeTagEn: 'Shaded Steps Pour-Over Nook',
  },
};

const ALIAS_MEDIA_MAP: Record<string, string> = {
  rockbund_ras: 'rockbund_lyceum',
  ywca_yuanmingyuan: 'rockbund_lyceum',
  sichuan_xianggang_lane: 'dianchi_canyon',
  peking_east_arcade: 'hankou_shunpao',
  fuzhou_foreign_books: 'fuzhou_guji',
  bund_chenyi: 'dianchi_canyon',
  nanjing_east_metro: 'dianchi_canyon',
  waibaidu_bridge: 'union_church',
};

export function getHeritageMedia(poiId: string): HeritageMediaMeta {
  const direct = ART_BY_ID[poiId];
  if (direct) return direct;
  const fallbackKey = ALIAS_MEDIA_MAP[poiId] || 'dianchi_canyon';
  return ART_BY_ID[fallbackKey];
}
