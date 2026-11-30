import { useEffect, useMemo, useState } from 'react';
import { OutfitCover } from '../components/cards';
import { Icon } from '../components/Icon';
import { Button, ConfirmDialog, Dialog, EmptyState, Field, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { EVENT_LABELS } from '../domain/catalog';
import type { EventLabel, PlannedOutfit } from '../domain/types';
import { dateKey, formatDate, monthGrid, nowIso, parseDateKey, uid, weekDates } from '../domain/util';
import { navigate } from '../router';

type View = 'month' | 'week' | 'agenda';

export function Calendar({ initialDate, preselectOutfit }: { initialDate?: string; preselectOutfit?: string }) {
  const { data, dispatch } = useStore();
  const toast = useToast();
  const today = dateKey(new Date());
  const [selected, setSelected] = useState(initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : today);
  const [cursor, setCursor] = useState(() => parseDateKey(selected));
  const [view, setView] = useState<View>('month');
  const [editing, setEditing] = useState<Partial<PlannedOutfit> | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PlannedOutfit | null>(null);

  useEffect(() => {
    if (preselectOutfit) setEditing({ date: selected, outfitId: preselectOutfit });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectOutfit]);

  const byDate = useMemo(() => {
    const m = new Map<string, PlannedOutfit[]>();
    for (const p of data.plans) m.set(p.date, [...(m.get(p.date) ?? []), p]);
    return m;
  }, [data.plans]);
  const outfitById = (id: string) => data.outfits.find((o) => o.id === id);

  const days = view === 'month' ? monthGrid(cursor.getFullYear(), cursor.getMonth()) : weekDates(cursor);
  const shift = (dir: 1 | -1) => {
    const d = new Date(cursor);
    if (view === 'month') d.setMonth(d.getMonth() + dir, 1);
    else d.setDate(d.getDate() + 7 * dir);
    setCursor(d);
  };
  const heading =
    view === 'month'
      ? cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : `${days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

  const upcoming = data.plans.filter((p) => p.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const selectedPlans = byDate.get(selected) ?? [];
  const activeOutfits = data.outfits.filter((o) => !o.archivedAt);

  const savePlan = () => {
    if (!editing?.outfitId || !editing.date) return;
    const t = nowIso();
    const plan: PlannedOutfit = {
      id: editing.id ?? uid('p_'),
      outfitId: editing.outfitId,
      date: editing.date,
      eventLabel: editing.eventLabel,
      notes: editing.notes?.trim() || undefined,
      createdAt: editing.createdAt ?? t,
      updatedAt: t,
    };
    dispatch({ type: 'plan/upsert', plan });
    setEditing(null);
    setSelected(plan.date);
    toast(editing.id ? 'Plan updated' : 'Look planned!');
    if (preselectOutfit) history.replaceState(null, '', `#/calendar?date=${plan.date}`);
  };

  const PlanCard = ({ p }: { p: PlannedOutfit }) => {
    const o = outfitById(p.outfitId);
    return (
      <li className="plan-card">
        <a href={o ? `#/studio/${o.id}` : undefined} className="plan-main" aria-label={o ? `Open ${o.name}` : 'Outfit no longer exists'}>
          {o && <OutfitCover outfit={o} items={data.items} decorations={data.prefs.decorations} />}
          <div>
            {view === 'agenda' && <p className="eyebrow">{formatDate(p.date)}</p>}
            <p className="title">{o?.name ?? 'Deleted look'}</p>
            {p.eventLabel && <span className="tag">{EVENT_LABELS.find((e) => e.id === p.eventLabel)?.label}</span>}
            {p.notes && <p className="muted small">{p.notes}</p>}
          </div>
        </a>
        <div className="row">
          <Button size="sm" icon="edit" onClick={() => setEditing(p)} aria-label={`Change plan for ${formatDate(p.date)}`}>
            Change
          </Button>
          <Button size="sm" variant="ghost" icon="trash" onClick={() => setConfirmRemove(p)} aria-label={`Remove plan for ${formatDate(p.date)}`}>
            Remove
          </Button>
        </div>
      </li>
    );
  };

  return (
    <main id="main" tabIndex={-1} className="screen">
      <Window title="Calendar" icon="calendar" headingLevel={1} id="cal-title">
        <div className="cal-toolbar">
          <div className="mode-toggle" role="radiogroup" aria-label="Calendar view">
            {(['month', 'week', 'agenda'] as View[]).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>
                {view === v && <Icon name="check" size={14} />} {v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
          {view !== 'agenda' && (
            <div className="row cal-nav">
              <button type="button" className="icon-btn" aria-label={`Previous ${view}`} onClick={() => shift(-1)}>
                <Icon name="left" />
              </button>
              <h2 className="cal-heading" aria-live="polite">
                {heading}
              </h2>
              <button type="button" className="icon-btn" aria-label={`Next ${view}`} onClick={() => shift(1)}>
                <Icon name="right" />
              </button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCursor(new Date());
                  setSelected(today);
                }}
              >
                Today
              </Button>
            </div>
          )}
        </div>

        {view === 'agenda' ? (
          upcoming.length ? (
            <ul className="plan-list">
              {upcoming.map((p) => (
                <PlanCard key={p.id} p={p} />
              ))}
            </ul>
          ) : (
            <EmptyState art="calendar" title="Nothing planned yet." body="Plan a look for school, work, a trip, or just Tuesday.">
              <Button variant="primary" icon="plus" onClick={() => setEditing({ date: today })}>
                Plan a look
              </Button>
            </EmptyState>
          )
        ) : (
          <>
            <div className={`cal-grid ${view}`} role="grid" aria-label={heading}>
              <div role="row" className="cal-row head">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <span role="columnheader" key={d}>
                    {d}
                  </span>
                ))}
              </div>
              {Array.from({ length: days.length / 7 }, (_, r) => (
                <div role="row" className="cal-row" key={r}>
                  {days.slice(r * 7, r * 7 + 7).map((d) => {
                    const k = dateKey(d);
                    const plans = byDate.get(k) ?? [];
                    const outside = view === 'month' && d.getMonth() !== cursor.getMonth();
                    const first = plans[0] && outfitById(plans[0].outfitId);
                    return (
                      <div role="gridcell" key={k} aria-selected={k === selected}>
                        <button
                          type="button"
                          className={`cal-day ${outside ? 'outside' : ''} ${k === today ? 'today' : ''} ${k === selected ? 'selected' : ''}`}
                          onClick={() => setSelected(k)}
                          aria-label={`${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${k === today ? ', today' : ''}${
                            plans.length ? `, ${plans.length} planned look${plans.length === 1 ? '' : 's'}` : ''
                          }`}
                        >
                          <span className="cal-num">{d.getDate()}</span>
                          {view === 'week' && first ? (
                            <span className="cal-week-cover">
                              <OutfitCover outfit={first} items={data.items} decorations={false} />
                            </span>
                          ) : plans.length > 0 ? (
                            <span className="cal-dot" aria-hidden="true">
                              <Icon name="heart" size={10} filled />
                              {plans.length > 1 ? plans.length : ''}
                            </span>
                          ) : null}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <section className="day-panel" aria-labelledby="day-title">
              <div className="row between wrap">
                <h2 className="section-title" id="day-title">
                  {formatDate(selected, { weekday: 'long', month: 'long', day: 'numeric' })}
                  {selected === today ? ' · Today' : ''}
                </h2>
                <Button size="sm" variant="primary" icon="plus" onClick={() => setEditing({ date: selected })}>
                  Plan outfit
                </Button>
              </div>
              {selectedPlans.length ? (
                <ul className="plan-list">
                  {selectedPlans.map((p) => (
                    <PlanCard key={p.id} p={p} />
                  ))}
                </ul>
              ) : (
                <p className="muted">Nothing planned. Wear whatever feels right!</p>
              )}
            </section>
          </>
        )}
      </Window>

      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Change plan' : 'Plan a look'}
        icon="calendar"
        wide
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="primary" icon="check" disabled={!editing?.outfitId || !editing?.date} onClick={savePlan}>
              {editing?.id ? 'Save changes' : 'Plan it'}
            </Button>
          </>
        }
      >
        {editing && (
          <>
            <div className="two-col">
              <Field label="Date" htmlFor="pl-date">
                <input id="pl-date" type="date" className="input" value={editing.date ?? ''} onChange={(e) => setEditing({ ...editing, date: e.target.value })} />
              </Field>
              <Field label="Event (optional)" htmlFor="pl-ev">
                <select id="pl-ev" className="select" value={editing.eventLabel ?? ''} onChange={(e) => setEditing({ ...editing, eventLabel: (e.target.value || undefined) as EventLabel })}>
                  <option value="">—</option>
                  {EVENT_LABELS.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Notes (optional)" htmlFor="pl-notes">
              <input id="pl-notes" className="input" maxLength={200} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </Field>
            <fieldset className="fieldset">
              <legend>Choose a saved look</legend>
              {activeOutfits.length === 0 ? (
                <p className="hint">You don’t have any saved looks yet.</p>
              ) : (
                <div className="pick-outfits" role="radiogroup" aria-label="Saved looks">
                  {activeOutfits.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={editing.outfitId === o.id}
                      className={`pick-outfit ${editing.outfitId === o.id ? 'is-selected' : ''}`}
                      onClick={() => setEditing({ ...editing, outfitId: o.id })}
                    >
                      <OutfitCover outfit={o} items={data.items} decorations={false} />
                      <span>
                        {editing.outfitId === o.id && <Icon name="check" size={12} />} {o.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <Button size="sm" icon="studio" onClick={() => navigate('/studio?new=1')}>
                Create a new look instead
              </Button>
            </fieldset>
          </>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmRemove)}
        onClose={() => setConfirmRemove(null)}
        title="Remove this plan?"
        confirmLabel="Remove"
        message={<p>The look stays saved — only this calendar entry is removed.</p>}
        onConfirm={() => {
          if (confirmRemove) dispatch({ type: 'plan/delete', id: confirmRemove.id });
          toast('Plan removed', 'info');
        }}
      />
    </main>
  );
}
