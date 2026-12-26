# 중고거래 데이터 시세 분석 플랫폼

중고 매물을 검색해 평균가, 중앙값, 최저가, 가격 분포를 비교하는 웹 서비스입니다. 학교 수업에서 만든 비상업적 프로젝트입니다 (2026.06, 1인 개발).

- 사이트: https://benevolent-treacle-0c8f0c.netlify.app (첫 접속은 서버가 켜지는 데 1분 정도 걸릴 수 있습니다)

## 기능

- 매물 검색과 종류별 보기
- 시세 분석: 평균가, 중앙값, 최저가, 최고가, 가격 분포
- 시세 알아보기: 희망가를 비슷한 매물의 평균가와 비교
- 매물 비교

## 데이터

- 저장된 매물은 2026년 6월 13일에 모은 번개장터 판매 글 1,014개입니다.
- 번개장터는 검색 API, 당근마켓은 검색 페이지에서 새 매물을 읽게 만들었습니다. 2026년 12월에는 두 곳 모두 404로 답해, 저장된 매물만 보여 줍니다.
- 매입 광고, 케이스, 빈 박스, 부품은 제목을 보고 뺍니다 ([server/filter.js](server/filter.js)). 제목만 보므로 일부는 남아 있을 수 있습니다.
- 판매자가 올린 가격이며 실제 거래된 가격은 아닙니다. 새상품 대비 비율은 평균 시세의 1.45배를 새상품 가격으로 본 추정입니다.

## 구조

| 부분 | 기술 | 위치 |
|---|---|---|
| 화면 | React, Tailwind CSS, Vite (Netlify에 배포) | [src](src) |
| API 서버 | Node.js, Express, Cheerio (Render에 배포) | [server/server.js](server/server.js) |
| 저장 | JSON 파일 | [server/db.json](server/db.json) |

## 실행

```bash
npm install
npm start
```

화면만 따로 켜려면 `npm run client`, 거르는 규칙 테스트는 `node --test server/filter.test.js`입니다.
