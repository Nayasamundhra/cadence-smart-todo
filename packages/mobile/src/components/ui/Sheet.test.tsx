import { Text } from 'react-native';
import { renderThemed } from '@/test/renderThemed';
import { Sheet } from './Sheet';

const mockSheetProps = jest.fn();

jest.mock('@gorhom/bottom-sheet', () => {
  const actual = jest.requireActual('@gorhom/bottom-sheet/mock');
  const React = jest.requireActual('react');
  const MockBottomSheet = React.forwardRef((props: Record<string, unknown>, ref: unknown) => {
    mockSheetProps(props);
    return React.createElement(actual.default, { ...props, ref });
  });
  MockBottomSheet.displayName = 'MockBottomSheet';
  return { __esModule: true, ...actual, default: MockBottomSheet };
});

it('keeps its content reachable item by item for screen readers', async () => {
  const view = await renderThemed(
    <Sheet visible onClose={() => {}} title="New section">
      <Text>Inside</Text>
    </Sheet>,
  );
  expect(view.getByText('Inside')).toBeTruthy();
  // The library defaults to one element named "Bottom Sheet", which hides everything inside from VoiceOver.
  expect(mockSheetProps).toHaveBeenCalledWith(
    expect.objectContaining({
      accessible: false,
      accessibilityLabel: null,
      accessibilityRole: null,
    }),
  );
});
