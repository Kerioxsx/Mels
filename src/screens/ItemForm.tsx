import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { ItemIllustration } from '../components/ItemArt';
import { Button, Chip, Field, useToast, Window } from '../components/ui';
import { invalidateImage, useImageUrl } from '../components/useImageUrl';
import { processPhoto, validateImageFile } from '../data/images';
import { deleteImage, putImage } from '../data/storage';
import { useStore } from '../data/store';
import { AVAILABILITY_LABELS, CATEGORIES, categoryById, COLORS, OCCASIONS, PATTERNS, SEASONS } from '../domain/catalog';
import { suggestName } from '../domain/closet';
import type { ClothingItem } from '../domain/types';
import { nowIso, toggleIn, uid } from '../domain/util';
import { navigate } from '../router';

type Draft = Omit<ClothingItem, 'id' | 'createdAt' | 'updatedAt'>;

const blank = (): Draft => ({
  name: '',
  category: '',
  seasons: [],
  occasions: [],
  styleTags: [],
  isFavorite: false,
  availability: 'available',
  wearCount: 0,
});

// Unsaved form text survives an accidental navigation (not photos).
const FORM_KEY = 'closet-exe:item-form';

export function ItemForm({ editId, duplicateOf }: { editId?: string; duplicateOf?: string }) {
  const { data, dispatch } = useStore();
  const toast = useToast();
  const existing = editId ? data.items.find((i) => i.id === editId) : undefined;
  const source = duplicateOf ? data.items.find((i) => i.id === duplicateOf) : undefined;

  const [d, setD] = useState<Draft>(() => {
    if (existing) return { ...existing };
    if (source) return { ...source, name: `${source.name} (copy)`, imageId: undefined, isDemo: false, wearCount: 0, archivedAt: undefined };
    try {
      const saved = sessionStorage.getItem(FORM_KEY);
      if (saved) return { ...blank(), ...JSON.parse(saved) };
    } catch {
      /* ignore */
    }
    return blank();
  });
  const [nameTouched, setNameTouched] = useState(Boolean(existing || source || d.name));
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; category?: string; save?: string }>({});
  const [saving, setSaving] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const existingUrl = useImageUrl(!removePhoto ? d.imageId : undefined, 'full');
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const catRef = useRef<HTMLSelectElement>(null);

  const category = d.category ? categoryById(d.category) : undefined;

  useEffect(() => {
    if (!nameTouched && d.category) {
      setD((x) => ({ ...x, name: suggestName({ color: x.primaryColor, pattern: x.pattern, subcategory: x.subcategory, category: x.category }) }));
    }
  }, [d.category, d.subcategory, d.primaryColor, d.pattern, nameTouched]);

  useEffect(() => {
    if (existing) return;
    try {
      sessionStorage.setItem(FORM_KEY, JSON.stringify({ ...d, imageId: undefined }));
    } catch {
      /* ignore */
    }
  }, [d, existing]);

  useEffect(() => () => void (photoUrl && URL.revokeObjectURL(photoUrl)), [photoUrl]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const onFile = (file?: File | null) => {
    setPhotoError(null);
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.ok) {
      setPhotoError(check.message);
      return;
    }
    setPhoto(file);
    setRotation(0);
    setRemovePhoto(false);
    setPhotoUrl(URL.createObjectURL(file));
  };

  const previewSrc = photoUrl ?? existingUrl;
  const preview = useMemo(
    () => ({ art: d.art, category: d.category || 'other', subcategory: d.subcategory, primaryColor: d.primaryColor, pattern: d.pattern }),
    [d.art, d.category, d.subcategory, d.primaryColor, d.pattern],
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const errs: typeof errors = {};
    if (!d.name.trim()) errs.name = 'Give this piece a name.';
    if (!d.category) errs.category = 'Pick a category — “Other” is fine.';
    setErrors(errs);
    if (errs.name) return nameRef.current?.focus();
    if (errs.category) return catRef.current?.focus();

    setSaving(true);
    try {
      const id = existing?.id ?? uid('i_');
      let imageId = removePhoto ? undefined : d.imageId;
      if (photo) {
        const { full, thumb } = await processPhoto(photo, rotation);
        const newId = uid('img_');
        await putImage({ id: newId, full, thumb });
        imageId = newId;
      }
      if (d.imageId && d.imageId !== imageId) {
        invalidateImage(d.imageId);
        await deleteImage(d.imageId).catch(() => undefined);
      }
      const t = nowIso();
      const item: ClothingItem = {
        ...d,
        name: d.name.trim().slice(0, 80),
        brand: d.brand?.trim() || undefined,
        imageId,
        art: imageId ? d.art : d.art,
        id,
        createdAt: existing?.createdAt ?? t,
        updatedAt: t,
      };
      dispatch({ type: 'item/upsert', item });
      try {
        sessionStorage.removeItem(FORM_KEY);
      } catch {
        /* ignore */
      }
      toast(existing ? 'Changes saved!' : 'Added to your closet!');
      navigate(`/item/${encodeURIComponent(id)}`);
    } catch (err) {
      // Keep everything the user typed; just explain.
      setErrors({ save: err instanceof Error ? err.message : 'Something went wrong saving. Your details are still here — try again.' });
      setSaving(false);
    }
  };

  const addTag = () => {
    const t = tagInput.trim().slice(0, 30);
    if (t && !d.styleTags.includes(t)) set('styleTags', [...d.styleTags, t]);
    setTagInput('');
  };

  if (editId && !existing) {
    return (
      <main id="main" tabIndex={-1} className="screen">
        <Window title="Not found" icon="warning" headingLevel={1} id="nf">
          <p>That item isn’t in your closet anymore.</p>
          <Button onClick={() => navigate('/closet')}>Back to closet</Button>
        </Window>
      </main>
    );
  }

  return (
    <main id="main" tabIndex={-1} className="screen">
      <Window title={existing ? `Edit — ${existing.name}` : 'Add an item'} icon={existing ? 'edit' : 'plus'} headingLevel={1} id="form-title">
        <form className="item-form" onSubmit={submit} noValidate>
          <div className="photo-panel">
            <div className="photo-preview">
              {previewSrc ? (
                <img src={previewSrc} alt="Preview of your photo" style={{ transform: `rotate(${rotation}deg)` }} />
              ) : (
                <ItemIllustration item={preview} />
              )}
              {!previewSrc && <span className="photo-hint">Illustrated placeholder</span>}
            </div>
            <div className="row wrap center">
              <Button icon="camera" onClick={() => cameraRef.current?.click()}>
                Take photo
              </Button>
              <Button icon="image" onClick={() => libraryRef.current?.click()}>
                Choose photo
              </Button>
              {photo && <Button icon="rotate" onClick={() => setRotation((r) => (r + 90) % 360)}>Rotate</Button>}
              {previewSrc && (
                <Button
                  variant="ghost"
                  icon="close"
                  onClick={() => {
                    setPhoto(null);
                    setPhotoUrl(null);
                    setRemovePhoto(true);
                  }}
                >
                  Remove photo
                </Button>
              )}
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} aria-hidden="true" tabIndex={-1} />
            <input ref={libraryRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" hidden onChange={(e) => onFile(e.target.files?.[0])} aria-hidden="true" tabIndex={-1} />
            {photoError && (
              <p className="error" role="alert">
                <Icon name="warning" size={16} /> {photoError}
              </p>
            )}
            <p className="hint">Photos are optional, resized on this device, and never uploaded anywhere.</p>
          </div>

          <div className="form-fields">
            <Field label="Category (required)" htmlFor="f-cat">
              <select
                ref={catRef}
                id="f-cat"
                className="select"
                value={d.category}
                aria-invalid={Boolean(errors.category)}
                aria-describedby={errors.category ? 'f-cat-err' : undefined}
                onChange={(e) => setD((x) => ({ ...x, category: e.target.value, subcategory: undefined }))}
              >
                <option value="">Choose…</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="error" id="f-cat-err">
                  {errors.category}
                </p>
              )}
            </Field>

            {category && (
              <Field label="Type" htmlFor="f-sub">
                <select id="f-sub" className="select" value={d.subcategory ?? ''} onChange={(e) => set('subcategory', e.target.value || undefined)}>
                  <option value="">—</option>
                  {category.subcategories.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Name (required)" htmlFor="f-name" hint={!nameTouched && d.name ? 'Suggested from your choices — edit freely.' : undefined}>
              <input
                ref={nameRef}
                id="f-name"
                className="input"
                value={d.name}
                maxLength={80}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'f-name-err' : undefined}
                onChange={(e) => {
                  setNameTouched(true);
                  set('name', e.target.value);
                }}
                placeholder="e.g. Black jeans"
              />
              {errors.name && (
                <p className="error" id="f-name-err">
                  {errors.name}
                </p>
              )}
            </Field>

            <fieldset className="fieldset">
              <legend>Main colour</legend>
              <div className="color-grid">
                {COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="color-opt"
                    aria-pressed={d.primaryColor === c.id}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => set('primaryColor', d.primaryColor === c.id ? undefined : c.id)}
                  >
                    <span style={{ background: c.hex }} />
                    {d.primaryColor === c.id && <Icon name="check" size={14} />}
                  </button>
                ))}
              </div>
              <p className="hint">{d.primaryColor ? `Selected: ${COLORS.find((c) => c.id === d.primaryColor)?.label}` : 'Optional'}</p>
            </fieldset>

            <Field label="Pattern" htmlFor="f-pattern">
              <select id="f-pattern" className="select" value={d.pattern ?? ''} onChange={(e) => set('pattern', (e.target.value || undefined) as Draft['pattern'])}>
                <option value="">—</option>
                {PATTERNS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>

            <fieldset className="fieldset">
              <legend>Availability</legend>
              <div className="chip-row wrap">
                {(Object.keys(AVAILABILITY_LABELS) as Draft['availability'][]).map((a) => (
                  <Chip key={a} selected={d.availability === a} onClick={() => set('availability', a)}>
                    {AVAILABILITY_LABELS[a]}
                  </Chip>
                ))}
              </div>
            </fieldset>

            <label className="toggle">
              <input type="checkbox" checked={d.isFavorite} onChange={(e) => set('isFavorite', e.target.checked)} />
              <span>Favourite</span>
            </label>

            <details className="disclosure">
              <summary>More details (all optional)</summary>
              <fieldset className="fieldset">
                <legend>Extra colours</legend>
                <div className="chip-row wrap">
                  {COLORS.filter((c) => c.id !== d.primaryColor).map((c) => (
                    <Chip key={c.id} color={c.hex} selected={(d.secondaryColors ?? []).includes(c.id)} onClick={() => set('secondaryColors', toggleIn(d.secondaryColors ?? [], c.id))}>
                      {c.label}
                    </Chip>
                  ))}
                </div>
              </fieldset>
              <fieldset className="fieldset">
                <legend>Seasons</legend>
                <div className="chip-row wrap">
                  {SEASONS.map((s) => (
                    <Chip key={s.id} selected={d.seasons.includes(s.id)} onClick={() => set('seasons', toggleIn(d.seasons, s.id))}>
                      {s.label}
                    </Chip>
                  ))}
                </div>
              </fieldset>
              <fieldset className="fieldset">
                <legend>Occasions</legend>
                <div className="chip-row wrap">
                  {OCCASIONS.map((o) => (
                    <Chip key={o.id} selected={d.occasions.includes(o.id)} onClick={() => set('occasions', toggleIn(d.occasions, o.id))}>
                      {o.label}
                    </Chip>
                  ))}
                </div>
              </fieldset>
              <Field label="Style tags" htmlFor="f-tag" hint="Press Enter to add. Anything goes: “Y2K”, “cozy”, “band merch”…">
                <div className="row">
                  <input
                    id="f-tag"
                    className="input"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      }
                    }}
                  />
                  <Button onClick={addTag} icon="plus" aria-label="Add tag" />
                </div>
                {d.styleTags.length > 0 && (
                  <div className="chip-row wrap">
                    {d.styleTags.map((t) => (
                      <button key={t} type="button" className="tag removable" onClick={() => set('styleTags', d.styleTags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`}>
                        {t} <Icon name="close" size={12} />
                      </button>
                    ))}
                  </div>
                )}
              </Field>
              <div className="two-col">
                <Field label="Brand" htmlFor="f-brand">
                  <input id="f-brand" className="input" value={d.brand ?? ''} maxLength={60} onChange={(e) => set('brand', e.target.value)} />
                </Field>
                <Field label="Material" htmlFor="f-mat">
                  <input id="f-mat" className="input" value={d.material ?? ''} maxLength={60} onChange={(e) => set('material', e.target.value)} />
                </Field>
                <Field label="Size (private)" htmlFor="f-size">
                  <input id="f-size" className="input" value={d.size ?? ''} maxLength={20} onChange={(e) => set('size', e.target.value)} />
                </Field>
                <Field label="Warmth" htmlFor="f-warm">
                  <select id="f-warm" className="select" value={d.warmth ?? ''} onChange={(e) => set('warmth', (Number(e.target.value) || undefined) as Draft['warmth'])}>
                    <option value="">—</option>
                    {['Very light', 'Light', 'Medium', 'Warm', 'Very warm'].map((l, i) => (
                      <option key={l} value={i + 1}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Formality" htmlFor="f-form">
                  <select id="f-form" className="select" value={d.formality ?? ''} onChange={(e) => set('formality', (Number(e.target.value) || undefined) as Draft['formality'])}>
                    <option value="">—</option>
                    {['Very casual', 'Casual', 'Smart casual', 'Dressy', 'Formal'].map((l, i) => (
                      <option key={l} value={i + 1}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Fit notes" htmlFor="f-fit">
                <input id="f-fit" className="input" value={d.fitNotes ?? ''} maxLength={200} onChange={(e) => set('fitNotes', e.target.value)} placeholder="e.g. Runs big, I like it oversized" />
              </Field>
              <Field label="Care notes" htmlFor="f-care">
                <input id="f-care" className="input" value={d.careNotes ?? ''} maxLength={200} onChange={(e) => set('careNotes', e.target.value)} />
              </Field>
              <Field label="Notes" htmlFor="f-notes">
                <textarea id="f-notes" className="input" rows={3} value={d.notes ?? ''} maxLength={1000} onChange={(e) => set('notes', e.target.value)} />
              </Field>
              <details className="disclosure inner">
                <summary>Purchase details (hidden by default)</summary>
                <div className="two-col">
                  <Field label="Purchase date" htmlFor="f-pd">
                    <input id="f-pd" type="date" className="input" value={d.purchaseDate ?? ''} onChange={(e) => set('purchaseDate', e.target.value || undefined)} />
                  </Field>
                  <Field label="Price" htmlFor="f-pp">
                    <input id="f-pp" className="input" inputMode="decimal" value={d.purchasePrice ?? ''} maxLength={20} onChange={(e) => set('purchasePrice', e.target.value)} />
                  </Field>
                </div>
              </details>
            </details>

            {errors.save && (
              <p className="error" role="alert">
                <Icon name="warning" size={16} /> {errors.save}
              </p>
            )}

            <div className="form-actions">
              <Button variant="ghost" onClick={() => (existing ? navigate(`/item/${existing.id}`) : history.length > 1 ? history.back() : navigate('/closet'))}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" icon="save" disabled={saving} aria-busy={saving}>
                {saving ? 'Saving…' : existing ? 'Save changes' : 'Add to closet'}
              </Button>
            </div>
          </div>
        </form>
      </Window>
    </main>
  );
}
