import { dismissKey, parseQuickAdd, type ParseContext, type ParseResult } from './parser';

// The clock for every case: Tuesday 1 December 2026, 10:00. Calendar:
// Tue 1, Wed 2, Thu 3, Fri 4, Sat 5, Sun 6, Mon 7, Tue 8, ... Fri 11, Sat 12 ... Fri 25, Thu 31; Fri 1 Jan 2027.
const NOW = { date: '2026-12-01', time: '10:00' };
const PROJECTS = [
  { id: 'w', name: 'Work' },
  { id: 'h', name: 'Home' },
  { id: 's', name: 'Side project' },
];
const ctx = (over: Partial<ParseContext> = {}): ParseContext => ({
  now: NOW,
  weekStart: 1,
  projects: PROJECTS,
  ...over,
});

type Expected = {
  title: string;
  date?: string;
  time?: string;
  priority?: 1 | 2 | 3 | 4;
  project?: string;
  tags?: string[];
  rrule?: string;
};

function check(input: string, e: Expected, over: Partial<ParseContext> = {}): void {
  const r: ParseResult = parseQuickAdd(input, ctx(over));
  expect({
    title: r.title,
    date: r.due_date,
    time: r.due_time,
    priority: r.priority,
    project: r.project_id,
    tags: r.tags,
    rrule: r.recurrence?.rrule ?? null,
  }).toEqual({
    title: e.title,
    date: e.date ?? null,
    time: e.time ?? null,
    priority: e.priority ?? null,
    project: e.project ?? null,
    tags: e.tags ?? [],
    rrule: e.rrule ?? null,
  });
}

const plain = (s: string): [string, Expected] => [s, { title: s }];

