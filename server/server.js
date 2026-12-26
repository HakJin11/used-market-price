import express from 'express';
import cors from 'cors';
import axios from 'axios';
import * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isAccessory, isBuyAd } from './filter.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Setup DB file path inside the server directory
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'db.json');

// Initialize database
function initDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ listings: [] }, null, 2));
  }
}

// Read database
function readDb() {
  try {
    initDb();
    const data = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('DB read error, returning empty list:', error);
    return { listings: [], categories: [] };
  }
}

// Write database
function writeDb(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('DB write error:', error);
  }
}

// ─── 매물 거르기 ───────────────────────────────────────────────────────────────
// 매입 광고와 케이스, 빈 박스 같은 관련 상품은 시세를 흐리므로 저장하지 않는다 (filter.js)
const isNotProduct = (name) => isBuyAd(name) || isAccessory(name);

// 상태는 수집하지 않으므로 판매자 페이지에서 확인하게 한다
const UNKNOWN_CONDITION = {
  hasDefect: false,
  defectDetail: '',
  usageLevel: '판매자 페이지 확인',
  isDamaged: '판매자 페이지 확인',
  missingComponents: '판매자 페이지 확인',
  batteryStatus: '미확인',
};

// 검색어와 맞는 매물 찾기 (검색과 예상가가 같은 매물을 쓰게 한다)
const normalize = (str) => (str || '').toLowerCase().replace(/\s+/g, '');
function findListings(listings, keyword) {
  const queryNorm = normalize(keyword);
  const tokens = keyword.toLowerCase().split(/\s+/).filter(Boolean);
  return listings.filter(l => l.marketPrice > 0 && (
    normalize(l.keyword) === queryNorm ||
    tokens.every(token => normalize(l.name).includes(token) || normalize(l.keyword).includes(token))
  ));
}

// ─── 백그라운드 자동 크롤링 ────────────────────────────────────────────────────
// 인기 키워드 20종을 페이지당 20건 × 3페이지 = 최대 1200건 수집
const AUTO_CRAWL_KEYWORDS = [
  '아이폰', '갤럭시', '맥북', '에어팟', '아이패드',
  '닌텐도', '다이슨', '나이키', '노트북', '카메라',
  '소니헤드폰', '애플워치', '갤럭시워치', '패딩', '나이키조던',
  '스탠리텀블러', '허먼밀러', '후지필름', '로봇청소기', '무선이어폰'
];

async function fetchBunjangPageSingle(keyword, page) {
  const res = await axios.get(
    `https://api.bunjang.co.kr/api/1/find_v2.json?q=${encodeURIComponent(keyword)}&n=20&page=${page}`,
    {
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'application/json',
        'Referer': 'https://bunjang.co.kr/',
      },
    }
  );
  return res.data?.list || [];
}

