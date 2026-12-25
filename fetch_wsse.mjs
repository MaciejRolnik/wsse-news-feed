import fs from 'fs';

const OUTPUT_FILE = 'wsse_news.json';

const WSSE_STATIONS = [
  { name: 'WSSE Białystok', url: 'https://www.gov.pl/web/wsse-bialystok/wiadomosci' },
  { name: 'WSSE Bydgoszcz', url: 'https://www.gov.pl/web/wsse-bydgoszcz/wiadomosci2' },
  { name: 'WSSE Gdańsk', url: 'https://www.gov.pl/web/wsse-gdansk/wiadomosci' },
  { name: 'WSSE Gorzów Wlkp.', url: 'https://www.gov.pl/web/wsse-gorzowwlkp/wiadomosci' },
  { name: 'WSSE Katowice', url: 'https://www.gov.pl/web/wsse-katowice/wiadomosci' },
  { name: 'WSSE Kielce', url: 'https://www.gov.pl/web/wsse-kielce/wiadomosci' },
  { name: 'WSSE Kraków', url: 'https://www.gov.pl/web/wsse-krakow/wiadomosci2' },
  { name: 'WSSE Lublin', url: 'https://www.gov.pl/web/wsse-lublin/artykuly' },
  { name: 'WSSE Łódź', url: 'https://www.gov.pl/web/wsse-lodz/komunikaty-wsse' },
  { name: 'WSSE Olsztyn', url: 'https://www.gov.pl/web/wsse-olsztyn/wiadomosci' },
  { name: 'WSSE Opole', url: 'https://www.gov.pl/web/wsse-opole/wiadomosci' },
  { name: 'WSSE Poznań', url: 'https://www.gov.pl/web/wsse-poznan/wiadomosci' },
  { name: 'WSSE Rzeszów', url: 'https://www.gov.pl/web/wsse-rzeszow/wiadomosci' },
  { name: 'WSSE Szczecin', url: 'https://www.gov.pl/web/wsse-szczecin/wiadomosci' },
  { name: 'WSSE Warszawa', url: 'https://www.gov.pl/web/wsse-warszawa/wiadomosci' },
  { name: 'WSSE Wrocław', url: 'https://www.gov.pl/web/wsse-wroclaw/wiadomosci' }
];

const MUSHROOM_REGEX = /grzyb|mykolog|grzyboznawc|klasyfikator|muchomor|borowik/i;

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function dataNaLiczbe(dateStr) {
  const m = (dateStr || '').match(/(\d{2})\.(\d{2})\.(\d{4})/);
  return m ? parseInt(m[3] + m[2] + m[1], 10) : 0;
}

function oczyscTekst(str) {
  return str
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&bdquo;|&rdquo;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsujHtmlGovPl(html, stationName) {
  const results = [];
  const sectionMatch = html.match(/class="art-prev"[\s\S]*?<\/ul>/i);
  const block = sectionMatch ? sectionMatch[0] : html;

  const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let match;

  while ((match = liRegex.exec(block)) !== null) {
    const liHtml = match[1];
    const hrefMatch = liHtml.match(/<a[^>]+href="(\/web\/[^"]+)"/i);
    const titleMatch = liHtml.match(/class="title"[^>]*>([\s\S]*?)<\/div>/i);
    const dateMatch = liHtml.match(/(\d{2})\.(\d{2})\.(\d{4})/);

    if (!hrefMatch || !titleMatch) continue;

    const tytul = oczyscTekst(titleMatch[1]);
    const calyTekst = oczyscTekst(liHtml);
    const link = 'https://www.gov.pl' + hrefMatch[1];
    const dataDisplay = dateMatch ? dateMatch[0] : '';

    results.push({
      zrodlo: stationName,
      tytul,
      link,
      data: dataDisplay,
      sortDate: dataNaLiczbe(dataDisplay),
      isMushroom: MUSHROOM_REGEX.test(calyTekst)
    });
  }

  return results;
}

async function pobierzStrone(url, stationName) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000); // 15 s limit na stronę

    const res = await fetch(url, {
      headers: FETCH_HEADERS,
      redirect: 'follow',
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.log(`HTTP ${res.status} dla ${url}`);
      return [];
    }
    const html = await res.text();
    return parsujHtmlGovPl(html, stationName);
  } catch (err) {
    console.log(`Błąd dla ${url}: ${err.message} | przyczyna: ${err.cause?.code || err.cause?.message || 'brak'}`);
    return [];
  }
}

async function main() {
  const allGeneral = [];
  const allMushrooms = [];
  const seenGeneral = new Set();
  const seenMushrooms = new Set();

  // 1. Zachowaj wcześniejsze ogłoszenia o grzybach z istniejącego pliku JSON
  if (fs.existsSync(OUTPUT_FILE)) {
    try {
      const oldData = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf-8'));
      for (const item of oldData.ogloszenia || []) {
        if (item.link && !seenMushrooms.has(item.link)) {
          seenMushrooms.add(item.link);
          allMushrooms.push({
            zrodlo: item.zrodlo,
            tytul: item.tytul,
            link: item.link,
            data: item.data || '',
            sortDate: dataNaLiczbe(item.data || '')
          });
        }
      }
    } catch (e) {}
  }

  // 2. Pobierz strony 1–2 z każdej stacji
  for (const station of WSSE_STATIONS) {
    for (let page = 1; page <= 2; page++) {
      const url = page === 1 ? station.url : `${station.url}?page=${page}`;
      const items = await pobierzStrone(url, station.name);
      if (items.length === 0) break;

      for (const item of items) {
        if (page === 1 && !item.isMushroom && !seenGeneral.has(item.link)) {
          seenGeneral.add(item.link);
          allGeneral.push(item);
        }
        if (item.isMushroom && !seenMushrooms.has(item.link)) {
          seenMushrooms.add(item.link);
          allMushrooms.push(item);
        }
      }
      await sleep(300);
    }
  }

  allGeneral.sort((a, b) => b.sortDate - a.sortDate);
  allMushrooms.sort((a, b) => b.sortDate - a.sortDate);

  const teraz = new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date());

  const clean = ({ zrodlo, tytul, link, data }) => ({ zrodlo, tytul, link, data });

  const wynik = {
    ostatnieSprawdzenie: teraz,
    aktualnosci: allGeneral.slice(0, 20).map(clean),
    ogloszenia: allMushrooms.slice(0, 10).map(clean)
  };

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(wynik, null, 2), 'utf-8');
  console.log(`Zapisano: ${wynik.aktualnosci.length} aktualności, ${wynik.ogloszenia.length} o grzybach.`);
}

main();
