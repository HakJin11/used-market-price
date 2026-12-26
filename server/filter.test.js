import test from 'node:test';
import assert from 'node:assert/strict';
import { isAccessory, isBuyAd } from './filter.js';

test('사는 글을 거른다', () => {
  assert.equal(isBuyAd('최고가 삽니다 아이폰 맥북'), true);
  assert.equal(isBuyAd('맥북 에어 M1 판매합니다'), false);
});

test('케이스, 빈 박스, 부품, 한쪽 유닛을 거른다', () => {
  for (const name of ['아이폰박스 아이폰15프로맥스 빈박스', '케이스티파이 아이폰15프로', '아이폰 6s 부품용',
    '에어팟프로2 오른쪽+케이스', '애플 에어팟 프로 2세대 본체 풀박스', '아이패드 에어3 액정파손', '다이슨 플로어 독 V11 정품 스탠드 거치대'])
    assert.equal(isAccessory(name), true, name);
});

test('제품은 남긴다', () => {
  for (const name of ['맥북프로 m1 13인치 풀박스 판매', '맥북프로 14 M5 실버 + 매직키보드 미개봉', '맥북 에어 M1 2020 16GB 실버 케이스 사용',
    '후지필름 X-T5(민트급)', '코닥 i60 필름카메라', '코니카 Z-up 110 슈퍼 필름카메라 파우치포함', 'S+급새상품급/풀박스/닌텐도 스위치OLED', '아이패드 프로 12.9 4세대 셀룰러 256GB 필독'])
    assert.equal(isAccessory(name), false, name);
});