async function autoPopulateFromCrawl() {
  const db = readDb();
  const crawledCount = db.listings.filter(l =>
    l.id && (l.id.startsWith('bunjang_') || l.id.startsWith('crawl_')) && l.marketPrice > 0
  ).length;

  // 200건 이상이면 스킵
  if (crawledCount >= 200) {
    console.log(`✅ 실매물 이미 ${crawledCount}건 존재 - 자동 크롤 스킵`);
    return;
  }

  console.log(`🔍 자동 크롤링 시작 (현재 ${crawledCount}건 → 목표 600건+)...`);
  let totalAdded = 0;

  for (const keyword of AUTO_CRAWL_KEYWORDS) {
    try {
      // page 0, 1, 2 병렬 요청 (최대 60건/키워드)
      const pageResults = await Promise.allSettled([
        fetchBunjangPageSingle(keyword, 0),
        fetchBunjangPageSingle(keyword, 1),
        fetchBunjangPageSingle(keyword, 2),
      ]);

      const freshDb = readDb();
      const existingPids = new Set(
        freshDb.listings
          .filter(l => l.bunjangUrl)
          .map(l => {
            const m = (l.bunjangUrl || '').match(/products\/(\d+)/);
            return m ? m[1] : null;
          })
          .filter(Boolean)
      );

      const now = new Date();
      let added = 0;

      for (const result of pageResults) {
        if (result.status !== 'fulfilled') continue;
        for (const product of result.value) {
          // 필수 데이터 검증 (pid, name, price > 0)
          if (!product.pid || !product.name || !(parseInt(product.price) > 0) || isNotProduct(product.name)) continue;
          // 삭제/중복 제외
          if (existingPids.has(String(product.pid))) continue;

          const pid   = String(product.pid);
          const price = parseInt(product.price);
          const name  = (product.name || '').trim();
          const image = product.product_image
            ? product.product_image.replace('{res}', '400')
            : 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=400&q=80';



          freshDb.listings.push({
            id: `bunjang_${pid}`,
            name,
            category: determineCategory(name),
            image,
            marketPrice: price,
            url: `https://bunjang.co.kr/products/${pid}`,
            bunjangUrl: `https://bunjang.co.kr/products/${pid}`,
            daangnUrl: null,
            ...UNKNOWN_CONDITION,
            platform: '번개장터',
            keyword: keyword.toLowerCase(),
            createdAt: now.toISOString(),
          });

          existingPids.add(pid);
          added++;
        }
      }

      if (added > 0) {
        writeDb(freshDb);
        totalAdded += added;
        console.log(`  ✅ [${keyword}] ${added}건 추가 (누적: ${totalAdded}건)`);
      }

      await new Promise(r => setTimeout(r, 800)); // 키워드 간 딜레이
    } catch (err) {
      console.log(`  ⚠️ [${keyword}] 실패: ${err.message}`);
    }
  }

  const finalCount = readDb().listings.filter(l =>
    l.id && l.id.startsWith('bunjang_') && l.marketPrice > 0
  ).length;
  console.log(`🎯 자동 크롤링 완료: 실제 번개장터 매물 총 ${finalCount}건`);
}

// 서버 기동 3초 후 백그라운드 실행
setTimeout(() => {
  autoPopulateFromCrawl().catch(err => console.error('자동 크롤링 오류:', err.message));
}, 3000);




async function fetchBunjangPage(keyword, page, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 600));
      const res = await axios.get(
        `https://api.bunjang.co.kr/api/1/find_v2.json?q=${encodeURIComponent(keyword)}&n=20&page=${page}`,
        {
          timeout: 6000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'application/json',
            'Referer': 'https://bunjang.co.kr/'
          }
        }
      );
      if (!res.data?.list) return [];
      return res.data.list.map(item => ({
        id: `bunjang_${item.pid}`,
        pid: item.pid,
        name: (item.name || '').trim(),
        price: parseInt(item.price) || 0,
        image: item.product_image
          ? item.product_image.replace('{res}', '400')
          : 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=400&q=80',
        url: `https://bunjang.co.kr/products/${item.pid}`,   // ✅ 실제 상품 URL
        source: 'bunjang'
      }));
    } catch (err) {
      console.warn(`번개장터 페이지 ${page} 시도 ${attempt + 1} 실패: ${err.message}`);
      if (attempt === retries) return [];
    }
  }
  return [];
}

async function searchBunjang(keyword) {
  // 페이지 0, 1, 2 를 동시에 요청 (최대 60건)
  const pages = [0, 1, 2];
  const results = await Promise.allSettled(pages.map(p => fetchBunjangPage(keyword, p)));

  const seen = new Set();
  const all = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      if (!item.pid || seen.has(item.pid) || !item.name || item.price === 0) continue;
      seen.add(item.pid);
      all.push(item);
    }
  }
  console.log(`번개장터 수집: ${all.length}건 (키워드: ${keyword})`);
  return all;
}


// ─── 당근마켓 크롤링 ───────────────────────────────────────────────────────────
const DAANGN_UAS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
];

// 당근마켓 시도할 URL 패턴 (최신 → 레거시 순)
function getDaangnUrls(keyword) {
  const q = encodeURIComponent(keyword);
  return [
    `https://www.daangn.com/kr/buy-sell/?in=전국&search_type=keyword&query=${q}`,
    `https://www.daangn.com/search/${q}`,
    `https://kr.karrotmarket.com/search?query=${q}&tab=flea_market`,
    `https://www.daangn.com/kr/search/${q}/`,
  ];
}

