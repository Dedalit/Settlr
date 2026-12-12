import { type BalanceWidgetProps, NO_DATA, SIGNED_OUT, type WidgetBalancesProps } from '@/features/widget/model';

import balanceWidget from './balance-widget';

// Runs the widget the way iOS does: from its source text, with nothing around it but Expo UI. A name
// it can't find there would show up as an error on the home screen.

jest.mock('expo-widgets', () => ({
  createWidget: (name: string, layout: string, initialProps: BalanceWidgetProps) => ({ name, layout, initialProps }),
}));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));

// By the time the app runs, the widget function is its own source text (babel-preset-expo).
const created = balanceWidget as unknown as { name: string; layout: string; initialProps: BalanceWidgetProps };

interface Modifier {
  modifier: string;
  args: unknown[];
}
interface Node {
  type: string;
  props: Record<string, unknown> & { modifiers?: Modifier[]; children?: unknown };
}

const jsx = (type: unknown, props: object) => ({ type, props });

const COMPONENTS = ['Divider', 'HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack'];
const MODIFIERS = [
  'accessibilityElement',
  'accessibilityHidden',
  'accessibilityLabel',
  'containerBackground',
  'dynamicTypeSize',
  'font',
  'foregroundStyle',
  'frame',
  'lineLimit',
  'minimumScaleFactor',
  'monospacedDigit',
  'privacySensitive',
];
const GLOBALS: Record<string, unknown> = {
  ...Object.fromEntries(COMPONENTS.map((name) => [name, name])),
  ...Object.fromEntries(MODIFIERS.map((name) => [name, (...args: unknown[]) => ({ modifier: name, args })])),
  PlatformColor: (name: string) => ({ system: name }),
  _jsx: jsx,
  _jsxs: jsx,
  _jsxDEV: jsx,
  _jsxFileName: 'widget',
};
const ENVIRONMENT = { widgetFamily: 'systemMedium', colorScheme: 'light', widgetRenderingMode: 'fullColor' };

function render(props: BalanceWidgetProps, environment: Partial<typeof ENVIRONMENT> = {}): Node {
  const names = Object.keys(GLOBALS);
  const source = `'use strict'; return (${created.layout})`;
  const layout = new Function(...names, source)(...names.map((name) => GLOBALS[name])) as (
    props: BalanceWidgetProps,
    environment: typeof ENVIRONMENT,
  ) => Node;
  return layout(props, { ...ENVIRONMENT, ...environment });
}

const has = (node: Node, name: string) => node.props.modifiers?.some(({ modifier }) => modifier === name) ?? false;

/** Every piece of text (shown, or read by VoiceOver) with the nodes around it, outermost first. */
function texts(child: unknown, around: Node[] = []): { text: string; around: Node[] }[] {
  if (typeof child === 'string') return [{ text: child, around }];
  if (Array.isArray(child)) return child.flatMap((item) => texts(item, around));
  if (typeof child !== 'object' || child === null) return [];
  const node = child as Node;
  const path = [...around, node];
  const labels = (node.props.modifiers ?? [])
    .filter(({ modifier }) => modifier === 'accessibilityLabel')
    .map(({ args }) => ({ text: args[0] as string, around: path }));
  return [...labels, ...texts(node.props.children, path)];
}

const BALANCES: WidgetBalancesProps = {
  kind: 'balances',
  title: 'You owe',
  amount: '€4.40',
  people: [
    { name: 'Luca Romano', detail: 'you owe €12.50', url: 'settlr://friends/4' },
    { name: 'Anna Marino', detail: 'owes you €8.10' },
  ],
  updatedAt: 0,
  outdated: false,
  spoken: 'You owe €4.40 overall',
};
const { amount: _amount, ...withoutAmount } = BALANCES;
const SETTLED: WidgetBalancesProps = { ...withoutAmount, title: 'All settled up', detail: 'Nobody owes you.', people: [] };

const all = (node: Node) => texts(node).map(({ text }) => text);

it('is registered under the name in app.config.ts, with a message until the app has run', () => {
  expect(created).toMatchObject({ name: 'BalanceWidget', initialProps: NO_DATA });
  expect(typeof created.layout).toBe('string');
});

describe.each(['systemSmall', 'systemMedium'])('%s', (widgetFamily) => {
  it.each([
    ['balances', BALANCES],
    ['out of date', { ...BALANCES, outdated: true }],
    ['settled up', SETTLED],
    ['signed out', SIGNED_OUT],
  ])('draws %s in every mode', (_name, props) => {
    for (const colorScheme of ['light', 'dark']) {
      for (const widgetRenderingMode of ['fullColor', 'accented', 'vibrant']) {
        const root = render(props, { widgetFamily, colorScheme, widgetRenderingMode });
        // Without it, iOS shows an error instead of the widget.
        expect(has(root, 'containerBackground')).toBe(true);
        // The system picks the colour of tinted and clear widgets.
        if (widgetRenderingMode !== 'fullColor') expect(JSON.stringify(root)).not.toMatch(/#[0-9a-f]{6}/);
      }
    }
  });

  it('shows no numbers to someone who is signed out', () => {
    expect(all(render(SIGNED_OUT, { widgetFamily })).join(' ')).toBe('Settlr Sign in to see your balances');
  });

  it('marks every amount and name as private, from VoiceOver too', () => {
    const secret = texts(render(BALANCES, { widgetFamily })).filter(({ text }) => /€|Luca|Anna/.test(text));
    expect(secret.length).toBeGreaterThan(0);
    for (const { around } of secret) {
      const marked = around.findIndex((node) => has(node, 'privacySensitive'));
      expect(marked).toBeGreaterThanOrEqual(0);
      expect(around[marked]!.props.modifiers!.at(-1)!.modifier).toBe('privacySensitive');
      // A label made around the private part from its text wouldn't be hidden with it.
      for (const node of around.slice(0, marked)) expect(has(node, 'accessibilityElement')).toBe(false);
    }
  });

  it('asks to open the app only when the numbers are old', () => {
    expect(all(render(BALANCES, { widgetFamily }))).not.toContain('Open Settlr to update');
    expect(all(render({ ...BALANCES, outdated: true }, { widgetFamily }))).toContain('Open Settlr to update');
  });
});

it('shows people only in the medium size, friends with a link to their page', () => {
  expect(all(render(BALANCES, { widgetFamily: 'systemSmall' }))).not.toContain('Luca Romano');
  const links = texts(render(BALANCES)).map(({ text, around }) => [
    text,
    around.find((node) => node.type === 'Link')?.props.destination,
  ]);
  expect(links).toContainEqual(['Luca Romano', 'settlr://friends/4']);
  expect(links).toContainEqual(['Anna Marino', undefined]);
});
