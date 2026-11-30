import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { AppData, ClothingItem, Outfit, PlannedOutfit, Preferences } from '../domain/types';
import { nowIso } from '../domain/util';
import { demoItems, demoOutfits } from './demo';
import { clearData, clearImages, deleteImage, loadData, saveData } from './storage';

export const DEFAULT_PREFS: Preferences = {
  themeId: 'bubblegum',
  decorations: true,
  reducedMotion: 'system',
  sounds: false,
  greeting: true,
  styleInterests: [],
  defaultMode: 'flatlay',
  recommendations: true,
  wearTracking: false,
  onboardingCompleted: false,
};

export const emptyData = (): AppData => ({ version: 1, items: [], outfits: [], plans: [], prefs: { ...DEFAULT_PREFS } });

export type Action =
  | { type: 'item/upsert'; item: ClothingItem }
  | { type: 'item/patch'; id: string; patch: Partial<ClothingItem> }
  | { type: 'item/delete'; id: string }
  | { type: 'outfit/upsert'; outfit: Outfit }
  | { type: 'outfit/patch'; id: string; patch: Partial<Outfit> }
  | { type: 'outfit/delete'; id: string }
  | { type: 'plan/upsert'; plan: PlannedOutfit }
  | { type: 'plan/delete'; id: string }
  | { type: 'prefs'; patch: Partial<Preferences> }
  | { type: 'draft'; draft?: Outfit }
  | { type: 'demo/add' }
  | { type: 'demo/remove' }
  | { type: 'replace'; data: AppData };

export function reducer(s: AppData, a: Action): AppData {
  const t = nowIso();
  switch (a.type) {
    case 'item/upsert': {
      const exists = s.items.some((i) => i.id === a.item.id);
      const item = { ...a.item, updatedAt: t };
      return { ...s, items: exists ? s.items.map((i) => (i.id === item.id ? item : i)) : [item, ...s.items] };
    }
    case 'item/patch':
      return { ...s, items: s.items.map((i) => (i.id === a.id ? { ...i, ...a.patch, updatedAt: t } : i)) };
    case 'item/delete':
      // Outfits keep a gap rather than silently changing; UI shows "removed piece".
      return {
        ...s,
        items: s.items.filter((i) => i.id !== a.id),
        outfits: s.outfits.map((o) => ({ ...o, items: o.items.filter((p) => p.itemId !== a.id) })),
      };
    case 'outfit/upsert': {
      const exists = s.outfits.some((o) => o.id === a.outfit.id);
      const outfit = { ...a.outfit, updatedAt: t };
      return { ...s, outfits: exists ? s.outfits.map((o) => (o.id === outfit.id ? outfit : o)) : [outfit, ...s.outfits] };
    }
    case 'outfit/patch':
      return { ...s, outfits: s.outfits.map((o) => (o.id === a.id ? { ...o, ...a.patch, updatedAt: t } : o)) };
    case 'outfit/delete':
      return { ...s, outfits: s.outfits.filter((o) => o.id !== a.id), plans: s.plans.filter((p) => p.outfitId !== a.id) };
    case 'plan/upsert': {
      const exists = s.plans.some((p) => p.id === a.plan.id);
      const plan = { ...a.plan, updatedAt: t };
      return { ...s, plans: exists ? s.plans.map((p) => (p.id === plan.id ? plan : p)) : [...s.plans, plan] };
    }
    case 'plan/delete':
      return { ...s, plans: s.plans.filter((p) => p.id !== a.id) };
    case 'prefs':
      return { ...s, prefs: { ...s.prefs, ...a.patch } };
    case 'draft':
      return { ...s, draft: a.draft };
    case 'demo/add': {
      const have = new Set(s.items.map((i) => i.id));
      const items = demoItems().filter((i) => !have.has(i.id));
      const allItems = [...s.items, ...items];
      const haveO = new Set(s.outfits.map((o) => o.id));
      const outfits = demoOutfits(allItems).filter((o) => !haveO.has(o.id));
      return { ...s, items: [...s.items, ...items], outfits: [...s.outfits, ...outfits] };
    }
    case 'demo/remove': {
      const demoIds = new Set(s.items.filter((i) => i.isDemo).map((i) => i.id));
      const outfits = s.outfits
        .filter((o) => !o.isDemo)
        .map((o) => ({ ...o, items: o.items.filter((p) => !demoIds.has(p.itemId)) }));
      const keep = new Set(outfits.map((o) => o.id));
      return { ...s, items: s.items.filter((i) => !i.isDemo), outfits, plans: s.plans.filter((p) => keep.has(p.outfitId)) };
    }
    case 'replace':
      return a.data;
  }
}

interface Ctx {
  data: AppData;
  dispatch: (a: Action) => void;
  saveFailed: boolean;
  deleteItem: (id: string) => Promise<void>;
  wipeEverything: () => Promise<void>;
}

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children, initial }: { children: ReactNode; initial?: AppData }) {
  const [data, dispatch] = useReducer(reducer, undefined, () => initial ?? loadData() ?? emptyData());
  const [saveFailed, setSaveFailed] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Debounced autosave.
    const h = setTimeout(() => setSaveFailed(!saveData(data)), 150);
    return () => clearTimeout(h);
  }, [data]);

  // Flush on tab hide so nothing is lost on iOS app-switch.
  useEffect(() => {
    const flush = () => document.visibilityState === 'hidden' && saveData(data);
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, [data]);

  const deleteItem = useCallback(
    async (id: string) => {
      const item = data.items.find((i) => i.id === id);
      dispatch({ type: 'item/delete', id });
      if (item?.imageId) await deleteImage(item.imageId).catch(() => undefined);
    },
    [data.items],
  );

  const wipeEverything = useCallback(async () => {
    clearData();
    await clearImages().catch(() => undefined);
    dispatch({ type: 'replace', data: emptyData() });
  }, []);

  const value = useMemo(() => ({ data, dispatch, saveFailed, deleteItem, wipeEverything }), [data, saveFailed, deleteItem, wipeEverything]);
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}