// Next.js 서버 데이터(__NEXT_DATA__)에서 상품 추출 시도
function extractFromNextData($, baseUrl) {
  const results = [];
  try {
    const nextDataEl = $('#__NEXT_DATA__');
    if (!nextDataEl.length) return results;
    const json = JSON.parse(nextDataEl.text());
    // props.pageProps 하위 어딘가에 articles/items 배열이 있을 수 있음
    const str = JSON.stringify(json);
    const articleMatches = str.match(/"id":"(\d+)","title":"([^"]+)","price":(\d+)(?:,"thumbnailUrl":"([^"]*)")?(?:,"regionName":"[^"]*")?/g);
    if (articleMatches) {
      articleMatches.slice(0, 30).forEach((m, i) => {
        const idMatch = m.match(/"id":"(\d+)"/);
        const titleMatch = m.match(/"title":"([^"]+)"/);
        const priceMatch = m.match(/"price":(\d+)/);
        const imgMatch = m.match(/"thumbnailUrl":"([^"]*)"/);
        if (!idMatch || !titleMatch) return;
        const id = idMatch[1];
        results.push({
          id: `daangn_next_${id}`,
          name: titleMatch[1],
          price: parseInt(priceMatch?.[1]) || 0,
          image: imgMatch?.[1]?.replace('\\u002F', '/') || '',
          url: `https://www.daangn.com/articles/${id}`,   // ✅ 실제 상품 URL
          source: 'daangn'
        });
      });
    }
  } catch { /* JSON 파싱 실패 무시 */ }
  return results;
}

// CSS 셀렉터 조합 (당근마켓 2023~2025 알려진 구조 전체 포함)
const DAANGN_CHAINS = [
  {
    container: 'article[data-track-section="search_result"]',
    title: '[data-testid="article-title"], .article-title, h2, h3',
    price: '[data-testid="article-price"], .article-price, span[class*="price"], [class*="Price"]',
    link: 'a',
    img: 'img',
  },
  {
    container: '[class*="ArticleItem"], [class*="article-item"], [class*="ItemCard"], [class*="item-card"]',
    title: '[class*="title"], [class*="Title"], h2, h3, strong',
    price: '[class*="price"], [class*="Price"], strong + span',
    link: 'a',
    img: 'img',
  },
  {
    container: '.flea-market-article, [class*="flea-market"]',
    title: '.article-title, h2, strong',
    price: '.article-price, [class*="price"]',
    link: 'a',
    img: 'img',
  },
  {
    container: 'li[class*="article"], li[class*="item"], li[class*="product"]',
    title: 'strong, h2, h3, [class*="name"], [class*="title"]',
    price: '[class*="price"], [class*="Price"], em, b',
    link: 'a',
    img: 'img',
  },
  {
    // 범용 — 링크 태그 내부 구조 직접 파싱
    container: 'a[href*="/articles/"], a[href*="/buy-sell/"]',
    title: 'strong, h2, h3, p, span:first-child',
    price: 'span[class*="price"], em, b, span:last-child',
    link: '', // 컨테이너 자체가 링크
    img: 'img',
  },
];

