import { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { DateTimePickerSheet, type DateTimeValue } from './DateTimePickerSheet';
import { MonthGrid } from './MonthGrid';
import { PriorityPicker } from './PriorityPicker';
import { ProjectPicker } from './ProjectPicker';
import { RecurrencePicker } from './RecurrencePicker';
import type { RecurrenceChoice } from './recurrenceChoice';
import { TagPicker } from './TagPicker';

// Tuesday 1 December 2026.
const TODAY = '2026-12-01';

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
});
afterEach(() => h.testDb.close());

describe.each(SCHEMES)('PriorityPicker (%s)', (scheme) => {
  it('shows five labelled options and marks the selected one', async () => {
    await renderWithData(
      <PriorityPicker value={3} onChange={() => undefined} testID="p" />,
      h,
      scheme,
    );
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    for (const label of ['None', 'Low', 'Medium', 'High', 'Urgent']) {
      expect(screen.getByLabelText(`${label} priority`)).toBeTruthy();
    }
    expect(screen.getByLabelText('High priority').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('Low priority').props.accessibilityState.selected).toBe(false);
  });

  it('reports the chosen level', async () => {
    const onChange = jest.fn();
    await renderWithData(<PriorityPicker value={0} onChange={onChange} testID="p" />, h, scheme);
    await fireEvent.press(screen.getByLabelText('Urgent priority'));
    expect(onChange).toHaveBeenCalledWith(4);
  });
});

