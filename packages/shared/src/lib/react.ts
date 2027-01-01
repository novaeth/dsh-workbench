import type * as ReactTypes from 'react';

const react = require('react') as typeof ReactTypes;

export const {
  Fragment,
  Component,
  createContext,
  useContext,
  useState,
  useEffect,
  useReducer,
  useLayoutEffect,
  useMemo,
  useCallback,
  useRef,
  useSyncExternalStore,
} = react;

export const h = react.createElement;

export type { ReactNode, CSSProperties, ChangeEvent } from './react-types.js';