async function fetchDaangnPage(keyword, urlIndex, attempt) {
  const urls = getDaangnUrls(keyword);
  const url = urls[urlIndex % urls.length];
  const ua = DAANGN_UAS[attempt % DAANGN_UAS.length];

  const res = await axios.get(url, {
    timeout: 8000,
    headers: {
      'User-Agent': ua,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'Referer': 'https://www.daangn.com/',
      'Cache-Control': 'no-cache',
    },
    maxRedirects: 5,
  });

  const $ = cheerio.load(res.data);
  const items = [];

  // 1) __NEXT_DATA__ 먼저 시도 (가장 안정적)
  const nextItems = extractFromNextData($, url);
  if (nextItems.length > 0) {
    console.log(`당근마켓 __NEXT_DATA__ 파싱 성공: ${nextItems.length}건`);
    return nextItems;
  }

  // 2) CSS 셀렉터 체인 시도
  for (const chain of DAANGN_CHAINS) {
    const containers = chain.container ? $(chain.container) : $('body');
    if (containers.length === 0) continue;

    containers.each((i, el) => {
      if (i >= 30) return;
      const $el = $(el);

      // 컨테이너 자체가 링크인 경우 처리
      let href = '';
      if (!chain.link) {
        href = $el.attr('href') || '';
      } else {
        const linkEl = $el.find(chain.link).first();
        href = linkEl.attr('href') || $el.closest('a').attr('href') || '';
      }

      // /articles/{id} 또는 /buy-sell/{slug} 패턴에서 실제 상품 URL 추출
      const articleMatch = href.match(/\/articles\/(\d+)/);
      const buySellMatch = href.match(/\/buy-sell\/([^?&/]+\/[^?&/]+)/);
      let productUrl = '';
      if (articleMatch) {
        productUrl = `https://www.daangn.com/articles/${articleMatch[1]}`;
      } else if (buySellMatch) {
        productUrl = `https://www.daangn.com/kr/buy-sell/${buySellMatch[1]}`;
      } else if (href) {
        productUrl = href.startsWith('http') ? href : `https://www.daangn.com${href}`;
      }

      const title = chain.title
        ? $el.find(chain.title).first().text().trim()
        : $el.text().trim().split('\n')[0].trim();
      const priceStr = chain.price
        ? $el.find(chain.price).first().text().trim()
        : '';
      const price = parseInt(priceStr.replace(/[^0-9]/g, '')) || 0;
      const imgEl = $el.find('img').first();
      const img = imgEl.attr('src') || imgEl.attr('data-src') || imgEl.attr('data-lazy') || '';

      if (!title || title.length < 2) return;

      // 동일 URL 중복 제거
      if (items.some(x => x.url === productUrl && productUrl)) return;

      items.push({
        id: `daangn_${(articleMatch?.[1] || title.replace(/\s+/g, '').slice(0, 15))}_${i}`,
        name: title,
        price,
        image: img || 'https://images.unsplash.com/photo-1557821552-17105176677c?auto=format&fit=crop&w=400&q=80',
        url: productUrl || `https://www.daangn.com/kr/buy-sell/?search_type=keyword&query=${encodeURIComponent(keyword)}`,
        source: 'daangn',
      });
    });

    if (items.length > 0) {
      console.log(`당근마켓 CSS 셀렉터 [${DAANGN_CHAINS.indexOf(chain)}] 파싱 성공: ${items.length}건`);
      break;
    }
  }
  return items;
}

async function searchDaangn(keyword) {
  const MAX_ATTEMPTS = 4; // URL 패턴 4개 모두 시도
  let bestResult = [];

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 700));
      console.log(`당근마켓 크롤링 시도 ${attempt + 1}/${MAX_ATTEMPTS}: "${keyword}"`);
      const items = await fetchDaangnPage(keyword, attempt, attempt);
      if (items.length > bestResult.length) bestResult = items;
      if (bestResult.length >= 5) break; // 충분한 데이터 확보 시 조기 종료
    } catch (err) {
      console.warn(`당근마켓 시도 ${attempt + 1} 오류: ${err.message}`);
    }
  }

  console.log(`당근마켓 최종 수집: ${bestResult.length}건 (키워드: ${keyword})`);
  return bestResult;
}


// 카테고리 결정 헬퍼 함수
function determineCategory(name) {
  const lowerName = name.toLowerCase();
  if (lowerName.includes('나이키') || lowerName.includes('의류') || lowerName.includes('패딩') || lowerName.includes('셔츠') || lowerName.includes('바지') || lowerName.includes('자켓') || lowerName.includes('신발') || lowerName.includes('코트') || lowerName.includes('원피스') || lowerName.includes('티셔츠') || lowerName.includes('스니커즈') || lowerName.includes('가방') || lowerName.includes('지갑')) {
    return '의류';
  } else if (lowerName.includes('텀블러') || lowerName.includes('컵') || lowerName.includes('수납') || lowerName.includes('생활용품') || lowerName.includes('스탠리') || lowerName.includes('의자') || lowerName.includes('책상') || lowerName.includes('가구') || lowerName.includes('냄비') || lowerName.includes('식기') || lowerName.includes('텐트') || lowerName.includes('캠핑') || lowerName.includes('베개') || lowerName.includes('이불')) {
    return '생활용품';
  } else {
    return '가전제품';
  }
}

