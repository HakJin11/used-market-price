import { Activity, BarChart3, FileText } from 'lucide-react';

const won = (n) => `${n.toLocaleString()}원`;
const heading = 'text-xs font-extrabold text-slate-500 tracking-wider flex items-center gap-1.5 mb-4';

export default function StatsDashboard({ stats, searchQuery, items = [] }) {
  if (!stats || !stats.avgPrice) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 mb-8 text-center">
        <h3 className="font-bold text-slate-800 text-sm">시세를 계산할 매물이 없습니다.</h3>
        <p className="text-xs text-slate-500 mt-1">다른 이름으로 검색해 보세요.</p>
      </div>
    );
  }

  const { avgPrice, medianPrice, maxPrice, minPrice, volume, platforms, priceDistribution, lastSaved } = stats;
  const maxCount = Math.max(...priceDistribution.map(d => d.count));
  const cards = [
    ['평균가', avgPrice],
    ['중앙값', medianPrice],
    ['최저가', minPrice],
    ['최고가', maxPrice],
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-6 mb-8 animate-fade-in shadow-xs flex flex-col gap-8">
      <div className="border-b border-slate-100 pb-5">
        <h3 className="text-xl font-bold text-slate-800">&lsquo;{searchQuery}&rsquo; 시세 분석</h3>
        <p className="text-xs text-slate-500 mt-2">
          {platforms.join(', ')} 매물 <b className="text-slate-800">{volume}개</b> · 마지막 저장 {lastSaved}
        </p>
        <p className="text-xs text-slate-500 mt-1">
          판매자가 올린 가격입니다. 매입 광고, 케이스, 빈 박스, 부품은 제목을 보고 뺐습니다. 일부는 남아 있을 수 있습니다.
        </p>
      </div>

      <div>
        <h4 className={heading}><Activity className="w-3.5 h-3.5 text-indigo-500" />가격 요약</h4>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map(([label, value]) => (
            <div key={label} className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <div className="text-xs font-semibold text-slate-500 mb-1">{label}</div>
              <div className="text-xl font-black text-slate-800">{won(value)}</div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h4 className={heading}><BarChart3 className="w-3.5 h-3.5 text-indigo-500" />가격 분포</h4>
        <div className="flex items-end gap-3 h-44 border-b border-slate-200">
          {priceDistribution.map(d => (
            <div key={d.range} className="flex-1 h-full flex flex-col justify-end items-center">
              <span className="text-xs font-bold text-slate-600 mb-1">{d.count}개</span>
              <div
                className={`w-full rounded-t ${d.hasAvg ? 'bg-indigo-600' : 'bg-indigo-200'}`}
                style={{ height: `${(d.count / maxCount) * 85}%` }}
              ></div>
            </div>
          ))}
        </div>
        <div className="flex gap-3 mt-2">
          {priceDistribution.map(d => (
            <span key={d.range} className="flex-1 text-center text-[10px] font-bold text-slate-500">{d.range}</span>
          ))}
        </div>
        <p className="text-xs text-slate-500 mt-3">진한 막대에 평균가가 들어 있습니다.</p>
      </div>

      <div>
        <h4 className={heading}><FileText className="w-3.5 h-3.5 text-indigo-500" />매물 {Math.min(items.length, 6)}개 보기</h4>
        <ul className="divide-y divide-slate-100">
          {items.slice(0, 6).map(item => (
            <li key={item.id} className="py-3 flex items-center gap-3 text-sm">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600 border border-rose-100 shrink-0">{item.platform}</span>
              <a href={item.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 truncate font-bold text-slate-800 hover:underline">{item.name}</a>
              <span className="font-extrabold text-slate-900 shrink-0">{won(item.marketPrice)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
