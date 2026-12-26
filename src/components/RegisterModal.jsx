import { useState, useEffect, useRef } from 'react';
import { X, Loader2, Activity } from 'lucide-react';
import axios from 'axios';
import StatsDashboard from './StatsDashboard';


const API_URL = import.meta.env.VITE_API_URL ?? 'https://used-market-price.onrender.com';


export default function RegisterModal({ onClose }) {
  const [formData, setFormData] = useState({ name: '', price: '', defectDetail: '' });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const abortControllerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // Defensive Input Sanitization
    const sanitizedName = formData.name.trim();
    if (!sanitizedName) {
      setError('조회할 제품 이름을 정확히 입력하세요.');
      return;
    }
    
    // Prevent buffer overflows or heavy database queries
    if (sanitizedName.length > 60) {
      setError('제품명은 최대 60자까지 입력 가능합니다.');
      return;
    }

    const sanitizedPrice = parseInt(formData.price);
    if (isNaN(sanitizedPrice) || sanitizedPrice <= 0) {
      setError('올바른 가격 정보를 입력하세요.');
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError('');
    setResult(null);
    
    try {
      // Parallel requests for valuation analysis and raw marketplace scraping
      const [analyzeRes, searchRes] = await Promise.all([
        axios.post(`${API_URL}/api/analyze`, {
          name: sanitizedName,
          price: sanitizedPrice,
          defectDetail: formData.defectDetail.trim()
        }, { signal: controller.signal }),
        axios.get(`${API_URL}/api/search?q=${encodeURIComponent(sanitizedName)}`, { signal: controller.signal })
      ]);
      setResult({
        ...analyzeRes.data,
        items: searchRes.data.items || [],
        stats: searchRes.data.stats || null
      });
    } catch (err) {
      if (axios.isCancel(err) || err.name === 'CanceledError') {
        return; // Aborted
      }
      setError('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-xs">
      <div className={`bg-white w-full rounded-3xl shadow-xl overflow-hidden animate-slide-up border border-slate-200 max-h-[92vh] flex flex-col transition-all duration-300 ${
        result ? 'max-w-5xl' : 'max-w-lg'
      }`}>
        {/* Modal Header */}
        <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-white shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-indigo-600 rounded-lg flex items-center justify-center text-white">
              <Activity className="w-3.5 h-3.5" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">시세 알아보기 및 예상가 분석</h2>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-50 border border-slate-150 rounded-full transition-colors text-slate-500 shadow-xs">
            <X className="w-4 h-4" />
          </button>
        </div>
        
        {/* Modal Content Scroll Area */}
        <div className="p-6 overflow-y-auto flex-grow bg-[#f8f9fc]">
          {loading ? (
            /* Premium Loader Skeleton UI */
            <div className="max-w-md mx-auto py-16 flex flex-col items-center justify-center gap-4 text-center">
              <Loader2 className="w-10 h-10 text-indigo-650 animate-spin" />
              <div>
                <h3 className="font-bold text-slate-800 text-sm">시세 계산 중</h3>
                <p className="text-xs text-slate-400 mt-1">새 매물을 찾고, 없으면 저장된 매물로 계산합니다.</p>
              </div>
            </div>
          ) : !result ? (
            /* Input Form Screen */
            <form onSubmit={handleSubmit} className="space-y-5 max-w-md mx-auto py-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">알아보고 싶은 제품 이름</label>
                <input 
                  type="text" 
                  value={formData.name}
                  onChange={e => setFormData({...formData, name: e.target.value})}
                  className="w-full h-12 px-4 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all text-sm text-slate-800 placeholder:text-slate-400"
                  placeholder="예: 맥북 프로 M2 16인치"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">희망 구매/판매 가격 (원)</label>
                <input 
                  type="number" 
                  value={formData.price}
                  onChange={e => setFormData({...formData, price: e.target.value})}
                  className="w-full h-12 px-4 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all text-sm text-slate-800 placeholder:text-slate-400"
                  placeholder="예: 1850000"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 flex justify-between">
                  <span>대상 제품 하자 상세 (선택)</span>
                  <span className="text-slate-400 font-normal normal-case">안 쓰면 하자 없음으로 계산</span>
                </label>
                <textarea 
                  value={formData.defectDetail}
                  onChange={e => setFormData({...formData, defectDetail: e.target.value})}
                  className="w-full h-24 p-4 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all text-sm text-slate-800 placeholder:text-slate-400 resize-none"
                  placeholder="예: 액정 모서리 잔기스 있음, 배터리 효율 83%"
                />
              </div>
              
              {error && <div className="text-xs font-bold text-rose-500 mt-2 bg-rose-50 p-3 rounded-lg border border-rose-100">{error}</div>}
              
              <button 
                type="submit" 
                className="w-full h-12 mt-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer shadow-sm"
              >
                거래 데이터 기반 시세 분석
              </button>
            </form>
          ) : (
            /* Spacious Analytics Dashboard Screen */
            <div className="space-y-8 animate-fade-in">
              {/* 예상가 배너 */}
              <div className="p-6 bg-indigo-600 rounded-3xl text-white shadow-xs relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                <div>
                  <div className="text-[10px] font-bold text-indigo-200 tracking-wider uppercase mb-1">
                    MARKET VALUATION REPORT
                  </div>
                  <h3 className="text-2xl font-black mb-1">&lsquo;{result.name}&rsquo; 예상가</h3>
                  <p className="text-indigo-100 text-xs">
                    {result.isEmpty 
                      ? '수집된 시세 데이터가 부족하여 예상가를 계산할 수 없습니다.' 
                      : (formData.defectDetail ? `기입하신 하자 내역(${formData.defectDetail})에 따른 감가가 차등 적용되었습니다.` : '하자가 없는 것으로 보고 계산했습니다.')}
                  </p>
                </div>
                
                <div className="bg-white/10 backdrop-blur-md px-5 py-4 rounded-2xl border border-white/20 text-right shrink-0 w-full md:w-auto">
                  <div className="text-xs text-indigo-200 font-bold mb-1">희망가 {parseInt(formData.price).toLocaleString()}원 대비</div>
                  <div className="text-3xl font-black">
                    {result.appropriatePrice > 0 ? `${result.appropriatePrice.toLocaleString()}원` : '평가 불가'}
                  </div>
                  <div className="text-[11px] font-bold text-indigo-100 mt-1">
                    {result.newProductPrice > 0 
                      ? `새상품 대비 약 ${Math.round((1 - result.appropriatePrice / result.newProductPrice) * 100)}% 저렴` 
                      : '시세 기준 데이터 없음'}
                  </div>
                  {result.newProductPrice > 0 && (
                    <div className="text-[10px] text-indigo-200 mt-0.5">새상품 가격은 평균 시세의 1.45배로 추정</div>
                  )}
                </div>
              </div>

              <StatsDashboard stats={result.stats} searchQuery={result.name} items={result.items} />

              {/* Bottom Buttons */}
              <button 
                onClick={() => setResult(null)}
                className="w-full h-12 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl transition-colors mt-4 shrink-0 cursor-pointer text-sm border border-slate-200 shadow-xs"
              >
                다른 상품 다시 알아보기
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
