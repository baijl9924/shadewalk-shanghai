export interface HeritageMediaMeta {
  artUrl: string;
  voiceId: string;
  spokenZh: string;
  spokenEn: string;
  vibeTagZh: string;
  vibeTagEn: string;
}

const ART_BY_ID: Record<string, HeritageMediaMeta> = {
  xuguangqi_jiujianlou: {
    artUrl: '/art/xuguangqi_jiujianlou.webp',
    voiceId: 'xuguangqi_jiujianlou',
    spokenZh:
      '拐进乔家路，你脚下这片阴影来自上海现存最老的明代民居——徐光启故居九间楼。四百多年前，他和利玛窦就在这附近合译了《几何原本》。贴着北侧砖墙走最凉快，抬头看那排锯齿状的青砖马头墙，九成来上海的游客从没见过。',
    spokenEn:
      'Turn onto Qiaojia Road and you are walking in the cool shadow of Shanghai’s oldest surviving Ming-dynasty house—the 1562 Nine-Bay residence of scientist Xu Guangqi, who co-translated Euclid’s Elements with Matteo Ricci. Keep to the north brick wall and look up at the stepped gables.',
    vibeTagZh: '明代走马楼 · 几何原本先驱',
    vibeTagEn: 'Ming Timber Nine-Bay House',
  },
  shuyinlou_tiandeng: {
    artUrl: '/art/shuyinlou_tiandeng.webp',
    voiceId: 'shuyinlou_tiandeng',
    spokenZh:
      '往这条只有两米宽的天灯弄里迈十步，外面大马路的车声一下就被高墙吃掉了。巷子深处藏着乾隆年间的江南三大藏书楼之一——书隐楼。门楼上的砖雕都是清代原物，安静站在巷口看看飞檐，别打扰里头住着的老邻居。',
    spokenEn:
      'Step ten paces into two-meter-wide Tiandeng Alley and city traffic disappears. Around the bend sits 1763 Shuyinlou, once famed alongside Ningbo’s Tianyi Pavilion as one of Jiangnan’s three great private libraries. Pause quietly by the carved brick gatehouse.',
    vibeTagZh: '两米秘巷 · 清代江南藏书楼',
    vibeTagEn: 'Hidden Qing Library Alley',
  },
  xiaotaoyuan_mosque: {
    artUrl: '/art/xiaotaoyuan_mosque.webp',
    voiceId: 'xiaotaoyuan_mosque',
    spokenZh:
      '只要从吵闹的复兴东路过个红绿灯拐进小桃园街，画风立刻就变了。眼前这座一九一七年的小桃园清真寺，把西亚绿色圆穹顶稳稳落在了江南青砖拱门上。顺路还能在巷口老字号点一碗牛肉汤面，直接微信或支付宝扫码就行。',
    spokenEn:
      'Cross busy East Fuxing Road into Xiaotaoyuan Street and the rush vanishes. Right ahead stands the 1917 Xiaotaoyuan Mosque, setting emerald West Asian domes directly atop Jiangnan grey-brick arches. Nearby halal noodle stalls take Alipay—ask for Niurou mian.',
    vibeTagZh: '青砖西亚穹顶 · 一街隔喧嚣',
    vibeTagEn: 'Brick & Emerald Domes',
  },
  xiaonanmen_belltower: {
    artUrl: '/art/xiaonanmen_belltower.webp',
    voiceId: 'xiaonanmen_belltower',
    spokenZh:
      '站在乔家路东口一抬头，这座三十五米高的红白钢骨警钟楼从低矮灰瓦屋顶背后猛地窜了出来。它建于一九零九年，是老城厢民间救火社集资修的瞭望塔，当年辛亥革命上海光复的第一声警钟，就是从塔顶敲响的。',
    spokenEn:
      'Look east from Qiaojia Road and a 35-meter crimson riveted steel tower shoots straight above the grey clay roofs. Built in 1909 by civic volunteer firefighters, Xiaonanmen Bell Tower rang the very first signal of Shanghai’s 1911 revolution.',
    vibeTagZh: '辛亥起义第一钟 · 35米钢骨塔',
    vibeTagEn: 'Civic Fire-Watch Tower',
  },
  yusongnian_ziyuan: {
    artUrl: '/art/yusongnian_ziyuan.webp',
    voiceId: 'yusongnian_ziyuan',
    spokenZh:
      '也是园弄这个名字听着就风雅。清代沙船大王郁松年的宜稼堂，和海派大师王一亭的梓园就挨在这儿。下午阳光斜过来的时候，门楣上红砖配青砖的雕花影特别立体。巷口杂货摊能买杯热桂花茶，跟阿姨说一声“桂花茶”就能顺手端走。',
    spokenEn:
      'Yeshiyuan means “Also-a-Garden” Alley—home to 19th-century shipping magnate Yu Songnian and master painter Wang Yiting. Low afternoon sunlight sculpts the carved red-and-grey brick lintels. Ask the corner stall for Guihua cha—warm osmanthus tea paid by QR.',
    vibeTagZh: '也是园弄 · 红青双砖雕门楼',
    vibeTagEn: 'Yeshiyuan Carved Gatehouses',
  },
  qingxin_church: {
    artUrl: '/art/qingxin_church.webp',
    voiceId: 'qingxin_church',
    spokenZh:
      '从蓬莱路往大昌街拐进来，整条巷子只剩下梧桐叶子沙沙响。一八六零年的红砖哥特老教堂清心堂，就安静藏在校园砖墙后头。没有外滩的拍照长队，光影透过尖拱花窗晃在清水红砖上，再往南走三分钟就是蓬莱公园古银杏林。',
    spokenEn:
      'Turn off Penglai Road into Dachang Street and only plane-tree leaves break the stillness. Tucked behind school walls stands 1860 Qingxin Church, an intimate red-brick Gothic jewel with zero photo queues—three minutes north of Penglai Park’s ancient ginkgos.',
    vibeTagZh: '无人排队 · 红砖哥特老教堂',
    vibeTagEn: 'Quiet Red-Brick Gothic',
  },
  wenmiao_menghua: {
    artUrl: '/art/wenmiao_menghua.webp',
    voiceId: 'wenmiao_menghua',
    spokenZh:
      '沿着这道朱红老围墙走，就是始建于一二九一年元代的上海文庙，老城厢七百年的书香根脉都在这里。门口的梦花街、学宫街和尚文路，藏着几代上海人放学后逛旧书摊、吃清晨小馄饨的记忆，慢慢走最有本地呼吸感。',
    spokenEn:
      'Follow this weathered vermilion wall beside Shanghai’s 1291 Confucian Temple—seven centuries of Old City scholarship. Surrounding Menghua and Xuegong lanes preserve authentic neighborhood rhythm, vintage bicycles, and morning wonton steam.',
    vibeTagZh: '七百年文庙红墙 · 梦花街旧巷',
    vibeTagEn: 'Vermilion Temple Wall',
  },
  ninghe_jingtu_lanes: {
    artUrl: '/art/ninghe_jingtu_lanes.webp',
    voiceId: 'ninghe_jingtu_lanes',
    spokenZh:
      '凝和路、净土街和先棉祠街，是上海老城厢最原汁原味的市井巷网。先棉祠街纪念的是元代纺织先驱黄道婆，下午两点半高楼斜影刚好盖住这个转角，风穿过弄堂特别凉快。夏天路过巷口小铺，点一杯“冰绿豆汤”最地道。',
    spokenEn:
      'Ninghe, Jingtu, and Xianmianci lanes form the living pulse of Old City Shanghai, honoring Yuan textile pioneer Huang Daopo. At 2:30 PM, surrounding rooftops pool cool shade across this corner. In summer, ask a tiny shop for Bing lvdou tang—chilled mung-bean soup.',
    vibeTagZh: '烟火弄堂穿堂风 · 冰绿豆汤小铺',
    vibeTagEn: 'Living Alley Breeze & Tea Counter',
  },
};

const ALIAS_MEDIA_MAP: Record<string, string> = {
  henan_fuxing_gate: 'xiaotaoyuan_mosque',
  laoximen_gate: 'wenmiao_menghua',
  xiaonanmen_metro: 'xiaonanmen_belltower',
};

export function getHeritageMedia(poiId: string): HeritageMediaMeta {
  const direct = ART_BY_ID[poiId];
  if (direct) return direct;
  const fallbackKey = ALIAS_MEDIA_MAP[poiId] || 'xuguangqi_jiujianlou';
  return ART_BY_ID[fallbackKey];
}
