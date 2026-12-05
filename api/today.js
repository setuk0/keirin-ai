const VENUES = [
  ['函館','hakodate'],['青森','aomori'],['いわき平','iwakitaira'],['弥彦','yahiko'],['前橋','maebashi'],['取手','toride'],['宇都宮','utsunomiya'],['大宮','omiya'],['西武園','seibuen'],['京王閣','keiokaku'],['立川','tachikawa'],['松戸','matsudo'],['千葉','chiba'],['川崎','kawasaki'],['平塚','hiratsuka'],['小田原','odawara'],['伊東','ito'],['静岡','shizuoka'],['名古屋','nagoya'],['岐阜','gifu'],['大垣','ogaki'],['豊橋','toyohashi'],['富山','toyama'],['松阪','matsusaka'],['四日市','yokkaichi'],['福井','fukui'],['奈良','nara'],['向日町','mukomachi'],['和歌山','wakayama'],['岸和田','kishiwada'],['玉野','tamano'],['広島','hiroshima'],['防府','hofu'],['高松','takamatsu'],['小松島','komatsushima'],['高知','kochi'],['松山','matsuyama'],['小倉','kokura'],['久留米','kurume'],['武雄','takeo'],['佐世保','sasebo'],['別府','beppu'],['熊本','kumamoto']
];

function decodeEntities(value) {
  return value
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function normalize(value) {
  return decodeEntities(value).replace(/[\s\u3000]+/g, ' ').trim();
}

function toPlainText(html) {
  return normalize(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(?:li|a|h[1-6]|div|p|tr|section)>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function parseToday(html) {
  const plain = toPlainText(html);
  const match = plain.match(/本日\s*(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日\s*開催一覧/);
  if (!match) throw new Error('today marker not found in upstream page');

  const year = match[1], month = Number(match[2]), day = Number(match[3]);
  const start = plain.indexOf(match[0]) + match[0].length;
  const rest = plain.slice(start);
  const firstVenuePosition = Math.min(...VENUES.map(([name]) => {
    const position = rest.indexOf(name);
    return position < 0 ? Number.POSITIVE_INFINITY : position;
  }));
  if (!Number.isFinite(firstVenuePosition)) throw new Error('no venues parsed from today section');
  const tomorrowIndex = rest.indexOf('明日の開催', firstVenuePosition + 1);
  const section = (tomorrowIndex >= 0 ? rest.slice(0, tomorrowIndex) : rest).slice(0, 12000);

  const venues = VENUES
    .map(([name, slug]) => ({name, slug, position: section.indexOf(name)}))
    .filter((venue) => venue.position >= 0)
    .sort((a, b) => a.position - b.position)
    .map(({name, slug}) => ({name, slug}));

  if (!venues.length) throw new Error('no venues parsed from today section');

  return {
    date: year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'),
    venues,
    source: 'https://keirin.kdreams.jp/kaisai/',
    fetchedAt: new Date().toISOString()
  };
}

async function fetchSchedule() {
  const url = 'https://keirin.kdreams.jp/kaisai/';
  const response = await fetch(url, {
    headers: {'user-agent': 'Mozilla/5.0 (compatible; KeirinOracle/1.0)'},
    cache: 'no-store'
  });
  if (!response.ok) throw new Error('schedule upstream ' + response.status);
  return response.text();
}

module.exports = async function handler(req, res) {
  try {
    const data = parseToday(await fetchSchedule());
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json(data);
  } catch (error) {
    console.error('KEIRIN ORACLE schedule error:', error.message);
    return res.status(502).json({
      ok: false,
      error: '開催スケジュールを取得できませんでした。データソースの状態を確認してください。',
      source: 'https://keirin.kdreams.jp/kaisai/',
      fetchedAt: new Date().toISOString()
    });
  }
};

module.exports.parseToday = parseToday;
module.exports.toPlainText = toPlainText;
