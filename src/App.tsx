import { useEffect } from 'react';
import { BottomNav, TopBar } from './components/Nav';
import { ToastProvider } from './components/ui';
import { useStore } from './data/store';
import { useRoute } from './router';
import { Calendar } from './screens/Calendar';
import { Closet } from './screens/Closet';
import { Home } from './screens/Home';
import { ItemDetail } from './screens/ItemDetail';
import { ItemForm } from './screens/ItemForm';
import { Onboarding } from './screens/Onboarding';
import { Outfits } from './screens/Outfits';
import { Profile } from './screens/Profile';
import { Studio } from './screens/Studio';
import { applyTheme, themeById } from './theme/themes';

export function App() {
  const { data, saveFailed } = useStore();
  const route = useRoute();
  const { themeId, decorations, reducedMotion } = data.prefs;

  useEffect(() => applyTheme(themeById(themeId)), [themeId]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.decor = decorations && !themeById(themeId).minimal ? 'on' : 'off';
    root.dataset.motion = reducedMotion;
  }, [decorations, reducedMotion, themeId]);

  return (
    <ToastProvider>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      <div className="desktop">
        {!data.prefs.onboardingCompleted ? (
          <Onboarding />
        ) : (
          <>
            <TopBar saveFailed={saveFailed} />
            <div className="content" key={route.name + ('id' in route ? route.id ?? '' : '')}>
              <Screen route={route} />
            </div>
            <BottomNav route={route} />
          </>
        )}
      </div>
    </ToastProvider>
  );
}

function Screen({ route }: { route: ReturnType<typeof useRoute> }) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'closet':
      return <Closet />;
    case 'item':
      return <ItemDetail id={route.id} />;
    case 'itemNew':
      return <ItemForm duplicateOf={route.duplicateOf} />;
    case 'itemEdit':
      return <ItemForm editId={route.id} />;
    case 'studio':
      return <Studio route={route} />;
    case 'outfits':
      return <Outfits />;
    case 'calendar':
      return <Calendar initialDate={route.date} preselectOutfit={route.outfit} />;
    case 'profile':
      return <Profile />;
  }
}
