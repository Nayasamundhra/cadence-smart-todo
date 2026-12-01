import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { useInbox, useInboxCount, useTodayGroups } from './queries/hooks';

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
});
afterEach(() => h.testDb.close());

function Inbox() {
  const items = useInbox();
  const count = useInboxCount();
  return (
    <>
      <Text testID="count">{count}</Text>
      <Text testID="titles">{items.map((t) => t.title).join('|')}</Text>
    </>
  );
}

describe('live queries', () => {
  it('render the current data on the first frame, with no loading state', async () => {
    h.data.repos.tasks.create({ title: 'Already here' });
    await renderWithData(<Inbox />, h);
    expect(screen.getByTestId('titles').props.children).toBe('Already here');
    expect(screen.getByTestId('count').props.children).toBe(1);
  });

  it('update when a repository commits a change', async () => {
    await renderWithData(<Inbox />, h);
    expect(screen.getByTestId('titles').props.children).toBe('');
    await act(async () => {
      h.data.repos.tasks.create({ title: 'New' });
    });
    expect(screen.getByTestId('titles').props.children).toBe('New');
    let task!: { id: string };
    await act(async () => {
      task = h.data.repos.tasks.create({ title: 'Second' }).value;
    });
    await act(async () => {
      h.data.repos.tasks.complete(task.id);
    });
    expect(screen.getByTestId('titles').props.children).toBe('New');
    expect(screen.getByTestId('count').props.children).toBe(1);
  });

  it('ignore changes to tables they do not read', async () => {
    const rendered = jest.fn();
    function Watch() {
      rendered();
      return <Text>{useInboxCount()}</Text>;
    }
    await renderWithData(<Watch />, h);
    const before = rendered.mock.calls.length;
    await act(async () => {
      h.data.repos.workspaces.create({ name: 'W' });
    });
    expect(rendered.mock.calls.length).toBe(before);
  });

  it('re-run when their dependencies change', async () => {
    h.data.repos.tasks.create({ title: 'Due Dec 2', due_date: '2026-12-02' });
    let setDate!: (d: string) => void;
    function Today() {
      const [date, set] = useState('2026-12-01');
      useEffect(() => {
        setDate = set;
      }, [set]);
      const g = useTodayGroups({ date, time: '10:00' });
      return <Text testID="today">{g.today.map((t) => t.title).join('|')}</Text>;
    }
    await renderWithData(<Today />, h);
    expect(screen.getByTestId('today').props.children).toBe('');
    await act(async () => {
      setDate('2026-12-02');
    });
    expect(screen.getByTestId('today').props.children).toBe('Due Dec 2');
  });
});