// Scrape and Accumulate Helper Function
// Returns { bunjangCount, daangnCount, crawlFailed } for API status propagation
async function scrapeAndAccumulate(keyword) {
  const queryKey = keyword.toLowerCase().trim();
  if (!queryKey) return { bunjangCount: 0, daangnCount: 0, crawlFailed: false };

  const db = readDb();

  if (!db.categories) {
    db.categories = [];
  }
  if (!db.categories.includes(queryKey)) {
    db.categories.push(queryKey);
  }

  // 번개장터/당근마켓 동시 크롤링 (각각 독립적으로 처리)
  let bunjangItems = [];
  let daangnItems = [];
  let bunjangFailed = false;
  let daangnFailed = false;

  const [bunjangResult, daangnResult] = await Promise.allSettled([
    searchBunjang(keyword),
    searchDaangn(keyword)
  ]);

  if (bunjangResult.status === 'fulfilled') {
    bunjangItems = bunjangResult.value;
  } else {
    bunjangFailed = true;
    console.error('번개장터 크롤링 실패:', bunjangResult.reason?.message);
  }

  if (daangnResult.status === 'fulfilled') {
    daangnItems = daangnResult.value;
  } else {
    daangnFailed = true;
    console.error('당근마켓 크롤링 실패:', daangnResult.reason?.message);
  }

  const combinedScraped = [];
  const maxLen = Math.max(bunjangItems.length, daangnItems.length);
  for (let i = 0; i < maxLen; i++) {
    if (bunjangItems[i]) combinedScraped.push(bunjangItems[i]);
    if (daangnItems[i]) combinedScraped.push(daangnItems[i]);
  }

  console.log("검색어:", keyword);
  console.log("번개장터 데이터:", bunjangItems.length, "건");
  console.log("당근마켓 데이터:", daangnItems.length, "건");
  console.log("합계:", combinedScraped.length, "건");

  const now = new Date();
  const savedUrls = new Set(db.listings.map(l => l.url));
  combinedScraped.forEach(item => {
    if (!(item.price > 0) || isNotProduct(item.name) || savedUrls.has(item.url)) return;
    savedUrls.add(item.url);
    const fromBunjang = item.source === 'bunjang';
    db.listings.push({
      id: item.id,
      name: item.name,
      category: determineCategory(item.name),
      image: item.image,
      marketPrice: item.price,
      url: item.url,
      bunjangUrl: fromBunjang ? item.url : null,
      daangnUrl: fromBunjang ? null : item.url,
      ...UNKNOWN_CONDITION,
      platform: fromBunjang ? '번개장터' : '당근마켓',
      keyword: queryKey,
      createdAt: now.toISOString()
    });
  });

  writeDb(db);

  return {
    bunjangCount: bunjangItems.length,
    daangnCount: daangnItems.length,
    crawlFailed: combinedScraped.length === 0, // 두 곳 모두 새 매물을 가져오지 못함
    daangnFailed,
    bunjangFailed
  };
}