describe('MonthGrid', () => {
  it('shows the month of the selected day, marks today, and selects a day', async () => {
    const onSelect = jest.fn();
    await renderWithData(
      <MonthGrid value="2026-12-18" today={TODAY} weekStart={1} onSelect={onSelect} testID="g" />,
      h,
    );
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(screen.getByLabelText('18 December 2026').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('1 December 2026, today')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('24 December 2026'));
    expect(onSelect).toHaveBeenCalledWith('2026-12-24');
  });

  it('moves between months, selecting days of the neighbouring months', async () => {
    const onSelect = jest.fn();
    await renderWithData(
      <MonthGrid value={null} today={TODAY} weekStart={1} onSelect={onSelect} testID="g" />,
      h,
    );
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(screen.getByText('January 2027')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Previous month'));
    await fireEvent.press(screen.getByLabelText('Previous month'));
    expect(screen.getByText('November 2026')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('30 November 2026'));
    expect(onSelect).toHaveBeenCalledWith('2026-11-30');
  });
});

describe('ProjectPicker', () => {
  function seed() {
    const w1 = h.data.repos.workspaces.create({ name: 'Work' }).value;
    const w2 = h.data.repos.workspaces.create({ name: 'Home' }).value;
    const a = h.data.repos.projects.create({ workspace_id: w1.id, name: 'Alpha' }).value;
    const b = h.data.repos.projects.create({ workspace_id: w2.id, name: 'Garden' }).value;
    return { a, b };
  }

  it('lists Inbox first, then projects grouped by workspace, and marks the selected one', async () => {
    const { a } = seed();
    await renderWithData(
      <ProjectPicker
        visible
        selectedId={a.id}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
      h,
    );
    expect(screen.getByLabelText('Inbox')).toBeTruthy();
    expect(screen.getByText('Work')).toBeTruthy();
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.getByLabelText('Alpha').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('Garden').props.accessibilityState.selected).toBe(false);
  });

  it('chooses a project, or the Inbox, and closes', async () => {
    const { b } = seed();
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await renderWithData(
      <ProjectPicker visible selectedId={null} onSelect={onSelect} onClose={onClose} />,
      h,
    );
    await fireEvent.press(screen.getByLabelText('Garden'));
    expect(onSelect).toHaveBeenLastCalledWith(b.id);
    await fireEvent.press(screen.getByLabelText('Inbox'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('filters by what is typed', async () => {
    seed();
    await renderWithData(
      <ProjectPicker
        visible
        selectedId={null}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
      h,
    );
    await fireEvent.changeText(screen.getByTestId('project-search'), 'gar');
    expect(screen.queryByLabelText('Alpha')).toBeNull();
    expect(screen.getByLabelText('Garden')).toBeTruthy();
    expect(screen.queryByLabelText('Inbox')).toBeNull();
  });

  it('creates a project from the typed name and selects it', async () => {
    seed();
    const onSelect = jest.fn();
    await renderWithData(
      <ProjectPicker visible selectedId={null} onSelect={onSelect} onClose={() => undefined} />,
      h,
    );
    await fireEvent.changeText(screen.getByTestId('project-search'), 'Brand new');
    await fireEvent.press(screen.getByLabelText('Create project Brand new'));
    const created = h.testDb.raw
      .prepare("select id, workspace_id from projects where name = 'Brand new'")
      .get() as { id: string };
    expect(created).toBeDefined();
    expect(onSelect).toHaveBeenCalledWith(created.id);
  });

  it('does not offer to create a project that already exists', async () => {
    seed();
    await renderWithData(
      <ProjectPicker
        visible
        selectedId={null}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
      h,
    );
    await fireEvent.changeText(screen.getByTestId('project-search'), 'alpha');
    expect(screen.queryByTestId('project-create')).toBeNull();
  });
});

describe('TagPicker', () => {
  function Harness({ initial = [] as string[] }) {
    const [ids, setIds] = useState<string[]>(initial);
    return (
      <>
        <TagPicker visible selectedIds={ids} onChange={setIds} onClose={() => undefined} />
        {ids.map((id) => (
          <TagMarker key={id} id={id} />
        ))}
      </>
    );
  }
  function TagMarker({ id }: { id: string }) {
    return <MarkerText testID={`selected-${id}`} />;
  }
  function MarkerText({ testID }: { testID: string }) {
    const { Text } = jest.requireActual('react-native');
    return <Text testID={testID}>x</Text>;
  }

  it('toggles tags in the selection', async () => {
    const urgent = h.data.repos.tags.create({ name: 'urgent' }).value;
    h.data.repos.tags.create({ name: 'home' });
    await renderWithData(<Harness />, h);
    await fireEvent.press(screen.getByLabelText('urgent'));
    expect(screen.getByTestId(`selected-${urgent.id}`)).toBeTruthy();
    expect(screen.getByLabelText('urgent').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByLabelText('urgent'));
    expect(screen.queryByTestId(`selected-${urgent.id}`)).toBeNull();
  });

  it('creates a tag as it is typed and selects it', async () => {
    await renderWithData(<Harness />, h);
    await fireEvent.changeText(screen.getByTestId('tag-search'), 'Errands');
    await fireEvent.press(screen.getByLabelText('Create tag Errands'));
    const row = h.testDb.raw.prepare("select id from tags where name = 'Errands'").get() as {
      id: string;
    };
    expect(screen.getByTestId(`selected-${row.id}`)).toBeTruthy();
  });

  it('does not duplicate an existing tag typed in another case', async () => {
    h.data.repos.tags.create({ name: 'Home' });
    await renderWithData(<Harness />, h);
    await fireEvent.changeText(screen.getByTestId('tag-search'), 'home');
    expect(screen.queryByTestId('tag-create')).toBeNull();
    expect(screen.getByLabelText('Home')).toBeTruthy();
  });

  it('closes with Done', async () => {
    const onClose = jest.fn();
    await renderWithData(
      <TagPicker visible selectedIds={[]} onChange={() => undefined} onClose={onClose} />,
      h,
    );
    await fireEvent.press(screen.getByTestId('tag-done'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('RecurrencePicker', () => {
  const base = { dueDate: '2026-12-04', today: TODAY, weekStart: 1 as const };

  it('applies a preset and closes', async () => {
    const onChange = jest.fn();
    const onClose = jest.fn();
    await renderWithData(
      <RecurrencePicker visible value={null} {...base} onChange={onChange} onClose={onClose} />,
      h,
    );
    await fireEvent.press(screen.getByTestId('repeat-preset-weekdays'));
    expect(onChange).toHaveBeenCalledWith({
      rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
      mode: 'schedule',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('"Doesn\'t repeat" clears the repeat', async () => {
    const onChange = jest.fn();
    await renderWithData(
      <RecurrencePicker
        visible
        value={{ rrule: 'FREQ=DAILY', mode: 'schedule' }}
        {...base}
        onChange={onChange}
        onClose={() => undefined}
      />,
      h,
    );
    expect(screen.getByTestId('repeat-preset-daily').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('repeat-preset-none'));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('builds "every 2 weeks on Mon, Thu" with a plain-language summary', async () => {
    const onChange = jest.fn();
    await renderWithData(
      <RecurrencePicker
        visible
        value={null}
        {...base}
        onChange={onChange}
        onClose={() => undefined}
      />,
      h,
    );
    await fireEvent.press(screen.getByTestId('repeat-custom'));
    expect(screen.getByTestId('repeat-summary').props.children).toBe('Every week on Fri'); // due date 4 Dec is a Friday
    await fireEvent.press(screen.getByTestId('repeat-interval-up'));
    await fireEvent.press(screen.getByTestId('repeat-day-1')); // Monday
    await fireEvent.press(screen.getByTestId('repeat-day-4')); // Thursday
    await fireEvent.press(screen.getByTestId('repeat-day-5')); // untick Friday
    expect(screen.getByTestId('repeat-summary').props.children).toBe('Every 2 weeks on Mon, Thu');
    await fireEvent.press(screen.getByTestId('repeat-save'));
    expect(onChange).toHaveBeenCalledWith({
      rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
      mode: 'schedule',
    });
  });

  it('switches unit, sets an end and the after-completion mode', async () => {
    const onChange = jest.fn();
    await renderWithData(
      <RecurrencePicker
        visible
        value={null}
        {...base}
        onChange={onChange}
        onClose={() => undefined}
      />,
      h,
    );
    await fireEvent.press(screen.getByTestId('repeat-custom'));
    await fireEvent.press(screen.getByLabelText('Months'));
    await fireEvent.press(screen.getByTestId('repeat-month-last'));
    await fireEvent.press(screen.getByLabelText('After'));
    await fireEvent.press(screen.getByLabelText('Fewer times'));
    expect(screen.getByTestId('repeat-count').props.children).toBe('9 times');
    await fireEvent(screen.getByTestId('repeat-mode'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('repeat-save'));
    expect(onChange).toHaveBeenCalledWith({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=9',
      mode: 'completion',
    });
  });

  it('offers the nth weekday of the due date (4 Dec 2026 is the 1st Friday)', async () => {
    const onChange = jest.fn();
    await renderWithData(
      <RecurrencePicker
        visible
        value={null}
        {...base}
        onChange={onChange}
        onClose={() => undefined}
      />,
      h,
    );
    await fireEvent.press(screen.getByTestId('repeat-custom'));
    await fireEvent.press(screen.getByLabelText('Months'));
    expect(screen.getByText('On the 1st Friday')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('repeat-month-nth'));
    await fireEvent.press(screen.getByTestId('repeat-save'));
    expect(onChange).toHaveBeenCalledWith({ rrule: 'FREQ=MONTHLY;BYDAY=1FR', mode: 'schedule' });
  });

  it('opens the builder on the stored custom rule', async () => {
    const value: RecurrenceChoice = { rrule: 'FREQ=DAILY;INTERVAL=3', mode: 'schedule' };
    await renderWithData(
      <RecurrencePicker
        visible
        value={value}
        {...base}
        onChange={() => undefined}
        onClose={() => undefined}
      />,
      h,
    );
    expect(screen.getByTestId('repeat-builder')).toBeTruthy();
    expect(screen.getByTestId('repeat-interval').props.children).toBe(3);
  });
});

describe.each(SCHEMES)('DateTimePickerSheet (%s)', (scheme) => {
  const empty: DateTimeValue = { date: null, time: null, recurrence: null, reminderOffsets: [] };

  function Harness({
    value = empty,
    onApply,
  }: {
    value?: DateTimeValue;
    onApply: (v: DateTimeValue) => void;
  }) {
    return (
      <DateTimePickerSheet
        visible
        value={value}
        today={TODAY}
        weekStart={1}
        onApply={onApply}
        onClose={() => undefined}
      />
    );
  }

  it('applies a shortcut', async () => {
    const onApply = jest.fn();
    await renderWithData(<Harness onApply={onApply} />, h, scheme);
    await fireEvent.press(screen.getByTestId('dt-shortcut-tomorrow'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenCalledWith({
      date: '2026-12-02',
      time: null,
      recurrence: null,
      reminderOffsets: [],
    });
  });

  it('computes this weekend and next week from the week start', async () => {
    const onApply = jest.fn();
    await renderWithData(<Harness onApply={onApply} />, h, scheme);
    await fireEvent.press(screen.getByTestId('dt-shortcut-this_weekend'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-05' }));
    await fireEvent.press(screen.getByTestId('dt-shortcut-next_week'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-07' }));
  });

  it('picks a day on the grid', async () => {
    const onApply = jest.fn();
    await renderWithData(<Harness onApply={onApply} />, h, scheme);
    await fireEvent.press(screen.getByLabelText('18 December 2026'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-18' }));
  });

  it('needs a day before a time, a repeat or reminders', async () => {
    await renderWithData(<Harness onApply={() => undefined} />, h, scheme);
    expect(screen.getByText('Choose a day to add a time.')).toBeTruthy();
    expect(screen.getByTestId('dt-repeat-row').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('dt-reminder-hint')).toBeTruthy();
  });

  it('adds a time, which enables reminders', async () => {
    const onApply = jest.fn();
    await renderWithData(
      <Harness value={{ ...empty, date: '2026-12-04' }} onApply={onApply} />,
      h,
      scheme,
    );
    await fireEvent.press(screen.getByTestId('dt-time'));
    expect(screen.queryByTestId('dt-reminder-hint')).toBeNull();
    await fireEvent.press(screen.getByTestId('dt-reminder-15'));
    await fireEvent.press(screen.getByTestId('dt-reminder-0'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenCalledWith({
      date: '2026-12-04',
      time: '09:00',
      recurrence: null,
      reminderOffsets: [0, 15],
    });
  });

  it('"No date" clears the time, repeat and reminders', async () => {
    const onApply = jest.fn();
    const full: DateTimeValue = {
      date: '2026-12-04',
      time: '09:00',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
      reminderOffsets: [15],
    };
    await renderWithData(<Harness value={full} onApply={onApply} />, h, scheme);
    await fireEvent.press(screen.getByTestId('dt-shortcut-none'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenCalledWith(empty);
  });

  it('sets a repeat through the repeat sheet', async () => {
    const onApply = jest.fn();
    await renderWithData(
      <Harness value={{ ...empty, date: '2026-12-04' }} onApply={onApply} />,
      h,
      scheme,
    );
    expect(screen.getByLabelText("Repeat: Doesn't repeat")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('dt-repeat-row'));
    await fireEvent.press(screen.getByTestId('repeat-preset-daily'));
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' } }),
    );
  });

  it('hides the repeat and reminders in date-only mode', async () => {
    await renderWithData(
      <DateTimePickerSheet
        visible
        dateOnly
        value={empty}
        today={TODAY}
        weekStart={1}
        onApply={() => undefined}
        onClose={() => undefined}
      />,
      h,
      scheme,
    );
    expect(screen.queryByTestId('dt-repeat-row')).toBeNull();
    expect(screen.queryByTestId('dt-reminder-hint')).toBeNull();
  });
});
