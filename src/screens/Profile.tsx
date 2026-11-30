import { useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button, Chip, ConfirmDialog, Field, useToast, Window } from '../components/ui';
import { buildBackup, downloadJson, parseBackup, restoreImages, type Backup } from '../data/backup';
import { useStore } from '../data/store';
import { STYLE_INTERESTS } from '../domain/catalog';
import type { Preferences } from '../domain/types';
import { dateKey, toggleIn } from '../domain/util';
import { THEMES } from '../theme/themes';

export function Profile() {
  const { data, dispatch, wipeEverything } = useStore();
  const toast = useToast();
  const p = data.prefs;
  const set = (patch: Partial<Preferences>) => dispatch({ type: 'prefs', patch });
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const [pendingImport, setPendingImport] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasDemo = data.items.some((i) => i.isDemo);

  const Toggle = ({ k, label, hint }: { k: keyof Preferences; label: string; hint?: string }) => (
    <label className="toggle">
      <input type="checkbox" checked={Boolean(p[k])} onChange={(e) => set({ [k]: e.target.checked } as Partial<Preferences>)} />
      <span>
        {label}
        {hint && <small className="hint block">{hint}</small>}
      </span>
    </label>
  );

  return (
    <main id="main" tabIndex={-1} className="screen profile">
      <h1 className="sr-only">Profile and settings</h1>

      <Window title="Theme & wallpaper" icon="palette" id="theme-title">
        <div className="theme-grid" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={p.themeId === t.id} className="theme-swatch" onClick={() => set({ themeId: t.id })}>
              <span className="theme-preview" style={{ background: t.tokens['bg-desktop'] }} aria-hidden="true">
                <span style={{ background: `linear-gradient(90deg, ${t.tokens['titlebar-from']}, ${t.tokens['titlebar-to']})` }} />
                <span style={{ background: t.tokens.surface }}>
                  <i style={{ background: t.tokens['primary-strong'] }} />
                  <i style={{ background: t.tokens.secondary }} />
                  <i style={{ background: t.tokens.accent }} />
                </span>
              </span>
              <span className="theme-name">
                {p.themeId === t.id && <Icon name="check" size={14} />} {t.name}
              </span>
              <span className="theme-blurb">{t.blurb}</span>
            </button>
          ))}
        </div>
        <Toggle k="decorations" label="Decorations" hint="Wallpaper pattern, butterflies, sparkles and default collage stickers." />
      </Window>

      <Window title="You" icon="user" id="you-title">
        <Field label="Display name (optional)" htmlFor="p-name" hint="Only used for the greeting. Stored on this device.">
          <input id="p-name" className="input" maxLength={30} value={p.displayName ?? ''} onChange={(e) => set({ displayName: e.target.value || undefined })} />
        </Field>
        <Toggle k="greeting" label="Show a greeting on Home" />
        <fieldset className="fieldset">
          <legend>Style interests (shapes outfit ideas)</legend>
          <div className="chip-row wrap">
            {STYLE_INTERESTS.map((s) => (
              <Chip key={s} selected={p.styleInterests.includes(s)} onClick={() => set({ styleInterests: toggleIn(p.styleInterests, s) })}>
                {s}
              </Chip>
            ))}
          </div>
        </fieldset>
        <div className="banner subtle">
          <Icon name="info" size={16} />
          <span>Avatar customisation is planned for v1.1. Until then, flat-lay and collage work without one — and the avatar will always be optional.</span>
        </div>
      </Window>

      <Window title="Studio & suggestions" icon="sparkle" id="studio-pref-title">
        <fieldset className="fieldset">
          <legend>Default preview</legend>
          <div className="chip-row">
            <Chip selected={p.defaultMode === 'flatlay'} onClick={() => set({ defaultMode: 'flatlay' })}>
              Flat-lay
            </Chip>
            <Chip selected={p.defaultMode === 'collage'} onClick={() => set({ defaultMode: 'collage' })}>
              Collage
            </Chip>
          </div>
        </fieldset>
        <Toggle k="recommendations" label="Outfit ideas" hint="Simple on-device rules using only your closet. No AI service." />
        <Toggle k="wearTracking" label="Wear tracking" hint="Adds a “Wore it” counter on items. Off by default." />
      </Window>

      <Window title="Accessibility & motion" icon="eye" id="a11y-title">
        <fieldset className="fieldset">
          <legend>Reduce motion</legend>
          <div className="chip-row">
            {(
              [
                ['system', 'Match my device'],
                ['on', 'On'],
                ['off', 'Off'],
              ] as const
            ).map(([v, l]) => (
              <Chip key={v} selected={p.reducedMotion === v} onClick={() => set({ reducedMotion: v })}>
                {l}
              </Chip>
            ))}
          </div>
        </fieldset>
        <p className="hint">For the calmest, highest-contrast look, choose “Minimal Mode” above. Text follows your browser or device text size.</p>
      </Window>

      <Window title="Privacy & data" icon="lock" id="privacy-title">
        <p>
          <strong>Your closet is yours.</strong> Everything — items, photos, looks and plans — is stored only in this browser on this device. Nothing is uploaded,
          shared or used for training. There are no accounts, ads or analytics.
        </p>
        <p className="hint">Tip: browsers can clear site data. Export a backup now and then.</p>
        <div className="row wrap">
          <Button
            icon="download"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                downloadJson(await buildBackup(data), `closet-exe-backup-${dateKey(new Date())}.json`);
                toast('Backup downloaded');
              } catch {
                toast('Couldn’t build the export. Try again.', 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            Export my data
          </Button>
          <Button icon="upload" onClick={() => fileRef.current?.click()}>
            Import a backup
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            aria-hidden="true"
            tabIndex={-1}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 200 * 1024 * 1024) return toast('That file is too big to be a backup.', 'error');
              try {
                setPendingImport(parseBackup(await f.text()));
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Couldn’t read that file.', 'error');
              }
            }}
          />
          {hasDemo && (
            <Button icon="close" onClick={() => setConfirmDemo(true)}>
              Remove sample pieces
            </Button>
          )}
          {!hasDemo && (
            <Button icon="sparkle" onClick={() => { dispatch({ type: 'demo/add' }); toast('Sample pieces added'); }}>
              Add sample pieces
            </Button>
          )}
        </div>
        <div className="danger-zone">
          <h3>Delete everything</h3>
          <p className="hint">Removes every item, photo, look, plan and setting from this device. Export first if you want a copy.</p>
          <Button variant="danger" icon="trash" onClick={() => setConfirmWipe(true)}>
            Delete all my data
          </Button>
        </div>
      </Window>

      <Window title="About" icon="info" id="about-title">
        <p>
          CLOSET.EXE v0.1 — an original Y2K-inspired wardrobe. All art is drawn in code for this app. Suggestions are ideas, not fashion rules.
        </p>
        <Button
          variant="ghost"
          icon="restore"
          onClick={() => {
            set({ onboardingCompleted: false });
          }}
        >
          Replay welcome setup
        </Button>
      </Window>

      <ConfirmDialog
        open={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        danger
        title="Delete all data?"
        confirmLabel="Delete everything"
        message={<p>This permanently removes your whole closet from this device. It can’t be undone.</p>}
        onConfirm={async () => {
          await wipeEverything();
          toast('All data deleted', 'info');
        }}
      />
      <ConfirmDialog
        open={confirmDemo}
        onClose={() => setConfirmDemo(false)}
        title="Remove sample pieces?"
        confirmLabel="Remove samples"
        message={<p>Sample items and sample looks will be removed. Your own items and looks stay. Any of your looks that used sample pieces will lose those pieces.</p>}
        onConfirm={() => {
          dispatch({ type: 'demo/remove' });
          toast('Sample pieces removed', 'info');
        }}
      />
      <ConfirmDialog
        open={Boolean(pendingImport)}
        onClose={() => setPendingImport(null)}
        danger
        title="Replace your closet?"
        confirmLabel="Import & replace"
        message={
          <p>
            This backup has {pendingImport?.data.items.length} items and {pendingImport?.data.outfits.length} looks. Importing replaces what’s on this device now.
          </p>
        }
        onConfirm={async () => {
          if (!pendingImport) return;
          try {
            await restoreImages(pendingImport);
            dispatch({ type: 'replace', data: { ...pendingImport.data, prefs: { ...pendingImport.data.prefs, onboardingCompleted: true } } });
            toast('Backup imported');
          } catch {
            toast('Import failed — nothing was changed.', 'error');
          }
        }}
      />
    </main>
  );
}
