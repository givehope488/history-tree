import { useEffect, useState } from 'react';

/**
 * 响应式断点查询。
 * 主要给「必须换一套 DOM 结构」的组件用（例如手机上的详情抽屉）；
 * 只是改样式的地方仍然优先用 Tailwind 的 sm:/lg:。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
