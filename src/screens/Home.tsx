import { useMemo, useState } from 'react';
import { ItemCard, OutfitCover } from '../components/cards';
import { Icon } from '../components/Icon';
import { ItemArt } from '../components/ItemArt';
import { Butterfly, Button, EmptyState, Sparkle, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { outfitFromItems } from '../domain/outfit';
import { recommend } from '../domain/recommend';
import { dateKey } from '../domain/util';
import { navigate } from '../router';

export function Home() {
  const { data, dispatch } = useStore();
  const toast = useToast();
  const [seed, setSeed] = useState(1);
  const [disliked, setDisliked] = useState<string[]>([]);
  const items = data.items.filter((i) => !i.archivedAt);
  const outfits = data.outfits.filter((o) => !o.archivedAt);
  const today = dateKey(new Date());
  const todayPlan = data.plans.find((p) => p.date === today);
  const todayOutfit = todayPlan && data.outfits.find((o) => o.id === todayPlan.outfitId);
  const recentItems = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
  const recentOutfits = [...outfits].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
  const favOutfits = outfits.filter((o) => o.isFavorite).slice(0, 4);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const ideas = useMemo(
    () =>
      data.prefs.recommendations
        ? recommend(data.items, { styleInterests: data.prefs.styleInterests, seed, count: 3, dislikedItemIds: disliked })
        : [],
    [data.items, data.prefs.recommendations, data.prefs.styleInterests, seed, disliked],
  );

  if (!items.length && !outfits.length) {
    return (
      <main id="main" tabIndex={-1} className="screen">
        <Window title="welcome.txt" icon="hanger" headingLevel={1} id="home-title">
          <EmptyState title="Your closet is waiting for its first look." body="Add a few pieces and start making looks.">
            <Button variant="primary" icon="plus" onClick={() => navigate('/item/new')}>
              Add your first item
            </Button>
            <Button icon="sparkle" onClick={() => dispatch({ type: 'demo/add' })}>
              Explore sample outfits
            </Button>
          </EmptyState>
        </Window>
      </main>
    );
  }

  return (
    <main id="main" tabIndex={-1} className="screen home">
      <div className="home-hero">
        <div>
          <h1 className="display">
            {data.prefs.greeting ? `${greet}${data.prefs.displayName ? `, ${data.prefs.displayName}` : ''}!` : 'Home'}
          </h1>
          <p className="muted">
            {items.length} piece{items.length === 1 ? '' : 's'} · {outfits.length} look{outfits.length === 1 ? '' : 's'}
          </p>
        </div>
        {data.prefs.decorations && (
          <div className="hero-decor" aria-hidden="true">
            <Butterfly size={40} className="float" />
            <Sparkle size={18} className="twinkle" />
          </div>
        )}
      </div>

      <div className="quick-actions">
        <Button variant="primary" icon="plus" onClick={() => navigate('/item/new')}>
          Add item
        </Button>
        <Button icon="studio" onClick={() => navigate('/studio?new=1')}>
          Create outfit
        </Button>
        <Button icon="calendar" onClick={() => navigate(`/calendar?date=${today}`)}>
          Plan a look
        </Button>
      </div>

      <div className="home-grid">
        <Window title="today.exe" icon="calendar" id="today-title">
          {todayOutfit ? (
            <a className="today-card" href={`#/studio/${todayOutfit.id}`}>
              <OutfitCover outfit={todayOutfit} items={data.items} decorations={data.prefs.decorations} />
              <div>
                <p className="eyebrow">Today’s outfit{todayPlan?.eventLabel ? ` · ${todayPlan.eventLabel}` : ''}</p>
                <p className="title">{todayOutfit.name}</p>
                {todayPlan?.notes && <p className="muted">{todayPlan.notes}</p>}
              </div>
            </a>
          ) : (
            <div className="today-empty">
              <p>Nothing planned for today.</p>
              <Button size="sm" icon="calendar" onClick={() => navigate(`/calendar?date=${today}`)}>
                Plan a look
              </Button>
            </div>
          )}
        </Window>

        {data.draft && data.draft.items.length > 0 && (
          <Window title="Continue where you left off" icon="edit" id="draft-title">
            <a className="today-card" href="#/studio?draft=1">
              <OutfitCover outfit={data.draft} items={data.items} decorations={data.prefs.decorations} />
              <div>
                <p className="eyebrow">Unsaved draft</p>
                <p className="title">{data.draft.name}</p>
              </div>
            </a>
          </Window>
        )}

        {data.prefs.recommendations && ideas.length > 0 && (
          <Window
            title="Try a new combo"
            icon="sparkle"
            id="ideas-title"
            className="span-2"
            actions={
              <button type="button" className="titlebar-btn" onClick={() => setSeed((s) => s + 1)} aria-label="Shuffle ideas">
                <Icon name="shuffle" size={16} />
              </button>
            }
          >
            <p className="muted small">Ideas from pieces you own — not fashion rules. Items in the laundry are skipped.</p>
            <ul className="ideas">
              {ideas.map((s, idx) => (
                <li key={idx} className="idea">
                  <div className="idea-pieces" aria-hidden="true">
                    {s.items.map((it) => (
                      <span key={it.id} className="idea-piece">
                        <ItemArt item={it} />
                      </span>
                    ))}
                  </div>
                  <p className="idea-list">{s.items.map((i) => i.name).join(' + ')}</p>
                  <p className="muted small">{s.reasons[0]}</p>
                  <div className="row wrap">
                    <Button
                      size="sm"
                      variant="primary"
                      icon="heart"
                      onClick={() => {
                        const o = outfitFromItems(s.items, data.items, `Idea ${new Date().toLocaleDateString()}`, data.prefs.defaultMode);
                        dispatch({ type: 'outfit/upsert', outfit: { ...o, tags: ['idea'] } });
                        toast('Look saved!');
                      }}
                    >
                      Save this look
                    </Button>
                    <Button
                      size="sm"
                      icon="edit"
                      onClick={() => {
                        dispatch({ type: 'draft', draft: outfitFromItems(s.items, data.items, 'New idea', data.prefs.defaultMode) });
                        navigate('/studio?draft=1');
                      }}
                    >
                      Tweak
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDisliked((d) => [...d, ...s.items.map((i) => i.id)]);
                        toast('No worries — try another combo.', 'info');
                      }}
                    >
                      Not my vibe
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Window>
        )}

        <Window title="Recently added" icon="hanger" id="recent-title" className="span-2" actions={<a className="titlebar-link" href="#/closet">See all</a>}>
          <div className="item-grid compact">
            {recentItems.map((i) => (
              <ItemCard key={i.id} item={i} onToggleFavorite={() => dispatch({ type: 'item/patch', id: i.id, patch: { isFavorite: !i.isFavorite } })} />
            ))}
          </div>
        </Window>

        {(favOutfits.length ? favOutfits : recentOutfits).length > 0 && (
          <Window
            title={favOutfits.length ? 'Favourite looks' : 'Recent looks'}
            icon="heart"
            id="fav-title"
            className="span-2"
            actions={<a className="titlebar-link" href="#/outfits">All looks</a>}
          >
            <div className="cover-row">
              {(favOutfits.length ? favOutfits : recentOutfits).map((o) => (
                <a key={o.id} href={`#/studio/${o.id}`} className="cover-link">
                  <OutfitCover outfit={o} items={data.items} decorations={data.prefs.decorations} />
                  <span>{o.name}</span>
                </a>
              ))}
            </div>
          </Window>
        )}
      </div>
    </main>
  );
}
