import { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import { searchAddresses, type GeoPlace } from '../lib/routing';

interface AutocompleteProps {
  label?: string;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSelect: (place: GeoPlace) => void;
}

export function AddressAutocompleteInput({
  label,
  placeholder,
  value,
  onChangeText,
  onSelect,
}: AutocompleteProps) {
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const skipNextFetchRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < 3) {
      setResults([]);
      setOpen(false);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      searchAddresses(q, ctrl.signal)
        .then((list) => {
          setResults(list);
          setOpen(list.length > 0);
        })
        .catch(() => {
          // Ignore abort or offline failures
        })
        .finally(() => setLoading(false));
    }, 260);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [value]);

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{label}</label>
      )}
      <div className="relative">
        <MapPin className="h-3.5 w-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChangeText(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          className="ri-input ps-8 pe-7 text-xs"
        />
        {loading && (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400 absolute end-2.5 top-1/2 -translate-y-1/2" />
        )}
      </div>
      {open && results.length > 0 && (
        <ul className="absolute z-40 mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.map((place, idx) => (
            <li key={`${place.label}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  skipNextFetchRef.current = true;
                  onSelect(place);
                  setOpen(false);
                }}
                className="w-full text-start px-3 py-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition"
              >
                <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">{place.label}</div>
                {place.context && (
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{place.context}</div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
