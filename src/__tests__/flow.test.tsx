import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { emptyData, StoreProvider } from '../data/store';
import type { AppData } from '../domain/types';
import { dateKey } from '../domain/util';

const go = async (hash: string) => {
  await act(async () => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
};

function renderApp(data?: AppData) {
  return render(
    <StoreProvider initial={data}>
      <App />
    </StoreProvider>,
  );
}

describe('end-to-end flow (jsdom)', () => {
  it('skips onboarding without asking for gender, adds an item with only name+category, builds, saves and plans a look', async () => {
    renderApp();
    expect(screen.getByText('Welcome to your closet.')).toBeTruthy();
    // Walk every onboarding step: none may ask for gender or body data.
    for (let i = 0; i < 4; i++) {
      expect(screen.queryByLabelText(/gender|pronoun|weight|height|measurement/i)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: i === 0 ? 'Let’s go' : 'Next' }));
    }
    expect(screen.queryByLabelText(/gender|pronoun|weight|height|measurement/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }));
    expect(screen.getByText('Your closet is waiting for its first look.')).toBeTruthy();

    // Add item: validation first
    await go('#/item/new');
    fireEvent.click(screen.getByRole('button', { name: 'Add to closet' }));
    expect(screen.getByText('Give this piece a name.')).toBeTruthy();
    expect(screen.getByText(/Pick a category/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Category (required)'), { target: { value: 'bottoms' } });
    fireEvent.change(screen.getByLabelText('Name (required)'), { target: { value: 'Black jeans' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to closet' }));
    });
    expect(location.hash).toMatch(/^#\/item\/i_/);
    await go(location.hash);
    expect(screen.getByRole('heading', { level: 1, name: 'Black jeans' })).toBeTruthy();

    // Closet search
    await go('#/closet');
    fireEvent.change(screen.getByLabelText('Search your closet'), { target: { value: 'jeans' } });
    expect(screen.getByRole('button', { name: /Black jeans, Bottoms/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search your closet'), { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing in this rack yet.')).toBeTruthy();

    // Studio: add, undo, redo, save with a name
    await go('#/studio?new=1');
    fireEvent.click(screen.getByRole('button', { name: /^Add Black jeans/ }));
    expect(screen.getByRole('button', { name: /Black jeans, layer 1 of 1/ })).toBeTruthy();
    expect(screen.getByText(/not a realistic try-on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByRole('button', { name: /Black jeans, layer/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('button', { name: /Black jeans, layer 1 of 1/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = screen.getByRole('dialog', { name: 'Look details' });
    fireEvent.change(within(dlg).getByLabelText('Name'), { target: { value: 'Monday fit' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save look' }));
    expect(screen.getByText('Your outfit is tucked away safely.')).toBeTruthy();

    // Calendar: plan it for today
    await go(`#/calendar?date=${dateKey(new Date())}`);
    fireEvent.click(screen.getByRole('button', { name: 'Plan outfit' }));
    const plan = screen.getByRole('dialog', { name: 'Plan a look' });
    fireEvent.click(within(plan).getByRole('radio', { name: /Monday fit/ }));
    fireEvent.click(within(plan).getByRole('button', { name: 'Plan it' }));
    expect(screen.getAllByText('Monday fit').length).toBeGreaterThan(0);

    await go('#/home');
    expect(screen.getByText(/Today’s outfit/)).toBeTruthy();
  });

  it('switches theme from Profile and respects reduced motion setting', async () => {
    const d = emptyData();
    d.prefs.onboardingCompleted = true;
    renderApp(d);
    await go('#/profile');
    fireEvent.click(screen.getByRole('radio', { name: /Silver Cyber/ }));
    expect(document.documentElement.dataset.theme).toBe('silver');
    fireEvent.click(screen.getByRole('radio', { name: /Minimal Mode/ }));
    expect(document.documentElement.dataset.minimal).toBe('true');
    expect(document.documentElement.dataset.decor).toBe('off');
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    expect(document.documentElement.dataset.motion).toBe('on');
  });
});
