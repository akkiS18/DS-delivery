import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';

/**
 * Image element that fades in cleanly once decoded (no abrupt pop-in) and immediately marks already-cached images visible.
 */
export function SmoothImage({ className = '', src, onLoad, onError, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const el = ref.current;
    setLoaded(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [src]);

  return (
    <img
      {...rest}
      ref={ref}
      src={src}
      className={`img-fade ${loaded ? 'loaded' : ''} ${className}`.trim()}
      onLoad={e => {
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={e => {
        setLoaded(true);
        onError?.(e);
      }}
    />
  );
}