// 실시간 검색 및 데이터 누적 API
app.get('/api/search', async (req, res) => {
  const keyword = (req.query.q || '').trim();
  const page = parseInt(req.query.page) || 1;

  // ─── 키워드 없음 → 전체 탭: DB에 있는 최신 매물 반환 ───────────────────────
  if (!keyword) {
    try {
      const db = readDb();
      const allProducts = db.listings || [];

      // 과거 히스토리 레코드(_hist_)와 가격 0인 항목 제외
      let recentListings = allProducts
        .filter(item =>
          item.id &&
          !item.id.includes('_hist_') &&
          item.marketPrice > 0 &&
          item.name &&
          item.name.trim().length > 0
        )
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      // 카테고리 필터 적용
      const category = (req.query.category || '전체').trim();
      if (category !== '전체') {
        recentListings = recentListings.filter(item => item.category === category);
      }

      // 페이지네이션 (page당 20건)
      const pageSize = 20;
      const currentPage = parseInt(req.query.page) || 1;
      const startIndex = (currentPage - 1) * pageSize;
      const pagedItems = recentListings.slice(startIndex, startIndex + pageSize);

      // timeAgo 포맷
      const now = new Date();
      const formatted = pagedItems.map(item => {
        const elapsedMs = now - new Date(item.createdAt);
        const mins = Math.floor(elapsedMs / 60000);
        let timeAgo = '방금 전';
        if (mins >= 1 && mins < 60) timeAgo = `${mins}분 전`;
        else if (mins >= 60) {
          const h = Math.floor(mins / 60);
          if (h < 24) timeAgo = `${h}시간 전`;
          else timeAgo = `${Math.floor(h / 24)}일 전`;
        }
        return { ...item, timeAgo };
      });

      return res.json({ items: formatted, stats: null, crawlStatus: null });
    } catch (err) {
      console.error('전체 탭 조회 오류:', err.message);
      return res.json({ items: [], stats: null, crawlStatus: null });
    }
  }


  // 검색 결과는 1쪽에서 모두 보내므로 다음 쪽은 비어 있다
  if (page > 1) return res.json({ items: [], stats: null, crawlStatus: null });

  let crawlStatus = null;
  try {
    // Only scrape on page 1 to load/accumulate new items
    if (page === 1) {
      crawlStatus = await scrapeAndAccumulate(keyword);
    }
    
    const db = readDb();
    const allProducts = db.listings || [];

    const finalListings = findListings(allProducts, keyword);

    const prices = finalListings.map(item => item.marketPrice).filter(p => typeof p === 'number' && !isNaN(p) && p > 0);
    let stats = null;

    if (prices.length > 0) {
      const sum = prices.reduce((a, b) => a + b, 0);
      const avg = Math.round(sum / prices.length);
      const max = Math.max(...prices);
      const min = Math.min(...prices);
      
      const sorted = [...prices].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
      const volume = finalListings.length;

      const priceDistribution = [];
      const binCount = 5;
      const range = max - min;
      const binWidth = range > 0 ? range / binCount : 10000;
      
      for (let i = 0; i < binCount; i++) {
        const binStart = min + (i * binWidth);
        const binEnd = min + ((i + 1) * binWidth);
        const count = prices.filter(p => p >= binStart && (i === binCount - 1 || p < binEnd)).length;
        
        const formatPriceLabel = (val) => {
          if (val >= 10000) return `${Math.round(val / 10000)}만`;
          return `${val}원`;
        };

        priceDistribution.push({
          range: `${formatPriceLabel(binStart)} - ${formatPriceLabel(binEnd)}`,
          count,
          hasAvg: avg >= binStart && (i === binCount - 1 || avg < binEnd)
        });
      }

      stats = {
        avgPrice: avg,
        medianPrice: median,
        maxPrice: max,
        minPrice: min,
        volume,
        platforms: [...new Set(finalListings.map(l => l.platform))],
        priceDistribution,
        lastSaved: finalListings.map(l => l.createdAt).sort().at(-1).slice(0, 10)
      };
    }

    const now = new Date();
    const formattedItems = finalListings.map(item => {
      const elapsedMs = now - new Date(item.createdAt);
      const elapsedMins = Math.floor(elapsedMs / 60000);
      let timeAgo = '방금 전';
      
      if (elapsedMins >= 1 && elapsedMins < 60) {
        timeAgo = `${elapsedMins}분 전`;
      } else if (elapsedMins >= 60) {
        const elapsedHours = Math.floor(elapsedMins / 60);
        if (elapsedHours < 24) {
          timeAgo = `${elapsedHours}시간 전`;
        } else {
          const elapsedDays = Math.floor(elapsedHours / 24);
          timeAgo = `${elapsedDays}일 전`;
        }
      }

      return {
        ...item,
        timeAgo
      };
    });

    formattedItems.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ items: formattedItems, stats, crawlStatus });

  } catch (error) {
    console.error('Search API error, returning safe empty result:', error.message);
    res.json({ items: [], stats: null, crawlStatus: { crawlFailed: true, daangnFailed: true, bunjangFailed: true } });
  }
});

