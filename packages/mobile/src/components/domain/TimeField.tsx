// TypeScript and Jest resolve this file; Metro picks TimeField.ios.tsx or TimeField.android.tsx on a device
// (doc 04 4.12 rule 1: platform code lives in platform files behind one interface).
export { TimeField } from './TimeField.ios';
export type { TimeFieldProps } from './timeFieldTypes';
