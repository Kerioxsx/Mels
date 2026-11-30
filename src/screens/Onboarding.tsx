import { useState } from 'react';
import { Button, Chip, PixelHeart, Window } from '../components/ui';
import { Icon } from '../components/Icon';
import { useStore } from '../data/store';
import { STYLE_INTERESTS } from '../domain/catalog';
import { toggleIn } from '../domain/util';
import { THEMES } from '../theme/themes';
import { navigate } from '../router';

const STEPS = ['Welcome', 'Theme', 'Preview', 'Style', 'Closet', 'Privacy'] as const;

export function Onboarding() {
  const { data, dispatch } = useStore();
  const [step, setStep] = useState(0);
  const prefs = data.prefs;
  const finish = (demo?: boolean) => {
    if (demo) dispatch({ type: 'demo/add' });
    dispatch({ type: 'prefs', patch: { onboardingCompleted: true } });
    navigate('/home');
  };
  const next = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));

  return (
    <main className="onboarding" id="main">
      <Window title={`setup.exe — ${STEPS[step]}`} icon="sparkle" headingLevel={1} id="onb-title">
        <p className="sr-only" aria-live="polite">
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </p>
        <div className="progress" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s} className={i <= step ? 'on' : ''} />
          ))}
        </div>

        {step === 0 && (
          <div className="onb-step center">
            <div className="hero-logo">
              <PixelHeart size={72} className="bob" />
            </div>
            <p className="display">Welcome to your closet.</p>
            <p className="lede">Build your closet. Create your looks. Make it yours.</p>
            <p className="muted">Everything stays on this device. No account, no gender, no measurements needed.</p>
          </div>
        )}

        {step === 1 && (
          <div className="onb-step">
            <p className="lede">Pick a desktop. You can change it anytime in Profile.</p>
            <div className="theme-grid" role="radiogroup" aria-label="Theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={prefs.themeId === t.id}
                  className="theme-swatch"
                  onClick={() => dispatch({ type: 'prefs', patch: { themeId: t.id } })}
                >
                  <span className="theme-preview" style={{ background: t.tokens['bg-desktop'] }} aria-hidden="true">
                    <span style={{ background: `linear-gradient(90deg, ${t.tokens['titlebar-from']}, ${t.tokens['titlebar-to']})` }} />
                    <span style={{ background: t.tokens.surface }}>
                      <i style={{ background: t.tokens['primary-strong'] }} />
                      <i style={{ background: t.tokens.secondary }} />
                      <i style={{ background: t.tokens.accent }} />
                    </span>
                  </span>
                  <span className="theme-name">
                    {prefs.themeId === t.id && <Icon name="check" size={14} />} {t.name}
                  </span>
                  <span className="theme-blurb">{t.blurb}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="onb-step">
            <p className="lede">How do you want to see your looks?</p>
            <div className="choice-list" role="radiogroup" aria-label="Preview style">
              {(
                [
                  ['flatlay', 'Flat-lay', 'Pieces laid out on a canvas, like a magazine spread.'],
                  ['collage', 'Collage', 'A fashion board with stickers, swatches and text.'],
                ] as const
              ).map(([id, label, desc]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={prefs.defaultMode === id}
                  className="choice"
                  onClick={() => dispatch({ type: 'prefs', patch: { defaultMode: id } })}
                >
                  <strong>
                    {prefs.defaultMode === id && <Icon name="check" size={16} />} {label}
                  </strong>
                  <span>{desc}</span>
                </button>
              ))}
              <div className="choice disabled" aria-disabled="true">
                <strong>Avatar</strong>
                <span>A customisable styling figure is planned for a later version. Flat-lay works without one.</span>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="onb-step">
            <p className="lede">Any styles you’re into? Optional — this only shapes outfit ideas.</p>
            <div className="chip-row wrap">
              {STYLE_INTERESTS.map((s) => (
                <Chip
                  key={s}
                  selected={prefs.styleInterests.includes(s)}
                  onClick={() => dispatch({ type: 'prefs', patch: { styleInterests: toggleIn(prefs.styleInterests, s) } })}
                >
                  {s}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="onb-step">
            <p className="lede">Want something to play with first?</p>
            <div className="choice-list">
              <button type="button" className="choice" onClick={() => finish(true)}>
                <strong>
                  <Icon name="sparkle" size={16} /> Explore with sample pieces
                </strong>
                <span>25 illustrated demo items and 4 looks. Remove them anytime in Profile.</span>
              </button>
              <button
                type="button"
                className="choice"
                onClick={() => {
                  dispatch({ type: 'prefs', patch: { onboardingCompleted: true } });
                  navigate('/item/new');
                }}
              >
                <strong>
                  <Icon name="plus" size={16} /> Add my first item
                </strong>
                <span>Snap a photo or just type a name and category.</span>
              </button>
              <button type="button" className="choice" onClick={next}>
                <strong>
                  <Icon name="right" size={16} /> Start with an empty closet
                </strong>
                <span>Add things whenever you like.</span>
              </button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="onb-step center">
            <Icon name="lock" size={40} />
            <p className="display">Your closet is yours.</p>
            <p className="lede">Your wardrobe and outfit plans are private and stored only on this device.</p>
            <p className="muted">
              We’ll only ask for camera or photo access when you choose to add a photo. No location, contacts, or tracking.
            </p>
          </div>
        )}

        <div className="onb-footer">
          {step > 0 ? (
            <Button variant="ghost" icon="left" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          ) : (
            <span />
          )}
          <div className="row">
            {step < STEPS.length - 1 && (
              <Button variant="ghost" onClick={() => finish()}>
                Skip setup
              </Button>
            )}
            {step === STEPS.length - 1 ? (
              <Button variant="primary" icon="hanger" onClick={() => finish()}>
                Open my closet
              </Button>
            ) : step !== 4 ? (
              <Button variant="primary" onClick={next}>
                {step === 0 ? 'Let’s go' : 'Next'}
              </Button>
            ) : null}
          </div>
        </div>
      </Window>
    </main>
  );
}