// 시세 알아보기 및 감정분석 API
app.post('/api/analyze', async (req, res) => {
  const { name = '', price = 0, defectDetail = '' } = req.body;
  const sanitizedName = name.trim();
  const sanitizedPrice = parseInt(price) || 0;
  const hasDefect = !!defectDetail && defectDetail.trim().length > 0;
  
  if (!sanitizedName) {
    return res.json({
      name: '',
      inputPrice: 0,
      avgMarketPrice: 0,
      appropriatePrice: 0,
      newProductPrice: 0,
      bunjangRef: 0,
      daangnRef: 0,
      similarDefectItems: [],
      isEmpty: true
    });
  }

  try {
    await scrapeAndAccumulate(sanitizedName);

    const db = readDb();
    const keywordListings = findListings(db.listings, sanitizedName);

    const validBunjangPrices = keywordListings.filter(i => i.platform === '번개장터').map(i => i.marketPrice).filter(p => typeof p === 'number' && !isNaN(p) && p > 0);
    const validDaangnPrices = keywordListings.filter(i => i.platform === '당근마켓').map(i => i.marketPrice).filter(p => typeof p === 'number' && !isNaN(p) && p > 0);
    const allValidPrices = [...validBunjangPrices, ...validDaangnPrices];
    
    if (allValidPrices.length === 0) {
      return res.json({
        name: sanitizedName,
        inputPrice: sanitizedPrice,
        avgMarketPrice: 0,
        appropriatePrice: 0,
        newProductPrice: 0,
        bunjangRef: 0,
        daangnRef: 0,
        similarDefectItems: [],
        isEmpty: true
      });
    }
    
    const avgPrice = allValidPrices.reduce((a, b) => a + b, 0) / allValidPrices.length;
    
    let depreciationRate = 0;
    if (hasDefect) {
      const defectText = defectDetail.toLowerCase();
      if (defectText.includes('파손') || defectText.includes('깨짐') || defectText.includes('고장') || defectText.includes('침수')) {
        depreciationRate = 0.30;
      } else if (defectText.includes('찍힘') || defectText.includes('눌림') || defectText.includes('배터리')) {
        depreciationRate = 0.15;
      } else if (defectText.includes('기스') || defectText.includes('흠집') || defectText.includes('스크래치') || defectText.includes('사용감') || defectText.includes('박스 없음')) {
        depreciationRate = 0.05;
      } else {
        depreciationRate = 0.10;
      }
    }
    
    const appropriatePrice = avgPrice * (1 - depreciationRate);
    
    const bunjangRef = validBunjangPrices.length > 0 ? validBunjangPrices.reduce((a,b)=>a+b,0) / validBunjangPrices.length : 0;
    const daangnRef = validDaangnPrices.length > 0 ? validDaangnPrices.reduce((a,b)=>a+b,0) / validDaangnPrices.length : 0;
    
    const similarDefectItems = keywordListings
      .filter(i => i.hasDefect && i.marketPrice > 0 && i.marketPrice < avgPrice * 1.5)
      .slice(0, 3);
    
    res.json({
      name: sanitizedName,
      inputPrice: sanitizedPrice,
      avgMarketPrice: Math.round(avgPrice),
      appropriatePrice: Math.round(appropriatePrice),
      newProductPrice: Math.round(avgPrice * 1.45),
      bunjangRef: Math.round(bunjangRef),
      daangnRef: Math.round(daangnRef),
      similarDefectItems
    });
  } catch(error) {
    console.error('Analyze error, returning safe empty result:', error.message);
    res.json({
      name: sanitizedName,
      inputPrice: sanitizedPrice,
      avgMarketPrice: 0,
      appropriatePrice: 0,
      newProductPrice: 0,
      bunjangRef: 0,
      daangnRef: 0,
      similarDefectItems: [],
      isEmpty: true
    });
  }
});


// 밑에 넣었던 /api/listings를 이걸로 덮어쓰기 하세요!
app.get('/api/listings', (req, res) => {
  try {
    const db = readDb();
    let allProducts = db.listings || [];

    // 1. 과거 시세 그래프용 데이터(_hist_)는 제외하고 진짜 매물만 필터링
    let cleanListings = allProducts.filter(item => item.id && !item.id.includes('_hist_'));

    // 2. ⭐ [핵심] 프론트엔드에서 카테고리를 쿼리스트링으로 보냈다면 필터링 해줌!
    // 예: /api/listings?category=의류 -> 의류만 필터링됨
    const targetCategory = req.query.category; 
    if (targetCategory && targetCategory !== '전체') {
      cleanListings = cleanListings.filter(item => item.category === targetCategory);
    }

    // 최신순 정렬
    cleanListings.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json(cleanListings);
  } catch (error) {
    console.error('전체 목록 조회 오류:', error.message);
    res.json([]);
  }
});

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