describe('plain text is left alone', () => {
  const cases: [string, Expected][] = [
    ['Buy milk', { title: 'Buy milk' }],
    ['  Buy   milk  ', { title: 'Buy milk' }],
    ['', { title: '' }],
    ['   ', { title: '' }],
    plain('Read chapter 5'),
    plain('Buy 2 apples'),
    plain('Call 555-1234'),
    plain('Version 2.0 release'),
    plain('Order 66'),
    plain('Meeting room 12'),
    plain('Go to the 3rd floor'),
    plain('Write 2026 plan'),
    plain('Plan for 2027'),
    plain('May the force be with you'),
    plain('I may go to the shop'),
    plain('March of the penguins'),
    plain('Study at library'),
    plain('Task due 5/12'),
    plain('high school reunion'),
    plain('Fix urgent bug'),
    plain('Mail bob@example.com'),
    plain('Fix C# parser'),
    plain('Issue #123'),
    plain('Email @'),
    plain('Price is 5!'),
    plain('Wow! great'),
    plain('Fix bug!3'),
    plain('Fix !5'),
    plain('Fix !0'),
    plain('Fix !12'),
    plain('Plan #Unknown'),
    plain('Plan #Workshop'),
    plain('Plan #Side'),
    plain('every 0 days'),
    plain('every 1000 days'),
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('dates', () => {
  const cases: [string, Expected][] = [
    ['Call mom today', { title: 'Call mom', date: '2026-12-01' }],
    ['Call mom tomorrow', { title: 'Call mom', date: '2026-12-02' }],
    ['Call mom tmr', { title: 'Call mom', date: '2026-12-02' }],
    ['Call mom yesterday', { title: 'Call mom', date: '2026-11-30' }],
    ['tomorrow', { title: 'tomorrow' }], // the date words are the whole title, so they stay the title
    ['today', { title: 'today' }],
    ['Pay rent on friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent by friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent due friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent before friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent fri', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent next friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent this friday', { title: 'Pay rent', date: '2026-12-04' }],
    ['Pay rent on tuesday', { title: 'Pay rent', date: '2026-12-01' }], // today is a Tuesday: today
    ['Pay rent this tuesday', { title: 'Pay rent', date: '2026-12-01' }],
    ['Pay rent next tuesday', { title: 'Pay rent', date: '2026-12-08' }],
    ['Pay rent monday', { title: 'Pay rent', date: '2026-12-07' }],
    ['Pay rent next monday', { title: 'Pay rent', date: '2026-12-07' }],
    ['Pay rent wednesday', { title: 'Pay rent', date: '2026-12-02' }],
    ['Pay rent saturday', { title: 'Pay rent', date: '2026-12-05' }],
    ['Pay rent sunday', { title: 'Pay rent', date: '2026-12-06' }],
    ['Party on Dec 12', { title: 'Party', date: '2026-12-12' }],
    ['Party December 12th', { title: 'Party', date: '2026-12-12' }],
    ['Party 12 Dec', { title: 'Party', date: '2026-12-12' }],
    ['Trip jan 5', { title: 'Trip', date: '2027-01-05' }],
    ['Trip on 5 january', { title: 'Trip', date: '2027-01-05' }],
    ['Report nov 20', { title: 'Report', date: '2027-11-20' }], // a past day moves to next year
    ['Birthday june 12', { title: 'Birthday', date: '2027-06-12' }],
    ['Deadline 2026-12-24', { title: 'Deadline', date: '2026-12-24' }],
    ['Call in 3 days', { title: 'Call', date: '2026-12-04' }],
    ['Call in 2 weeks', { title: 'Call', date: '2026-12-15' }],
    ['Call in a week', { title: 'Call', date: '2026-12-08' }],
    ['Call next month', { title: 'Call', date: '2027-01-01' }],
    ['Call next week', { title: 'Call', date: '2026-12-07' }],
    ['Call this weekend', { title: 'Call', date: '2026-12-05' }],
    ['Call weekend', { title: 'Call', date: '2026-12-05' }],
    ['Call next weekend', { title: 'Call', date: '2026-12-12' }],
    ['Call on the weekend', { title: 'Call', date: '2026-12-05' }],
    ['Call tonight', { title: 'Call', date: '2026-12-01' }],
    ['Call tomorrow morning', { title: 'Call', date: '2026-12-02' }],
    ['Call tomorrow evening', { title: 'Call', date: '2026-12-02' }],
    ['Call TOMORROW', { title: 'Call', date: '2026-12-02' }],
    ['Call Tomorrow.', { title: 'Call .', date: '2026-12-02' }],
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('times', () => {
  const cases: [string, Expected][] = [
    ['Call at 5pm', { title: 'Call', date: '2026-12-01', time: '17:00' }],
    ['Call at 9am', { title: 'Call', date: '2026-12-02', time: '09:00' }], // already past today: tomorrow
    ['Call at 10am', { title: 'Call', date: '2026-12-02', time: '10:00' }], // this minute is not ahead
    ['Call at 10:30am', { title: 'Call', date: '2026-12-01', time: '10:30' }],
    ['Call at 5', { title: 'Call', date: '2026-12-01', time: '17:00' }], // a bare 1-6 means the afternoon
    ['Call at 7', { title: 'Call', date: '2026-12-02', time: '07:00' }],
    ['Call at 11', { title: 'Call', date: '2026-12-01', time: '11:00' }],
    ['Call at 05:00', { title: 'Call', date: '2026-12-02', time: '05:00' }], // a leading zero is 24-hour
    ['Meet 17:00', { title: 'Meet', date: '2026-12-01', time: '17:00' }],
    ['Meet 9:30', { title: 'Meet', date: '2026-12-02', time: '09:30' }],
    ['Lunch at noon', { title: 'Lunch', date: '2026-12-01', time: '12:00' }],
    ['Dinner at midnight', { title: 'Dinner', date: '2026-12-02', time: '00:00' }],
    ['Dentist tomorrow at 3pm', { title: 'Dentist', date: '2026-12-02', time: '15:00' }],
    ['Dentist 3pm tomorrow', { title: 'Dentist', date: '2026-12-02', time: '15:00' }],
    ['Dentist tomorrow 3:30pm', { title: 'Dentist', date: '2026-12-02', time: '15:30' }],
    ['Tomorrow at 3pm dentist', { title: 'dentist', date: '2026-12-02', time: '15:00' }],
    ['Lunch 12pm friday', { title: 'Lunch', date: '2026-12-04', time: '12:00' }],
    ['Report next friday 5pm', { title: 'Report', date: '2026-12-04', time: '17:00' }],
    ['Report friday at 5:30pm', { title: 'Report', date: '2026-12-04', time: '17:30' }],
    ['Read ch 5 by friday 5pm', { title: 'Read ch 5', date: '2026-12-04', time: '17:00' }],
    ['Call at 5pm tomorrow', { title: 'Call', date: '2026-12-02', time: '17:00' }],
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('priority', () => {
  const cases: [string, Expected][] = [
    ['Fix bug !1', { title: 'Fix bug', priority: 1 }],
    ['Fix bug !2', { title: 'Fix bug', priority: 2 }],
    ['Fix bug !3', { title: 'Fix bug', priority: 3 }],
    ['Fix bug !4', { title: 'Fix bug', priority: 4 }],
    ['!3 Fix bug', { title: 'Fix bug', priority: 3 }],
    ['Fix !2 bug', { title: 'Fix bug', priority: 2 }],
    ['Fix bug high priority', { title: 'Fix bug', priority: 3 }],
    ['low priority task', { title: 'task', priority: 1 }],
    ['Medium Priority review', { title: 'review', priority: 2 }],
    ['Fix bug urgent priority', { title: 'Fix bug', priority: 4 }],
    ['priority high fix bug', { title: 'fix bug', priority: 3 }],
    ['priority 2 fix', { title: 'fix', priority: 2 }],
    ['HIGH PRIORITY fix', { title: 'fix', priority: 3 }],
    ['Fix !2 and !4', { title: 'Fix and', priority: 2 }], // the first one counts
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('tags', () => {
  const cases: [string, Expected][] = [
    ['Buy milk @groceries', { title: 'Buy milk', tags: ['groceries'] }],
    ['@groceries Buy milk', { title: 'Buy milk', tags: ['groceries'] }],
    ['Buy @a @b milk', { title: 'Buy milk', tags: ['a', 'b'] }],
    ['Buy @A @a milk', { title: 'Buy milk', tags: ['A'] }],
    ['Task @home-office', { title: 'Task', tags: ['home-office'] }],
    ['Task @über', { title: 'Task', tags: ['über'] }],
    ['Task @tag_1', { title: 'Task', tags: ['tag_1'] }],
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('projects', () => {
  const cases: [string, Expected][] = [
    ['Report #Work', { title: 'Report', project: 'w' }],
    ['Report #work', { title: 'Report', project: 'w' }],
    ['#Home chores', { title: 'chores', project: 'h' }],
    ['Plan #Side project now', { title: 'Plan now', project: 's' }],
    ['Plan #Work #Home', { title: 'Plan #Home', project: 'w' }], // one project per task
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));

  it('does nothing when there are no projects', () => {
    check('Report #Work', { title: 'Report #Work' }, { projects: [] });
  });
});

describe('repeats', () => {
  const D = 'FREQ=DAILY';
  const W = 'FREQ=WEEKLY';
  const M = 'FREQ=MONTHLY';
  const cases: [string, Expected][] = [
    ['Water plants every day', { title: 'Water plants', rrule: D, date: '2026-12-01' }],
    ['daily standup', { title: 'standup', rrule: D, date: '2026-12-01' }],
    [
      'Standup every weekday',
      { title: 'Standup', rrule: `${W};BYDAY=MO,TU,WE,TH,FR`, date: '2026-12-01' },
    ],
    ['Gym every monday', { title: 'Gym', rrule: `${W};BYDAY=MO`, date: '2026-12-07' }],
    ['Gym every tuesday', { title: 'Gym', rrule: `${W};BYDAY=TU`, date: '2026-12-01' }],
    ['Gym every mon and thu', { title: 'Gym', rrule: `${W};BYDAY=MO,TH`, date: '2026-12-03' }],
    ['Gym every mon, wed, fri', { title: 'Gym', rrule: `${W};BYDAY=MO,WE,FR`, date: '2026-12-02' }],
    [
      'Gym every friday and sunday',
      { title: 'Gym', rrule: `${W};BYDAY=FR,SU`, date: '2026-12-04' },
    ],
    ['Clean every weekend', { title: 'Clean', rrule: `${W};BYDAY=SA,SU`, date: '2026-12-05' }],
    ['Rent every month', { title: 'Rent', rrule: M, date: '2026-12-01' }],
    [
      'Rent every month on the 15th',
      { title: 'Rent', rrule: `${M};BYMONTHDAY=15`, date: '2026-12-15' },
    ],
    ['Rent every 1st', { title: 'Rent', rrule: `${M};BYMONTHDAY=1`, date: '2026-12-01' }],
    ['Rent every 31st', { title: 'Rent', rrule: `${M};BYMONTHDAY=31`, date: '2026-12-31' }],
    [
      'Rent every last day of the month',
      { title: 'Rent', rrule: `${M};BYMONTHDAY=-1`, date: '2026-12-31' },
    ],
    [
      'Meeting every 2nd tuesday',
      { title: 'Meeting', rrule: `${M};BYDAY=2TU`, date: '2026-12-08' },
    ],
    [
      'Meeting every last friday',
      { title: 'Meeting', rrule: `${M};BYDAY=-1FR`, date: '2026-12-25' },
    ],
    [
      'Meeting every first monday',
      { title: 'Meeting', rrule: `${M};BYDAY=1MO`, date: '2026-12-07' },
    ],
    ['Sync every 2 weeks', { title: 'Sync', rrule: `${W};INTERVAL=2`, date: '2026-12-01' }],
    ['Sync every 3 days', { title: 'Sync', rrule: `${D};INTERVAL=3`, date: '2026-12-01' }],
    ['Sync every 2 months', { title: 'Sync', rrule: `${M};INTERVAL=2`, date: '2026-12-01' }],
    ['Sync every 2 years', { title: 'Sync', rrule: 'FREQ=YEARLY;INTERVAL=2', date: '2026-12-01' }],
    ['Sync every other day', { title: 'Sync', rrule: `${D};INTERVAL=2`, date: '2026-12-01' }],
    ['Sync every other week', { title: 'Sync', rrule: `${W};INTERVAL=2`, date: '2026-12-01' }],
    ['Sync every other month', { title: 'Sync', rrule: `${M};INTERVAL=2`, date: '2026-12-01' }],
    [
      'Sync every other monday',
      { title: 'Sync', rrule: `${W};INTERVAL=2;BYDAY=MO`, date: '2026-12-07' },
    ],
    ['Review every year', { title: 'Review', rrule: 'FREQ=YEARLY', date: '2026-12-01' }],
    ['yearly review', { title: 'review', rrule: 'FREQ=YEARLY', date: '2026-12-01' }],
    ['Review annually', { title: 'Review', rrule: 'FREQ=YEARLY', date: '2026-12-01' }],
    ['Review weekly', { title: 'Review', rrule: W, date: '2026-12-01' }],
    ['monthly report', { title: 'report', rrule: M, date: '2026-12-01' }],
    [
      'Gym every monday at 9am',
      { title: 'Gym', rrule: `${W};BYDAY=MO`, date: '2026-12-07', time: '09:00' },
    ],
    ['Pill every day at 8pm', { title: 'Pill', rrule: D, date: '2026-12-01', time: '20:00' }],
    [
      'Gym every monday #Work !2 @fit',
      {
        title: 'Gym',
        rrule: `${W};BYDAY=MO`,
        date: '2026-12-07',
        project: 'w',
        priority: 2,
        tags: ['fit'],
      },
    ],
    ['every monday', { title: 'every monday' }], // the whole input would be consumed: it stays the title
    ['Call mom every day tomorrow', { title: 'Call mom', rrule: D, date: '2026-12-02' }], // an explicit date wins
  ];
  it.each(cases)('%j', (input, expected) => check(input, expected));
});

describe('everything together', () => {
  it('the blueprint example (doc 03 flow 2)', () => {
    check('Submit project report next Friday 5pm !3 #Work', {
      title: 'Submit project report', date: '2026-12-04', time: '17:00', priority: 3, project: 'w',
    }); // prettier-ignore
  });

  it('keeps tags and priority when only the date words would be left', () => {
    check('@x tomorrow', { title: 'tomorrow', tags: ['x'] });
    check('!2 tomorrow', { title: 'tomorrow', priority: 2 });
  });

  it('reports each token with its position in the original text', () => {
    const r = parseQuickAdd('Report #Work friday !3 @fit', ctx());
    expect(r.tokens.map((t) => [t.kind, t.start, t.end, t.text])).toEqual([
      ['project', 7, 12, '#Work'],
      ['date', 13, 19, 'friday'],
      ['priority', 20, 22, '!3'],
      ['tag', 23, 27, '@fit'],
    ]);
  });

  it('a connecting word belongs to the date token', () => {
    const r = parseQuickAdd('Pay rent by friday', ctx());
    expect(r.tokens).toEqual([{ kind: 'date', start: 9, end: 18, text: 'by friday' }]);
  });
});

describe('week start changes "next week" only', () => {
  it.each([
    [1, '2026-12-07'],
    [0, '2026-12-06'],
    [6, '2026-12-05'],
  ] as const)('week starting on %s', (weekStart, date) => {
    check('Call next week', { title: 'Call', date }, { weekStart });
    check('Call this weekend', { title: 'Call', date: '2026-12-05' }, { weekStart });
    check('Call friday', { title: 'Call', date: '2026-12-04' }, { weekStart });
  });
});

describe('on other days', () => {
  const saturday = { now: { date: '2026-12-05', time: '15:00' } }; // Saturday 5 December, 15:00
  it('this weekend is today on a Saturday', () => {
    check('Call this weekend', { title: 'Call', date: '2026-12-05' }, saturday);
  });
  it('a time that already passed today means tomorrow', () => {
    check('Call at 2pm', { title: 'Call', date: '2026-12-06', time: '14:00' }, saturday);
    check('Call at 4pm', { title: 'Call', date: '2026-12-05', time: '16:00' }, saturday);
  });
  it('every monday starts on the coming Monday', () => {
    check(
      'Gym every monday',
      { title: 'Gym', rrule: 'FREQ=WEEKLY;BYDAY=MO', date: '2026-12-07' },
      saturday,
    );
  });
  it('works across a year end', () => {
    const nye = { now: { date: '2026-12-31', time: '10:00' } };
    check('Call tomorrow', { title: 'Call', date: '2027-01-01' }, nye);
    check('Call in 2 days', { title: 'Call', date: '2027-01-02' }, nye);
    check('Call jan 3', { title: 'Call', date: '2027-01-03' }, nye);
  });
});

describe('dismissed tokens', () => {
  it('a dismissed date stays in the title and sets nothing', () => {
    check('Pay rent friday', { title: 'Pay rent friday' }, { dismissed: ['date:friday'] });
  });
  it('a dismissed project, tag, priority and repeat stay as text', () => {
    check('Report #Work', { title: 'Report #Work' }, { dismissed: ['project:#work'] });
    check('Buy @milk', { title: 'Buy @milk' }, { dismissed: ['tag:@milk'] });
    check('Fix !3', { title: 'Fix !3' }, { dismissed: ['priority:!3'] });
    check(
      'Gym every monday',
      { title: 'Gym every monday' },
      { dismissed: ['recurrence:every monday'] },
    );
  });
  it('only the dismissed token is affected', () => {
    check(
      'Pay rent friday #Work',
      { title: 'Pay rent friday', project: 'w' },
      { dismissed: ['date:friday'] },
    );
  });
  it('builds the key the sheet stores', () => {
    expect(dismissKey({ kind: 'date', text: ' Friday ' })).toBe('date:friday');
  });
});
